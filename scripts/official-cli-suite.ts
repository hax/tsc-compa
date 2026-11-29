// Execute the exact one-shot calls we can restore from the fixed CLI runner's
// pre-execution VFS. Every enumerated ID gets one result, including build,
// watch, and inputs whose original invocation cannot yet be reproduced.
//
// Input restoration and reference evidence are independent:
// - an invocation is executable when its complete VFS is rooted at the captured
//   cwd, its argv is preserved exactly, and every explicit file argument is
//   present in that VFS;
// - a reference is comparable only when the captured output is strict plaintext
//   whose diagnostic paths can be rebased to the case tree without guessing an
//   external path.
//
// Relative `--project`/`-p`/`--p` values and the default argv are supported.
// Absolute project paths, help/build/watch, content-mapper hosts, and missing
// explicit file arguments are recorded as uncovered instead of being rewritten
// into a different call.
import { readFileSync } from "node:fs";
import { posix, resolve } from "node:path";
import { createAdapter } from "../src/adapters/index.ts";
import { parsePlainDiagnostics } from "../src/adapters/plain-diagnostics.ts";
import { parsePrettyDiagnostics } from "../src/adapters/pretty-diagnostics.ts";
import type { RunMeta } from "../src/compare.ts";
import { OFFICIAL_TS_VERSION } from "../src/official-inventory.ts";
import { validateProjectInput, type ProjectFile, type ProjectInput } from "../src/project-input.ts";
import type { ReferenceEvidence } from "../src/project-runner.ts";
import { identifyProjectAdapter, sha256 } from "../src/provenance.ts";
import { runProjectSuite, type PlannedProjectCase } from "../src/run-projects.ts";
import type { CaseOutcome, Diagnostic, RelatedDiagnostic } from "../src/types.ts";
import { verifyCliInventory, type CliCaptureCase, type CliInventoryEvidence, type CliInventoryRecord } from "./official-cli-inventory.ts";

const HELP_OR_NON_CHECK = new Set([
  "--help", "-h", "--all", "--version", "-v", "--init", "--showconfig",
  "--build", "-b", "--watch", "-w",
]);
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

function captureCwd(capture: CliCaptureCase): { cwd: string; prefix: string } {
  const cwd = capture.cwd.replace(/\/+$/, "");
  return { cwd, prefix: cwd === "" ? "" : `${cwd}/` };
}

function filesForCapture(capture: CliCaptureCase): { status: "ok"; files: ProjectFile[]; paths: Set<string> } | { status: "uncovered"; reason: string } {
  if (capture.files.length === 0) return { status: "ok", files: [], paths: new Set() };
  if (!capture.cwd.startsWith("/") || capture.cwd.includes("\\")) {
    return failure("captured cwd is not an absolute POSIX directory");
  }
  const { cwd, prefix } = captureCwd(capture);
  if (cwd === "") return failure("captured cwd is the filesystem root; project-root rebasing is not supported");
  const files: ProjectFile[] = [];
  const paths = new Set<string>();
  for (const file of capture.files) {
    if (!file.path.startsWith(prefix) || posix.normalize(file.path) !== file.path) {
      return failure("pre-execution VFS contains a file outside the captured cwd");
    }
    const path = file.path.slice(prefix.length);
    if (path.length === 0 || paths.has(path)) return failure(`captured VFS has an invalid or duplicate path: ${file.path}`);
    paths.add(path);
    if (file.symlink === undefined) {
      files.push({ path, text: file.content! });
      continue;
    }
    if (file.symlink.startsWith("/")) {
      if (!file.symlink.startsWith(prefix) || posix.normalize(file.symlink) !== file.symlink) {
        return failure(`captured symlink target is outside the captured cwd: ${file.path}`);
      }
      files.push({ kind: "symlink", path, target: posix.relative(posix.dirname(file.path), file.symlink) });
    } else {
      if (file.symlink.startsWith("..")) return failure(`captured symlink target is outside the captured cwd: ${file.path}`);
      files.push({ kind: "symlink", path, target: file.symlink });
    }
  }
  return { status: "ok", files, paths };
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
    if (!paths.has(normalized)) return failure(`explicit file argument is absent from the captured VFS: ${file}`);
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

function restoreCapture(record: CliInventoryRecord, capture: CliCaptureCase): { status: "ok"; input: ProjectInput } | { status: "uncovered"; reason: string } {
  const files = filesForCapture(capture);
  if (files.status !== "ok") return files;
  const args = faithfulArgs(record, capture, files.paths);
  if (args.status !== "ok") return args;
  const input: ProjectInput = {
    cwd: ".",
    invocation: { kind: "cli", args: capture.args === null ? [] : [...capture.args] },
    files: files.files,
  };
  const validation = validateProjectInput(input);
  return validation.ok ? { status: "ok", input } : failure(validation.issues.map(({ message }) => message).join("；"));
}

// Match an absolute POSIX token only at a real path boundary: the slash in a
// relative token such as `packages/main/src/index.ts` must never be rebased.
const ABSOLUTE_TOKEN = /(?<![\w.@+~\-/\\:])\/(?:[A-Za-z0-9._@+~-]+\/)*[A-Za-z0-9._@+~-]+/g;
const TRAILING_PUNCTUATION = /^(.*?)([.,;:]+)$/;

function replaceAbsoluteTokens(
  text: string,
  resolveToken: (candidate: string) => string | undefined,
): { status: "ok"; text: string } | { status: "unsupported"; reason: string } {
  let unsafe: string | undefined;
  const normalized = text.replace(ABSOLUTE_TOKEN, (token) => {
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

/** Rebase the official output against the captured cwd, which is authoritative for every case path. */
export function normalizeCapturedReferencePaths(text: string, cwd: string): { status: "ok"; text: string } | { status: "unsupported"; reason: string } {
  const root = cwd.replace(/\/+$/, "");
  const prefix = root === "" ? "" : `${root}/`;
  return replaceAbsoluteTokens(text, (token) => {
    if (root === "" || token === root) return ".";
    if (token.startsWith(prefix)) return token.slice(prefix.length);
    return undefined;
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

function prettyReferenceFor(capture: CliCaptureCase): ReferenceEvidence {
  // Parse first: absolute paths inside diagnostic messages are preserved
  // verbatim unless they are actual case-owned locations. Only then rebase
  // the parsed values against the captured cwd, so a message literal such as
  // `/div` or an SDK path is not mistaken for a file location.
  const parsed = parsePrettyDiagnostics(capture.output);
  if (parsed.status !== "ok") return { status: "uncovered", reason: `captured pretty output is not faithfully parseable: ${parsed.reason}` };
  const rebaseOwned = (path: string): string | { external: string } => {
    const token = path.startsWith("/") ? path : undefined;
    if (token === undefined) return path;
    const normalized = normalizeCapturedReferencePaths(token, capture.cwd);
    return normalized.status === "ok" ? normalized.text : { external: path };
  };
  const diagnostics: Diagnostic[] = [];
  for (const diagnostic of parsed.diagnostics) {
    let file = diagnostic.file;
    if (file !== undefined && isAbsolutePath(file)) {
      const rebased = rebaseOwned(file);
      if (typeof rebased === "string") file = rebased;
      else return { status: "uncovered", reason: `captured pretty diagnostic header is outside the case tree: ${rebased.external}` };
    }
    const related: RelatedDiagnostic[] = [];
    for (const entry of diagnostic.related ?? []) {
      let relatedFile = entry.file;
      if (relatedFile !== undefined && isAbsolutePath(relatedFile)) {
        const rebased = rebaseOwned(relatedFile);
        // Related text may name an SDK or external path; retain it verbatim.
        if (typeof rebased === "string") relatedFile = rebased;
      }
      related.push({ ...entry, ...(relatedFile === undefined ? {} : { file: relatedFile }) });
    }
    diagnostics.push({ ...diagnostic, ...(file === undefined ? {} : { file }), ...(diagnostic.related === undefined ? {} : { related }) });
  }
  return {
    status: "ok",
    outcome: {
      diagnostics: diagnostics.map(withoutRaw),
      fullText: parsed.rendered.replaceAll(capture.cwd.replace(/\/+$/, ""), "."),
      exitCode: capture.status,
      rawOutput: { stdout: capture.output, stderr: "" },
    },
  };
}

function referenceFor(capture: CliCaptureCase): ReferenceEvidence {
  if (capture.output.length === 0) {
    return capture.status === 0 && capture.diagnostics === 0
      ? { status: "ok", outcome: { diagnostics: [], fullText: "", exitCode: 0, rawOutput: { stdout: "", stderr: "" } } }
      : { status: "uncovered", reason: "official runner did not supply direct zero-diagnostic evidence for this invocation" };
  }
  if (capture.output.includes("\x1b[")) return prettyReferenceFor(capture);
  if (capture.output.includes("\r")) return { status: "uncovered", reason: "captured output contains carriage returns; exact line semantics are not established" };
  // Rebase only paths anchored in the captured cwd. A token that merely shares
  // a common suffix (for example `/index.ts`) is not evidence of the same file.
  const normalized = normalizeCapturedReferencePaths(capture.output, capture.cwd);
  if (normalized.status !== "ok") return { status: "uncovered", reason: normalized.reason };
  const parsed = parsePlainDiagnostics(".", ".", normalized.text, { preserveProject: true });
  if (parsed.outsideHeaders > 0) return { status: "uncovered", reason: "diagnostic header is outside the captured cwd" };
  if (parsed.unknownLines.length > 0) return { status: "uncovered", reason: "captured output contains lines that are not diagnostics or known summaries" };
  if (parsed.headerLines + parsed.unpositioned.length === 0) return { status: "uncovered", reason: "captured output has no positioned or unpositioned diagnostics" };
  const diagnostics = (parsed.projectDiagnostics ?? []).map(withoutRaw);
  if (diagnostics.length !== parsed.headerLines + parsed.unpositioned.length) {
    return { status: "uncovered", reason: "strict parser did not preserve every diagnostic" };
  }
  return {
    status: "ok",
    outcome: {
      diagnostics,
      fullText: parsed.rendered,
      exitCode: capture.status,
      rawOutput: { stdout: capture.output, stderr: "" },
    },
  };
}

function planCapture(record: CliInventoryRecord, capture: CliCaptureCase): { restore: ReturnType<PlannedProjectCase["restore"]>; reference: ReferenceEvidence } {
  const restoration = restoreCapture(record, capture);
  if (restoration.status !== "ok") return { restore: restoration, reference: { status: "uncovered", reason: restoration.reason } };
  return { restore: restoration, reference: referenceFor(capture) };
}

export function plannedOfficialCliCases(inventory: CliInventoryEvidence): PlannedProjectCase[] {
  const captures = new Map(inventory.captured.map((capture) => [capture.id, capture]));
  return inventory.records.map((record) => {
    const capture = captures.get(record.id);
    const plan = capture === undefined
      ? { restore: () => failure(record.reason ?? "官方运行器未记录可核实的调用前文件树和结果"),
          reference: () => ({ status: "uncovered" as const, reason: record.reason ?? "官方运行器未记录可核实的调用前文件树和结果" }) }
      : (() => {
          const value = planCapture(record, capture);
          return { restore: () => value.restore, reference: () => value.reference };
        })();
    return { id: record.id, restore: plan.restore, reference: plan.reference };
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
export function normalizeCandidateOutcome(outcome: CaseOutcome, input: ProjectInput): CaseOutcome {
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

async function main(args: string[]): Promise<void> {
  if (args.length !== 3) throw new Error("用法：bun scripts/official-cli-suite.ts <inventory.json> <adapter> <out>");
  const [path, adapterName, out] = args as [string, string, string];
  const raw = readFileSync(path, "utf8");
  const inventory = verifyCliInventory(JSON.parse(raw));
  if (inventory.records.length === 0) throw new Error("官方 CLI 清单为空");
  const cases = plannedOfficialCliCases(inventory);
  const baselineCount = new Set(inventory.records.map((record) => record.baselineId)).size;
  const adapter = await createAdapter(adapterName);
  const reference = { path: `official-tsctests:${inventory.runnerCommit}`, version: OFFICIAL_TS_VERSION, sha256: sha256(raw) };
  try {
    const candidate = identifyProjectAdapter(adapterName, adapter.toolIdentity);
    const meta: RunMeta = { suite: `官方 TS7 真实 CLI（${cases.length} 次独立调用，${baselineCount} 个结果文件 ID）`, corpus: `microsoft/TypeScript@${inventory.runnerCommit}`,
      adapter: adapter.name, mode: "official", verdictEligible: adapter.checkProject !== undefined,
      tscVersion: OFFICIAL_TS_VERSION, tscBin: reference.path, generatedAt: new Date().toISOString(), selectedCases: cases.length,
      manifest: { path: resolve(path), sha256: sha256(raw), selectedIdsSha256: sha256(JSON.stringify(cases.map(({ id }) => id))), parsedInputsSha256: sha256(raw) },
      tools: { runner: `Bun ${Bun.version} (${Bun.revision})`, platform: `${process.platform}/${process.arch}`, reference, candidate },
    };
    const categories = (["check", "build", "watch"] as const).map((kind) => ({ name: `tsctests/${kind}`,
      instances: inventory.records.filter((record) => record.kind === kind).length }));
    const check = adapter.checkProject?.bind(adapter);
    await runProjectSuite({ cases, enumeratedCategories: categories },
      check === undefined ? undefined : async (id, input) => normalizeCandidateOutcome(await check(id, input), input),
      meta, { dir: out, report: true });
  } finally {
    await adapter.close?.();
  }
}

if (import.meta.main) await main(process.argv.slice(2));
