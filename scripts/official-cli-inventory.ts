// Enumerate the pinned runner's real CLI cases from its shared execution entry,
// then classify what this prototype is allowed to call restored.
//
// This is a Go overlay probe, not source regex parsing. `runner.go` is replaced
// in-memory (Go -overlay) with the pinned text plus one `recordCliInventory`
// hook; `testmain_test.go` writes the evidence after all tests finish. The
// checkout on disk is never modified.
//
// Prototype scope: ordinary one-shot check cases. Watch/build cases are
// enumerated with their original argv/cwd, but remain explicitly unsupported;
// neither is presented as a restored invocation. Cases with edits, env, TTY or
// case-sensitivity controls are also held back until the fixture can express
// them.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix, resolve } from "node:path";
import { OFFICIAL_CLI_RELEASES, officialCliRelease, type OfficialCliRelease } from "../src/official-cli-fixture.ts";
import { sha256 } from "../src/provenance.ts";

const fixtures = new URL("./fixtures/", import.meta.url).pathname;
export const PROBE_SOURCE = join(fixtures, "official-cli-inventory-probe_test.go.txt");
/** Checkout-relative key of the capture probe in the evidence `sources` list. */
const PROBE_RELATIVE = "scripts/fixtures/official-cli-inventory-probe_test.go.txt";
export const DEFAULT_OUTPUT = ".cache/official-cli-inventory.json";
export const DEFAULT_RC_OUTPUT = ".cache/official-cli-inventory-rc.json";
const CLI_OBSERVER_SOURCES = ["tsc/internal/execute/tsctests/runner.go", "tsc/internal/execute/tsctests/testmain_test.go",
  "tsc/internal/execute/tsc.go", "tsc/internal/execute/build/buildtask.go"] as const;
const CLI_SOURCE_HASHES: Record<OfficialCliRelease, Readonly<Record<string, string>>> = {
  beta: {
    "tsc/internal/execute/tsctests/runner.go": "6ca6f7936e73ea5f22151416ceb9ce9105605387fac05770d53b3b456d3e1eef",
    "tsc/internal/execute/tsctests/testmain_test.go": "694444dc408d736fc316a6a182b44b1c2b37c51582e6dd6088d7e72f12c78800",
    "tsc/internal/execute/tsc.go": "469b444a68281d594a0e4fba256ceb9778dec2be90ff76d6574a7030f4804120",
    "tsc/internal/execute/build/buildtask.go": "f1b669797478cf6b2b1da1493c4049534701eb3a6e2652956d6c01b2bd1dd18c",
  },
  rc: {
    "tsc/internal/execute/tsctests/runner.go": "c1e42441d9acab02e9ce5dad8ac7cbeac9003c4fe903ba07202b3f0fe0975ff1",
    "tsc/internal/execute/tsctests/testmain_test.go": "694444dc408d736fc316a6a182b44b1c2b37c51582e6dd6088d7e72f12c78800",
    "tsc/internal/execute/tsc.go": "8ab3abd5e48c600df143b7aba2ed1ea5e6fb7f9f7584a0559bad9bc33ff668a4",
    "tsc/internal/execute/build/buildtask.go": "784e4d8f1844a43cabc43809f3aa0f65a2f1c3cdc3c96af856f12fe7d0786b01",
  },
};

export const CLI_INVENTORY_KINDS = ["check", "build", "watch"] as const;
export type CliInventoryKind = typeof CLI_INVENTORY_KINDS[number];
export const CLI_RESTORATIONS = ["one-shot-check-candidate", "one-shot-build-candidate", "not-supported"] as const;
export type CliRestoration = typeof CLI_RESTORATIONS[number];

export interface CliInventoryRecord {
  /** Top-level Go test function that constructed this tscInput. */
  test: string;
  /** Third argument to tscInput.run (baseline folder group). */
  scenario: string;
  /** The runner's own baseline folder, e.g. tsc / tsbuild / tscWatch. */
  baseline: string;
  /** Stable ID: the official runner's Go invocation t.Name(). */
  id: string;
  /** Pre-existing baseline folder/scenario key, retained as a relation, not an ID. */
  baselineId: string;
  kind: CliInventoryKind;
  /** Pristine argv; `null` means the runner field was nil (let the runner choose). */
  args: readonly string[] | null;
  /** Whether the runner supplied commandLineArgs at all; false keeps nil distinct from []. */
  argsPresent: boolean;
  /** Pristine tscInput.cwd; "" means the runner default was used. */
  cwd: string;
  edits: number;
  envKeys: readonly string[];
  outputIsTTY: boolean;
  ignoreCase: boolean;
  windowsStyleRoot: string;
  restoration: CliRestoration;
  reason?: string;
}

export interface CliCaptureFile {
  /** Official virtual absolute path; the leading slash is rebased to project root. */
  path: string;
  content?: string;
  symlink?: string;
}

export interface CliCaptureCase {
  test: string;
  id: string;
  baselineId: string;
  /** True only for a one-shot build-orchestrator invocation. */
  build?: boolean;
  files: readonly CliCaptureFile[];
  /** Present for a build capture: the VFS after the build completed. */
  postFiles?: readonly CliCaptureFile[];
  /** Effective runner cwd; the leading slash is rebased to project root. */
  cwd: string;
  /** Original argv as supplied by the runner. */
  args: readonly string[] | null;
  /** Official runner's observed output, before any comparison transformation. */
  output: string;
  /** Official exit status; 0..2 are normal CLI outcomes, 3+ are command failures. */
  status: number;
  /**
   * Present only when the official runner completed with status 0 and an empty
   * output; `0` is direct zero-diagnostic evidence. Other cases leave it absent.
   */
  diagnostics?: number;
}

export interface CliProgramFile {
  path: string;
  sha256: string;
  bytes: number;
}

/**
 * Read-only evidence of files loaded by a real compiler Program. The ordinary
 * one-shot command-line path does not call CommandLineTesting.OnProgram, so the
 * overlay also observes its Program directly after construction. `pass`
 * records which pinned execution path produced the receipt; `not-created`
 * records an official run that returned before a Program existed.
 */
export interface CliProgramReceipt {
  id: string;
  pass: typeof PROGRAM_PASSES[number];
  sourceFileCount: number;
  defaultLibs: readonly CliProgramFile[];
  testLibs: readonly CliProgramFile[];
  reason?: string;
}

export interface CliSourceFile {
  /** Pinned-checkout-relative path, or the probe fixture path. */
  path: string;
  sha256: string;
}

export interface CliInventoryEvidence {
  runnerCommit: string;
  release?: OfficialCliRelease;
  typescriptVersion?: string;
  probeSha256?: string;
  probeTemplateSha256?: string;
  /** Exact upstream/probe files this evidence was produced from, with hashes. */
  sources?: readonly CliSourceFile[];
  /** Official entry points the probe actually wired to a Program observer. */
  observedPasses?: readonly string[];
  records: readonly CliInventoryRecord[];
  captured: readonly CliCaptureCase[];
  programs?: readonly CliProgramReceipt[];
}

const fail = (message: string): never => { throw new Error(`Invalid official CLI inventory: ${message}`); };
const object = (value: unknown, field: string): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return fail(`${field} must be an object`);
  return value as Record<string, unknown>;
};
const string = (value: unknown, field: string): string => typeof value === "string" ? value : fail(`${field} must be a string`);
const count = (value: unknown, field: string): number =>
  Number.isSafeInteger(value) && (value as number) >= 0 ? value as number : fail(`${field} must be a non-negative integer`);
const boolean = (value: unknown, field: string): boolean => typeof value === "boolean" ? value : fail(`${field} must be a boolean`);
const stringArray = (value: unknown, field: string): string[] => {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) fail(`${field} must be a string array`);
  return [...value as string[]];
};

function recordOf(value: unknown, index: number): CliInventoryRecord {
  const item = object(value, `records[${index}]`);
  const kind = string(item.kind, `records[${index}].kind`) as CliInventoryKind;
  if (!(CLI_INVENTORY_KINDS as readonly string[]).includes(kind)) fail(`records[${index}].kind is unknown`);
  const restoration = string(item.restoration, `records[${index}].restoration`) as CliRestoration;
  if (!(CLI_RESTORATIONS as readonly string[]).includes(restoration)) fail(`records[${index}].restoration is unknown`);
  const edits = count(item.edits, `records[${index}].edits`);
  const envKeys = stringArray(item.envKeys, `records[${index}].envKeys`);
  const outputIsTTY = boolean(item.outputIsTTY, `records[${index}].outputIsTTY`);
  const ignoreCase = boolean(item.ignoreCase, `records[${index}].ignoreCase`);
  const windowsStyleRoot = string(item.windowsStyleRoot, `records[${index}].windowsStyleRoot`);
  if (restoration === "one-shot-build-candidate") {
    if (kind !== "build") fail(`records[${index}] claims build restoration for ${kind}`);
    // Mirror the producer's buildCaptureCapable contract for stored evidence.
    if (edits !== 0 || envKeys.length !== 0 || outputIsTTY || ignoreCase || windowsStyleRoot !== "") {
      fail(`records[${index}] claims build restoration without a plain one-shot environment`);
    }
    const rawArgs = item.args;
    const argv = (Array.isArray(rawArgs) ? rawArgs as string[] : []).map((arg) => arg.toLowerCase());
    const buildFlags = ["-b", "--b", "-build", "--build"];
    const watchFlags = ["-w", "--w", "-watch", "--watch"];
    if (!argv.some((arg) => buildFlags.includes(arg))) {
      fail(`records[${index}] claims build restoration without a build argv`);
    }
    if (argv.some((arg) => watchFlags.includes(arg))) {
      fail(`records[${index}] claims build restoration for a watch invocation`);
    }
  }
  if (restoration === "one-shot-check-candidate") {
    if (kind !== "check") fail(`records[${index}] claims restoration for ${kind}`);
    if (edits !== 0 || envKeys.length !== 0 || outputIsTTY || ignoreCase || windowsStyleRoot !== "") {
      fail(`records[${index}] claims restoration without a plain one-shot check environment`);
    }
  }
  const reason = item.reason === undefined ? undefined : string(item.reason, `records[${index}].reason`);
  if (restoration === "not-supported" && reason === undefined) fail(`records[${index}].reason is required when not supported`);
  const argsPresent = boolean(item.argsPresent, `records[${index}].argsPresent`);
  if (!argsPresent && item.args !== null) fail(`records[${index}] says args absent but carries args`);
  if (argsPresent && item.args === null) fail(`records[${index}] says args present but args are null`);
  return {
    test: string(item.test, `records[${index}].test`),
    scenario: string(item.scenario, `records[${index}].scenario`),
    baseline: string(item.baseline, `records[${index}].baseline`),
    id: string(item.id, `records[${index}].id`),
    baselineId: string(item.baselineId, `records[${index}].baselineId`),
    kind,
    args: argsPresent ? stringArray(item.args, `records[${index}].args`) : null,
    argsPresent,
    cwd: string(item.cwd, `records[${index}].cwd`),
    edits, envKeys, outputIsTTY, ignoreCase, windowsStyleRoot, restoration,
    ...(reason === undefined ? {} : { reason }),
  };
}

function programFileOf(value: unknown, field: string): CliProgramFile {
  const item = object(value, field);
  const sha256 = string(item.sha256, `${field}.sha256`);
  if (!/^[a-f0-9]{64}$/.test(sha256)) fail(`${field}.sha256 must be a lowercase SHA-256`);
  const path = string(item.path, `${field}.path`);
  if (!path.startsWith("/")) fail(`${field}.path must be absolute`);
  return { path, sha256, bytes: count(item.bytes, `${field}.bytes`) };
}

export const PROGRAM_PASSES = ["non-incremental", "incremental", "build", "unobserved", "not-created"] as const;

/**
 * Absolute POSIX file path with no trailing separator, no empty segment and no
 * "." or ".." segment. `posix.normalize` alone is not enough: it keeps "/a/".
 */
function isCanonicalAbsoluteFilePath(path: string): boolean {
  if (!path.startsWith("/") || path.endsWith("/") || path.length < 2) return false;
  if (path.includes("\\") || path.includes("\0")) return false;
  if (path.includes("//")) return false;
  const segments = path.slice(1).split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) return false;
  return posix.normalize(path) === path;
}

function programReceiptOf(value: unknown, index: number, kinds: ReadonlyMap<string, CliInventoryKind>): CliProgramReceipt {
  const item = object(value, `programs[${index}]`);
  const pass = string(item.pass, `programs[${index}].pass`);
  if (!(PROGRAM_PASSES as readonly string[]).includes(pass)) fail(`programs[${index}].pass is unknown`);
  const defaultRaw = item.defaultLibs;
  const testRaw = item.testLibs;
  if (!Array.isArray(defaultRaw) || !Array.isArray(testRaw)) fail(`programs[${index}].defaultLibs/testLibs must be arrays`);
  const reason = item.reason === undefined ? undefined : string(item.reason, `programs[${index}].reason`);
  const sourceFileCount = count(item.sourceFileCount, `programs[${index}].sourceFileCount`);
  const defaultLibs = (defaultRaw as unknown[]).map((file, fileIndex) => programFileOf(file, `programs[${index}].defaultLibs[${fileIndex}]`));
  const testLibs = (testRaw as unknown[]).map((file, fileIndex) => programFileOf(file, `programs[${index}].testLibs[${fileIndex}]`));
  if (pass === "not-created") {
    // Build invocations cannot prove "no Program": the orchestrator creates a
    // Program per buildKindProgram and a failed early exit is only
    // "unobserved". Accepting this claim let stored evidence assert a false
    // environment for builds that did produce Programs.
    const kind = kinds.get(string(item.id, `programs[${index}].id`));
    if (kind === "build" || kind === "watch") {
      fail(`programs[${index}] not-created is not provable for a ${kind} invocation; record unobserved instead`);
    }
  }
  if (pass === "not-created" || pass === "unobserved") {
    // Neither claim may carry files a Program would have loaded; that
    // combination would let a consumer skip the default-lib gap while claiming
    // a concrete environment. `unobserved` additionally must never be read as
    // "no Program existed".
    if (reason === undefined) fail(`programs[${index}] ${pass} receipt needs a reason`);
    if (sourceFileCount !== 0) fail(`programs[${index}] ${pass} receipt cannot have source files`);
    if (defaultLibs.length !== 0 || testLibs.length !== 0) {
      fail(`programs[${index}] ${pass} receipt cannot carry loaded libraries`);
    }
  }
  // `sourceFileCount` counts program.GetSourceFiles(); every library receipt is
  // drawn from that same list. More loaded libraries than source files, or a
  // repeated path, is therefore internally impossible — regardless of class.
  // This single inequality also rejects loaded libraries with a zero count.
  if (defaultLibs.length + testLibs.length > sourceFileCount) {
    fail(`programs[${index}] reports ${defaultLibs.length + testLibs.length} loaded libraries but only ${sourceFileCount} source files`);
  }
  // A loaded library path is an absolute POSIX file path from the official VFS:
  // it must be explicitly well-formed rather than merely `posix.normalize`
  // stable, which alone would accept a trailing separator such as "/a/".
  const seenPaths = new Set<string>();
  for (const [field, list] of [["defaultLibs", defaultLibs], ["testLibs", testLibs]] as const) {
    for (const lib of list) {
      if (!isCanonicalAbsoluteFilePath(lib.path)) {
        fail(`programs[${index}].${field} path is not canonical: ${lib.path}`);
      }
      // Program files are keyed by `tspath.PathKey`, which is exact under a
      // case-sensitive host and folded under a case-insensitive one. Only a
      // case-sensitive session can reach here at all: every one-shot candidate
      // rejects `ignoreCase`, so folding would add an unreachable branch. Exact
      // identity therefore coincides with the pinned Program's own semantics.
      if (seenPaths.has(lib.path)) {
        fail(`programs[${index}] repeats a loaded library path across defaultLibs/testLibs: ${lib.path}`);
      }
      seenPaths.add(lib.path);
    }
  }
  if (pass === "build" && sourceFileCount === 0 && defaultLibs.length === 0 && testLibs.length === 0 && reason === undefined) {
    // A real build can legitimately observe an empty Program (config rejected
    // before any file or library was loaded). That must be labelled, otherwise
    // a fabricated empty receipt is indistinguishable from it and would make
    // the environment check pass vacuously.
    fail(`programs[${index}] build receipt observed no sources and no libraries; its reason must say why`);
  }
  return {
    id: string(item.id, `programs[${index}].id`),
    pass: pass as CliProgramReceipt["pass"],
    sourceFileCount, defaultLibs, testLibs,
    ...(reason === undefined ? {} : { reason }),
  };
}

export function verifyCliInventory(value: unknown, release: OfficialCliRelease = "beta"): CliInventoryEvidence {
  const root = object(value, "evidence");
  const pinned = OFFICIAL_CLI_RELEASES[release];
  if (root.runnerCommit !== pinned.officialCorpusCommit) fail(`runnerCommit is not the pinned ${release} commit`);
  if (root.release !== undefined && root.release !== release) fail(`release is not ${release}`);
  if (root.typescriptVersion !== undefined && root.typescriptVersion !== pinned.npmVersion) fail(`typescriptVersion is not ${pinned.npmVersion}`);
  if (release === "rc" && (root.release !== "rc" || root.typescriptVersion !== pinned.npmVersion)) {
    fail("RC evidence must declare its release and TypeScript version");
  }
  const probeSha256 = root.probeSha256 === undefined ? undefined : string(root.probeSha256, "probeSha256");
  const probeTemplateSha256 = root.probeTemplateSha256 === undefined ? undefined : string(root.probeTemplateSha256, "probeTemplateSha256");
  for (const [field, value] of [["probeSha256", probeSha256], ["probeTemplateSha256", probeTemplateSha256]] as const) {
    if (value !== undefined && !/^[a-f0-9]{64}$/.test(value)) fail(`${field} must be a lowercase SHA-256`);
  }
  if (release === "rc" && (probeSha256 === undefined || probeTemplateSha256 === undefined)) {
    fail("RC evidence must identify the effective probe and its checked-in template");
  }
  if (!Array.isArray(root.records)) fail("records must be an array");
  const records = (root.records as unknown[]).map(recordOf);
  const ids = new Set<string>();
  for (const record of records) {
    if (record.id.length === 0) fail("record ID is empty");
    if (ids.has(record.id)) fail(`duplicate invocation ID ${record.id}`);
    ids.add(record.id);
    if (record.baselineId.length === 0) fail(`${record.id} has an empty baselineId`);
  }
  const capturedRaw = root.captured === undefined ? [] : root.captured;
  if (!Array.isArray(capturedRaw)) fail("captured must be an array");
  const captured = (capturedRaw as unknown[]).map(captureOf);
  const captureIds = new Set<string>();
  for (const capture of captured) {
    if (captureIds.has(capture.id)) fail(`duplicate captured ID ${capture.id}`);
    captureIds.add(capture.id);
    const record = records.find(({ id }) => id === capture.id);
    if (record === undefined ||
        (record.restoration !== "one-shot-check-candidate" && record.restoration !== "one-shot-build-candidate")) {
      return fail(`captured ID ${capture.id} is not a one-shot candidate`);
    }
    if (capture.build === true && record.restoration !== "one-shot-build-candidate") {
      fail(`captured ID ${capture.id} is a build capture but the record is not a build candidate`);
    }
    if (capture.build !== true && record.restoration !== "one-shot-check-candidate") {
      fail(`captured ID ${capture.id} is a check capture but the record is not a check candidate`);
    }
    // A capture must belong to exactly the record with the same invocation ID.
    // Do not permit splicing another case's baseline relation or argv into it.
    if (capture.baselineId !== record.baselineId) {
      fail(`capture ${capture.id} baselineId ${capture.baselineId} does not match record ${record.baselineId}`);
    }
    if (!sameArgs(capture.args, record.args)) {
      fail(`capture ${capture.id} args do not exactly match the record`);
    }
    if (record.cwd !== "" && capture.cwd !== record.cwd) {
      fail(`capture ${capture.id} cwd ${capture.cwd} does not match record ${record.cwd}`);
    }
  }
  const sourcesRaw = root.sources;
  const sources = sourcesRaw === undefined ? undefined : (() => {
    if (!Array.isArray(sourcesRaw)) return fail("sources must be an array");
    const parsed = (sourcesRaw as unknown[]).map((entry, index) => {
      const item = object(entry, `sources[${index}]`);
      const path = string(item.path, `sources[${index}].path`);
      const sha256 = string(item.sha256, `sources[${index}].sha256`);
      if (!/^[a-f0-9]{64}$/.test(sha256)) fail(`sources[${index}].sha256 must be a lowercase SHA-256`);
      if (path.startsWith("/") || path.includes("\\") || path.includes("..")) fail(`sources[${index}].path is not checkout-relative`);
      return { path, sha256 };
    });
    if (new Set(parsed.map(({ path }) => path)).size !== parsed.length) fail("sources paths contain duplicates");
    // The upstream observer files are fixed inputs of the build recipe. The
    // capture probe is appended by the producer after this verification, so it
    // is checked by the build authority, not here.
    for (const path of CLI_OBSERVER_SOURCES) {
      const source = parsed.find((entry) => entry.path === path);
      if (source === undefined) fail(`sources is missing a required observer source: ${path}`);
      if (release === "rc" && source!.sha256 !== CLI_SOURCE_HASHES.rc[path]) fail(`sources has the wrong RC blob hash: ${path}`);
    }
    const extra = parsed.filter((entry) => !(CLI_OBSERVER_SOURCES as readonly string[]).includes(entry.path) && entry.path !== PROBE_RELATIVE);
    if (extra.length > 0) fail(`sources names files outside the capture recipe: ${extra[0]!.path}`);
    if (release === "rc" && parsed.find((entry) => entry.path === PROBE_RELATIVE)?.sha256 !== probeTemplateSha256) {
      fail("sources does not contain the checked-in RC probe template hash");
    }
    return parsed;
  })();
  // Build receipts below must be backed by a declared build observer; defer the
  // check until receipts are parsed.
  const observedDeclared = new Set<string>();
  const observedRaw = root.observedPasses;
  const observedPasses = observedRaw === undefined ? undefined : stringArray(observedRaw, "observedPasses");
  if (observedPasses !== undefined) {
    const known = new Set<string>(PROGRAM_PASSES);
    for (const pass of observedPasses) {
      if (!known.has(pass) || pass === "unobserved" || pass === "not-created") fail(`observedPasses contains an invalid observer pass: ${pass}`);
    }
    // Build comparability depends on the build observer existing; a list that
    // omits it while build receipts are present is not authority.
    for (const pass of observedPasses) observedDeclared.add(pass);
  }
  const programsRaw = root.programs;
  const programs = programsRaw === undefined ? [] : Array.isArray(programsRaw)
    ? (programsRaw as unknown[]).map((entry, index) =>
        programReceiptOf(entry, index, new Map(records.map((record) => [record.id, record.kind]))))
    : fail("programs must be an array");
  // Multiple created-Program receipts are legitimate (a case with edits builds
  // several Programs). `not-created` is a single factual claim for the whole
  // invocation, so it must be unique and must not be mixed with created passes.
  const receiptPasses = new Map<string, Set<string>>();
  for (const program of programs) {
    if (!ids.has(program.id)) fail(`program receipt ${program.id} has no invocation record`);
    const passes = receiptPasses.get(program.id) ?? new Set<string>();
    passes.add(program.pass);
    receiptPasses.set(program.id, passes);
  }
  for (const [id, passes] of receiptPasses) {
    // `not-created` and `unobserved` are single whole-invocation claims; they
    // cannot coexist with an observed Program or be repeated.
    for (const exclusive of ["not-created", "unobserved"] as const) {
      if (!passes.has(exclusive)) continue;
      if (passes.size > 1) fail(`program receipts for ${id} mix ${exclusive} with an observed Program`);
      if (programs.filter((program) => program.id === id).length !== 1) fail(`duplicate ${exclusive} receipt for ${id}`);
    }
  }
  if (programsForKinds(programs, records, "build").length > 0 && !observedDeclared.has("build")) {
    fail("build receipts require observedPasses to include the build observer");
  }
  return { runnerCommit: pinned.officialCorpusCommit, records, captured,
    ...(root.release === undefined ? {} : { release }),
    ...(root.typescriptVersion === undefined ? {} : { typescriptVersion: pinned.npmVersion }),
    ...(probeSha256 === undefined ? {} : { probeSha256 }),
    ...(probeTemplateSha256 === undefined ? {} : { probeTemplateSha256 }),
    ...(sources === undefined ? {} : { sources }),
    ...(observedPasses === undefined ? {} : { observedPasses }),
    ...(programsRaw === undefined ? {} : { programs }) };
}

/** Receipts that belong to invocations of the given kinds. */
function programsForKinds(programs: readonly CliProgramReceipt[], records: readonly CliInventoryRecord[],
  ...kinds: readonly CliInventoryKind[]): CliProgramReceipt[] {
  const ids = new Set(records.filter((record) => kinds.includes(record.kind)).map((record) => record.id));
  return programs.filter((program) => ids.has(program.id));
}

function sameArgs(a: readonly string[] | null, b: readonly string[] | null): boolean {
  if (a === null || b === null) return a === b;
  return a.length === b.length && a.every((arg, index) => arg === b[index]);
}

function captureFileOf(value: unknown, index: number): CliCaptureFile {
  const item = object(value, `captured.files[${index}]`);
  const path = string(item.path, `captured.files[${index}].path`);
  if (!path.startsWith("/") || path.includes("\\") || path.includes("\0")) fail(`captured file path must be an official absolute POSIX path: ${path}`);
  const hasContent = typeof item.content === "string";
  const hasSymlink = typeof item.symlink === "string";
  if (hasContent === hasSymlink) fail(`captured file ${path} must be either regular content or a symlink`);
  return {
    path,
    ...(hasContent ? { content: item.content as string } : { symlink: item.symlink as string }),
  };
}

function captureOf(value: unknown, index: number): CliCaptureCase {
  const item = object(value, `captured[${index}]`);
  const filesRaw = item.files;
  if (!Array.isArray(filesRaw)) fail(`captured[${index}].files must be an array`);
  const files = (filesRaw as unknown[]).map(captureFileOf);
  const paths = new Set(files.map(({ path }) => path));
  if (paths.size !== files.length) fail(`captured[${index}] has duplicate file paths`);
  const cwd = string(item.cwd, `captured[${index}].cwd`);
  if (cwd !== "" && (!cwd.startsWith("/") || cwd.includes("\\"))) fail(`captured[${index}].cwd must be empty (runner default) or an absolute POSIX directory`);
  const args = item.args === null ? null : stringArray(item.args, `captured[${index}].args`);
  const output = string(item.output, `captured[${index}].output`);
  const status = count(item.status, `captured[${index}].status`);
  const diagnostics = item.diagnostics === undefined ? undefined : count(item.diagnostics, `captured[${index}].diagnostics`);
  if (diagnostics !== undefined && (status !== 0 || output !== "" || diagnostics !== 0)) fail(`captured[${index}] zero-diagnostic evidence requires status 0, empty output, and count 0`);
  const build = item.build === undefined ? false : boolean(item.build, `captured[${index}].build`);
  if (build) {
    const argv = (args ?? []).map((arg) => arg.toLowerCase());
    if (!argv.some((arg) => ["-b", "--b", "-build", "--build"].includes(arg))) {
      fail(`captured[${index}] claims a build capture without a build argv`);
    }
    if (argv.some((arg) => ["-w", "--w", "-watch", "--watch"].includes(arg))) {
      fail(`captured[${index}] build capture carries a watch argv`);
    }
  }
  let postFiles: CliCaptureFile[] | undefined;
  if (item.postFiles !== undefined) {
    if (!build) fail(`captured[${index}].postFiles requires build=true`);
    if (!Array.isArray(item.postFiles)) fail(`captured[${index}].postFiles must be an array`);
    postFiles = (item.postFiles as unknown[]).map(captureFileOf);
    const postPaths = new Set(postFiles.map(({ path }) => path));
    if (postPaths.size !== postFiles.length) fail(`captured[${index}].postFiles has duplicate file paths`);
  }
  return {
    test: string(item.test, `captured[${index}].test`),
    id: string(item.id, `captured[${index}].id`),
    baselineId: string(item.baselineId, `captured[${index}].baselineId`),
    ...(build ? { build: true } : {}),
    ...(postFiles === undefined ? {} : { postFiles: postFiles.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0) }),
    files: files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
    cwd,
    args,
    output,
    status,
    ...(diagnostics === undefined ? {} : { diagnostics }),
  };
}

export const CLI_CAPTURE_POLICIES = [
  "restorable-now",
  "needs-project-root-rebase",
  "no-pre-execution-vfs",
  "help-or-version-output",
  "failed-promise-check",
  "unsupported-command",
] as const;
export type CliCapturePolicy = typeof CLI_CAPTURE_POLICIES[number];

/**
 * Decide whether a captured official case is a complete ProjectInput now.
 * The decision only uses captured evidence: files present before execution,
 * raw cwd/argv/status. Help/version/init output is not a type check; absolute
 * cwd or a project invocation under the official virtual root needs rebasing
 * before it can be called complete.
 */
export function capturePolicy(capture: CliCaptureCase): { policy: CliCapturePolicy; reason?: string } {
  if (capture.test !== "captured-official-cli") return { policy: "unsupported-command", reason: "capture test marker is not the official runner marker" };
  if (capture.status < 0 || capture.status > 2) return { policy: "unsupported-command", reason: `official runner status ${capture.status} is not a completed check` };
  if (capture.files.length === 0) return { policy: "no-pre-execution-vfs", reason: "official runner had no pre-execution VFS input; do not reuse generated outputs" };
  const args = (capture.args ?? []).map((arg) => arg.toLowerCase());
  if (args.some((arg) => arg === "--help" || arg === "--all" || arg === "-h" || arg === "--version" || arg === "--init" || arg === "--showconfig" || arg === "--build" || arg === "--watch")) {
    return { policy: "help-or-version-output", reason: "official command requests help, version, init, showConfig, build or watch output, not a type check" };
  }
  if (!args.length) return { policy: "needs-project-root-rebase", reason: "official runner relies on its default cwd; project invocation needs an explicit rebased config path" };
  if (args.some((arg) => arg === "-p" || arg === "--project")) return { policy: "needs-project-root-rebase", reason: "official project invocation uses the virtual root; rebase config path before materialization" };
  if (!capture.cwd.startsWith("/")) return { policy: "needs-project-root-rebase", reason: "official cwd is not an absolute virtual path" };
  if ((capture.args ?? []).some((arg) => arg.startsWith("/"))) {
    return { policy: "needs-project-root-rebase", reason: "official argv contains an absolute virtual path; rebase it before materialization" };
  }
  if (capture.status !== 0 || capture.output !== "") {
    return { policy: "failed-promise-check", reason: `official run ended with status ${capture.status} or nonempty output; it is not a clean pass fixture` };
  }
  if ((capture.args ?? []).some((arg) => arg === "--runExternalCode")) {
    return { policy: "unsupported-command", reason: "official case needs the runner's in-process content-mapper host; the real CLI does not load it" };
  }
  if (capture.diagnostics !== 0) {
    return { policy: "failed-promise-check", reason: "official runner did not supply direct zero-diagnostic evidence for this clean case" };
  }
  const cwdPrefix = capture.cwd.replace(/\/$/, "");
  if (capture.files.some((file) => file.path !== cwdPrefix && !file.path.startsWith(`${cwdPrefix}/`))) {
    return { policy: "needs-project-root-rebase", reason: "pre-execution VFS contains files outside the official cwd; rebase a wider root first" };
  }
  if (capture.files.some((file) => file.path.startsWith("/home/src/tslibs/") || file.path.startsWith("/.lib/"))) {
    return { policy: "unsupported-command", reason: "pre-execution VFS includes a runner-provided library path that is not part of the case" };
  }
  return { policy: "restorable-now" };
}

export interface CliInventorySummary {
  /** Actual Go subtest invocations, not unique baseline names. */
  records: number;
  /** Distinct baseline folder/scenario keys; fewer than records when shared. */
  baselineIds: number;
  /** Baseline keys used by more than one invocation; not coalesced. */
  sharedBaselineIds: number;
  /** Extra invocations beyond one per baseline key. */
  sharedInvocationDelta: number;
  restorable: number;
  captured: number;
  programs: number;
  programsWithDefaultLibs: number;
  programsNotCreated: number;
  capturePolicies: Record<CliCapturePolicy, number>;
  byKind: Record<CliInventoryKind, number>;
  byRestoration: Record<CliRestoration, number>;
  byUnrestoredReason: Record<string, number>;
  notable: { test: string; id: string; kind: CliInventoryKind; reason: string }[];
}

export function summarizeCliInventory(evidence: CliInventoryEvidence): CliInventorySummary {
  const byKind: Record<CliInventoryKind, number> = { check: 0, build: 0, watch: 0 };
  const byRestoration: Record<CliRestoration, number> = { "one-shot-check-candidate": 0, "one-shot-build-candidate": 0, "not-supported": 0 };
  const byUnrestoredReason: Record<string, number> = {};
  const notable: CliInventorySummary["notable"] = [];
  for (const record of evidence.records) {
    byKind[record.kind]++;
    byRestoration[record.restoration]++;
    if (record.restoration === "not-supported") {
      const reason = record.reason ?? "unspecified";
      byUnrestoredReason[reason] = (byUnrestoredReason[reason] ?? 0) + 1;
      if (notable.length < 12) notable.push({ test: record.test, id: record.id, kind: record.kind, reason });
    }
  }
  const baselineCounts = new Map<string, number>();
  for (const record of evidence.records) baselineCounts.set(record.baselineId, (baselineCounts.get(record.baselineId) ?? 0) + 1);
  const sharedBaselineIds = [...baselineCounts.values()].filter((count) => count > 1).length;
  return {
    records: evidence.records.length,
    baselineIds: baselineCounts.size,
    sharedBaselineIds,
    sharedInvocationDelta: evidence.records.length - baselineCounts.size,
    restorable: byRestoration["one-shot-check-candidate"] + byRestoration["one-shot-build-candidate"],
    captured: evidence.captured.length,
    programs: (evidence.programs ?? []).length,
    programsWithDefaultLibs: (evidence.programs ?? []).filter((program) => program.defaultLibs.length > 0).length,
    programsNotCreated: (evidence.programs ?? []).filter((program) => program.pass === "not-created").length,
    capturePolicies: Object.fromEntries(CLI_CAPTURE_POLICIES.map((policy) => [policy, evidence.captured.filter((capture) => capturePolicy(capture).policy === policy).length])) as Record<CliCapturePolicy, number>,
    byKind, byRestoration, byUnrestoredReason, notable,
  };
}

/** Child environment: deterministic pinned checkout cwd and no network modules. */
export function probeEnv(corpusRoot: string, output: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    GOTOOLCHAIN: "local",
    GOWORK: "off",
    GOCACHE: process.env.GOCACHE ?? join(tmpdir(), "tsc-compa-go-build"),
    GOPATH: process.env.GOPATH ?? join(tmpdir(), "tsc-compa-go-path"),
    PWD: join(corpusRoot, "tsc"),
    TSC_CLI_INVENTORY_OUT: output,
  };
}

export function cliProbeSource(release: OfficialCliRelease): { template: string; effective: string } {
  const template = readFileSync(PROBE_SOURCE, "utf8");
  if (release === "beta") return { template, effective: template };
  let effective = template.replace(
    `cliInventoryRunnerCommit = "${OFFICIAL_CLI_RELEASES.beta.officialCorpusCommit}"`,
    `cliInventoryRunnerCommit = "${OFFICIAL_CLI_RELEASES.rc.officialCorpusCommit}"`,
  );
  for (const path of CLI_OBSERVER_SOURCES) {
    effective = effective.replace(CLI_SOURCE_HASHES.beta[path]!, CLI_SOURCE_HASHES.rc[path]!);
  }
  if (effective === template || !effective.includes(`cliInventoryRunnerCommit = "${OFFICIAL_CLI_RELEASES.rc.officialCorpusCommit}"`) ||
      CLI_OBSERVER_SOURCES.some((path) => !effective.includes(CLI_SOURCE_HASHES.rc[path]!))) {
    throw new Error("RC probe specialization failed");
  }
  return { template, effective };
}

/**
 * Instrument the pinned tsctests package through Go -overlay. The hook is a
 * single line in the shared `tscInput.run` method; scenario construction and
 * filtering remain official runner code. Watch/build classification uses the
 * runner's own baseline-folder logic, not a guessed test name pattern.
 */
export async function runCliProbe(
  corpusRoot: string,
  output = join(tmpdir(), `tsc-cli-inventory-${process.pid}.json`),
  goBinary = process.env.GO_BIN ?? "go",
  release: OfficialCliRelease = "beta",
): Promise<CliInventoryEvidence> {
  const pinned = OFFICIAL_CLI_RELEASES[release];
  const outputPath = resolve(output);
  mkdirSync(dirname(outputPath), { recursive: true });
  const head = spawnSync("git", ["-C", corpusRoot, "rev-parse", "HEAD"], { encoding: "utf8", timeout: 10_000 });
  if (head.status !== 0 || head.stdout.trim() !== pinned.officialCorpusCommit) {
    throw new Error(`corpus checkout HEAD ${head.stdout.trim()} is not pinned ${pinned.officialCorpusCommit}`);
  }
  const tsctests = join(corpusRoot, "tsc/internal/execute/tsctests");
  const probe = join(tsctests, "zz_official_cli_inventory_probe_test.go");
  const executeTsc = join(corpusRoot, "tsc/internal/execute/tsc.go");
  const buildTask = join(corpusRoot, "tsc/internal/execute/build/buildtask.go");
  const overlayDir = mkdtempSync(join(tmpdir(), "tsc-cli-inventory-overlay-"));
  const overlayPath = join(overlayDir, "overlay.json");
  const runnerSource = join(overlayDir, "runner.go");
  const testmainSource = join(overlayDir, "testmain_test.go");
  const executeSource = join(overlayDir, "execute-tsc.go");
  const buildTaskSource = join(overlayDir, "buildtask.go");
  const probeSource = join(overlayDir, "official_cli_inventory_probe_test.go");
  try {
    const runner = readFileSync(join(tsctests, "runner.go"), "utf8");
    const testmain = readFileSync(join(tsctests, "testmain_test.go"), "utf8");
    const execute = readFileSync(executeTsc, "utf8");
    const build = readFileSync(buildTask, "utf8");
    const actualSources = new Map(CLI_OBSERVER_SOURCES.map((path) => [path, sha256(readFileSync(join(corpusRoot, path)))]));
    for (const [path, actual] of actualSources) {
      if (actual !== CLI_SOURCE_HASHES[release][path]) throw new Error(`pinned ${release} source hash differs: ${path}`);
    }
    if ((runner.match(/func \(test \*tscInput\) run\(t \*testing\.T, scenario string\) \{/g) ?? []).length !== 1) {
      throw new Error("pinned runner.go entry point changed");
    }
    const programConstructor = release === "rc" ? /\bprogram, err := compiler\.NewProgram\(ctx, compiler\.ProgramOptions\{/g
      : /\bprogram := compiler\.NewProgram\(compiler\.ProgramOptions\{/g;
    if ((execute.match(programConstructor) ?? []).length !== 2) {
      throw new Error("pinned execute/tsc.go Program construction count changed");
    }
    if ((testmain.match(/\bm\.Run\(\)/g) ?? []).length !== 1) throw new Error("pinned testmain_test.go entry point changed");
    const hookedRunner = runner
      .replace(
        "func (test *tscInput) run(t *testing.T, scenario string) {\n\tt.Helper()\n\tt.Run(test.getBaselineSubFolder()+\"/\"+test.subScenario, func(t *testing.T) {\n\t\tt.Parallel()\n",
        "func (test *tscInput) run(t *testing.T, scenario string) {\n\tt.Helper()\n\tt.Run(test.getBaselineSubFolder()+\"/\"+test.subScenario, func(t *testing.T) {\n\t\tt.Parallel()\n\t\trecordCliInventory(t, test, scenario)\n",
      )
      .replace(
        "result := test.executeCommand(ctx, sys, baselineBuilder, test.commandLineArgs)\n",
        "recordCliInput(t, test, sys)\n\t\tresult := test.executeCommand(ctx, sys, baselineBuilder, test.commandLineArgs)\n\t\trecordCliOutput(t, test, sys, result)\n",
      );
    if (hookedRunner === runner || (hookedRunner.match(/recordCliInventory\(t, test, scenario\)/g) ?? []).length !== 1 ||
        (hookedRunner.match(/recordCliInput\(t, test, sys\)/g) ?? []).length !== 1 ||
        (hookedRunner.match(/recordCliOutput\(t, test, sys, result\)/g) ?? []).length !== 1) throw new Error("runner.go hook insertion failed");
    const hookedTestmain = testmain
      .replace("import (\n", "import (\n\t\"os\"\n")
      .replace(/\bm\.Run\(\)/, "code := m.Run()\n\twriteCliInventory()\n\tos.Exit(code)");
    if (!hookedTestmain.includes("writeCliInventory()")) throw new Error("testmain_test.go hook insertion failed");
    // The ordinary (non-incremental) command-line path never calls
    // CommandLineTesting.OnProgram. Observe its Program immediately after
    // construction; this only reads source file names and bytes.
    const nonIncrementalHook = "\tif testing != nil {\n\t\tif observer, ok := testing.(interface{ OnNonIncrementalProgram(*compiler.Program) }); ok {\n\t\t\tobserver.OnNonIncrementalProgram(program)\n\t\t}\n\t}\n";
    const nonIncrementalAnchor = "\tcompileTimes.ParseTime = sys.Now().Sub(parseStart)\n\tif contentMapperHost != nil {";
    const hookedExecute = execute
      .replace(
        nonIncrementalAnchor,
        "\tcompileTimes.ParseTime = sys.Now().Sub(parseStart)\n" + nonIncrementalHook + "\tif contentMapperHost != nil {",
      )
      .replace(
        "\tif testing != nil {\n\t\ttesting.OnProgram(incrementalProgram)\n\t}",
        "\tif testing != nil {\n\t\ttesting.OnProgram(incrementalProgram)\n\t\tif observer, ok := testing.(interface{ OnIncrementalProgram(*compiler.Program) }); ok {\n\t\t\tobserver.OnIncrementalProgram(incrementalProgram.GetProgram())\n\t\t}\n\t}",
      );
    if (hookedExecute === execute ||
        (hookedExecute.match(/OnNonIncrementalProgram/g) ?? []).length !== 2 ||
        (hookedExecute.match(/OnIncrementalProgram/g) ?? []).length !== 2) {
      throw new Error("execute/tsc.go Program observer hook insertion failed");
    }
    // The build orchestrator calls the pre-existing TestSys.OnProgram from
    // BuildTask.report for every buildKindProgram. Observe right after it;
    // this changes no build semantics and records the actual Program libs.
    const buildAnchor = "\tcase buildKindProgram:\n\t\tif orchestrator.opts.Testing != nil {\n\t\t\torchestrator.opts.Testing.OnProgram(t.result.program)\n\t\t}\n";
    const buildHook = "\t\tif orchestrator.opts.Testing != nil {\n\t\t\tif observer, ok := orchestrator.opts.Testing.(interface{ OnBuildProgram(*incremental.Program) }); ok {\n\t\t\t\tobserver.OnBuildProgram(t.result.program)\n\t\t\t}\n\t\t}\n";
    const hookedBuild = build.replace(buildAnchor, buildAnchor + buildHook);
    if (hookedBuild === build || (hookedBuild.match(/OnBuildProgram/g) ?? []).length !== 2) {
      throw new Error("pinned build/buildtask.go Program observer hook insertion failed");
    }
    const probeText = cliProbeSource(release);
    writeFileSync(runnerSource, hookedRunner);
    writeFileSync(testmainSource, hookedTestmain);
    writeFileSync(executeSource, hookedExecute);
    writeFileSync(buildTaskSource, hookedBuild);
    writeFileSync(probeSource, probeText.effective);
    writeFileSync(overlayPath, JSON.stringify({ Replace: {
      [join(tsctests, "runner.go")]: runnerSource,
      [join(tsctests, "testmain_test.go")]: testmainSource,
      [executeTsc]: executeSource,
      [buildTask]: buildTaskSource,
      [probe]: probeSource,
    } }));
    const result = await new Promise<{ code: number | null; stdout: string; stderr: string }>((done) => {
      const child = spawn(goBinary, ["test", `-overlay=${overlayPath}`, "./internal/execute/tsctests", "-count=1", "-timeout=30m"], {
        cwd: join(corpusRoot, "tsc"), env: probeEnv(corpusRoot, outputPath),
      });
      let stdout = "", stderr = "";
      child.stdout?.on("data", (chunk: Buffer) => { stdout += chunk.toString(); });
      child.stderr?.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });
      child.on("error", (error: Error) => done({ code: null, stdout, stderr: `${stderr}${String(error)}` }));
      child.on("close", (code: number | null) => done({ code, stdout, stderr }));
    });
    if (result.code !== 0) throw new Error(`tsctests inventory probe failed: ${result.stderr || result.code}\n${result.stdout.slice(-4000)}`);
    if (!existsSync(outputPath)) throw new Error(`tsctests inventory probe produced no output: ${result.stdout}${result.stderr}`);
    const observed = verifyCliInventory({ ...JSON.parse(readFileSync(outputPath, "utf8")),
      release,
      typescriptVersion: pinned.npmVersion,
      probeSha256: sha256(probeText.effective),
      probeTemplateSha256: sha256(probeText.template),
    }, release);
    return { ...observed,
      sources: [...(observed.sources ?? []), {
        path: PROBE_RELATIVE, sha256: sha256(probeText.template),
      }] };
  } finally {
    if (process.env.TSC_CLI_KEEP_OVERLAY === undefined) {
      rmSync(overlayDir, { recursive: true, force: true });
      rmSync(join(tmpdir(), `tsc-cli-inventory-${process.pid}.json`), { force: true });
    } else console.error(`overlay kept at ${overlayDir}`);
  }
}

async function main(): Promise<void> {
  const positional: string[] = [];
  let release: OfficialCliRelease = "beta";
  const args = process.argv.slice(2);
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!;
    if (arg === "--release") release = officialCliRelease(args[++index] ?? "");
    else if (arg.startsWith("--")) throw new Error(`Unknown option: ${arg}`);
    else positional.push(arg);
  }
  const [command = "generate", corpus = "reference/corpus", output = release === "rc" ? DEFAULT_RC_OUTPUT : DEFAULT_OUTPUT, extra] = positional;
  if ((command !== "generate" && command !== "verify") || extra !== undefined) {
    throw new Error("Usage: official-cli-inventory.ts generate|verify [corpus] [output] [--release beta|rc]");
  }
  if (command === "verify") {
    const evidence = verifyCliInventory(JSON.parse(readFileSync(resolve(output), "utf8")), release);
    process.stdout.write(`${JSON.stringify(summarizeCliInventory(evidence), null, 2)}\n`);
    return;
  }
  const rawOutput = join(tmpdir(), `tsc-cli-inventory-raw-${process.pid}.json`);
  const evidence = await runCliProbe(resolve(corpus), rawOutput, process.env.GO_BIN ?? "go", release);
  try {
    const annotated = { ...evidence, captured: evidence.captured.map((capture) => ({ ...capture, ...capturePolicy(capture) })) };
    mkdirSync(dirname(resolve(output)), { recursive: true });
    writeFileSync(resolve(output), `${JSON.stringify(annotated, null, 2)}\n`);
    process.stdout.write(`${JSON.stringify({ output: resolve(output), release, sha256: sha256(JSON.stringify(annotated)), ...summarizeCliInventory(evidence) }, null, 2)}\n`);
  } finally {
    if (process.env.TSC_CLI_KEEP_RAW === undefined) rmSync(rawOutput, { force: true });
  }
}

if (import.meta.main) await main();
