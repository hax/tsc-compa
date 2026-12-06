// Execute the exact one-shot calls we can restore from the fixed CLI runner's
// pre-execution VFS. Every enumerated ID gets one result, including build,
// watch, and inputs whose original invocation cannot yet be reproduced.
//
// Input restoration and reference evidence are independent:
// - an invocation is executable when its complete VFS and captured cwd can be
//   delivered together with exact argv, even when an explicit file in that
//   command was absent from the official VFS;
// - a reference is comparable only when the captured output is explainable
//   and its diagnostic paths can be rebased to the case tree without guessing an
//   external path.
//
// Relative `--project`/`-p`/`--p` values and the default argv are supported.
// Files may also sit beside the captured cwd (for example `${configDir}`
// extending ../configs or a workspace node_modules). The shared root is
// materialized and the child cwd remains a subdirectory, so argv and `../`
// links keep their meaning. Runner libraries under /home/src/tslibs and /.lib
// are never project files.
// Absolute project paths, help/build/watch and content-mapper hosts are
// recorded as uncovered instead of being rewritten into a different call.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, posix, resolve } from "node:path";
import { createAdapter } from "../src/adapters/index.ts";
import { looksLikePrettyDiagnostics, parsePlainDiagnostics } from "../src/adapters/plain-diagnostics.ts";
import { parseProjectPrettyDiagnostics } from "../src/adapters/pretty-diagnostics.ts";
import { TscCliAdapter, tscProjectParse } from "../src/adapters/tsc-cli.ts";
import type { RunMeta } from "../src/compare.ts";
import { OFFICIAL_CLI_RELEASES, officialCliRelease, officialCliReleaseForCommit, type OfficialCliRelease } from "../src/official-cli-fixture.ts";
import { validateProjectInput, type ProjectInput } from "../src/project-input.ts";
import type { ProjectCaseRecord, ReferenceEvidence } from "../src/project-runner.ts";
import { identifyProjectAdapter, sha256 } from "../src/provenance.ts";
import { runProjectSuite, type PlannedProjectCase } from "../src/run-projects.ts";
import type { CaseOutcome, Diagnostic, FileExplanationEvidence, FileExplanationStatus } from "../src/types.ts";
import { loadFixtureLibDelivery, type FixtureLibDelivery } from "./fixture-lib-candidate.ts";
import { verifyCliInventory, type CliCaptureCase, type CliCaptureFile, type CliInventoryEvidence, type CliInventoryRecord, type CliProgramReceipt } from "./official-cli-inventory.ts";
import { recoverHistoricalCliLinks } from "./official-cli-link-baselines.ts";
import { separateExplainFiles, type ExplainFilesEvidence } from "./official-cli-explain-files.ts";
import { recoverPipedColorCase, type CliColorEvidence } from "./official-cli-color.ts";
import { coldIncrementalBuildInfo, verifyColdIncrementalInitiallyAbsent, verifyColdIncrementalReceipt } from "./official-cli-cold-incremental.ts";
import { isRunnerLibraryPath, rebaseCapturedVfs } from "./official-cli-sibling-inputs.ts";

const HELP_OR_NON_CHECK = new Set([
  "--help", "-h", "--all", "--version", "-v", "--init", "--showconfig",
  "--build", "-b", "--watch", "-w",
]);
const FILE_LIST_ONLY = "--listfilesonly";
const CONTENT_MAPPER = new Set(["--runexternalcode"]);
const BOOLEAN_VALUES = new Set(["true", "false", "null"]);
const VALUE_OPTIONS = new Set([
  "--lib", "--moduleresolution", "--module", "--target", "--moduledetection", "--jsx", "--newline",
  "--locale", "--types", "--outdir", "--declarationdir", "--tsbuildinfofile", "--baseurl", "--rootdir",
  "--outfile", "--typeroots", "--generatetrace", "--builders", "--project", "-p", "--p",
  "--pretty", "--listfiles", "--listemittedfiles", "--listfilesonly", "--explainfiles",
]);

function failure(reason: string): { status: "uncovered"; reason: string } {
  return { status: "uncovered", reason };
}

function isAbsolutePath(value: string): boolean {
  return value.startsWith("/") || value.startsWith("\\") || /^[A-Za-z]:[\\/]/.test(value);
}

function normalizeRelative(value: string): string | undefined {
  if (value.length === 0 || value.includes("\\") || value.includes("\0")) return undefined;
  if (isAbsolutePath(value)) return undefined;
  const normalized = posix.normalize(value);
  if (normalized === ".." || normalized.startsWith("../")) return undefined;
  return normalized;
}

function projectValues(args: readonly string[]): { values: string[]; error?: string } {
  const values: string[] = [];
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!;
    const lower = arg.toLowerCase();
    if (lower === "-p" || lower === "--p" || lower === "--project") {
      const value = args[index + 1];
      if (value === undefined || value.startsWith("-")) return { values, error: `${arg} has no project path` };
      values.push(value);
      index++;
      continue;
    }
    const attached = /^(?:-p|--p|--project)=(.*)$/i.exec(arg);
    if (attached !== null) values.push(attached[1]!);
  }
  return { values };
}

/** Remaining non-option tokens, with one value consumed for each value-taking option. */
function fileArguments(args: readonly string[]): string[] {
  const files: string[] = [];
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!;
    if (arg.startsWith("-")) {
      const lower = arg.toLowerCase();
      if (!lower.includes("=") && VALUE_OPTIONS.has(lower) && index + 1 < args.length) {
        const next = args[index + 1]!;
        if (lower === "--pretty" || lower === "--listfiles" || lower === "--listemittedfiles" || lower === "--listfilesonly" || lower === "--explainfiles") {
          if (BOOLEAN_VALUES.has(next.toLowerCase())) index++;
        } else index++;
      }
      continue;
    }
    if (BOOLEAN_VALUES.has(arg.toLowerCase()) && index > 0) {
      const previous = args[index - 1]!.toLowerCase();
      if (previous.startsWith("-")) continue;
    }
    files.push(arg);
  }
  return files;
}

function faithfulArgs(record: CliInventoryRecord, capture: CliCaptureCase, paths: ReadonlySet<string>): { status: "ok" } | { status: "uncovered"; reason: string } {
  if (record.kind !== "check") return failure(`${record.kind} is not a one-shot type check`);
  if (record.restoration !== "one-shot-check-candidate") return failure(record.reason ?? "record is not a one-shot check candidate");
  if (capture.status < 0 || capture.status > 2) return failure(`official runner status ${capture.status} is not a completed check`);
  const args = capture.args ?? [];
  const lowered = args.map((arg) => arg.toLowerCase());
  for (const arg of lowered) {
    if (HELP_OR_NON_CHECK.has(arg)) return failure(`${arg} is help, build, watch, init or version output, not a type check`);
    if (CONTENT_MAPPER.has(arg)) return failure("the official content-mapper host is not provided by the real CLI");
  }
  for (const arg of args) {
    // A response file introduces another argv source, not an explicit root.
    // The native process is not restricted to this capture's virtual FS.
    if (arg.startsWith("@")) return failure("argv contains an unverified response file");
    if (isAbsolutePath(arg)) return failure(`argv contains an absolute path; exact argv cannot be preserved after rebasing: ${arg}`);
    if (arg.includes("\\")) return failure(`argv contains a Windows path separator: ${arg}`);
  }
  const projects = projectValues(args);
  if (projects.error !== undefined) return failure(projects.error);
  for (const value of projects.values) {
    if (normalizeRelative(value) === undefined) return failure(`project path is not a safe relative path: ${value}`);
  }
  const files = fileArguments(args);
  for (const file of files) {
    const normalized = normalizeRelative(file);
    if (normalized === undefined) return failure(`file argument is not a safe relative path: ${file}`);
    // A missing root is part of the input. The reference Program receipt still
    // gates comparison; never synthesize a file or remove it from argv.
  }
  // With no file argument and no project argument, tsc falls back to
  // ./tsconfig.json. If that file is genuinely absent from the complete VFS,
  // the runner emits help/version text (or a missing-project error) rather
  // than running a type check. This is also true when only --ignoreConfig is
  // supplied: absence is not a reason to invent a config or a file list.
  if (files.length === 0 && projects.values.length === 0 && !paths.has("tsconfig.json")) {
    return failure("no file or project argument and no tsconfig.json in the complete VFS; this is not a type check");
  }
  return { status: "ok" };
}

function restoreCapture(record: CliInventoryRecord, capture: CliCaptureCase, checkout?: string, release: OfficialCliRelease = "beta"):
  { status: "ok"; input: ProjectInput; root: string; files: readonly CliCaptureFile[] } | ReturnType<typeof failure> {
  // The effective cwd comes from the pre-execution capture. An empty inventory
  // cwd means the runner chose a default, not that the captured directory is
  // absent. A non-empty inventory cwd must still match the capture exactly.
  if (record.cwd !== "" && capture.cwd !== record.cwd) {
    return failure(`captured cwd ${capture.cwd} does not match inventory cwd ${record.cwd}`);
  }
  const tree = recoverHistoricalCliLinks(record, capture, checkout, release);
  if (tree.status !== "ok") return tree;
  const files = rebaseCapturedVfs(capture.cwd, tree.files);
  if (files.status !== "ok") return files;
  // Explicit roots are checked relative to the captured cwd. The rebased tree
  // keeps that cwd and argv unchanged; root paths are only its container.
  const cwdPaths = new Set([...files.paths].flatMap((path) => {
    const relative = posix.relative(files.cwd, path);
    return relative.length === 0 || relative === ".." || relative.startsWith("../") ? [] : [relative];
  }));
  const args = faithfulArgs(record, capture, cwdPaths);
  if (args.status !== "ok") return args;
  const input: ProjectInput = {
    cwd: files.cwd,
    invocation: { kind: "cli", args: capture.args === null ? [] : [...capture.args] },
    files: files.files,
  };
  // A missing explicit root remains absent: faithfulArgs never fills it and
  // the Program receipt still gates reference comparability.
  const validation = validateProjectInput(input);
  return validation.ok ? { status: "ok", input, root: files.root, files: tree.files } : failure(validation.issues.map(({ message }) => message).join("；"));
}

// Match whole URLs first, so even a path-shaped query value stays prose.
// The slash barrier also prevents a match starting on the second slash of //.
const ABSOLUTE_TOKEN = /\b[A-Za-z][A-Za-z0-9+.-]*:\/\/[^\s"'<>`]+|(?<![\w.@+~\-/\\:])\/(?:[A-Za-z0-9._@+~-]+\/)*[A-Za-z0-9._@+~-]+/g;
const TRAILING_PUNCTUATION = /^(.*?)([.,;:]+)$/;

function replaceAbsoluteTokens(
  text: string,
  resolveToken: (candidate: string) => string | undefined,
): { status: "ok"; text: string } | { status: "unsupported"; reason: string } {
  let unsafe: string | undefined;
  const normalized = text.replace(ABSOLUTE_TOKEN, (token) => {
    if (!token.startsWith("/")) return token; // URL prose
    const punctuation = TRAILING_PUNCTUATION.exec(token);
    const candidate = punctuation === null ? token : punctuation[1]!;
    const trailing = punctuation === null ? "" : punctuation[2]!;
    const replacement = resolveToken(candidate);
    if (replacement === undefined) {
      unsafe ??= candidate;
      return token;
    }
    return `${replacement}${trailing}`;
  });
  return unsafe === undefined ? { status: "ok", text: normalized }
    : { status: "unsupported", reason: `absolute path is not traceable to the captured case tree: ${unsafe}` };
}

/** Rebase only absolute prose tokens anchored in the restored project root. */
export function normalizeCapturedReferencePaths(text: string, root: string): ReturnType<typeof replaceAbsoluteTokens> {
  const base = root.replace(/\/+$/, "");
  const within = (path: string) => path === base || path.startsWith(`${base}/`);
  return replaceAbsoluteTokens(text, (token) => {
    const normalized = posix.normalize(token);
    if (base === "" || !within(token) || !within(normalized)) return undefined;
    return normalized === base ? "." : normalized.slice(base.length + 1);
  });
}

// Candidate diagnostics are emitted inside the harness's own materialization
// root. Only that root is eligible for rebasing; a suffix match against the
// input tree would guess about identical absolute paths elsewhere.
const CANDIDATE_ROOT = /\/(?:tsc-compa-(?:project|tsc|cli))-[^/]+(?:\/(.*))?$/;

/** Rebase an absolute path only when it is rooted in a harness materialization directory. */
export function normalizeCandidateAbsolutePaths(text: string): { status: "ok"; text: string } | { status: "unsupported"; reason: string } {
  return replaceAbsoluteTokens(text, (token) => {
    const match = CANDIDATE_ROOT.exec(token);
    if (match === null) return undefined;
    return match[1] === undefined || match[1]!.length === 0 ? "." : match[1]!;
  });
}

function withoutRaw(diagnostic: Diagnostic): Diagnostic {
  const { raw: _raw, ...rest } = diagnostic;
  return {
    ...rest,
    ...(rest.related === undefined ? {} : { related: rest.related.map(({ raw: _relatedRaw, ...related }) => related) }),
  };
}

function referenceFor(capture: CliCaptureCase, root: string, explain?: ExplainFilesEvidence): ReferenceEvidence {
  const { status } = capture;
  const output = explain?.diagnosticText ?? capture.output;
  const rawOutput = { stdout: capture.output, stderr: "" };
  if (output.length === 0) {
    return status === 0 && (capture.diagnostics === 0 || explain !== undefined)
      ? { status: "ok", outcome: { diagnostics: [], fullText: "", exitCode: 0, rawOutput } }
      : failure("official runner did not supply direct zero-diagnostic evidence for this invocation");
  }
  const cwd = capture.cwd.replace(/\/+$/, "");
  if (output.includes("\x1b[")) {
    const parsed = parseProjectPrettyDiagnostics(root, cwd, output);
    if (parsed.status !== "ok") return failure(`captured pretty output is not faithfully parseable: ${parsed.reason}`);
    return { status: "ok", outcome: { diagnostics: parsed.diagnostics.map(withoutRaw), fullText: parsed.rendered, exitCode: status, rawOutput } };
  }
  if (output.includes("\r")) return failure("captured output contains carriage returns; exact line semantics are not established");
  // The same structural parser as the candidate owns all header recognition
  // and resolves paths from the captured cwd, not the wider project root.
  const parsed = parsePlainDiagnostics(root, cwd, output, { preserveProject: true });
  if (parsed.outsideHeaders > 0) return failure("diagnostic header is outside the captured project root");
  if (parsed.unknownLines.length > 0) return failure("captured output contains lines that are not diagnostics or known summaries");
  const count = parsed.headerLines + parsed.unpositioned.length;
  if (count === 0) return failure("captured output has no positioned or unpositioned diagnostics");
  const diagnostics = (parsed.projectDiagnostics ?? []).map(withoutRaw);
  if (diagnostics.length !== count) return failure("strict parser did not preserve every diagnostic");
  for (const diagnostic of diagnostics) {
    // Never apply the prose tokenizer to a file field already normalized by
    // the structural parser, including names with parentheses or spaces.
    const file = diagnostic.file ?? "";
    const rendered = normalizeCapturedReferencePaths(diagnostic.fullText!.slice(file.length), root);
    if (rendered.status !== "ok") return failure(rendered.reason);
    diagnostic.fullText = file + rendered.text;
    if (diagnostic.message !== undefined) {
      const message = normalizeCapturedReferencePaths(diagnostic.message, root);
      if (message.status !== "ok") return failure(message.reason);
      diagnostic.message = message.text;
    }
  }
  return { status: "ok", outcome: { diagnostics, fullText: diagnostics.map(({ fullText }) => fullText).join("\n"), exitCode: status, rawOutput } };
}

/**
 * A real CLI reads the npm package's bundled libs. The pinned Go runner builds
 * its Program against the synthetic reduced libs in its virtual VFS. Unless the
 * official Program loaded no default lib at all, the two sides do not share a
 * type environment and their diagnostics are not comparable. The decision uses
 * only the read-only Program receipt, never a diagnostic or argv heuristic.
 */
function comparabilityGap(receipts: readonly CliProgramReceipt[], fixture?: FixtureLibDelivery,
  allowColdIncremental = false): string | undefined {
  if (receipts.length === 0) {
    // A missing receipt cannot be replaced by a fixture: it also leaves the
    // official execution path (one-shot vs incremental) unknown, so an
    // incremental reference could be compared as if it were a single check.
    // The receipt is required; only its default-lib environment can be
    // satisfied by a verified delivery.
    return "官方运行器没有记录 Program/default-lib receipt；无法确认参考的 Program 路径与默认库环境";
  }
  if (receipts.some(({ pass }) => pass === "not-created") && receipts.some(({ pass }) => pass !== "not-created")) {
    return "官方 Program receipt 同时声称未创建与已创建，证据矛盾";
  }
  if (receipts.every(({ pass }) => pass === "not-created")) return undefined;
  if (receipts.length !== 1) {
    return `官方运行器为该调用记录了 ${receipts.length} 个 Program receipt，无法确定哪一次 Program 产生了捕获输出`;
  }
  const [receipt] = receipts;
  if (receipt!.pass === "unobserved" || receipt!.pass === "build") return "该记录没有单次类型检查的 Program 观察";
  if (receipt!.pass === "incremental" && !allowColdIncremental) {
    return "官方参考来自 incremental Program；真实 CLI 的一次性调用没有相同 build-info 会话，不能按同一输入比较";
  }
  const defaultLibs = receipt!.defaultLibs;
  if (defaultLibs.length > 0) {
    if (fixture === undefined) {
      return `官方运行器 Program 加载了 ${defaultLibs.length} 个 synthetic reduced 默认库 ` +
        `(${defaultLibs.slice(0, 4).map(({ path }) => path).join("、")}${defaultLibs.length > 4 ? " 等" : ""})；` +
        "真实 CLI 只能读取自身 bundled lib，不能按同一输入比较";
    }
    // Allow comparison only when every lib the official Program actually loaded
    // is one of the delivered, hash-matching fixtures.
    const missing = defaultLibs.filter(({ path, sha256: libHash }) => {
      const name = path.slice(path.lastIndexOf("/") + 1);
      return fixture.libHashes.get(name) !== libHash;
    });
    if (missing.length > 0) {
      return `fixture 默认库交付未覆盖官方 Program 实际加载的 ${missing.length} 个库（例如 ${missing[0]!.path}）`;
    }
  }
  if (receipt!.testLibs.length > 0) {
    return `官方运行器 Program 加载了 ${receipt!.testLibs.length} 个 runner-only 测试库 (/.lib)；当前真实 CLI 输入没有交付这些文件`;
  }
  return undefined;
}


/**
 * Evidence for restored/executed cases whose official Program environment
 * cannot be compared with the current CLI. Kept in its own artifact so these
 * cases are not mistaken for either a candidate failure or a missing input.
 */
export function notComparableEvidence(inventory: CliInventoryEvidence, details: readonly Record<string, unknown>[], programs: readonly CliProgramReceipt[]) {
  const byId = new Map(programs.map((receipt) => [receipt.id, receipt]));
  const record = new Map(inventory.records.map((entry) => [entry.id, entry]));
  return details.flatMap((detail) => {
    const coverage = detail.coverage as { result?: string; stage?: string; reason?: string; restored?: boolean; executed?: boolean } | undefined;
    if (coverage?.result !== "uncovered" || coverage.stage !== "reference" || coverage.restored !== true || coverage.executed !== true) return [];
    const id = String(detail.id);
    const capture = inventory.captured.find((entry) => entry.id === id);
    return [{
      id,
      runner: record.get(id)?.test ?? null,
      invocation: record.get(id)?.args ?? null,
      restored: true,
      executed: true,
      comparability: { status: "uncovered", reason: coverage.reason ?? null },
      official: capture === undefined ? null : {
        status: capture.status,
        stdout: capture.output,
        stdoutSha256: sha256(capture.output),
        program: byId.get(id) ?? null,
      },
      candidate: {
        status: detail.actualExitCode ?? null,
        diagnostics: detail.actual ?? [],
        stdout: (detail.actualRawOutput as { stdout?: string } | undefined)?.stdout ?? null,
        stderr: (detail.actualRawOutput as { stderr?: string } | undefined)?.stderr ?? null,
      },
    }];
  });
}

export const RC_CLI_DISPOSITIONS = ["typecheck-compared", "command-only", "runner-only", "public-interface-gap"] as const;
export type RcCliDisposition = typeof RC_CLI_DISPOSITIONS[number];

export function officialCliDispositionReport(inventory: CliInventoryEvidence,
  details: readonly Pick<ProjectCaseRecord, "id" | "coverage" | "comparison" | "skipReason">[], inventorySha256: string) {
  const byId = new Map(details.map((detail) => [detail.id, detail]));
  const captures = new Map(inventory.captured.map((capture) => [capture.id, capture]));
  const programs = new Map<string, CliProgramReceipt[]>();
  for (const receipt of inventory.programs ?? []) programs.set(receipt.id, [...(programs.get(receipt.id) ?? []), receipt]);
  const cases = inventory.records.map((record) => {
    const detail = byId.get(record.id);
    if (detail === undefined) throw new Error(`RC CLI result is missing ${record.id}`);
    const capture = captures.get(record.id);
    const receipts = programs.get(record.id) ?? [];
    const args = (capture?.args ?? record.args ?? []).map((arg) => arg.toLowerCase());
    const coverage = detail.coverage;
    const reason = coverage.result === "uncovered" ? coverage.reason : detail.skipReason ?? record.reason ?? "actual RC CLI diagnostic comparison";
    const runnerOnly = args.some((arg) => CONTENT_MAPPER.has(arg)) || receipts.some((receipt) => receipt.testLibs.length > 0) ||
      capture?.files.some((file) => isRunnerLibraryPath(file.path)) === true ||
      reason.includes("runner-only") || reason.includes("fixture 默认库交付未覆盖") || reason.includes("content-mapper");
    const noProgram = receipts.length > 0 && receipts.every((receipt) => receipt.pass === "not-created");
    const commandOnly = record.kind !== "check" || args.some((arg) => HELP_OR_NON_CHECK.has(arg)) || noProgram;
    const disposition: RcCliDisposition = commandOnly ? "command-only" : coverage.result === "compared" ? "typecheck-compared"
      : runnerOnly ? "runner-only" : "public-interface-gap";
    return {
      id: record.id,
      kind: record.kind,
      disposition,
      restored: coverage.restored,
      executed: coverage.executed,
      comparison: coverage.result === "compared" ? detail.comparison?.compatibility ?? "unknown" : "not-compared",
      reason,
      official: { args: record.args, captureStatus: capture?.status ?? null, programPasses: receipts.map((receipt) => receipt.pass) },
    };
  });
  const count = (disposition: RcCliDisposition) => cases.filter((entry) => entry.disposition === disposition).length;
  return {
    schema: "tsc-compa-official-cli-rc-dispositions",
    version: 1,
    release: "rc",
    runnerCommit: inventory.runnerCommit,
    inventorySha256,
    summary: {
      records: cases.length,
      restored: cases.filter((entry) => entry.restored).length,
      executed: cases.filter((entry) => entry.executed).length,
      diagnosticCompared: cases.filter((entry) => entry.comparison !== "not-compared").length,
      diagnosticPass: cases.filter((entry) => entry.comparison === "pass").length,
      diagnosticFail: cases.filter((entry) => entry.comparison === "fail").length,
      typecheckCompared: count("typecheck-compared"),
      typecheckPass: cases.filter((entry) => entry.disposition === "typecheck-compared" && entry.comparison === "pass").length,
      typecheckFail: cases.filter((entry) => entry.disposition === "typecheck-compared" && entry.comparison === "fail").length,
      commandOnly: count("command-only"),
      commandDiagnosticCompared: cases.filter((entry) => entry.disposition === "command-only" && entry.comparison !== "not-compared").length,
      runnerOnly: count("runner-only"),
      publicInterfaceGap: count("public-interface-gap"),
    },
    cases,
  };
}

export interface OfficialCliPlanOptions {
  /** Verified synthetic-lib delivery; enables comparison against the pinned runner environment. */
  fixture?: FixtureLibDelivery;
  /** Pinned corpus with official initial input baselines for omitted symlinks. */
  checkout?: string;
  /** Only a runner that verifies a newly written build-info file may enable this. */
  coldIncremental?: Map<string, string>;
  explainFiles?: Map<string, ExplainFilesEvidence>;
  colorCases?: Map<string, CliColorEvidence>;
}

export function plannedOfficialCliCases(inventory: CliInventoryEvidence, options: OfficialCliPlanOptions = {}): PlannedProjectCase[] {
  const release = officialCliReleaseForCommit(inventory.runnerCommit);
  const captures = new Map(inventory.captured.map((capture) => [capture.id, capture]));
  const programs = new Map<string, CliProgramReceipt[]>();
  for (const receipt of inventory.programs ?? []) programs.set(receipt.id, [...(programs.get(receipt.id) ?? []), receipt]);
  return inventory.records.map((record) => {
    const recorded = captures.get(record.id);
    const recovered = release === "beta" && recorded === undefined && options.fixture && options.checkout && options.colorCases
      ? recoverPipedColorCase(record, options.checkout) : undefined;
    if (recovered?.status === "uncovered") return { id: record.id, restore: () => recovered, reference: () => recovered };
    const color = recovered?.evidence;
    const capture = recorded ?? color?.capture;
    if (capture === undefined) {
      const gap = failure(record.reason ?? "官方运行器未记录可核实的调用前文件树和结果");
      return { id: record.id, restore: () => gap, reference: () => gap };
    }
    const restoration = restoreCapture(color === undefined ? record : { ...record, restoration: "one-shot-check-candidate" }, capture, options.checkout, release);
    if (restoration.status !== "ok") {
      return { id: record.id, restore: () => restoration, reference: () => restoration };
    }
    const { input, root } = restoration;
    const receipts = programs.get(record.id) ?? [];
    if (color !== undefined) {
      const [receipt] = receipts;
      const [library] = receipt?.defaultLibs ?? [];
      if (receipts.length !== 1 || receipt?.pass !== "non-incremental" || receipt.sourceFileCount !== 2 || receipt.testLibs.length !== 0 ||
          receipt.defaultLibs.length !== 1 || !library || library.path !== color.library.path || library.sha256 !== color.library.sha256 ||
          library.bytes !== color.library.bytes || comparabilityGap(receipts, options.fixture) !== undefined) {
        const gap = failure("official CLI pipe/color: Program receipt does not match the fixed library bytes");
        return { id: record.id, restore: () => gap, reference: () => gap };
      }
      options.colorCases!.set(record.id, color);
    }
    const incremental = receipts.length === 1 && receipts[0]?.pass === "incremental";
    const cold = incremental && options.coldIncremental !== undefined
      ? coldIncrementalBuildInfo(record, capture, restoration.files, root, options.checkout, release) : undefined;
    const fileListOnly = capture.args?.some((arg, index, args) => arg.toLowerCase() === `${FILE_LIST_ONLY}=true` ||
      (arg.toLowerCase() === FILE_LIST_ONLY && !["false", "null"].includes(args[index + 1]?.toLowerCase() ?? ""))) === true;
    const gap = fileListOnly ? "--listFilesOnly emits a file list; the harness cannot yet independently verify that list and the diagnostics"
      : cold && "reason" in cold ? cold.reason : comparabilityGap(receipts, options.fixture, cold !== undefined);
    if (gap === undefined && cold && "path" in cold) options.coldIncremental!.set(record.id, cold.path);
    const explains = options.explainFiles !== undefined && capture.args?.some((arg) => arg.toLowerCase() === "--explainfiles") === true;
    const official = gap === undefined && explains ? separateExplainFiles(capture.output, {
      cwd: capture.cwd, root, files: input.files.filter((file) => file.kind !== "symlink").map(({ path }) => path),
      libraryDirectory: "/home/src/tslibs/TS/Lib", libraries: receipts[0]?.defaultLibs.map(({ path }) => posix.basename(path)) ?? [],
    }) : undefined;
    const officialEvidence: FileExplanationEvidence | undefined = official?.status === "ok" ? { files: official.evidence.files } : undefined;
    return {
      id: record.id,
      restore: () => ({ status: "ok", input }),
      reference: () => {
        if (gap !== undefined) return failure(gap);
        if (official?.status === "uncovered") return failure(official.reason);
        const reference = referenceFor(capture, root, official?.evidence);
        if (official?.status === "ok" && reference.status === "ok") {
          options.explainFiles!.set(record.id, official.evidence);
          return { status: "ok", outcome: { ...reference.outcome, fileExplanation: officialEvidence } };
        }
        return reference;
      },
    };
  });
}

function normalizeChain(chain: NonNullable<Diagnostic["messageChain"]>, normalize: (text: string) => string): NonNullable<Diagnostic["messageChain"]> {
  return { ...chain, text: normalize(chain.text), ...(chain.children === undefined ? {} : { children: chain.children.map((child) => normalizeChain(child, normalize)) }) };
}

function normalizeDiagnostic(diagnostic: Diagnostic, normalize: (text: string) => string):
  { status: "ok"; diagnostic: Diagnostic } | { status: "unsupported"; reason: string } {
  let unsafe: string | undefined;
  const strict = (text: string): string => {
    const result = normalizeCandidateAbsolutePaths(text);
    if (result.status !== "ok") { unsafe ??= result.reason; return text; }
    return result.text;
  };
  const soft = (text: string): string | undefined => {
    const result = normalizeCandidateAbsolutePaths(text);
    return result.status === "ok" ? result.text : undefined;
  };
  const file = diagnostic.file === undefined ? undefined
    : isAbsolutePath(diagnostic.file) ? strict(diagnostic.file) : diagnostic.file;
  const message = diagnostic.message === undefined ? undefined : strict(diagnostic.message);
  const messageChain = diagnostic.messageChain === undefined || diagnostic.messageChain === null ? undefined
    : { ...diagnostic.messageChain, text: strict(diagnostic.messageChain.text),
        ...(diagnostic.messageChain.children === undefined ? {} : { children: diagnostic.messageChain.children.flatMap((child) => {
          const text = strict(child.text);
          return unsafe === undefined ? [{ ...child, text }] : [];
        }) }) };
  const related = diagnostic.related?.map((entry) => {
    const relatedFile = entry.file === undefined ? undefined
      : isAbsolutePath(entry.file) ? strict(entry.file) : entry.file;
    return { ...entry, ...(relatedFile === undefined ? {} : { file: relatedFile }), message: strict(entry.message) };
  });
  if (unsafe !== undefined) return { status: "unsupported", reason: unsafe };
  const fullText = diagnostic.fullText === undefined ? undefined : soft(diagnostic.fullText);
  return { status: "ok", diagnostic: {
    ...diagnostic,
    ...(file === undefined ? {} : { file }),
    ...(message === undefined ? {} : { message }),
    ...(messageChain === undefined ? {} : { messageChain }),
    ...(related === undefined ? {} : { related }),
    ...(fullText === undefined ? { fullText: undefined } : { fullText }),
  } };
}

/** Rebase candidate output against the same case paths used by the reference. */
export function normalizeCandidateOutcome(outcome: CaseOutcome, input: ProjectInput, sharedPrettyParser = false): CaseOutcome {
  // The TSC adapter's pretty parser already applies the project's actual root.
  // Don't guess another root from the normalized output or discard its prose.
  if (sharedPrettyParser && outcome.rawOutput !== undefined &&
      looksLikePrettyDiagnostics(`${outcome.rawOutput.stdout}${outcome.rawOutput.stderr}`)) return outcome;
  if (outcome.diagnostics.length === 0 && outcome.fullText === undefined) return outcome;
  let unsafe: string | undefined;
  const normalize = (text: string): string => {
    const result = normalizeCandidateAbsolutePaths(text);
    if (result.status !== "ok") {
      unsafe ??= result.reason;
      return text;
    }
    return result.text;
  };
  const diagnostics: Diagnostic[] = [];
  for (const diagnostic of outcome.diagnostics) {
    const normalized = normalizeDiagnostic(diagnostic, normalize);
    if (normalized.status !== "ok") {
      return { ...outcome, status: "skip", executed: true, diagnostics: [], skipReason: `候选诊断含不能追溯到用例输入的绝对路径：${normalized.reason}` };
    }
    diagnostics.push(normalized.diagnostic);
  }
  // Continuation text can contain absolute SDK/output paths that are not part
  // of the case. Diagnostics remain comparable; only the strict text verdict
  // has to stay unavailable.
  unsafe = undefined;
  const fullText = outcome.fullText === undefined ? undefined : normalize(outcome.fullText);
  if (unsafe !== undefined) {
    const { fullText: _fullText, ...rest } = outcome;
    return { ...rest, diagnostics };
  }
  return { ...outcome, diagnostics, ...(fullText === undefined ? {} : { fullText }) };
}

/** The selected assertion is valid only if the exact prepared argv carries it. */
export function preparedHasExplainFiles(prepared: { args: readonly string[] } | undefined): boolean {
  return prepared !== undefined && prepared.args.some((arg) => arg.toLowerCase() === "--explainfiles");
}

/** Per-case assertion ledger for --explainFiles; diagnostics remain in details.json. */
export function explainFilesReport(details: readonly Record<string, unknown>[]) {
  return {
    schema: "tsc-compa-official-cli-explain-files",
    version: 1,
    count: details.filter((detail) => detail.fileExplanation !== undefined).length,
    cases: details.flatMap((detail) => {
      const value = detail.fileExplanation;
      if (typeof value !== "object" || value === null || Array.isArray(value)) return [];
      const evidence = value as Record<string, unknown>;
      const official = evidence.official ?? null, candidate = evidence.candidate ?? null;
      return [{
        id: String(detail.id),
        status: evidence.status,
        ...(typeof evidence.reason === "string" ? { reason: evidence.reason } : {}),
        official,
        candidate,
        officialSha256: official === null ? null : sha256(JSON.stringify(official)),
        candidateSha256: candidate === null ? null : sha256(JSON.stringify(candidate)),
      }];
    }),
  };
}

const traceIdentity = (entries: ExplainFilesEvidence["traces"]) => entries.map(({ lines: _lines, ...entry }) => entry);

export function resolutionVerdict(official: ExplainFilesEvidence["traces"], candidate?: ExplainFilesEvidence["traces"]): FileExplanationStatus {
  if (!candidate?.length) return "uncovered";
  return JSON.stringify(traceIdentity(official)) === JSON.stringify(traceIdentity(candidate)) ? "equal" : "different";
}

export function pipeColorVerdict(record: Pick<ProjectCaseRecord, "actualRawOutput" | "coverage" | "actualExitCode">,
  color: Pick<CliColorEvidence, "capture">): FileExplanationStatus {
  const raw = record.actualRawOutput;
  if (!record.coverage.executed || !raw || record.actualExitCode == null) return "uncovered";
  return raw.stdout === color.capture.output && raw.stderr === "" && record.actualExitCode === color.capture.status ? "equal" : "different";
}

export function assessCliAssertions(record: ProjectCaseRecord, extra: { pipeColor?: FileExplanationStatus; moduleResolution?: FileExplanationStatus }): ProjectCaseRecord {
  if (record.coverage.result !== "compared" && record.coverage.result !== "uncovered") return record;
  const selected = Object.entries(extra).filter(([, status]) => status !== undefined);
  if (!selected.length) return record;
  const diagnostics = record.assertions?.diagnostics ?? record.comparison?.compatibility ?? "not-compared";
  const missing = selected.some(([, status]) => status === "uncovered");
  const different = selected.some(([, status]) => status === "different");
  const complete = record.coverage.result === "compared" && !missing;
  const verdict = different || record.assertions?.verdict === "fail" || diagnostics === "fail" ? "fail" : complete ? "pass" : "unknown";
  const assertions = { diagnostics, fileExplanation: record.assertions?.fileExplanation ?? "not-requested" as const, verdict, complete, ...extra } as const;
  if (record.coverage.result === "uncovered") return { ...record, assertions };
  if (missing) {
    const labels = selected.filter(([, status]) => status === "uncovered").map(([name]) => name === "pipeColor" ? "管道颜色" : "模块解析");
    const reason = `无法核实官方断言：${labels.join("、")}`;
    return { ...record, assertions, status: "skip", skipReason: reason,
      coverage: { result: "uncovered", stage: "diagnostics", reason, restored: true, executed: true } };
  }
  return { ...record, assertions, ...(different && record.comparison !== null ?
    { comparison: { ...record.comparison, compatibility: "fail", strict: "fail" } } : {}) };
}

async function main(args: string[]): Promise<void> {
  const positional = args.slice(0, 3);
  if (positional.length !== 3) {
    throw new Error("用法：bun scripts/official-cli-suite.ts <inventory.json> <adapter> <out> [--fixture-libs <manifest.json>] [--release beta|rc]");
  }
  const [path, adapterName, out] = positional as [string, string, string];
  let fixturePath: string | undefined;
  let release: OfficialCliRelease = "beta";
  for (let index = 3; index < args.length; index++) {
    const arg = args[index]!;
    if (arg === "--fixture-libs" && fixturePath === undefined) fixturePath = args[++index];
    else if (arg === "--release") release = officialCliRelease(args[++index] ?? "");
    else throw new Error(`unknown or duplicate option: ${arg}`);
  }
  if (args.includes("--fixture-libs") && fixturePath === undefined) throw new Error("--fixture-libs requires a manifest");
  const raw = readFileSync(path, "utf8");
  const inventory = verifyCliInventory(JSON.parse(raw), release);
  if (inventory.records.length === 0) throw new Error("官方 CLI 清单为空");
  const pinned = OFFICIAL_CLI_RELEASES[release];
  const fixture = fixturePath === undefined ? undefined : loadFixtureLibDelivery(fixturePath, process.env.TSC_PINNED_CORPUS);
  const baselineCount = new Set(inventory.records.map((record) => record.baselineId)).size;
  // With a verified delivery, the adapter must execute the delivery's own copy
  // of the pinned npm native binary — not the wrapper path the user typed.
  const adapter = await createAdapter(adapterName, fixture === undefined ? {} : {
    tscCliFixture: {
      bin: fixture.bin, copiedSha256: fixture.manifest.native.copiedSha256,
      manifestSha256: fixture.manifest.manifestSha256, syntheticLibSha256: fixture.syntheticLibSha256,
      delivered: fixture.manifest.delivered.length, sourceNativeSha256: fixture.manifest.native.sourceSha256,
      wrapperPath: fixture.wrapper.path, wrapperSha256: fixture.wrapper.sha256, wrapperVersion: fixture.wrapper.version,
    },
  });
  const coldIncremental = fixture !== undefined && adapter instanceof TscCliAdapter ? new Map<string, string>() : undefined;
  const explainFiles = coldIncremental === undefined ? undefined : new Map<string, ExplainFilesEvidence>();
  const colorCases = coldIncremental === undefined ? undefined : new Map<string, CliColorEvidence>();
  const reference = { path: `official-tsctests:${inventory.runnerCommit}`, version: pinned.npmVersion, sha256: sha256(raw) };
  try {
    const cases = plannedOfficialCliCases(inventory, { fixture, checkout: process.env.TSC_PINNED_CORPUS, coldIncremental, explainFiles, colorCases });
    const candidate = identifyProjectAdapter(adapterName, adapter.toolIdentity);
    if (fixture !== undefined) {
      // The provenance must describe what actually ran, not what was requested.
      const executed = (adapter as TscCliAdapter).executedBin;
      if (executed !== fixture.bin) throw new Error(`适配器未执行 fixture 二进制：${executed}`);
      // The wrapper hash identifies the npm launcher; the native hash identifies
      // the binary actually executed. Both must be the pinned ones.
      if (candidate?.sha256 !== fixture.wrapper.sha256) throw new Error("候选 provenance 的 wrapper 不是固定 npm tsc CLI");
      if (candidate?.native?.sha256 !== fixture.manifest.native.copiedSha256) {
        throw new Error("候选 provenance 的原生二进制不是 fixture 交付副本");
      }
      if (candidate?.fixtureLibs?.wrapperSha256 !== fixture.wrapper.sha256) throw new Error("候选 provenance 缺少 fixture wrapper 身份");
    }
    const fixtureEvidence = fixture === undefined ? "" : ` · fixture-libs ${fixture.manifest.manifestSha256.slice(0, 12)}`;
    const meta: RunMeta = { suite: `官方 TS7 真实 CLI（${cases.length} 次独立调用，${baselineCount} 个结果文件 ID${fixtureEvidence}）`,
      corpus: `microsoft/TypeScript@${inventory.runnerCommit}`,
      adapter: adapter.name, mode: "official", verdictEligible: adapter.checkProject !== undefined,
      tscVersion: pinned.npmVersion, tscBin: reference.path, generatedAt: new Date().toISOString(), selectedCases: cases.length,
      manifest: { path: resolve(path), sha256: sha256(raw), selectedIdsSha256: sha256(JSON.stringify(cases.map(({ id }) => id))), parsedInputsSha256: sha256(raw) },
      tools: { runner: `Bun ${Bun.version} (${Bun.revision})`, platform: `${process.platform}/${process.arch}`, reference, candidate },
    };
    const categories = (["check", "build", "watch"] as const).map((kind) => ({ name: `tsctests/${kind}`,
      instances: inventory.records.filter((record) => record.kind === kind).length }));
    const check = adapter.checkProject?.bind(adapter);
    const candidateExplain = new Map<string, ExplainFilesEvidence>();
    const observedBuildInfo = new Map<string, { path: string; sha256: string; version: string }>();
    async function checkCase(id: string, input: ProjectInput) {
      const path = coldIncremental?.get(id);
      const explain = explainFiles?.get(id);
      const color = colorCases?.get(id);
      if (!(adapter instanceof TscCliAdapter) || (!path && !explain && !color)) return check!(id, input);
      return adapter.checkProject(id, input, {
        env: color?.env,
        prepare: path === undefined ? undefined : ({ root }) => {
          // Enforce the expected initially-absent path through the same
          // resolved path rules used after execution (no symlink parents).
          verifyColdIncrementalInitiallyAbsent(root, path);
        },
        verifyCompletion: path === undefined ? undefined : ({ root }) => {
          observedBuildInfo.set(id, verifyColdIncrementalReceipt(root, path, pinned.npmVersion));
        },
        parse: explain === undefined ? undefined : (root, cwd, stdout, stderr, exitCode, prepared) => {
          const gap = (reason: string, invocationIssue?: string): ReturnType<typeof tscProjectParse> => {
            const fallback = tscProjectParse(root, cwd, stdout, stderr, exitCode);
            return { status: "skip", reason, diagnostics: fallback.diagnostics,
              ...(invocationIssue === undefined ? {} : { invocationIssue }) };
          };
          // The selected flag must survive adapter preparation into the exact
          // argv handed to the child. Do not accept an explanation from a call
          // that dropped or rewrote --explainFiles.
          if (!preparedHasExplainFiles(prepared)) {
            return gap("prepared candidate argv does not contain --explainFiles",
              "实际执行的 argv 未保留官方 --explainFiles，不能核对文件解释");
          }
          if (stderr.trim() !== "") return gap("explainFiles requires an independently classifiable stdout and no stderr");
          const observed = separateExplainFiles(stdout, {
            root, cwd, files: input.files.filter((file) => file.kind !== "symlink").map(({ path }) => path),
            libraryDirectory: dirname(fixture!.bin), libraries: [...fixture!.libHashes.keys()],
          });
          if (observed.status !== "ok") return gap(observed.reason);
          candidateExplain.set(id, observed.evidence);
          return { ...tscProjectParse(root, cwd, observed.evidence.diagnosticText, stderr, exitCode),
            fileExplanation: { files: observed.evidence.files } };
        },
      });
    }
    const result = await runProjectSuite({ cases, enumeratedCategories: categories },
      check === undefined ? undefined : async (id, input) => normalizeCandidateOutcome(await checkCase(id, input), input, adapter instanceof TscCliAdapter),
      meta, { dir: out, report: true }, undefined, { assess: (record) => {
        const color = colorCases?.get(record.id);
        const traces = explainFiles?.get(record.id)?.traces;
        return assessCliAssertions(record, { pipeColor: color ? pipeColorVerdict(record, color) : undefined,
          moduleResolution: traces?.length ? resolutionVerdict(traces, candidateExplain.get(record.id)?.traces) : undefined });
      } });
    // Record only what the two runs actually emitted. ANSI presence is a byte
    // observation, not proof that either side had a TTY; no TTY is claimed here
    // and the captured `outputIsTTY` metadata is not consulted.
    const capturesById = new Map(inventory.captured.map((entry) => [entry.id, entry]));
    const environment = result.details.flatMap((detail) => {
      if (detail.coverage?.result !== "compared") return [];
      const capture = capturesById.get(detail.id) ?? colorCases?.get(detail.id)?.capture;
      if (capture === undefined) return [];
      const officialAnsi = capture.output.includes("\x1b[");
      const candidateStdout = detail.actualRawOutput?.stdout ?? "";
      const candidateStderr = detail.actualRawOutput?.stderr ?? "";
      const candidateAnsi = `${candidateStdout}${candidateStderr}`.includes("\x1b[");
      if (officialAnsi === candidateAnsi) return [];
      return [{ id: detail.id,
        official: { ansiObserved: officialAnsi, stdoutBytes: Buffer.byteLength(capture.output), stdoutSha256: sha256(capture.output) },
        candidate: { ansiObserved: candidateAnsi, stdoutBytes: Buffer.byteLength(candidateStdout), stdoutSha256: sha256(candidateStdout),
          stderrBytes: Buffer.byteLength(candidateStderr) },
        detail: "两次运行实际输出的 ANSI 字节存在差异（observed，不推断 TTY）。argv 未改动；诊断语义仍按兼容档比较，严格档 output 文本字段仍如实显示。",
        compatibility: detail.comparison?.compatibility ?? null, strict: detail.comparison?.strict ?? null }];
    });
    const colors = result.details.flatMap((detail) => {
      const color = colorCases?.get(detail.id);
      if (!color) return [];
      const raw = detail.actualRawOutput;
      const status = pipeColorVerdict(detail, color);
      const received = status !== "uncovered";
      return [{ id: detail.id, env: color.env, outputIsTTY: false, baselineSha256: color.baselineSha256, sourceSha256: color.sourceSha256,
        official: { stdout: color.capture.output, stderr: "", exitCode: color.capture.status },
        candidate: received ? { ...raw, exitCode: detail.actualExitCode } : null,
        // Pipe/color output is a separate official assertion: a mismatch must
        // remain visible even when the type diagnostic compares successfully.
        outputMatches: received ? status === "equal" : null }];
    });
    writeFileSync(resolve(out, "pipe-color.json"), `${JSON.stringify(colors, null, 2)}\n`);
    writeFileSync(resolve(out, "observed-output.json"), `${JSON.stringify({ schema: "tsc-compa-official-cli-observed-output",
      version: 1, runnerCommit: inventory.runnerCommit, count: environment.length, cases: environment }, null, 2)}\n`);
    writeFileSync(resolve(out, "cold-incremental.json"), `${JSON.stringify([...observedBuildInfo].map(([id, receipt]) => ({ id, ...receipt })), null, 2)}\n`);
    writeFileSync(resolve(out, "explain-files.json"), `${JSON.stringify(explainFilesReport(result.details as readonly Record<string, unknown>[]), null, 2)}\n`);
    const traces = [...(explainFiles ?? [])].flatMap(([id, official]) => {
      const actual = candidateExplain.get(id);
      if (!official.traces.length && !actual?.traces.length) return [];
      const status = resolutionVerdict(official.traces, actual?.traces);
      return [{ id, official: official.traces, candidate: actual?.traces ?? null,
        sameResolutions: status === "uncovered" ? null : status === "equal" }];
    });
    writeFileSync(resolve(out, "resolution-trace.json"), `${JSON.stringify(traces, null, 2)}\n`);
    const notComparable = notComparableEvidence(inventory, result.details as readonly Record<string, unknown>[], inventory.programs ?? []);
    writeFileSync(resolve(out, "not-comparable.json"), `${JSON.stringify({ schema: "tsc-compa-official-cli-not-comparable", version: 1,
      runnerCommit: inventory.runnerCommit, count: notComparable.length, cases: notComparable }, null, 2)}\n`);
    if (release === "rc") {
      const dispositions = officialCliDispositionReport(inventory, result.details, sha256(raw));
      writeFileSync(resolve(out, "dispositions.json"), `${JSON.stringify(dispositions, null, 2)}\n`);
    }
  } finally {
    await adapter.close?.();
  }
}

if (import.meta.main) await main(process.argv.slice(2));
