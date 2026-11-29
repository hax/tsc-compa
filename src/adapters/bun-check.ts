// Bun 内置类型检查器（`bun check`）的专用逐案适配器。
//
// Bun 1.4.x 的 `bun check` 没有 JSON/机器可读输出。非 pretty 时诊断行是
// `path(line,col): error TSxxxx: message`，但 stdout/stderr 的分配随调用环境
// （本地 native、管道/CI 包装）可能变化；这里把两路都解析成一个多重集：
// 每条诊断的出现次数保留，只有跨流重复的同一行才按多重集抵消一次。
//
// Bun 1.4.x 实测退出码为 0/1；不把它当成 tsc 的 0/1/2 三段约定，诊断以输出
// 为准，null 或 >1 视为 crash。`--ignoreConfig` 是 harness 控制项，Bun 不认识；
// 这里物化独立 tsconfig 并 `-p` 指向它，只剥离 harness/输出选项。
// `target=es2026` 在 Bun 1.4.x 被拒绝；这里显式 skip，绝不替换成 esnext。
//
// 该适配器只接受显式二进制（`bun-check:<bin>` 或 `BUN_CHECK_BIN`），避免把
// 当前 runner 的 Bun 版本误当成被评估的候选。

import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { FIXED_STRICT_ESNEXT, materializeCase } from "../case.ts";
import type { Adapter, CaseInput, CaseOutcome, CompilerOptions, Diagnostic } from "../types.ts";
import type { ProjectInput } from "../project-input.ts";
import { processFailure } from "./process-failure.ts";
import { formatDiagnosticHeader } from "../diagnostic.ts";
import { caseRelativePath, parsePlainDiagnostics, projectCliErrorSummary, projectCliSummaryGap } from "./plain-diagnostics.ts";
import { isConfigurationRejection, projectInvocationArgv, runProjectCli, type ProjectCliParse } from "./project-cli.ts";

/** 只控制 harness/输出、不属于 tsconfig 的 CLI 选项。 */
const HARNESS_ONLY = new Set([
  "ignoreconfig", "noemit", "pretty", "extendeddiagnostics", "project",
  "no-script", "no-pretty", "all", "timing", "threads",
]);

/** tsconfig 里必须是数组的选项；CLI 用逗号连接。 */
const LIST_OPTIONS = new Set(["lib", "types", "typeroots"]);

/** 这些值在 Bun 1.4.x 被移除/拒绝；不替换，直接让用例显式 skip。 */
const REMOVED_TARGETS = new Set(["es3", "es5", "es2026"]);
const REMOVED_RESOLUTIONS = new Set(["node", "node10", "classic"]);
const REMOVED_MODULES = new Set(["amd", "umd", "system"]);

const CONFIG_ERROR = /(?:^|\n)(?:.*\/)?tsconfig\.json\(\d+,\d+\):\s+error TS(\d+):\s*([^\n]*)/;
const CLI_ERROR = /^error:\s*(.+)$/m;
/** Bun 参数解析器对未知 flag / 非法选项值的错误。 */
const OPTION_CLI_ERROR = /^error:\s*(?:Unknown (?:flag|option)|--\S+ (?:must be|takes|does not take))/i;

/** Bun 的汇总/计时/文件计数/提示行；不能当成上一条诊断的缩进续行。 */
const SUMMARY_LINE = /^(?:Found\s+\d+\s+error|✓\s+No type errors|note:)|^\s*(?:\d+\s+files?\s+loaded|\d+\s+\S+:\d+\s*$)/i;
/** CI annotation 是 Bun 的已知附加输出，不属于诊断，也不是无法分类的残留。 */
const GITHUB_ANNOTATION = /^::(?:error|warning|notice)\b[^:]*::.*$/;

function withoutSummaryLines(text: string): string {
  return text
    .split(/\r?\n/)
    .filter((line) => !SUMMARY_LINE.test(line) && !GITHUB_ANNOTATION.test(line))
    .join("\n");
}

function diagnosticKey(d: Diagnostic): string {
  return `${d.file ?? ""}\u0000${d.line ?? ""}\u0000${d.col ?? ""}\u0000${d.location === null ? "no-position" : "position"}\u0000${d.code}\u0000${d.severity ?? ""}\u0000${d.fullText ?? d.message ?? ""}`;
}

interface BunStreamParse {
  /** 保留有位置与无位置诊断的原始顺序；不含汇总/annotation 等已知输出。 */
  diagnostics: Diagnostic[];
  /** 既不是诊断续行、也不是已知辅助输出的非空行。 */
  unknownLines: string[];
  /** 有位置但无法映射到项目内的诊断首行数。 */
  outsideHeaders: number;
  annotations: string[];
}

const PROJECT_BUN_PRESENTATION = /^(?:note: run 'bun check --help' for more information|\d+ files? loaded in \d+(?:\.\d+)?ms, \d+ checked in \d+(?:\.\d+)?ms, \d+(?:\.\d+)? (?:KB|MB|GB|bytes?) of stack at the most|\d+ .+:\d+)$/;

function parseBunStream(root: string, cwd: string, text: string, projectEvidence = false): BunStreamParse {
  const annotations: string[] = [];
  const body = projectEvidence ? text.split(/\r?\n/).filter((line) => {
    if (GITHUB_ANNOTATION.test(line)) { annotations.push(line); return false; }
    return !PROJECT_BUN_PRESENTATION.test(line.trim().replace(/^([0-9]+) {2,}/, "$1 "));
  }).join("\n") : withoutSummaryLines(text);
  const parsed = parsePlainDiagnostics(root, cwd, body, { preserveProject: true });
  return {
    diagnostics: parsed.projectDiagnostics ?? parsed.diagnostics,
    unknownLines: parsed.unknownLines,
    outsideHeaders: parsed.outsideHeaders,
    annotations,
  };
}

type MergedBunOutput = BunStreamParse;

/**
 * 合并 stdout 与 stderr。
 *
 * 同一个流里的重复是真实的诊断重复（例如两个文件各报同一条），必须保留；
 * 只有跨流出现的同一诊断才视为两路各打印一次，并按多重集取
 * max(count_stdout, count_stderr)。顺序以诊断条数更多的流为准；相等时
 * stdout 优先。无位置诊断也走同一合并逻辑，不能因没有 file/line/col 被丢弃。
 *
 * 未知行/目录外诊断是输入完整性的证据，跨流取“是否存在”，不按条数累加：
 * 同一行被两路各打印一次不应把原因重复记两遍。
 */
function mergeDiagnostics(root: string, stdout: string, stderr: string, cwd = root, projectEvidence = false): MergedBunOutput {
  const fromStdout = parseBunStream(root, cwd, stdout, projectEvidence);
  const fromStderr = parseBunStream(root, cwd, stderr, projectEvidence);
  // 以诊断条数更多的流作为权威顺序；相等时 stdout 优先（Bun 文档口径）。
  const authoritative = fromStderr.diagnostics.length > fromStdout.diagnostics.length ? fromStderr : fromStdout;
  const secondary = authoritative === fromStderr ? fromStdout : fromStderr;
  const countOf = (diagnostics: Diagnostic[]): Map<string, number> => {
    const counts = new Map<string, number>();
    for (const d of diagnostics) counts.set(diagnosticKey(d), (counts.get(diagnosticKey(d)) ?? 0) + 1);
    return counts;
  };
  const authoritativeCounts = countOf(authoritative.diagnostics);
  const secondaryCounts = countOf(secondary.diagnostics);
  const merged: Diagnostic[] = [];
  const emitted = new Map<string, number>();
  const push = (d: Diagnostic): void => {
    const key = diagnosticKey(d);
    const limit = Math.max(authoritativeCounts.get(key) ?? 0, secondaryCounts.get(key) ?? 0);
    const used = emitted.get(key) ?? 0;
    if (used >= limit) return;
    emitted.set(key, used + 1);
    merged.push(d);
  };
  // 权威流决定顺序；另一流只补它没有的诊断和额外出现次数。
  for (const d of authoritative.diagnostics) push(d);
  for (const d of secondary.diagnostics) push(d);
  return {
    diagnostics: merged,
    unknownLines: [...new Set([...fromStdout.unknownLines, ...fromStderr.unknownLines])],
    outsideHeaders: Math.max(fromStdout.outsideHeaders, fromStderr.outsideHeaders),
    annotations: [...new Set([...fromStdout.annotations, ...fromStderr.annotations])],
  };
}

export interface BunCheckPlan {
  tsconfig: { compilerOptions: Record<string, unknown>; files: string[] };
  filePaths: string[];
  /** 非 null 时不对该用例启动 Bun。 */
  skipReason: string | null;
}

function valueOf(raw: string): unknown {
  if (raw === "true") return true;
  if (raw === "false") return false;
  if (raw === "") return "";
  return raw;
}

/**
 * 把 tsc 风格 CLI 参数折叠成 tsconfig compilerOptions（last-wins）。
 *
 * 输入是 run.ts 已经归一化的 `CaseInput.args`：布尔项可能是裸 flag（如基线里的
 * `--noErrorTruncation`），也可能是显式 `--strict true`。这里不猜测类型语义，
 * 只按「下一个 token 不是另一个 --flag 就当作值」解析；列出数组的选项按逗号拆。
 */
export function compilerOptionsFromArgs(args: string[]): Record<string, unknown> {
  const options: Record<string, unknown> = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (!arg.startsWith("--")) continue;
    const eq = arg.indexOf("=");
    let name: string;
    let value: unknown = true;
    if (eq > 2) {
      name = arg.slice(2, eq);
      value = valueOf(arg.slice(eq + 1));
    } else {
      name = arg.slice(2);
      const next = args[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        value = valueOf(next);
        i++;
      }
    }
    if (name.length === 0) continue;
    if (HARNESS_ONLY.has(name.toLowerCase())) continue;
    if (LIST_OPTIONS.has(name.toLowerCase()) && typeof value === "string") {
      options[name] = value.length === 0 ? [] : value.split(",").map((s) => s.trim()).filter((s) => s.length > 0);
    } else {
      options[name] = value;
    }
  }
  return options;
}

/** Bun 1.4.x 的已知口径差异；返回可读原因而不是静默改值。 */
function compatibilitySkip(options: Record<string, unknown>): string | null {
  if (options.declaration === true || options.emitDeclarationOnly === true || options.composite === true) {
    return "Bun check 不生成声明文件，无法比较声明生成阶段的诊断";
  }
  const target = typeof options.target === "string" ? options.target.toLowerCase() : undefined;
  if (target !== undefined && REMOVED_TARGETS.has(target)) {
    return `Bun 1.4.x 不支持 target=${target}（不替换为 esnext）`;
  }
  const resolution = typeof options.moduleResolution === "string" ? options.moduleResolution.toLowerCase() : undefined;
  if (resolution !== undefined && REMOVED_RESOLUTIONS.has(resolution)) {
    return `Bun 1.4.x 不支持 moduleResolution=${resolution}（不替换为 bundler）`;
  }
  const moduleKind = typeof options.module === "string" ? options.module.toLowerCase() : undefined;
  if (moduleKind !== undefined && REMOVED_MODULES.has(moduleKind)) {
    return `Bun 1.4.x 不支持 module=${moduleKind}`;
  }
  if (Object.hasOwn(options, "baseUrl")) return "Bun 1.4.x 不支持 baseUrl";
  if (options.downlevelIteration === true) return "Bun 1.4.x 不支持 downlevelIteration=true";
  if (options.esModuleInterop === false) return "Bun 1.4.x 不支持 esModuleInterop=false";
  if (options.alwaysStrict === false) return "Bun 1.4.x 不支持 alwaysStrict=false";
  return null;
}

/** 生成一次用例的 tsconfig 与 Bun 调用计划；供 adapter 与单测共用。 */
export function planBunCheck(input: CaseInput, extraArgs: string[] = []): BunCheckPlan {
  // extraArgs（registry 的固定参数）在前，用例选项在后：last-wins 与 CLI 一致。
  const options = compilerOptionsFromArgs([...extraArgs, ...input.args]);
  const skipReason = compatibilitySkip(options);
  const filePaths = input.files.map((f) => f.path);
  return {
    tsconfig: { compilerOptions: options, files: filePaths },
    filePaths,
    skipReason,
  };
}

function renderedOf(diagnostics: Diagnostic[]): string {
  return diagnostics.map((d) => d.fullText ?? formatDiagnosticHeader(d)).join("\n");
}

function checkMsOf(text: string): number | undefined {
  const m = /checked in\s+([\d.]+)ms/i.exec(text);
  return m === null ? undefined : Number(m[1]);
}

/** Bun's own argv parser error. It is a configuration rejection, not unknown app output. */
function cliOptionError(stdout: string, stderr: string): string | null {
  const cli = CLI_ERROR.exec(stderr) ?? CLI_ERROR.exec(stdout);
  return cli === null || !OPTION_CLI_ERROR.test(cli[0]) ? null : cli[1]!.trim();
}

function corroboratedAnnotation(root: string, cwd: string, annotation: string, diagnostics: readonly Diagnostic[]): boolean {
  const match = /^::(error|warning) file=([^,]+),line=(\d+),col=(\d+)(?:,endLine=\d+,endColumn=\d+)?,title=TS(\d+)::(.*)$/.exec(annotation);
  if (match === null) return false;
  const file = caseRelativePath(root, resolve(cwd, match[2]!));
  return file !== undefined && diagnostics.some((d) => d.file === file && d.line === Number(match[3]) - 1 &&
    d.col === Number(match[4]) - 1 && d.code === Number(match[5]) && d.severity === match[1] && d.message === match[6]);
}

/** Bun check project-output handling; process lifecycle is shared. */
export function bunProjectParse(root: string, cwd: string, stdout: string, stderr: string, exitCode: number): ProjectCliParse {
  const text = `${stdout}\n${stderr}`;
  if (exitCode < 0 || exitCode > 1) {
    return { status: "crash", diagnostics: [], reason: `Bun check 异常退出（status=${exitCode}）`, message: text.slice(0, 300) };
  }
  const summaries = [projectCliErrorSummary(stdout, "bun"), projectCliErrorSummary(stderr, "bun")] as const;
  const optionError = exitCode === 1 ? cliOptionError(stdout, stderr) : null;
  const stripOptionError = (body: string): string => optionError === null ? body : body.split("\n")
    .filter((line) => !OPTION_CLI_ERROR.test(line) || CLI_ERROR.exec(line)?.[1]?.trim() !== optionError)
    .join("\n");
  const merged = mergeDiagnostics(root, stripOptionError(summaries[0].text), stripOptionError(summaries[1].text), cwd, true);
  const { diagnostics } = merged;

  // Unknown headers or a contradictory summary are collection gaps, even if
  // the checker also returned a configuration rejection that we recognize.
  const gaps: string[] = [];
  for (const summary of summaries) {
    const gap = projectCliSummaryGap(summary, diagnostics);
    if (gap !== null && !gaps.includes(gap)) gaps.push(gap);
  }
  if (merged.annotations.some((line) => !corroboratedAnnotation(root, cwd, line, diagnostics))) {
    gaps.push("含未能与诊断对应的 GitHub annotation");
  }
  if (merged.outsideHeaders > 0) gaps.push("含项目目录外的诊断（已保留项目内诊断）");
  if (merged.unknownLines.length > 0) gaps.push(`含 ${merged.unknownLines.length} 行无法分类的输出`);
  if (gaps.length > 0) {
    return { status: "skip", diagnostics, reason: `Bun 输出未完整解析：${gaps.join("；")}`, message: text.slice(0, 500) };
  }
  if (optionError !== null) {
    return { status: "ok", diagnostics, disposition: "configuration-rejected",
      configurationRejection: { kind: "cli-option-error", message: optionError },
      ...(diagnostics.length > 0 ? { fullText: renderedOf(diagnostics) } : {}),
    };
  }

  // Positionless configuration diagnostics must survive and be compared just
  // like positioned tsconfig diagnostics. Trust only the fixed rejection codes;
  // an unrecognized config parse error remains a test-harness/configuration
  // handling gap, not a candidate source diagnostic.
  const config = CONFIG_ERROR.exec(text);
  const configDiagnostics = diagnostics.filter((d) => isConfigurationRejection(d));
  const trustedConfig = configDiagnostics.find((d) => d.file === undefined || /(^|\/)tsconfig\.json$/i.test(d.file)) ??
    configDiagnostics.find((d) => d.location === null);
  if (config !== null || trustedConfig !== undefined) {
    const code = trustedConfig?.code ?? Number(config![1]);
    const message = trustedConfig?.message ?? config![2]!.trim();
    if (isConfigurationRejection({ code })) {
      // The parser already preserves a positioned config diagnostic (including
      // its tsconfig.json path); only synthesize when it is absent. Never prepend
      // a second copy merely because the config line was printed on both streams.
      const synthesized: Diagnostic = { code, severity: "error", message, location: null };
      const all = diagnostics.some((d) => d.code === code && (d.location === null || d.file !== undefined))
        ? diagnostics
        : [synthesized, ...diagnostics];
      return {
        status: "ok",
        diagnostics: all,
        disposition: "configuration-rejected",
        fullText: all.map((d) => d.fullText ?? formatDiagnosticHeader(d)).join("\n"),
      };
    }
    return { status: "skip", diagnostics, reason: `Bun 配置输出无法处理（TS${code}）：${message}`, message: text.slice(0, 500) };
  }

  if (diagnostics.length === 0) {
    if (exitCode === 1) {
      const message = cliOptionError(stdout, stderr) ?? CLI_ERROR.exec(stderr)?.[1]?.trim() ??
        CLI_ERROR.exec(stdout)?.[1]?.trim() ?? "Bun check 报告错误但没有可解析诊断";
      return { status: "skip", diagnostics: [], reason: message, message: text.slice(0, 300) };
    }
  }
  return {
    status: "ok",
    diagnostics,
    fullText: renderedOf(diagnostics),
    checkMs: checkMsOf(text),
  };
}

/** Bun output before a deadline: complete parsed blocks only, never invent clean. */
export function bunPartialProjectParse(root: string, cwd: string, stdout: string, stderr: string): ProjectCliParse {
  const merged = mergeDiagnostics(root, stdout, stderr, cwd);
  if (merged.diagnostics.length === 0) return { status: "skip", diagnostics: [], reason: "超时输出没有完整诊断" };
  if (merged.outsideHeaders > 0 || merged.unknownLines.length > 0) {
    return {
      status: "skip",
      diagnostics: merged.diagnostics,
      reason: "超时输出包含目录外诊断或无法分类的残留行",
    };
  }
  return { status: "ok", diagnostics: merged.diagnostics, fullText: renderedOf(merged.diagnostics) };
}

export interface BunCheckAdapterOptions {
  name?: string;
  /** 固定版本的 Bun 可执行文件。 */
  bin: string;
  /** registry 的固定 CLI 参数（如并行度）；放在用例选项之前。 */
  extraArgs?: string[];
  timeoutMs?: number;
}

export class BunCheckAdapter implements Adapter {
  readonly name: string;
  readonly kind = "per-case" as const;
  /** 接受用例选项：写入独立 tsconfig，而不是忽略 directive。 */
  readonly supportsOptions = true;
  readonly fixedOptions: CompilerOptions = FIXED_STRICT_ESNEXT;
  private readonly bin: string;
  private readonly extraArgs: string[];
  private readonly timeoutMs: number;

  constructor(options: BunCheckAdapterOptions) {
    this.name = options.name ?? "bun-check";
    this.bin = options.bin;
    this.extraArgs = options.extraArgs ?? [];
    this.timeoutMs = options.timeoutMs ?? 30_000;
  }

  /** Shared project executor path; writes no derived tsconfig. */
  async checkProject(id: string, input: ProjectInput): Promise<CaseOutcome> {
    const env: Record<string, string | undefined> = { ...process.env, NO_COLOR: "1" };
    delete env.FORCE_COLOR;
    return runProjectCli(id, input, {
      invocation: (materialized) => ({
        args: [this.bin, "check", "--no-script", "--no-pretty", "--all", "--timing", ...projectInvocationArgv(materialized)],
        env,
        timeoutMs: this.timeoutMs,
        lastNormalExit: 1,
      }),
      parse: (root, cwd, stdout, stderr, exitCode) => bunProjectParse(root, cwd, stdout, stderr, exitCode),
      parsePartial: (root, cwd, stdout, stderr) => bunPartialProjectParse(root, cwd, stdout, stderr),
    });
  }

  async check(input: CaseInput): Promise<CaseOutcome> {
    const plan = planBunCheck(input, this.extraArgs);
    if (plan.skipReason !== null) {
      // 没启动进程：fullText/exitCode/rawOutput 都保持「未采集」，不伪造空输出。
      return {
        id: input.id,
        status: "skip",
        diagnostics: [],
        skipReason: plan.skipReason,
      };
    }

    const tmp = mkdtempSync(join(tmpdir(), "tsc-compa-bun-"));
    try {
      materializeCase(tmp, input.files);
      writeFileSync(join(tmp, "tsconfig.json"), `${JSON.stringify(plan.tsconfig, null, 2)}\n`);

      const env: Record<string, string | undefined> = { ...process.env, NO_COLOR: "1" };
      delete env.FORCE_COLOR;
      const r = spawnSync(
        this.bin,
        ["check", "--no-script", "--no-pretty", "--all", "--timing", "-p", "tsconfig.json", ...plan.filePaths],
        { cwd: tmp, encoding: "utf8", maxBuffer: 1 << 28, timeout: this.timeoutMs, killSignal: "SIGKILL", env },
      );
      const stdout = r.stdout ?? "";
      const stderr = r.stderr ?? "";
      const rawOutput = { stdout, stderr };
      const failure = processFailure(r, 1);
      const exitCode = r.error === undefined || failure?.kind === "deadline" ? r.status : null;
      const fail = (status: "skip" | "crash" | "timeout", skipReason: string, message?: string,
        failure?: CaseOutcome["processFailure"]): CaseOutcome => ({
        id: input.id,
        status,
        diagnostics: [],
        skipReason,
        message,
        ...(failure && { processFailure: failure }),
        exitCode,
        rawOutput,
      });
      if (r.error !== undefined) {
        const timeout = failure?.kind === "deadline";
        return fail(timeout ? "timeout" : "crash", timeout ? `Bun check 超时（${this.timeoutMs}ms）` : "Bun check 进程未能完成（启动或采集异常）", String(r.error), failure);
      }

      const text = `${stdout}\n${stderr}`;
      // 进程异常优先于诊断文本：崩溃前输出的选项错误不能把失败降为跳过。
      if (r.status === null) {
        return fail("crash", "Bun check 未正常退出", text.slice(0, 300), failure);
      }
      if (r.status > 1) {
        return fail("crash", `Bun check 异常退出（status=${r.status}）`, text.slice(0, 300), failure);
      }
      // 同一个流内的重复诊断是真实重复，保留；只有跨流重复按多重集抵消。
      const merged = mergeDiagnostics(tmp, stdout, stderr);
      const known = new Set(input.files.map((f) => f.path));
      const diagnostics = merged.diagnostics.filter((d) => d.file !== undefined && known.has(d.file));
      const optionError = diagnostics.length === 0 ? cliOptionError(stdout, stderr) : null;
      if (optionError !== null) {
        return fail("skip", `Bun check 拒绝不支持的选项：${optionError}`, text.slice(0, 300));
      }
      const gaps: string[] = [];
      if (merged.outsideHeaders > 0) gaps.push("含项目目录外的诊断（已保留项目内诊断）");
      if (merged.unknownLines.length > 0) gaps.push(`含 ${merged.unknownLines.length} 行无法分类的输出`);
      if (gaps.length > 0) {
        // If no diagnostic at all was parsed and the process failed, this is
        // an execution failure (e.g. unparseable stderr), not a collection gap.
        if (diagnostics.length === 0 && r.status !== 0) {
          return fail("crash", `Bun check 报告错误但没有可解析诊断：${gaps.join("；")}`, text.slice(0, 500));
        }
        return {
          id: input.id,
          status: "skip",
          diagnostics,
          skipReason: `Bun 输出未完整解析：${gaps.join("；")}`,
          message: text.slice(0, 500),
          exitCode,
          rawOutput,
        };
      }

      // 只有「可证明的选项/配置不受支持」才 skip。
      const config = CONFIG_ERROR.exec(text);
      if (config !== null) {
        const code = Number(config[1]);
        return isConfigurationRejection({ code })
          ? fail("skip", `Bun 配置不兼容（TS${code}）：${config[2]!.trim()}`, text.slice(0, 500))
          : fail("crash", `Bun 配置输出无法处理（TS${code}）：${config[2]!.trim()}`, text.slice(0, 500));
      }
      if (diagnostics.length === 0) {
        const hasUnmapped = parsePlainDiagnostics(tmp, withoutSummaryLines(text)).headerLines > 0;
        if (hasUnmapped) {
          return fail("crash", "Bun 诊断无法映射到用例文件", text.slice(0, 300));
        }
        if (r.status === 1) {
          const message = CLI_ERROR.exec(stderr)?.[1]?.trim() ?? CLI_ERROR.exec(stdout)?.[1]?.trim() ??
            "Bun check 报告错误但没有可解析诊断";
          return fail("crash", message, text.slice(0, 300));
        }
      }

      return {
        id: input.id,
        status: "ok",
        diagnostics,
        fullText: renderedOf(diagnostics),
        exitCode,
        rawOutput,
        checkMs: checkMsOf(text),
      };
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
}
