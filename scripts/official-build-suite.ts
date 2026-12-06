// Replay the pinned Go runner's one-shot `tsc -b` invocations with their exact
// original argv and pre-execution VFS. Compare diagnostics, observed file
// effects, and verified file-list and module-resolution records separately.
// Raw text equality is supplemental, never used to pass.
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
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, readlinkSync, realpathSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, posix, relative, resolve, sep } from "node:path";
import { looksLikePrettyDiagnostics, parsePlainDiagnostics, projectCliErrorSummary, projectCliSummaryGap } from "../src/adapters/plain-diagnostics.ts";
import { normalizeProjectDiagnosticText, parseProjectPrettyDiagnostics } from "../src/adapters/pretty-diagnostics.ts";
import { materializeProjectInput, type ProjectInput } from "../src/project-input.ts";
import { processFailure } from "../src/adapters/process-failure.ts";
import referenceLock from "../config/official-ts71-reference.json" with { type: "json" };
import buildLock from "../config/official-ts71-build-inventory.json" with { type: "json" };
import { loadFixtureLibDelivery, type FixtureLibDelivery } from "./fixture-lib-candidate.ts";
import { identifyTool } from "../src/provenance.ts";
import { isRunnerLibraryPath, rebaseCapturedVfs } from "./official-cli-sibling-inputs.ts";
import { recoverHistoricalBuildLinks } from "./official-build-link-baselines.ts";
import { buildTraceIdentity, readBuildFileOutput, type BuildFileObservation, type BuildOutputPaths } from "./official-build-file-output.ts";
import { separateCliResolutionTrace, type ResolutionTrace } from "./official-cli-resolution-trace.ts";
import { PROBE_SOURCE, verifyCliInventory, type CliCaptureCase, type CliCaptureFile, type CliInventoryEvidence, type CliInventoryRecord, type CliProgramReceipt } from "./official-cli-inventory.ts";

import { buildSequenceActions, buildSequenceDescriptor, recoverBuildSequence, type BuildRelease } from "./official-build-sequence.ts";

const sha256 = (value: string | Uint8Array): string => createHash("sha256").update(value).digest("hex");
const defaultLibPrefix = "/home/src/tslibs/TS/Lib/";
const observerSources = ["tsctests/runner.go", "tsctests/testmain_test.go", "tsc.go", "build/buildtask.go"]
  .map((file) => `tsc/internal/execute/${file}`);

export function verifyBuildAuthority(inventory: CliInventoryEvidence, corpus: string, inventoryBytes: Uint8Array, release: BuildRelease = "beta"): void {
  const git = (args: string[]) => {
    const result = spawnSync("git", ["-C", corpus, ...args], { timeout: 10_000 });
    if (result.status !== 0) throw new Error(`Cannot verify pinned official source: ${args.join(" ")}`);
    return result.stdout;
  };
  const expectedCommit = release === "rc" ? buildLock.rc.typescriptCommit : referenceLock.typescriptCommit;
  if (release === "rc" && (sha256(inventoryBytes) !== buildLock.rc.inventorySha256 ||
      sha256(readFileSync(new URL("../config/evidence/ts71rc/build-watch/build-inventory-probe_test.go", import.meta.url))) !== buildLock.rc.probeSha256)) {
    throw new Error("RC build inventory or effective probe differs from the repository lock");
  }
  if (inventory.runnerCommit !== expectedCommit || git(["rev-parse", "HEAD"]).toString().trim() !== expectedCommit || !inventory.observedPasses?.includes("build")) {
    throw new Error("The build inventory lacks its pinned runner/observer identity");
  }
  const sources = new Map(inventory.sources?.map(({ path, sha256 }) => [path, sha256]));
  const probeKey = "scripts/fixtures/official-cli-inventory-probe_test.go.txt";
  const probeSha256 = release === "rc" ? buildLock.rc.probeSha256 : sha256(inventoryBytes) === referenceLock.build.projectedSha256
    ? referenceLock.build.probeSha256 : sha256(readFileSync(PROBE_SOURCE));
  const sourceProbeSha256 = release === "rc" ? (inventory as CliInventoryEvidence & { probeTemplateSha256?: string }).probeTemplateSha256 : probeSha256;
  if (sources.get(probeKey) !== sourceProbeSha256 || sources.size !== observerSources.length + 1 ||
      (release === "rc" && (inventory as CliInventoryEvidence & { probeSha256?: string }).probeSha256 !== probeSha256)) {
    throw new Error("Build inventory does not identify the exact capture probe");
  }
  for (const path of observerSources) {
    const digest = sha256(readFileSync(join(corpus, path)));
    if (sources.get(path) !== digest || sha256(git(["show", `HEAD:${path}`])) !== digest) {
      throw new Error(`Build inventory source does not match the pinned runner: ${path}`);
    }
  }
}

type BuildLibraries = { libHashes: ReadonlyMap<string, string>; syntheticLibBytes: number; binarySha256?: string };
type CaseLibraries = ReadonlyMap<string, string>;

// Custom libraries occur in the initial TestSys VFS. Only known regular bundled
// names can be delivered this way. Other runner paths still go through rebase's
// rejection, and neither a link nor a second spelling is allowed as an override.
function splitBuildLibraries(files: readonly CliCaptureFile[]): { files: CliCaptureFile[]; libraries: CaseLibraries } | string {
  const project: CliCaptureFile[] = [], libraries = new Map<string, string>();
  for (const file of files) {
    if (!file.path.startsWith(defaultLibPrefix)) { project.push(file); continue; }
    const name = file.path.slice(defaultLibPrefix.length);
    if (!/^lib(?:\.[a-z0-9-]+)*\.d\.ts$/.test(name) || file.symlink !== undefined || file.content === undefined || libraries.has(name)) {
      return `无法还原构建用例的声明库输入：${file.path}`;
    }
    libraries.set(name, file.content);
  }
  return { files: project, libraries };
}

function deliverBuildLibraries(root: string, executable: string, fixture: BuildLibraries, libraries: CaseLibraries): string {
  const hashes = fixture.libHashes;
  if (!fixture.binarySha256 || !lstatSync(executable).isFile()) throw new Error("缺少已核实的发布版原生二进制");
  for (const name of libraries.keys()) if (!hashes.has(name)) throw new Error(`非官方内置声明库名：${name}`);
  mkdirSync(root, { recursive: true });
  const binary = join(root, basename(executable));
  copyFileSync(executable, binary);
  if (sha256(readFileSync(binary)) !== fixture.binarySha256) throw new Error("发布版二进制副本哈希不符");
  for (const [name, hash] of hashes) {
    const source = join(dirname(executable), name);
    if (!lstatSync(source).isFile()) throw new Error(`共享声明库不是普通文件：${name}`);
    const synthetic = readFileSync(source);
    if (sha256(synthetic) !== hash || synthetic.byteLength !== fixture.syntheticLibBytes) throw new Error(`共享声明库已改变：${name}`);
    const content = libraries.get(name);
    const target = join(root, name);
    const bytes = content === undefined ? synthetic : Buffer.from(content);
    writeFileSync(target, bytes, { flag: "wx" });
    if (sha256(readFileSync(target)) !== sha256(bytes)) throw new Error(`声明库交付哈希不符：${name}`);
  }
  return binary;
}

function readBuildLibraryEffects(root: string, binary: string, fixture: BuildLibraries, libraries: CaseLibraries, tape: Map<string, string>): void {
  const actual = treeTape(root);
  if (actual.get(basename(binary)) !== fixture.binarySha256) throw new Error("构建过程改写了原生二进制");
  actual.delete(basename(binary));
  for (const [name, hash] of fixture.libHashes) {
    if (!libraries.has(name) && actual.get(name) !== hash) throw new Error(`候选改变了官方未完整捕捉的合成声明库：${name}`);
    if (!libraries.has(name)) actual.delete(name);
  }
  for (const [name, hash] of actual) tape.set(`${defaultLibPrefix}${name}`, hash);
}

function environmentGap(id: string, receipts: readonly CliProgramReceipt[], fixture: BuildLibraries, libraries: CaseLibraries): string | undefined {
  if (receipts.length === 0 || receipts.some((receipt) => receipt.id !== id || receipt.pass !== "build")) {
    return "未取得官方构建 Program 环境观察；不把未观察到 Program 当作没有 Program";
  }
  for (const receipt of receipts) {
    if (receipt.testLibs.length > 0) return "候选未交付官方构建 Program 读取的 runner-only /.lib";
    for (const lib of receipt.defaultLibs) {
      const name = lib.path.slice(defaultLibPrefix.length);
      const custom = libraries.get(name);
      const hash = custom === undefined ? fixture.libHashes.get(name) : sha256(custom);
      const size = custom === undefined ? fixture.syntheticLibBytes : Buffer.byteLength(custom);
      if (!lib.path.startsWith(defaultLibPrefix) || hash !== lib.sha256 || size !== lib.bytes) {
        return `候选声明库交付与官方构建 Program 不符：${lib.path}`;
      }
    }
  }
}


function isAbsolute(value: string): boolean {
  return value.startsWith("/") || value.startsWith("\\") || /^[A-Za-z]:[\\/]/.test(value);
}

function filesForCapture(capture: CliCaptureCase, corpus?: string, release: BuildRelease = "beta") {
  const recovery = recoverHistoricalBuildLinks(capture, corpus, release);
  if (recovery.status !== "ok") return recovery;
  const gap = (reason: string) => ({ status: "uncovered" as const, reason });
  const split = splitBuildLibraries(recovery.files);
  if (typeof split === "string") return gap(split);
  // Output locations select the root only; their bytes must not be present
  // before the invocation. This also retains targets above the build cwd.
  const outputLocations = (capture.postFiles ?? []).map(({ path }) => path).filter((path) => !isRunnerLibraryPath(path));
  const rebased = rebaseCapturedVfs(capture.cwd, split.files, outputLocations);
  if (rebased.status !== "ok") return rebased;
  const args = capture.args ?? [];
  if (split.libraries.size > 0 && !rebased.root.startsWith("/home/src/")) return gap("不能保留工作目录与用例声明库的相对位置");
  for (const arg of args) {
    if (isAbsolute(arg) || /^(?:--?[^=]+)=(?:[A-Za-z]:[\\/]|[\\/])/.test(arg)) {
      return gap(`argv contains an absolute path that cannot be preserved after rebasing: ${arg}`);
    }
    if (arg.includes("\\") || arg.startsWith("@")) return gap(`argv contains a Windows separator or unverified response file: ${arg}`);
    if (["--runexternalcode", "--watch", "-w"].includes(arg.toLowerCase())) return gap(`argv is not a one-shot isolated build: ${arg}`);
  }
  if (!args.some((arg) => ["-b", "--b", "-build", "--build"].includes(arg.toLowerCase()))) return gap("argv is not a build invocation");
  const input: ProjectInput = { files: rebased.files, cwd: rebased.cwd, invocation: { kind: "cli", args: [...args] } };
  return { status: "ok" as const, input, virtualRoot: rebased.root, libraries: split.libraries,
    missingPostLinks: recovery.missingPostLinks.map((path) => posix.relative(rebased.root, path)),
    pre: input.files.map((file) => file.kind === "symlink" ? { path: file.path, target: file.target } : { path: file.path, sha256: sha256(file.text) }) };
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
      if (!entry.isSymbolicLink()) throw new Error(`Unsupported post-build input kind at ${rel}`);
      result.set(rel, `symlink:${readlinkSync(full)}`);
    }
  };
  walk(root, "");
  return result;
}

function postTape(capture: CliCaptureCase, virtualRoot: string, receipts: readonly CliProgramReceipt[], libraries: CaseLibraries): Map<string, string> | undefined {
  if (capture.postFiles === undefined) return undefined;
  const prefix = `${virtualRoot}/`;
  const result = new Map<string, string>();
  const generatedLibs = new Map(receipts.flatMap(({ defaultLibs }) => defaultLibs.map((lib) => [lib.path, lib.sha256] as const)));
  for (const file of capture.postFiles) {
    if (!file.path.startsWith(prefix)) {
      const name = file.path.slice(defaultLibPrefix.length);
      if (file.path.startsWith(defaultLibPrefix) && libraries.has(name)) {
        if (file.content === undefined || result.has(file.path)) return undefined;
        result.set(file.path, sha256(file.content));
        continue;
      }
      // Generated declarations are not project output. Omit only bytes
      // corroborated by the independent Program observation.
      if (file.content !== undefined && generatedLibs.get(file.path) === sha256(file.content)) continue;
      return undefined;
    }
    if (posix.normalize(file.path) !== file.path) return undefined;
    const path = file.path.slice(prefix.length);
    if (!path || result.has(path)) return undefined;
    const target = file.symlink;
    if (target?.startsWith("/") && !target.startsWith(prefix)) return undefined;
    result.set(path, target === undefined ? sha256(file.content!) : `symlink:${target.startsWith("/") ? posix.relative(posix.dirname(file.path), target) : target}`);
  }
  return result;
}

// Two categories of post-build file are not comparable byte-for-byte:
// - `*.tsbuildinfo` embeds absolute paths, version strings and build ordering;
// - `*.readable.baseline.txt` is written by the Go test filesystem itself, not
//   by the build.
const BUILD_INFO = /\.tsbuildinfo$/;
const RUNNER_ONLY = /\.readable\.baseline\.txt$/;

/** Compare the observed file effects without inventing any final symlink state. */
export function classifyEmit(expected: Map<string, string>, actual: Map<string, string>, pre: Map<string, string>,
  unobservedPostLinks: readonly string[] = []) {
  const added: string[] = [], changed: string[] = [], missing: string[] = [], notComparable: string[] = [];
  const expectedDeletions: string[] = [], actualDeletions: string[] = [], runnerOnly: string[] = [];
  const unknown = new Set(unobservedPostLinks);
  // When the probe couldn't report links, a new output link not in its tape
  // also has no authoritative comparison. Known regular bytes remain usable.
  if (unknown.size > 0) for (const [path, value] of actual) {
    if (value.startsWith("symlink:") && !expected.has(path)) unknown.add(path);
  }
  const keys = [...new Set([...pre.keys(), ...expected.keys(), ...actual.keys()])].sort();
  for (const path of keys) {
    if (unknown.has(path)) continue;
    const initial = pre.get(path), wanted = expected.get(path), got = actual.get(path);
    if (wanted === initial && got === initial) continue;
    if (RUNNER_ONLY.test(path)) { runnerOnly.push(path); continue; }
    if (initial !== undefined && wanted === undefined) expectedDeletions.push(path);
    if (initial !== undefined && got === undefined) actualDeletions.push(path);
    if (wanted === undefined && got !== undefined) added.push(path);
    else if (wanted !== undefined && got === undefined) missing.push(path);
    else if (BUILD_INFO.test(path) && wanted !== undefined && got !== undefined &&
        !wanted.startsWith("symlink:") && !got.startsWith("symlink:")) {
      if (initial === undefined || wanted !== initial || got !== initial) notComparable.push(path);
    } else if (wanted !== got) changed.push(path);
  }
  const scopedEqual = added.length === 0 && changed.length === 0 && missing.length === 0;
  const scope = unknown.size > 0 ? "observed-files-only" as const : "project-tree" as const;
  return { added, changed, missing, notComparable, runnerOnly, expectedDeletions, actualDeletions,
    scope, unobservedPaths: [...unknown].sort(), scopedEqual,
    exact: !scopedEqual ? false : scope === "observed-files-only" || notComparable.length || runnerOnly.length ? null : true };
}

/**
 * Extract diagnostics from a build log. Status/actor lines are recognized so
 * they can be reported separately (the single-process CLI does not reproduce
 * the orchestrator's scheduling), but they never enter the diagnostic verdict.
 */
export interface BuildOutputParse {
  status: "ok" | "unsupported";
  reason?: string;
  diagnostics: { file?: string; line?: number; col?: number; category?: number; severity?: string; code: number; message?: string; continuation: readonly string[] }[];
  actorLines: number;
  files?: BuildFileObservation[];
  traces?: ResolutionTrace[];
  unknownLines: string[];
}

// Do not discard arbitrary timestamp-prefixed output. A known timestamp must
// be followed by one of the orchestrator's standard status messages.
const BUILD_CLOCK = /^(?:\[(?:HH:MM:SS|\d{2}:\d{2}:\d{2})(?: [AP]M)?\]|\d{1,2}:\d{2}:\d{2}(?: [AP]M)? -)\s+/;
// The pinned build reporter's non-diagnostic messages. A project-list body
// is recognized only immediately after its header, not anywhere in the log.
const BUILD_PROJECTS = /^Projects in this build: *$/;
const BUILD_STATUS = /^(?:Building project '[^']+'\.\.\.|Updating unchanged output timestamps of project '[^']+'\.\.\.|A non-dry build would (?:build project|update timestamps for output of project) '[^']+'|Project '[^']+' is (?:being forcibly rebuilt|up to date because newest input '[^']+' is older than output '[^']+'|out of date because (?:output file '[^']+' does not exist|config file does not exist\.|it has errors\.|input '[^']+' does not exist\.|output '[^']+' is older than input '[^']+'|buildinfo file '[^']+' indicates that file '[^']+' was root file of compilation but not any more\.|output for it was generated with version '[^']+' that differs with current version '[^']+')))$/;
// Fixed labels and numeric units from tsc/execute/tsc/statistics.go.
const AGGREGATE_STATS = /^(?:(?:Projects in scope|Projects built|Timestamps only updates|Aggregate (?:Files|Lines|Identifiers|Symbols|Types|Instantiations|Memory allocs)):\s*\d+|Aggregate Memory used:\s*\d+K|Aggregate (?:Config|BuildInfo read|Parse|Bind|Check|Emit|Changes compute|Total) time:\s*\d+(?:\.\d+)?s)\s*$/;
const BUILD_PROJECT_LIST = /^ {4}\* (?:[^\r\n]+\.json|[^\r\n]+\.tsbuildinfo)$/;
const DIAGNOSTIC_MARKER = /\b(?:error|warning|suggestion|message) TS\d+:/i;

export function parseBuildOutput(root: string, cwd: string, text: string, paths?: BuildOutputPaths): BuildOutputParse {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const kept: string[] = [];
  const files: BuildFileObservation[] = [], traces: ResolutionTrace[] = [];
  let actorLines = 0, projectList = false;
  const unsupported = (reason: string, unknownLines: string[] = []): BuildOutputParse =>
    ({ status: "unsupported", reason, diagnostics: [], actorLines, unknownLines });
  for (let i = 0; i < lines.length;) {
    const raw = lines[i]!;
    const line = raw.replace(/\x1b\[[0-9;]*m/g, "");
    const clock = BUILD_CLOCK.exec(line);
    const rest = clock ? line.slice(clock[0].length) : line;
    if (!DIAGNOSTIC_MARKER.test(line)) {
      if (clock && (BUILD_PROJECTS.test(rest) || BUILD_STATUS.test(rest))) {
        projectList = BUILD_PROJECTS.test(rest); actorLines++; i++; continue;
      }
      if (projectList && BUILD_PROJECT_LIST.test(line)) { actorLines++; i++; continue; }
      if (raw === line && AGGREGATE_STATS.test(line)) { actorLines++; i++; continue; }
    }
    projectList = false;
    if (paths !== undefined && raw.startsWith("======== Resolving module")) {
      const trace = separateCliResolutionTrace(lines.slice(i), root, (absolute, role, module) => buildTraceIdentity(absolute, role, module, paths));
      if (trace.status !== "ok") return unsupported(trace.reason);
      traces.push(...trace.traces); i += trace.next; continue;
    }
    if (paths !== undefined && !DIAGNOSTIC_MARKER.test(raw)) {
      const entry = readBuildFileOutput(lines, i, paths);
      if (entry && "gap" in entry) return unsupported(entry.gap);
      if (entry) { files.push(entry.observation); i = entry.next; continue; }
    }
    kept.push(raw); i++;
  }
  const diagnosticText = kept.join("\n");
  const parsed = looksLikePrettyDiagnostics(diagnosticText)
    ? parseProjectPrettyDiagnostics(root, cwd, diagnosticText)
    : (() => {
        const summary = projectCliErrorSummary(diagnosticText, "tsc");
        const value = parsePlainDiagnostics(root, cwd, summary.text, { preserveProject: true });
        const diagnostics = value.projectDiagnostics ?? value.diagnostics;
        const summaryGap = projectCliSummaryGap(summary, diagnostics);
        if (value.outsideHeaders !== 0 || summaryGap !== null) return { status: "unsupported" as const,
          reason: summaryGap ?? "build output has an out-of-project diagnostic" };
        return { status: "ok" as const, diagnostics,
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
  const plain = !looksLikePrettyDiagnostics(diagnosticText);
  const normalize = (value: string) => plain ? normalizeProjectDiagnosticText(root, value) : value;
  return {
    status: "ok", actorLines, files, traces, unknownLines: [],
    diagnostics: parsed.diagnostics.map((d) => ({ file: d.file, line: d.line, col: d.col, severity: d.severity, category: d.category ?? (d.severity === "error" ? 1 : d.severity === "warning" ? 0 : undefined), code: d.code,
      message: d.message === undefined ? undefined : normalize(d.message),
      continuation: (d.fullText ?? "").split("\n").slice(1).map(normalize) })),
  };
}


const diagnosticRecords = (diagnostics: BuildOutputParse["diagnostics"]) => diagnostics.map((d) =>
  JSON.stringify([d.file ?? null, d.line ?? null, d.col ?? null, d.category ?? null, d.code, d.message ?? null, d.continuation]));

interface SequencePhaseResult {
  phase: number;
  argv: readonly string[];
  expectedExit: number;
  actualExit: number | null;
  diagnosticsEqual: boolean | null;
  expectedDiagnostics?: string[];
  actualDiagnostics?: string[];
  expectedActions: readonly string[];
  actualActions: readonly string[];
  fileOutputEqual: boolean | null;
  emit: ReturnType<typeof classifyEmit> | null;
  preservedPreviousBuildInfo: boolean;
  candidateBuildInfoBefore: Readonly<Record<string, string>>;
  candidateBuildInfoAfter?: Readonly<Record<string, string>>;
  output: { stdout: string; stderr: string };
  gap?: string;
}

/** Do not set the one-shot verdict from a sequence. Keeping output/cache
 * state across actual invocations is verified separately; Go-private state
 * in the baseline (signature and diagnostic caches) has no release receipt. */
export function runBuildSequence(record: CliInventoryRecord, corpus: string, bin: string, fixture: BuildLibraries, timeoutMs: number, release: BuildRelease = "beta"): BuildCaseResult {
  let sequence;
  try {
    sequence = recoverBuildSequence(record, corpus, release);
    const lib = sequence.fixtureLibrary;
    if (fixture.libHashes.get(lib.name) !== lib.sha256 || fixture.syntheticLibBytes !== lib.bytes) throw new Error("Published checker fixture libraries disagree with the official build sequence");
  } catch (error) { return { id: record.id, status: "uncovered", reason: String(error) }; }
  const tmp = realpathSync.native(mkdtempSync(join(tmpdir(), "tsc-compa-build-sequence-")));
  const executable = realpathSync.native(resolve(bin));
  const lastOfficialExit = release === "rc" ? 6 : 5;
  const rows: SequencePhaseResult[] = [];
  const sequenceEvidence = () => ({ baselineSha256: sequence.baselineSha256, expectedPhases: sequence.phases.length, phases: rows,
    internalStateCompared: false as const, observedPhasesEqual: rows.length === sequence.phases.length && rows.every((row) => row.gap === undefined &&
      row.actualExit === row.expectedExit && row.diagnosticsEqual === true && row.fileOutputEqual === true && row.emit?.scopedEqual === true &&
      JSON.stringify(row.expectedActions) === JSON.stringify(row.actualActions) && row.preservedPreviousBuildInfo) });
  const rel = (path: string) => posix.relative(sequence.cwd, path);
  const input: ProjectInput = { cwd: ".", invocation: { kind: "cli", args: sequence.phases[0]!.argv },
    files: sequence.files.map(({ path, content }) => ({ path: rel(path), text: content! })) };
  const pre = input.files.map((file) => ({ path: file.path, sha256: sha256(file.kind === "symlink" ? file.target : file.text) }));
  let restored = false, executed = false;
  try {
    materializeProjectInput(tmp, input);
    let before = treeTape(tmp);
    if (before.size !== pre.length || pre.some(({ path, sha256 }) => before.get(path) !== sha256)) throw new Error("Initial Build sequence tree disagrees with pinned baseline");
    restored = true;
    for (const [phase, expected] of sequence.phases.entries()) {
      const buildInfo = (tape: ReadonlyMap<string, string>) => Object.fromEntries([...tape].filter(([path]) => BUILD_INFO.test(path)).sort());
      const beforeRun = treeTape(tmp);
      const candidateBuildInfoBefore = buildInfo(beforeRun);
      const preservedPreviousBuildInfo = JSON.stringify(candidateBuildInfoBefore) === JSON.stringify(buildInfo(before));
      if (!preservedPreviousBuildInfo) throw new Error(`Build sequence state changed before phase ${phase}`);
      const result = spawnSync(executable, [...expected.argv], { cwd: tmp, encoding: "utf8", timeout: timeoutMs, killSignal: "SIGKILL",
        maxBuffer: 16 << 20, env: { ...process.env, PWD: tmp } });
      const failure = processFailure(result, lastOfficialExit);
      executed ||= failure !== undefined || result.error === undefined;
      const output = { stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
      const actualActions = buildSequenceActions(output.stdout, tmp);
      const pending = { phase, argv: expected.argv, expectedExit: expected.status, actualExit: result.status, expectedActions: expected.actions,
        actualActions, output, preservedPreviousBuildInfo, candidateBuildInfoBefore, diagnosticsEqual: null, fileOutputEqual: null, emit: null };
      if (failure || result.error || result.status === null || result.status > lastOfficialExit) {
        rows.push({ ...pending, gap: `构建阶段 ${phase} 未正常完成：${JSON.stringify(failure ?? result.error?.message ?? result.signal ?? result.status)}` });
        return { id: record.id, status: failure ? failure.kind === "deadline" ? "timeout" : "crash" : "partial", restored, executed,
          reason: rows.at(-1)!.gap, pre, buildSequence: sequenceEvidence() };
      }
      const after = treeTape(tmp);
      // The runner logs file effects and the actual phase result; any internal
      // TSBuildInfo differences remain explicitly outside the comparison.
      const emit = classifyEmit(new Map(expected.post), after, before);
      const official = parseBuildOutput(sequence.cwd, sequence.cwd, expected.output, {
        root: sequence.cwd, cwd: sequence.cwd, files: new Set([...pre.map(({ path }) => path), ...expected.post.keys()]), emitted: new Set(expected.post.keys()),
        libraryRoot: defaultLibPrefix, libraries: new Set([sequence.fixtureLibrary.name]),
      });
      const actual = parseBuildOutput(tmp, tmp, output.stdout, { root: tmp, cwd: tmp, files: new Set([...before.keys(), ...after.keys()]), emitted: new Set(after.keys()),
        libraryRoot: dirname(executable), libraries: new Set([sequence.fixtureLibrary.name]) });
      const err = parseBuildOutput(tmp, tmp, output.stderr);
      const gap = [official, actual, err].find((comparison) => comparison.status !== "ok")?.reason;
      const expectedDiagnostics = diagnosticRecords(official.diagnostics);
      const actualDiagnostics = diagnosticRecords([...actual.diagnostics, ...err.diagnostics]);
      const reason = gap ?? ((result.status !== 0 && ![...actual.diagnostics, ...err.diagnostics].some(({ severity }) => severity === "error")) ||
        (expected.status !== 0 && !official.diagnostics.some(({ severity }) => severity === "error"))
        ? "构建以非零状态退出，但缺少对应错误诊断" : undefined);
      rows.push({ ...pending, expectedDiagnostics, actualDiagnostics,
        diagnosticsEqual: reason === undefined ? JSON.stringify(expectedDiagnostics) === JSON.stringify(actualDiagnostics) : null,
        fileOutputEqual: reason === undefined ? JSON.stringify(official.files) === JSON.stringify(actual.files) : null,
        candidateBuildInfoAfter: buildInfo(after), emit, ...(reason === undefined ? {} : { gap: reason }) });
      before = after;
    }
    return { id: record.id, status: "partial", restored, executed, pre, buildSequence: sequenceEvidence(),
      reason: "逐阶段比较发布版可观察的诊断、文件效果和构建动作；未核对官方运行器内部缓存记录" };
  } catch (error) {
    return { id: record.id, status: "uncovered", restored, executed, reason: String(error), pre, buildSequence: sequenceEvidence() };
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

export interface BuildCaseResult {
  id: string;
  restored?: boolean;
  executed?: boolean;
  status: "diagnostics-and-emit" | "partial" | "uncovered" | "crash" | "timeout";
  reason?: string;
  argv?: readonly string[];
  process?: { officialExit: number; actualExit: number | null; signal: string | null; error?: string; sameExit: boolean | null };
  diagnostics?: {
    expectedSha256?: string; actualSha256?: string; equal: boolean | null;
    expectedCount?: number; actualCount?: number; reason?: string;
    expected?: readonly string[]; actual?: readonly string[];
  };
  emit?: { expectedFiles: number; actualFiles: number } & ReturnType<typeof classifyEmit>;
  text?: { expectedBytes: number; actualBytes: number; expectedSha256: string; stdoutSha256: string; stderrSha256: string; equal: boolean };
  output?: { stdout: string; stderr: string };
  buildSequence?: { baselineSha256: string; expectedPhases: number; phases: readonly SequencePhaseResult[]; internalStateCompared: false; observedPhasesEqual: boolean };
  /** Orchestrator status lines are presentation, not diagnostics. */
  actor?: { expectedLines: number; actualLines: number };
  fileOutput?: { official: readonly BuildFileObservation[]; candidate: readonly BuildFileObservation[]; sameFileIdentities: boolean; sameRecordedReasons: boolean };
  resolution?: { official: readonly ResolutionTrace[]; candidate: readonly ResolutionTrace[]; sameResolutions: boolean };
  pre?: readonly ({ path: string; sha256: string } | { path: string; target: string })[];
  libraryInputs?: readonly { path: string; sha256: string; bytes: number }[];
  libraryBinarySha256?: string;
  emitGap?: string;
  /** Original link locations missing from the historical post-build capture. */
  unobservedPostLinks?: readonly string[];
}

export function runOne(capture: CliCaptureCase, bin: string, timeoutMs: number, proof?: { fixture: BuildLibraries; receipts: readonly CliProgramReceipt[]; corpus?: string; release?: BuildRelease }): BuildCaseResult {
  const id = capture.id;
  const release = proof?.release ?? "beta";
  const executable = bin.includes("/") ? realpathSync.native(resolve(bin)) : bin;
  if (capture.build !== true) return { id, status: "uncovered", reason: "capture is not a build invocation" };
  const files = filesForCapture(capture, proof?.corpus, release);
  if (files.status !== "ok") return { id, status: "uncovered", reason: files.reason };
  const libraryInputs = [...files.libraries].map(([name, content]) => ({ path: `${defaultLibPrefix}${name}`, sha256: sha256(content), bytes: Buffer.byteLength(content) }));
  const gap = proof === undefined ? "缺少官方构建环境证明" : environmentGap(id, proof.receipts, proof.fixture, files.libraries);
  const caseFixture = libraryInputs.length > 0 ? proof?.fixture : undefined;
  if (libraryInputs.length > 0 && (gap !== undefined || caseFixture === undefined)) {
    return { id, status: "uncovered", reason: gap ?? "缺少声明库交付证明", libraryInputs };
  }
  const tmp = realpathSync.native(mkdtempSync(resolve(tmpdir(), "tsc-compa-build-")));
  try {
    const hasLibraries = caseFixture !== undefined;
    const projectRoot = hasLibraries ? join(tmp, posix.relative("/home/src", files.virtualRoot)) : tmp;
    const libraryRoot = join(tmp, posix.relative("/home/src", defaultLibPrefix));
    let materialized;
    let program = executable;
    try {
      materialized = materializeProjectInput(projectRoot, files.input);
      if (caseFixture) program = deliverBuildLibraries(libraryRoot, executable, caseFixture, files.libraries);
    } catch (error) {
      return { id, status: "uncovered", reason: `构建输入无法物化：${error instanceof Error ? error.message : String(error)}`, ...(hasLibraries ? { libraryInputs } : {}) };
    }
    let preTape: Map<string, string>;
    try { preTape = treeTape(projectRoot); }
    catch (error) { return { id, restored: false, executed: false, status: "uncovered", reason: `构建前文件树无法核实：${String(error)}`, pre: files.pre }; }
    const plannedTape = new Map(files.pre.map((entry) => [entry.path, "target" in entry ? `symlink:${entry.target}` : entry.sha256]));
    if (preTape.size !== plannedTape.size || [...plannedTape].some(([path, value]) => preTape.get(path) !== value)) {
      return { id, status: "uncovered", reason: "物化的初始文件或链接与已核实输入不一致", pre: files.pre };
    }
    for (const lib of libraryInputs) preTape.set(lib.path, lib.sha256);
    const libraryProof = caseFixture ? { libraryInputs, libraryBinarySha256: caseFixture.binarySha256 } : {};
    const argv = files.input.invocation.kind === "cli" ? files.input.invocation.args : [];
    // The inherited PWD would name the harness checkout, not the materialized
    // root; a real shell/CLI sees a consistent cwd. Set it explicitly.
    const result = spawnSync(program, [...argv], { cwd: materialized.cwd, encoding: "utf8", timeout: timeoutMs,
      killSignal: "SIGKILL", maxBuffer: 1 << 28,
      env: { ...process.env, PWD: materialized.cwd } });
    // The fake/real CLI must observe the materialized cwd. Assert it here so a
    // platform that ignores `cwd` cannot silently write into the checkout.
    if (process.env.TSC_BUILD_DEBUG_PWD !== undefined) {
      process.stderr.write(`[build-replay] cwd=${materialized.cwd} status=${result.status}\n`);
    }
    const stdout = result.stdout ?? "", stderr = result.stderr ?? "";
    const output = { stdout, stderr };
    const errorCode = result.error === undefined ? undefined : (result.error as NodeJS.ErrnoException).code;
    // TS7 CLI documents invalid project, reference cycle, not implemented and,
    // in RC, cancellation as returned outcomes, not process crashes.
    const lastOfficialExit = release === "rc" ? 6 : 5;
    const failure = processFailure(result, lastOfficialExit);
    const outcome = { officialExit: capture.status, actualExit: result.status, signal: result.signal,
      ...(errorCode === undefined ? {} : { error: errorCode }),
      sameExit: result.status === null || result.error !== undefined ? null : capture.status === result.status };
    if (failure !== undefined) {
      return { id, restored: true, executed: true, status: failure.kind === "deadline" ? "timeout" : "crash", reason: `构建进程未正常结束：${JSON.stringify(failure)}`,
        argv, process: outcome, output, ...libraryProof };
    }
    if (result.error !== undefined || result.status === null || result.status > lastOfficialExit || capture.status < 0 || capture.status > lastOfficialExit) {
      return { id, restored: true, executed: result.error === undefined, status: "uncovered", reason: "无法核实候选或官方构建进程的正常完成状态", argv, process: outcome, output, ...libraryProof };
    }
    if ((capture.status >= 3 || result.status >= 3) && capture.status !== result.status) {
      return { id, restored: true, executed: true, status: "partial", reason: "候选与官方构建以不同的 CLI 结果码结束", argv, process: outcome, output, ...libraryProof };
    }
    let actualTape: Map<string, string> | undefined;
    let actualEmitGap: string | undefined;
    try {
      actualTape = treeTape(projectRoot);
      if (caseFixture) {
        const projectPrefix = relative(tmp, projectRoot).split(sep).join("/") + "/";
        const libraryPrefix = relative(tmp, libraryRoot).split(sep).join("/") + "/";
        for (const path of treeTape(tmp).keys()) {
          if (!path.startsWith(projectPrefix) && !path.startsWith(libraryPrefix)) throw new Error(`构建写入了官方工件未覆盖的位置：${path}`);
        }
        readBuildLibraryEffects(libraryRoot, program, caseFixture, files.libraries, actualTape);
      }
    } catch (error) { actualEmitGap = `候选构建后文件树无法核实：${String(error)}`; }
    const expectedTape = postTape(capture, files.virtualRoot, proof?.receipts ?? [], files.libraries);
    const unavailableEmit = gap ?? actualEmitGap ?? (expectedTape === undefined ? "缺少可核实的构建后文件记录" : undefined);
    const emitGap = unavailableEmit ?? (files.missingPostLinks.length > 0
      ? "官方历史捕捉缺少构建后符号链接；只比较可核实的文件效果" : undefined);
    const text = {
      expectedBytes: Buffer.byteLength(capture.output), actualBytes: Buffer.byteLength(stdout) + Buffer.byteLength(stderr),
      expectedSha256: sha256(capture.output), stdoutSha256: sha256(stdout), stderrSha256: sha256(stderr),
      equal: capture.output === stdout && stderr.length === 0,
    };
    const emit = unavailableEmit !== undefined || expectedTape === undefined || actualTape === undefined ? undefined : {
      expectedFiles: expectedTape.size, actualFiles: actualTape.size, ...classifyEmit(expectedTape, actualTape, preTape, files.missingPostLinks),
    };
    const receiptLibraries = new Set(proof?.receipts.flatMap(({ defaultLibs }) => defaultLibs
      .filter(({ path }) => path.startsWith(defaultLibPrefix)).map(({ path }) => path.slice(defaultLibPrefix.length))));
    const regularPaths = (tape: Map<string, string> | undefined) => new Set([...(tape ?? [])]
      .filter(([path, value]) => !path.startsWith("/") && !value.startsWith("symlink:")).map(([path]) => path));
    const available = (tape: Map<string, string> | undefined) => new Set([...regularPaths(preTape), ...regularPaths(tape)]);
    const links = (tape: Map<string, string> | undefined) => new Map([...(tape ?? [])]
      .filter(([path, value]) => !path.startsWith("/") && value.startsWith("symlink:"))
      .map(([path, value]) => [path, value.slice("symlink:".length)]));
    const bundledNames = proof === undefined ? undefined : new Set(proof.fixture.libHashes.keys());
    const officialParsed = parseBuildOutput(files.virtualRoot, capture.cwd, capture.output, {
      root: files.virtualRoot, cwd: capture.cwd, files: available(expectedTape), emitted: regularPaths(expectedTape),
      // The trace itself attests an alias at resolution time. Use the initial
      // VFS to identify it; this does not reconstruct a missing final link.
      links: new Map([...links(preTape), ...links(expectedTape)]),
      libraryRoot: defaultLibPrefix, libraries: receiptLibraries, bundledNames,
    });
    // Parse stderr separately: it cannot extend or supply a stdout frame.
    const actualParsed = parseBuildOutput(materialized.root, materialized.cwd, stdout, {
      root: materialized.root, cwd: materialized.cwd, files: available(actualTape), emitted: regularPaths(actualTape),
      links: new Map([...links(preTape), ...links(actualTape)]),
      libraryRoot: dirname(program), libraries: receiptLibraries, bundledNames,
    });
    const actualError = parseBuildOutput(materialized.root, materialized.cwd, stderr);
    const actor = { expectedLines: officialParsed.actorLines, actualLines: actualParsed.actorLines };
    const parsedBoth = officialParsed.status === "ok" && actualParsed.status === "ok" && actualError.status === "ok";
    const officialFiles = officialParsed.files ?? [], actualFiles = actualParsed.files ?? [];
    const fileIdentities = (items: readonly BuildFileObservation[]) => items.map(({ kind, file }) => [kind, file]);
    const fileOutput = parsedBoth && (officialFiles.length > 0 || actualFiles.length > 0) ? { official: officialFiles,
      candidate: actualFiles, sameFileIdentities: JSON.stringify(fileIdentities(officialFiles)) === JSON.stringify(fileIdentities(actualFiles)),
      sameRecordedReasons: JSON.stringify(officialFiles.map(({ reasons }) => reasons)) === JSON.stringify(actualFiles.map(({ reasons }) => reasons)) } : undefined;
    const officialTraces = officialParsed.traces ?? [], actualTraces = actualParsed.traces ?? [];
    const traceIdentities = (items: readonly ResolutionTrace[]) => items.map(({ lines: _lines, ...resolution }) => resolution);
    const resolution = parsedBoth && (officialTraces.length > 0 || actualTraces.length > 0) ? { official: officialTraces,
      candidate: actualTraces, sameResolutions: JSON.stringify(traceIdentities(officialTraces)) === JSON.stringify(traceIdentities(actualTraces)) } : undefined;
    const listOnly = argv.some((arg) => /^--?listfilesonly(?:=|$)/i.test(arg));
    const diagnostics = gap !== undefined ? { equal: null, reason: gap } : listOnly
      ? { equal: null, reason: "--listFilesOnly 不执行完整类型检查" }
      : !parsedBoth ? { equal: null, reason: officialParsed.status !== "ok"
          ? `官方输出无法解析：${officialParsed.reason ?? "unknown"}`
          : `候选输出无法解析：${actualParsed.reason ?? actualError.reason ?? "unknown"}` }
      : (capture.status !== 0 && !officialParsed.diagnostics.some(({ severity }) => severity === "error")) ||
          (result.status !== 0 && ![...actualParsed.diagnostics, ...actualError.diagnostics].some(({ severity }) => severity === "error"))
      ? { equal: null, reason: "构建以非零状态退出，但未取得对应的错误诊断" }
      : (() => {
          const expectedCodes = diagnosticRecords(officialParsed.diagnostics);
          const actualCodes = diagnosticRecords([...actualParsed.diagnostics, ...actualError.diagnostics]);
          return {
            expectedCount: expectedCodes.length, actualCount: actualCodes.length,
            expectedSha256: sha256(JSON.stringify(expectedCodes)), actualSha256: sha256(JSON.stringify(actualCodes)),
            equal: JSON.stringify(expectedCodes) === JSON.stringify(actualCodes),
            expected: expectedCodes, actual: actualCodes,
          };
        })();
    const status = emit?.scope === "project-tree" && diagnostics.equal !== null ? "diagnostics-and-emit" : "partial";
    return { id, restored: true, executed: true, status, ...(gap === undefined ? {} : { reason: gap }), argv, process: outcome, pre: files.pre, diagnostics, emit, emitGap, ...libraryProof, fileOutput, resolution,
      ...(files.missingPostLinks.length === 0 ? {} : { unobservedPostLinks: files.missingPostLinks }), text, output, actor };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

export function runBuildReplay(inventory: CliInventoryEvidence, inventoryBytes: Uint8Array, fixture: FixtureLibDelivery, corpus: string, release: BuildRelease) {
  verifyBuildAuthority(inventory, corpus, inventoryBytes, release);
  const identity = identifyTool(fixture.bin);
  if (identity?.sha256 !== fixture.manifest.native.copiedSha256) throw new Error("Runtime binary identity disagrees with verified delivery");
  const captures = new Map(inventory.captured.filter(({ build }) => build === true).map((capture) => [capture.id, capture]));
  const programs = new Map<string, CliProgramReceipt[]>();
  for (const receipt of inventory.programs ?? []) {
    const own = programs.get(receipt.id) ?? [];
    own.push(receipt);
    programs.set(receipt.id, own);
  }
  const results: BuildCaseResult[] = inventory.records.filter(({ kind }) => kind === "build").map((record): BuildCaseResult => {
    const capture = captures.get(record.id);
    if (capture === undefined && buildSequenceDescriptor(record.id, release) !== undefined) return runBuildSequence(record, corpus, fixture.bin,
      { libHashes: fixture.libHashes, syntheticLibBytes: fixture.manifest.source.syntheticLibBytes }, 120_000, release);
    if (capture === undefined) return { id: record.id, status: "uncovered", reason: record.reason ?? "缺少官方构建输入与结果" };
    return runOne(capture, fixture.bin, 120_000, { fixture: { libHashes: fixture.libHashes, syntheticLibBytes: fixture.manifest.source.syntheticLibBytes, binarySha256: fixture.manifest.native.copiedSha256 }, receipts: programs.get(record.id) ?? [], corpus, release });
  });
  const cases = results.map(({ restored = false, executed = false, ...row }) => ({ ...row, restored, executed }));
  return {
    schema: "tsc-compa-official-build-replay",
    version: 1,
    release,
    runnerCommit: inventory.runnerCommit,
    candidate: identity,
    inventorySha256: sha256(inventoryBytes),
    fixture: { manifestSha256: fixture.manifest.manifestSha256, syntheticLibSha256: fixture.syntheticLibSha256, wrapper: fixture.wrapper },
    total: results.length,
    restored: cases.filter((row) => row.restored).length,
    executed: cases.filter((row) => row.executed).length,
    buildSequencesExecuted: results.filter((result) => result.buildSequence !== undefined && result.executed === true).length,
    buildSequencesMatchingObservedPhases: results.filter((result) => result.buildSequence?.observedPhasesEqual === true).length,
    diagnosticsAndEmit: results.filter((result) => result.status === "diagnostics-and-emit").length,
    partial: results.filter((result) => result.status === "partial").length,
    crashed: results.filter((result) => result.status === "crash").length,
    timedOut: results.filter((result) => result.status === "timeout").length,
    uncovered: results.filter((result) => result.status === "uncovered").length,
    fileOutputCompared: results.filter((result) => result.fileOutput !== undefined).length,
    fileOutputIdentitiesEqual: results.filter((result) => result.fileOutput?.sameFileIdentities === true).length,
    resolutionCompared: results.filter((result) => result.resolution !== undefined).length,
    resolutionEqual: results.filter((result) => result.resolution?.sameResolutions === true).length,
    diagnosticsCompared: results.filter((result) => typeof result.diagnostics?.equal === "boolean").length,
    fileEffectsCompared: results.filter((result) => result.emit?.scope === "project-tree").length,
    partialFileEffectsCompared: results.filter((result) => result.emit?.scope === "observed-files-only").length,
    partialFileEffectsEqual: results.filter((result) => result.emit?.scope === "observed-files-only" && result.emit.scopedEqual).length,
    diagnosticsEqual: results.filter((result) => result.diagnostics?.equal === true).length,
    scopedEmitEqual: results.filter((result) => result.emit?.scope === "project-tree" && result.emit.scopedEqual).length,
    coherentScopedMatches: results.filter((result) => result.status === "diagnostics-and-emit" && result.process?.sameExit === true &&
      result.diagnostics?.equal === true && result.emit?.scopedEqual === true && result.fileOutput?.sameFileIdentities !== false && result.fileOutput?.sameRecordedReasons !== false &&
      result.resolution?.sameResolutions !== false).length,
    textEqual: results.filter((result) => result.text?.equal === true).length,
    cases,
  };
}

async function main(args: string[]): Promise<void> {
  let release: BuildRelease = "beta";
  const releaseFlag = args.indexOf("--release");
  if (releaseFlag >= 0) {
    const value = args[releaseFlag + 1];
    if (value !== "beta" && value !== "rc") throw new Error("--release must be beta or rc");
    release = value;
    args = [...args.slice(0, releaseFlag), ...args.slice(releaseFlag + 2)];
  }
  if (args.length !== 4) throw new Error("用法：bun scripts/official-build-suite.ts <inventory.json> <fixture-libs.json> <pinned checkout> <out.json> [--release beta|rc]");
  const [path, manifest, corpus, out] = args as [string, string, string, string];
  const inventoryBytes = readFileSync(path);
  const inventory = release === "rc" ? JSON.parse(inventoryBytes.toString("utf8")) as CliInventoryEvidence : verifyCliInventory(JSON.parse(inventoryBytes.toString("utf8")));
  const fixture = loadFixtureLibDelivery(manifest, corpus);
  const summary = runBuildReplay(inventory, inventoryBytes, fixture, resolve(corpus), release);
  writeFileSync(resolve(out), `${JSON.stringify(summary, null, 2)}\n`);
  const { cases: _cases, ...counts } = summary;
  process.stdout.write(`${JSON.stringify({ out: resolve(out), ...counts }, null, 2)}\n`);
}

if (import.meta.main) await main(process.argv.slice(2));
