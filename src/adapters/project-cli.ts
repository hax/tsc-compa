import { spawnSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { materializeProjectInput, type MaterializedProjectInput, type ProjectInput } from "../project-input.ts";
import { isConfigurationRejection } from "../configuration-diagnostics.ts";
import type { CaseOutcome, Diagnostic, FileExplanationEvidence, PreparedInvocationEvidence } from "../types.ts";
import { processFailure } from "./process-failure.ts";

export interface ProjectCliInvocation {
  args: string[];
  env?: NodeJS.ProcessEnv;
  timeoutMs: number;
  /** Highest exit code that still represents a completed check. */
  lastNormalExit: number;
}

export interface ProjectCliOptions {
  /** Runs after shared materialization and before the process starts. */
  prepare?: (materialized: MaterializedProjectInput) => void;
  /** Verify required on-disk evidence before deleting the case directory. */
  verifyCompletion?: (materialized: MaterializedProjectInput) => void;
  invocation: (materialized: MaterializedProjectInput, input: ProjectInput) => ProjectCliInvocation;
  /** `root` is the project root; `cwd` is the actual child process cwd. */
  parse: (root: string, cwd: string, stdout: string, stderr: string, exitCode: number, prepared?: PreparedInvocationEvidence) => ProjectCliParse;
  /** Optional conservative parse of output captured before a deadline. */
  parsePartial?: (root: string, cwd: string, stdout: string, stderr: string, prepared?: PreparedInvocationEvidence) => ProjectCliParse;
}

export type ProjectCliParse =
  | { status: "ok"; diagnostics: Diagnostic[]; fullText?: string; checkMs?: number; disposition?: "configuration-rejected"; configurationRejection?: CaseOutcome["configurationRejection"]; fileExplanation?: FileExplanationEvidence }
  | { status: "skip"; diagnostics?: Diagnostic[]; reason: string; message?: string; fileExplanation?: FileExplanationEvidence; invocationIssue?: string }
  | { status: "crash"; diagnostics?: Diagnostic[]; reason: string; message?: string };

export { isConfigurationRejection } from "../configuration-diagnostics.ts";

/**
 * Shared argv construction from Kepler's already-validated materialization.
 * The materializer returns absolute project/config/file paths; CLI args stay
 * exactly as supplied and are interpreted by the child relative to its cwd.
 */
export function projectInvocationArgv(materialized: MaterializedProjectInput): readonly string[] {
  switch (materialized.invocation.kind) {
    case "project":
      return ["-p", materialized.invocation.configPath];
    case "cli":
      return materialized.invocation.args;
    case "files":
      return [...materialized.invocation.args, ...materialized.invocation.files];
  }
}

/**
 * The CLI deadline can cut a diagnostic mid-line. Keep only complete diagnostic
 * blocks from output that ended with a newline; raw output remains untouched.
 */
export function completeLineText(text: string): string {
  if (text.length === 0 || text.endsWith("\n")) return text;
  const last = text.lastIndexOf("\n");
  return last < 0 ? "" : text.slice(0, last + 1);
}

function partialResult(
  options: ProjectCliOptions,
  root: string,
  cwd: string,
  stdout: string,
  stderr: string,
): ProjectCliParse | undefined {
  try {
    const parsed = options.parsePartial?.(root, cwd, stdout, stderr);
    return parsed?.status === "ok" ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/**
 * One subprocess for one materialized project. Path validation/materialization
 * is delegated to src/project-input.ts; this function owns lifecycle and evidence.
 */
export function runProjectCli(id: string, input: ProjectInput, options: ProjectCliOptions): CaseOutcome {
  // CLI flags cannot reproduce the official runner's two independent Programs.
  if (input.program !== undefined) {
    return { id, status: "skip", executed: false, diagnostics: [], skipReason: "CLI 无法执行官方 Program 调用" };
  }
  // `mkdtempSync` may return a symlinked spelling of the temporary root (on
  // macOS /var/... resolves to /private/var/...). A real CLI prints its
  // physical cwd in diagnostics, so a lexically different parser root would
  // classify genuine project paths as outside the tree and leave absolute
  // paths inside messages. Canonicalize once, before materialization.
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), "tsc-compa-project-")));
  try {
    let materialized: MaterializedProjectInput;
    try {
      materialized = materializeProjectInput(tmp, input);
    } catch (error) {
      return {
        id,
        status: "skip",
        executed: false,
        diagnostics: [],
        skipReason: "项目无法物化",
        message: error instanceof Error ? error.message : String(error),
      };
    }

    let plan: ProjectCliInvocation;
    try {
      options.prepare?.(materialized);
      plan = options.invocation(materialized, input);
      if (plan.args.length === 0 || plan.args[0]!.length === 0) throw new Error("empty project command");
    } catch (error) {
      return {
        id,
        status: "skip",
        executed: false,
        diagnostics: [],
        skipReason: "项目调用无法构造",
        message: error instanceof Error ? error.message : String(error),
      };
    }

    const preparedInvocation = {
      executable: plan.args[0]!,
      args: plan.args.slice(1),
      cwd: materialized.cwd,
    };
    const r = spawnSync(plan.args[0]!, plan.args.slice(1), {
      cwd: materialized.cwd,
      encoding: "utf8",
      maxBuffer: 1 << 28,
      timeout: plan.timeoutMs,
      killSignal: "SIGKILL",
      ...(plan.env !== undefined && { env: plan.env }),
    });
    const stdout = r.stdout ?? "";
    const stderr = r.stderr ?? "";
    const rawOutput = { stdout, stderr };
    const failure = processFailure(r, plan.lastNormalExit);

    if (r.error !== undefined) {
      if (failure?.kind === "deadline") {
        const partial = partialResult(options, materialized.root, materialized.cwd, stdout, stderr);
        return {
          id,
          status: "timeout",
          diagnostics: partial?.diagnostics ?? [],
          skipReason: `实现超时（${plan.timeoutMs}ms）`,
          processFailure: failure,
          message: String(r.error),
          exitCode: r.status,
          rawOutput,
          preparedInvocation,
          ...(partial?.status === "ok" && partial.fullText !== undefined && { fullText: partial.fullText }),
          ...(partial?.status === "ok" && partial.checkMs !== undefined && { checkMs: partial.checkMs }),
        };
      }
      // Launch/collection failed before the checker was observed running.
      return {
        id,
        status: "skip",
        executed: false,
        diagnostics: [],
        skipReason: "实现进程未能启动",
        message: String(r.error),
        exitCode: null,
        rawOutput,
        preparedInvocation,
      };
    }

    if (r.status === null) {
      return {
        id,
        status: "crash",
        diagnostics: [],
        skipReason: "实现进程未正常退出",
        ...(failure !== undefined && { processFailure: failure }),
        exitCode: r.status,
        rawOutput,
        preparedInvocation,
      };
    }
    if (failure !== undefined) {
      return {
        id,
        status: "crash",
        diagnostics: [],
        skipReason: failure.kind === "signal"
          ? `实现被信号终止（${failure.signal}）`
          : `实现异常退出（status=${r.status}）`,
        processFailure: failure,
        exitCode: r.status,
        rawOutput,
        preparedInvocation,
      };
    }

    let parsed: ProjectCliParse;
    try {
      parsed = options.parse(materialized.root, materialized.cwd, stdout, stderr, r.status, preparedInvocation);
      if (parsed.status === "ok" && options.verifyCompletion) {
        try { options.verifyCompletion(materialized); }
        catch (error) {
          parsed = { status: "skip", diagnostics: parsed.diagnostics, reason: `候选执行证据不足：${String(error)}`,
            ...(parsed.fileExplanation === undefined ? {} : { fileExplanation: parsed.fileExplanation }) };
        }
      }
    } catch (error) {
      // The checker did run; a parser exception is a harness collection gap,
      // not candidate evidence of a crash.
      return {
        id,
        status: "skip",
        executed: true,
        diagnostics: [],
        exitCode: r.status,
        rawOutput,
        preparedInvocation,
        skipReason: "实现输出解析失败（测试器采集缺陷）",
        message: error instanceof Error ? error.message : String(error),
      };
    }

    const base = {
      id,
      diagnostics: parsed.diagnostics ?? [],
      exitCode: r.status,
      rawOutput,
      preparedInvocation,
      ...(parsed.status !== "ok" && parsed.message !== undefined && { message: parsed.message }),
      ...("fileExplanation" in parsed && parsed.fileExplanation !== undefined && { fileExplanation: parsed.fileExplanation }),
      ...(parsed.status === "skip" && parsed.invocationIssue !== undefined && { invocationIssue: parsed.invocationIssue }),
    };
    if (parsed.status === "ok") {
      return {
        ...base,
        status: "ok",
        ...(parsed.disposition !== undefined && { disposition: parsed.disposition }),
        ...(parsed.configurationRejection !== undefined && { configurationRejection: parsed.configurationRejection }),
        ...(parsed.fullText !== undefined && { fullText: parsed.fullText }),
        ...(parsed.checkMs !== undefined && { checkMs: parsed.checkMs }),
      };
    }
    if (parsed.status === "skip") {
      return { ...base, status: "skip", executed: true, skipReason: parsed.reason };
    }
    // Exit 0/1/2 is a completed check even when the text cannot be classified;
    // that is a collection gap, not candidate evidence of a crash. Signals and
    // abnormal exit codes were classified above.
    return { ...base, status: "skip", executed: true, skipReason: parsed.reason };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
