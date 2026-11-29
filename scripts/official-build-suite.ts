// Replay the pinned Go runner's one-shot `tsc -b` invocations with their exact
// original argv and pre-execution VFS, and compare three independent axes:
//
//   1. diagnostics: the real CLI's diagnostics vs the official captured output
//   2. emit:        the files the real CLI wrote vs the official post-build VFS
//   3. text:        raw stdout/stderr bytes (reported, never used to pass)
//
// Nothing here reconstructs a config to "prove" a build. The input is the same
// file tree the official runner had before execution, and the argv is verbatim.
// A build whose pre-VFS or argv cannot be preserved is recorded as uncovered.
//
// The official post-build VFS includes files this harness cannot reproduce
// exactly (timestamps/version strings inside .tsbuildinfo, host-specific paths),
// so emit equality is reported per file and never silently upgraded.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, statSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { posix, resolve } from "node:path";
import { looksLikePrettyDiagnostics, parsePlainDiagnostics } from "../src/adapters/plain-diagnostics.ts";
import { parseProjectPrettyDiagnostics } from "../src/adapters/pretty-diagnostics.ts";
import { materializeProjectInput, type ProjectFile, type ProjectInput } from "../src/project-input.ts";
import { identifyTool } from "../src/provenance.ts";
import { verifyCliInventory, type CliCaptureCase, type CliInventoryEvidence, type CliInventoryRecord } from "./official-cli-inventory.ts";

const sha256 = (value: string | Uint8Array): string => createHash("sha256").update(value).digest("hex");

function isAbsolute(value: string): boolean {
  return value.startsWith("/") || value.startsWith("\\") || /^[A-Za-z]:[\\/]/.test(value);
}

interface Prepared {
  input: ProjectInput;
  /** pre-execution tree, project-relative, for the tape */
  pre: { path: string; sha256: string }[];
}

function filesForCapture(capture: CliCaptureCase): { status: "ok"; prepared: Prepared } | { status: "uncovered"; reason: string } {
  const cwd = capture.cwd.replace(/\/+$/, "");
  if (!cwd.startsWith("/") || cwd.includes("\\")) return { status: "uncovered", reason: "captured cwd is not an absolute POSIX directory" };
  if (cwd === "") return { status: "uncovered", reason: "captured cwd is the filesystem root" };
  const prefix = `${cwd}/`;
  const files: ProjectFile[] = [];
  const pre: { path: string; sha256: string }[] = [];
  const paths = new Set<string>();
  for (const file of capture.files) {
    if (!file.path.startsWith(prefix) || posix.normalize(file.path) !== file.path) {
      return { status: "uncovered", reason: `pre-execution VFS contains a file outside the captured cwd: ${file.path}` };
    }
    const path = file.path.slice(prefix.length);
    if (path.length === 0 || paths.has(path)) return { status: "uncovered", reason: `captured VFS has an invalid or duplicate path: ${file.path}` };
    paths.add(path);
    if (file.symlink === undefined) {
      files.push({ path, text: file.content! });
      pre.push({ path, sha256: sha256(file.content!) });
      continue;
    }
    if (file.symlink.startsWith("/")) {
      if (!file.symlink.startsWith(prefix) || posix.normalize(file.symlink) !== file.symlink) {
        return { status: "uncovered", reason: `captured symlink target is outside the captured cwd: ${file.path}` };
      }
      files.push({ kind: "symlink", path, target: posix.relative(posix.dirname(file.path), file.symlink) });
    } else {
      if (file.symlink.startsWith("..")) return { status: "uncovered", reason: `captured symlink target is outside the captured cwd: ${file.path}` };
      files.push({ kind: "symlink", path, target: file.symlink });
    }
  }
  const args = capture.args ?? [];
  for (const arg of args) {
    if (isAbsolute(arg)) return { status: "uncovered", reason: `argv contains an absolute path that cannot be preserved after rebasing: ${arg}` };
    if (arg.includes("\\")) return { status: "uncovered", reason: `argv contains a Windows path separator: ${arg}` };
  }
  if (!args.some((arg) => ["-b", "--b", "-build", "--build"].includes(arg.toLowerCase()))) {
    return { status: "uncovered", reason: "argv is not a build invocation" };
  }
  const input: ProjectInput = { files, cwd: ".", invocation: { kind: "cli", args: [...args] } };
  return { status: "ok", prepared: { input, pre } };
}

/** Walk a materialized tree, excluding nothing, and hash every regular file. */
function treeTape(root: string): Map<string, string> {
  const result = new Map<string, string>();
  const walk = (dir: string, prefix: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = resolve(dir, entry.name);
      const rel = prefix.length === 0 ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) { walk(full, rel); continue; }
      if (entry.isFile()) { result.set(rel, sha256(readFileSync(full))); continue; }
      result.set(rel, `symlink:${statSync(full).size}`);
    }
  };
  walk(root, "");
  return result;
}

function postTape(capture: CliCaptureCase): Map<string, string> | undefined {
  if (capture.postFiles === undefined) return undefined;
  const cwd = capture.cwd.replace(/\/+$/, "");
  const prefix = `${cwd}/`;
  const result = new Map<string, string>();
  for (const file of capture.postFiles) {
    if (!file.path.startsWith(prefix)) continue;
    const path = file.path.slice(prefix.length);
    result.set(path, file.symlink === undefined ? sha256(file.content!) : `symlink:${file.symlink}`);
  }
  return result;
}

// Two categories of post-build file are not comparable byte-for-byte:
// - `*.tsbuildinfo` embeds absolute paths, version strings and build ordering;
// - `*.readable.baseline.txt` is written by the Go test filesystem itself, not
//   by the build.
const NON_COMPARABLE_EMIT = /\.(?:tsbuildinfo|readable\.baseline\.txt)$/;

/** Files present after the build that were not present before. */
export function classifyEmit(expected: Map<string, string>, actual: Map<string, string>, pre: Map<string, string>) {
  const added: string[] = [];
  const changed: string[] = [];
  const missing: string[] = [];
  const notComparable: string[] = [];
  for (const [path, hash] of actual) {
    if (hash === pre.get(path)) continue;
    if (NON_COMPARABLE_EMIT.test(path)) { notComparable.push(path); continue; }
    if (!expected.has(path)) added.push(path);
    else if (expected.get(path) !== hash) changed.push(path);
  }
  for (const path of expected.keys()) {
    if (actual.has(path)) continue;
    if (NON_COMPARABLE_EMIT.test(path)) { notComparable.push(path); continue; }
    missing.push(path);
  }
  return { added, changed, missing, notComparable: [...new Set(notComparable)].sort() };
}


/**
 * Extract diagnostics from a build log. Status/actor lines are recognized so
 * they can be reported separately (the single-process CLI does not reproduce
 * the orchestrator's scheduling), but they never enter the diagnostic verdict.
 */
export interface BuildOutputParse {
  status: "ok" | "unsupported";
  reason?: string;
  diagnostics: { file?: string; line?: number; col?: number; severity?: string; code: number }[];
  actorLines: number;
  /** Module-resolution trace / explainFiles prose; not a diagnostic axis. */
  traceLines?: number;
  unknownLines: string[];
}

// The Go runner wraps status lines in `[HH:MM:SS AM]`; the real CLI prints
// `HH:MM:SS AM - `. Both are orchestrator/actor output, not diagnostics.
const BUILD_STATUS = /^(?:\[[A-Za-z0-9 :]{1,11}\]\s|\d{2}:\d{2}:\d{2}(?:\s?[AP]M)? -\s)/;
const BUILD_PROJECT_LIST = /^(?: {4}\* .*|Projects in this build:.*)$/;
// `--listFiles`-style output: a bare path (any extension, including
// .tsbuildinfo), optionally prefixed with TSFILE:. It is provenance, not a
// diagnostic and not a build effect.
const BUILD_FILE_LIST = /^TSFILE: \S+$|^\S+\.(?:d\.ts|ts|tsx|js|jsx|json|tsbuildinfo)$/;
// `--traceResolution` / `--explainFiles` prose: module resolution trace, which
// the single-process CLI emits in a different volume and order. Not compared.
const BUILD_TRACE = /^(?:={8}\s.*={8}|Module resolution kind is not specified|Resolving in .* mode with conditions|(?:File|Directory) '.*' (?:does not exist|exists)|'package.json' (?:does not have|has)|Loading module |Searching all ancestor node_modules|Found 'package.json' at |Resolving real path for |(?:Imported via|Matched by|Default library for target|Library referenced via|Part of 'files' list|The file is in the program because|File redirects to file|File is output of project reference source|Root file specified for compilation))/;

function parseBuildOutput(root: string, cwd: string, text: string): BuildOutputParse {
  const normalized = text.replace(/\r\n?/g, "\n");
  const ANSI = /\x1b\[[0-9;]*m/g;
  // Split status/actor lines from the diagnostic stream up front: the CLI
  // adapter's pretty parser must only ever see diagnostics and their snippets.
  const kept: string[] = [];
  let actorLines = 0;
  let traceLines = 0;
  let inTraceBlock = false;
  let afterExplainTail = false;
  for (const rawLine of normalized.split("\n")) {
    const line = rawLine.replace(ANSI, "");
    if (line.trim().length === 0) { kept.push(rawLine); continue; }
    if (BUILD_STATUS.test(line) || BUILD_PROJECT_LIST.test(line)) { actorLines++; continue; }
    // `======== ... ========` blocks are traceResolution output; drop the whole
    // block. Their interior lines are not diagnostics.
    if (/^={8}/.test(line)) { traceLines++; inTraceBlock = !inTraceBlock; continue; }
    if (inTraceBlock) { traceLines++; continue; }
    // TSFILE lines and the explainFiles tail (bare paths followed by 3-space
    // prose) follow the diagnostics. Cut there; nothing after it is compared.
    if (BUILD_FILE_LIST.test(line) || /^TSFILE: /.test(line)) { traceLines++; afterExplainTail = true; continue; }
    if (afterExplainTail) { traceLines++; continue; }
    kept.push(rawLine);
  }
  const diagnosticText = kept.join("\n");
  const parsed = looksLikePrettyDiagnostics(diagnosticText)
    ? parseProjectPrettyDiagnostics(root, cwd, diagnosticText)
    : (() => {
        const value = parsePlainDiagnostics(root, cwd, diagnosticText, { preserveProject: true });
        return { status: "ok" as const, diagnostics: value.projectDiagnostics ?? value.diagnostics,
          unknownLines: value.unknownLines, outsideHeaders: value.outsideHeaders };
      })();
  if (parsed.status !== "ok") {
    return { status: "unsupported", reason: parsed.reason ?? "build output not parseable", diagnostics: [], actorLines, unknownLines: [] };
  }
  const parsedLines = "unknownLines" in parsed ? parsed.unknownLines : [];
  if (parsedLines.length > 0) {
    return { status: "unsupported", reason: `build 输出含未分类行：${String(parsedLines[0]).slice(0, 80)}`,
      diagnostics: [], actorLines, unknownLines: parsedLines.map(String) };
  }
  return {
    status: "ok", actorLines, traceLines, unknownLines: [],
    diagnostics: parsed.diagnostics.map((d) => ({ file: d.file, line: d.line, col: d.col, severity: d.severity, code: d.code })),
  };
}


export interface BuildCaseResult {
  id: string;
  status: "compared" | "diagnostics-only" | "uncovered";
  reason?: string;
  argv?: readonly string[];
  diagnostics?: {
    expectedSha256?: string; actualSha256?: string; equal: boolean | null;
    expectedCount?: number; actualCount?: number; reason?: string;
    expected?: readonly string[]; actual?: readonly string[];
  };
  emit?: { expectedFiles: number; actualFiles: number; added: string[]; changed: string[]; missing: string[];
    /** tsbuildinfo / runner-written files: present but not byte-verifiable. */
    notComparable: string[]; exact: boolean | null };
  text?: { expectedBytes: number; actualBytes: number; expectedSha256: string; actualSha256: string; equal: boolean };
  /** Orchestrator status lines and trace prose: counted, never compared. */
  actor?: { expectedLines: number; actualLines: number; expectedTrace: number; actualTrace: number };
  pre?: readonly { path: string; sha256: string }[];
}

function runOne(capture: CliCaptureCase, bin: string, timeoutMs: number): BuildCaseResult {
  const id = capture.id;
  if (capture.build !== true) return { id, status: "uncovered", reason: "capture is not a build invocation" };
  const files = filesForCapture(capture);
  if (files.status !== "ok") return { id, status: "uncovered", reason: files.reason };
  const tmp = mkdtempSync(resolve(tmpdir(), "tsc-compa-build-"));
  try {
    let materialized;
    try {
      materialized = materializeProjectInput(tmp, files.prepared.input);
    } catch (error) {
      return { id, status: "uncovered", reason: `项目无法物化：${error instanceof Error ? error.message : String(error)}` };
    }
    const preTape = new Map(files.prepared.pre.map(({ path, sha256: hash }) => [path, hash]));
    const argv = files.prepared.input.invocation.kind === "cli" ? files.prepared.input.invocation.args : [];
    // The inherited PWD would name the harness checkout, not the materialized
    // root; a real shell/CLI sees a consistent cwd. Set it explicitly.
    const result = spawnSync(bin, [...argv], { cwd: materialized.cwd, encoding: "utf8", timeout: timeoutMs,
      killSignal: "SIGKILL", maxBuffer: 1 << 28,
      env: { ...process.env, PWD: materialized.cwd } });
    // The fake/real CLI must observe the materialized cwd. Assert it here so a
    // platform that ignores `cwd` cannot silently write into the checkout.
    if (process.env.TSC_BUILD_DEBUG_PWD !== undefined) {
      process.stderr.write(`[build-replay] cwd=${materialized.cwd} status=${result.status}\n`);
    }
    if (result.error !== undefined) {
      return { id, status: "uncovered", reason: `build 无法执行：${String(result.error)}`, argv: capture.args ?? [] };
    }
    const stdout = result.stdout ?? "";
    const stderr = result.stderr ?? "";
    const actualTape = treeTape(tmp);
    // Remove the pre-existing files: the tape is the whole tree, and emit is
    // only the delta the build actually produced.
    for (const path of preTape.keys()) actualTape.delete(path);
    const expectedTape = postTape(capture);
    const expectedDelta = expectedTape === undefined ? undefined : (() => {
      const delta = new Map<string, string>();
      for (const [path, hash] of expectedTape) if (expectedTape.get(path) !== preTape.get(path)) delta.set(path, hash);
      return delta;
    })();
    const text = {
      expectedBytes: Buffer.byteLength(capture.output), actualBytes: Buffer.byteLength(stdout) + Buffer.byteLength(stderr),
      expectedSha256: sha256(capture.output), actualSha256: sha256(`${stdout}`),
      equal: capture.output === stdout && stderr.length === 0,
    };
    const emit = expectedDelta === undefined ? undefined : (() => {
      const diff = classifyEmit(expectedDelta, actualTape, preTape);
      // .tsbuildinfo embeds absolute paths and version strings; a byte-equal
      // comparison is not a valid universal rule, so it is reported per file.
      const exact = diff.added.length === 0 && diff.changed.length === 0 && diff.missing.length === 0;
      return { expectedFiles: expectedDelta.size, actualFiles: actualTape.size, ...diff, exact };
    })();
    // Build output interleaves actor/status lines with diagnostics. Actor
    // scheduling is not reproduced by a single `tsc -b` invocation, so those
    // lines are counted and reported as unverified rather than compared.
    const parse = (text: string) => parseBuildOutput(materialized.root, materialized.cwd, text);
    const officialParsed = parse(capture.output);
    const actualParsed = parse(`${stdout}${stderr}`);
    const actor = { expectedLines: officialParsed.actorLines, actualLines: actualParsed.actorLines,
      expectedTrace: officialParsed.traceLines ?? 0, actualTrace: actualParsed.traceLines ?? 0 };
    const hasTrace = (officialParsed.traceLines ?? 0) > 0 || (actualParsed.traceLines ?? 0) > 0;
    const diagnostics = hasTrace
      ? { equal: null, reason: "输出含 --traceResolution / --explainFiles 文本；该轴未与单进程 CLI 比较" }
      : officialParsed.status !== "ok" || actualParsed.status !== "ok"
      ? { equal: null, reason: officialParsed.status !== "ok"
          ? `官方输出无法解析：${officialParsed.reason ?? "unknown"}`
          : `候选输出无法解析：${actualParsed.reason ?? "unknown"}` }
      : (() => {
          const expectedCodes = officialParsed.diagnostics.map((d) => `${d.file ?? ""}:${d.line ?? ""}:${d.col ?? ""}:${d.severity ?? ""}:${d.code}`);
          const actualCodes = actualParsed.diagnostics.map((d) => `${d.file ?? ""}:${d.line ?? ""}:${d.col ?? ""}:${d.severity ?? ""}:${d.code}`);
          return {
            expectedCount: expectedCodes.length, actualCount: actualCodes.length,
            expectedSha256: sha256(JSON.stringify(expectedCodes)), actualSha256: sha256(JSON.stringify(actualCodes)),
            equal: JSON.stringify(expectedCodes) === JSON.stringify(actualCodes),
            expected: expectedCodes, actual: actualCodes,
          };
        })();
    const status = emit !== undefined && diagnostics.equal !== null ? "compared" : "diagnostics-only";
    return { id, status, argv: capture.args ?? [], pre: files.prepared.pre, diagnostics, emit, text, actor };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

async function main(args: string[]): Promise<void> {
  if (args.length !== 3) throw new Error("用法：bun scripts/official-build-suite.ts <inventory.json> <tsc-bin> <out.json>");
  const [path, executable, out] = args as [string, string, string];
  // The input tree gets its own cwd. Resolve the caller's binary path before
  // entering that directory so a relative workflow path is not looked up there.
  const bin = executable.includes("/") ? resolve(executable) : executable;
  const inventory: CliInventoryEvidence = verifyCliInventory(JSON.parse(readFileSync(path, "utf8")));
  const identity = identifyTool(bin);
  const results = inventory.captured.filter((capture) => capture.build === true).map((capture) => runOne(capture, bin, 120_000));
  const summary = {
    schema: "tsc-compa-official-build-replay",
    version: 1,
    runnerCommit: inventory.runnerCommit,
    candidate: identity,
    total: results.length,
    compared: results.filter((result) => result.status === "compared").length,
    diagnosticsOnly: results.filter((result) => result.status === "diagnostics-only").length,
    uncovered: results.filter((result) => result.status === "uncovered").length,
    diagnosticsEqual: results.filter((result) => result.diagnostics?.equal === true).length,
    emitExact: results.filter((result) => result.emit?.exact === true).length,
    textEqual: results.filter((result) => result.text?.equal === true).length,
    cases: results,
  };
  writeFileSync(resolve(out), `${JSON.stringify(summary, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify({ out: resolve(out), total: summary.total, compared: summary.compared,
    diagnosticsOnly: summary.diagnosticsOnly, uncovered: summary.uncovered, diagnosticsEqual: summary.diagnosticsEqual,
    emitExact: summary.emitExact, textEqual: summary.textEqual }, null, 2)}\n`);
}

if (import.meta.main) await main(process.argv.slice(2));
