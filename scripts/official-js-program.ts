// Capture and verify the exact Program input at the pinned official JavaScript
// compiler runner's `compileFiles` boundary.
//
// Usage:
//   bun scripts/official-js-program.ts capture <5.9.3|6.0.3> <runner-root> <output> \
//     [--inventory=PATH] [--grep=REGEX] [--phases] [--shard=INDEX/TOTAL]
//   bun scripts/official-js-program.ts verify <input.json> [<pinned-checkout> <executed-inventory.json>]
//
// Capture loads the pinned bundle from disk, wraps `Compiler.compileFiles` (and
// `doErrorBaseline`) at runtime, and records the document tree, roots, options,
// cwd, links, and the official comparison result for each instance. It does not
// translate any option into TS7 `RawCompilerOptions`: the JavaScript compiler's
// numeric values are release-specific. --phases additionally observes the
// pinned JS compiler internals in memory and never changes the runner files.
//
// A full or sharded capture uses the inventory to reconcile each planned ID.
// Missing records, duplicates, and failed baselines are retained as explicit gaps.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  OFFICIAL_JS_CORPORA, baselineStem, configuredNameOf, settingsFromLabel, verifyOfficialJsInventory,
  type OfficialJsInventory, type OfficialJsVersion,
} from "../src/official-js-inventory.ts";
import {
  buildOfficialJsProgramInput, officialRootPlan, verifyOfficialJsProgramInput, verifyRootPlan,
  type OfficialJsProgramDiagnostic, type OfficialJsProgramInput, type RawOfficialJsProgramInput,
} from "../src/official-js-program.ts";
import { sha256 } from "../src/provenance.ts";
import { officialJsProgramShard, officialJsProgramSuiteTitle } from "../src/official-js-program-shard.ts";
import { readOfficialDiagnostics } from "../src/official-diagnostics.ts";
import { decodeCaseText } from "../src/discover.ts";
import { verifyDocumentsAgainstExecution } from "./reconcile-official-js-program.ts";

export const PROGRAM_CAPTURE_SOURCE = new URL("./fixtures/official-js-program-capture.mjs", import.meta.url).pathname;
export const PROGRAM_CONFIG = { light: true, runners: ["compiler"], runUnitTests: false } as const;

export interface ProgramCompileCall {
  suiteTitle: string;
  phases?: unknown;
  testTitle: string;
  compileRoots: string[];
  inputFiles: { unitName: string; sha256: string; fileOptions: Record<string, string> }[];
  otherFiles: { unitName: string; sha256: string; fileOptions: Record<string, string> }[];
  harnessSettings: Record<string, string>;
  rawCompilerOptions: Record<string, unknown> | null;
  currentDirectory: string | null;
  vfsCwd: string;
  runnerSymlinks: { path: string; target: string }[];
  documentSymlinks: { path: string; target: string }[];
  documents: { unitName: string; content: string; fileOptions?: Record<string, string> }[];
  observedTree?: { path: string; sha256: string }[];
  inputObservationGap?: string;
  observedLinks?: { path: string; target: string }[];
  rawConfigFile?: { fileName: string; sha256: string; length: number } | null;
  effectiveConfigFile?: { fileName: string; sha256: string; length: number } | null;
  caseSensitive?: boolean;
  hostMounts?: { path: string; source: string; files: string[]; treeSha256: string | null }[];
  effectiveOptions: Record<string, unknown> | null;
  programRootFiles: string[] | null;
  programSourceNames: string[] | null;
  fullTitle: string;
  baseline: { configuredName: string; diagnostics: OfficialJsProgramDiagnostic[]; configDocument?: { unitName: string; text: string }; configInput?: RawOfficialJsProgramInput["configInput"] } | null;
  baselinePassed: boolean;
  baselineFailure: string | null;
}

export interface ProgramCapture {
  schema: string;
  version: number;
  runner: { root: string; entry: string; packageVersion: string; instrumentation: string; observedRunnerSha256?: string };
  registration: { describeCalls: number; itCalls: number; errors: unknown[] };
  mocha: { stats: unknown; passes: string[]; failures: { fullTitle: string; message: string | null }[] };
  loadError: string | null;
  runError: string | null;
  records: ProgramCompileCall[];
}

const CASE_SUITE = /^(?:compiler|conformance) tests for (tests\/cases\/(?:compiler|conformance)\/[^()]+\.tsx?)(?: \((@[a-z][a-zA-Z0-9_]*: .+?(?:, @[a-z][a-zA-Z0-9_]*: .+?)*)\))?$/;
const CORRECT_ERRORS = "Correct errors for ";

export function sourceAndLabelOf(title: string): { source: string; label: string } {
  const match = CASE_SUITE.exec(title);
  if (match === null) throw new Error(`not an official case suite title: ${title}`);
  return { source: match[1]!.replace(/^tests\/cases\//, ""), label: match[2] ?? "" };
}

interface InventoryEntry {
  id: string;
  source: string;
  label: string;
  suite: string;
}

function inventoryEntries(path: string, version: OfficialJsVersion): InventoryEntry[] {
  const inventory = verifyOfficialJsInventory(JSON.parse(readFileSync(path, "utf8")));
  if (inventory.authority.corpus.version !== version) throw new Error(`inventory ${path} is for ${inventory.authority.corpus.version}, expected ${version}`);
  return inventory.entries.map((entry) => ({ id: entry.id, source: entry.source, label: entry.configuration.label, suite: entry.suite }));
}

function readCapture(path: string, version: OfficialJsVersion): ProgramCapture {
  const parsed = JSON.parse(readFileSync(path, "utf8")) as ProgramCapture;
  if (parsed.schema !== "tsc-compa-official-js-program-raw" || parsed.version !== 1) throw new Error("unexpected program capture schema");
  if (parsed.loadError !== null) throw new Error(`official runner failed to load: ${parsed.loadError}`);
  if (parsed.runError !== null) throw new Error(`official runner failed while executing: ${parsed.runError}`);
  if (!Array.isArray(parsed.registration.errors) || parsed.registration.errors.length > 0) throw new Error("official runner registered suites with errors");
  if (parsed.runner.packageVersion !== version) throw new Error(`capture version ${parsed.runner.packageVersion} does not match ${version}`);
  if (!Array.isArray(parsed.records)) throw new Error("program capture has no records");
  return parsed;
}

function baselineReference(referenceRoot: string, source: string, label: string) {
  const stem = baselineStem(source, label);
  const errorsPath = `${stem}.errors.txt`;
  if (existsSync(join(referenceRoot, errorsPath))) {
    return { path: errorsPath, sha256: sha256(readFileSync(join(referenceRoot, errorsPath))) };
  }
  return { path: null, sha256: null };
}

/**
 * Convert one raw capture record into validated evidence. Any mismatch between
 * what the runner said it selected and what it actually delivered aborts.
 */
export function recordToInput(record: ProgramCompileCall, runnerRoot: string, referenceRoot: string,
  version: OfficialJsVersion, commit: string, runnerSha256: string): RawOfficialJsProgramInput {
  // The Program is constructed in the suite's `before` hook, so the active
  // title is not the later `Correct errors` test. The suite title, configured
  // baseline name, and selected roots below bind this record instead.
  const { source, label } = sourceAndLabelOf(record.suiteTitle);
  if (record.baseline === null) throw new Error(`${record.fullTitle} produced no official baseline comparison`);
  if (!record.baselinePassed) throw new Error(`${record.fullTitle} official baseline comparison did not pass: ${record.baselineFailure ?? "no detail"}`);
  if (record.baseline.configuredName !== configuredNameOf(source, label)) {
    throw new Error(`${record.baseline.configuredName} does not match ${source} with label ${label}`);
  }
  const programRoots = record.programRootFiles;
  if (programRoots === null) throw new Error(`${record.fullTitle} did not produce a Program`);
  const selected = record.inputFiles.map((file) => file.unitName);
  // The harness rewrites roots in a documented order: config-based absolute
  // normalization, `.json` filtering, then `includeBuiltFile`/`libFiles`
  // appends. Model exactly that with order and multiplicity, so a reorder or a
  // duplicated root cannot pass as equivalent.
  const configNormalized = record.effectiveConfigFile !== null && record.effectiveConfigFile !== undefined;
  const libFiles = typeof record.effectiveOptions?.libFiles === "string"
    ? record.effectiveOptions.libFiles.split(",").map((value) => value.trim()).filter((value) => value.length > 0)
    : null;
  const includeBuiltFile = typeof record.effectiveOptions?.includeBuiltFile === "string" ? record.effectiveOptions.includeBuiltFile : null;
  const plan = officialRootPlan({
    compileRoots: selected,
    cwd: record.vfsCwd,
    configNormalized,
    includeBuiltFile,
    libFiles,
    mounts: record.hostMounts ?? [],
  });
  verifyRootPlan(plan, programRoots);
  const rootTransform = plan.steps;
  // Capture writes `inputFiles ++ otherFiles` verbatim, duplicates included.
  // Compare by position so a repeated unitName keeps both writes; only the last
  // one survives in the VFS (see buildOfficialJsProgramInput's `tree`).
  const units = [...record.inputFiles, ...record.otherFiles];
  if (record.documents.length !== units.length) {
    throw new Error(`${record.fullTitle} captured ${record.documents.length} writes for ${units.length} compileFiles units`);
  }
  for (const [index, unit] of units.entries()) {
    const document = record.documents[index]!;
    if (document.unitName !== unit.unitName) {
      throw new Error(`${record.fullTitle} write ${index} is ${document.unitName}, expected ${unit.unitName}`);
    }
    if (sha256(document.content) !== unit.sha256) {
      throw new Error(`${record.fullTitle} document ${document.unitName} hash differs from the compileFiles unit`);
    }
  }
  if (record.inputObservationGap !== undefined) throw new Error(`${record.fullTitle}: ${record.inputObservationGap}`);
  if (record.observedTree === undefined || record.observedTree.length === 0) {
    throw new Error(`${record.fullTitle} has no observed final VFS tree`);
  }
  const roots = new Set(record.inputFiles.map((file) => file.unitName));
  // Per-write fileOptions: the harness attaches `symlink` metadata to a specific
  // document, not to the unit name globally. Keep it positional.
  const unitOptions = [...record.inputFiles, ...record.otherFiles].map((file) => ({ ...file.fileOptions }));
  const reference = baselineReference(referenceRoot, source, label);
  if (record.baseline.diagnostics.length > 0 && reference.path === null) {
    throw new Error(`${record.fullTitle} has diagnostics but no official errors baseline`);
  }
  return {
    corpus: version,
    commit,
    runnerSha256,
    id: `${source}#${label || "default"}`,
    source,
    label,
    suiteTitle: record.suiteTitle,
    currentDirectory: record.currentDirectory ?? record.vfsCwd,
    vfsCwd: record.vfsCwd,
    rootFiles: selected,
    programRoots,
    rootTransform,
    configNormalized,
    otherFiles: record.otherFiles.map((file) => file.unitName),
    documents: record.documents.map((document, index) => ({
      unitName: document.unitName,
      content: document.content,
      fileOptions: unitOptions[index] ?? { ...(document.fileOptions ?? {}) },
      partition: roots.has(document.unitName) ? "root" as const : "other" as const,
    })),
    observedTree: record.observedTree,
    ...(record.observedLinks === undefined ? {} : { observedLinks: record.observedLinks }),
    runnerSymlinks: record.runnerSymlinks,
    documentSymlinks: record.documentSymlinks.map((link) => ({ path: link.path, target: link.target })),
    hostMounts: record.hostMounts ?? [],
    harnessSettings: record.harnessSettings,
    rawCompilerOptions: record.rawCompilerOptions,
    effectiveOptions: record.effectiveOptions ?? {},
    rawConfigFile: record.rawConfigFile ?? null,
    effectiveConfigFile: record.effectiveConfigFile ?? null,
    ...(record.baseline.configDocument === undefined ? {} : { configDocument: record.baseline.configDocument }),
    ...(record.baseline.configInput === undefined ? {} : { configInput: record.baseline.configInput }),
    ...(record.caseSensitive === undefined ? {} : { caseSensitive: record.caseSensitive }),
    reference: {
      path: reference.path,
      sha256: reference.sha256,
      baselineText: reference.path === null ? null : readFileSync(join(referenceRoot, reference.path), "utf8"),
      passed: record.baselinePassed,
      failure: record.baselineFailure,
    },
    officialDiagnostics: record.baseline.diagnostics,
    ...(record.phases === undefined ? {} : { phases: record.phases }),
  };
}

export interface ProgramCaptureGap {
  id: string;
  reason: string;
}

/** Convert every record; a failing instance becomes a gap, never an abort. */
export function convertRecords(capture: ProgramCapture, runnerRoot: string, referenceRoot: string,
  version: OfficialJsVersion, commit: string, runnerSha256: string): { inputs: OfficialJsProgramInput[]; gaps: ProgramCaptureGap[] } {
  const inputs: OfficialJsProgramInput[] = [];
  const gaps: ProgramCaptureGap[] = [];
  for (const record of capture.records) {
    try {
      const raw = recordToInput(record, runnerRoot, referenceRoot, version, commit, runnerSha256);
      inputs.push(verifyOfficialJsProgramInput(buildOfficialJsProgramInput(raw)));
    } catch (error) {
      let id: string;
      try {
        const { source, label } = sourceAndLabelOf(record.suiteTitle);
        id = `${source}#${label || "default"}`;
      } catch { id = record.suiteTitle; }
      gaps.push({ id, reason: error instanceof Error ? error.message : String(error) });
    }
  }
  return { inputs, gaps };
}

export function byLabels(capture: ProgramCapture, expected: readonly InventoryEntry[], runnerRoot: string, referenceRoot: string,
  version: OfficialJsVersion, commit: string, runnerSha256: string) {
  const planned = new Map(expected.map((entry) => [entry.id, entry]));
  const records = new Map<string, ProgramCompileCall[]>();
  const errors: string[] = [];
  for (const record of capture.records) {
    try {
      const { source, label } = sourceAndLabelOf(record.suiteTitle);
      const id = `${source}#${label || "default"}`;
      if (!planned.has(id)) { errors.push(`Unregistered Program capture: ${id}`); continue; }
      const same = records.get(id) ?? [];
      same.push(record);
      records.set(id, same);
    } catch (error) { errors.push(error instanceof Error ? error.message : String(error)); }
  }
  const gaps: ProgramCaptureGap[] = [];
  const selected: ProgramCompileCall[] = [];
  const failures = new Map<string, string>();
  for (const failure of capture.mocha.failures) {
    const suite = /(?:compiler|conformance) tests ((?:compiler|conformance) tests for .*?) (?:Correct errors for |"before all" hook).*$/.exec(failure.fullTitle)?.[1];
    let id: string | undefined;
    if (suite !== undefined) {
      try { const { source, label } = sourceAndLabelOf(suite); id = `${source}#${label || "default"}`; } catch { /* retain unattributed failure */ }
    }
    const reason = failure.message ?? "no reason reported by Mocha";
    if (id !== undefined && planned.has(id)) failures.set(id, reason);
    else errors.push(`${failure.fullTitle}: ${reason}`);
  }
  for (const { id } of expected) {
    const observed = records.get(id) ?? [];
    const failure = failures.get(id);
    if (failure !== undefined) gaps.push({ id, reason: `Official reference check failed: ${failure}` });
    else if (observed.length === 0) gaps.push({ id, reason: "Official Program capture missing" });
    else if (observed.length !== 1) gaps.push({ id, reason: `Official Program observed ${observed.length} captures for one configured instance` });
    else selected.push(observed[0]!);
  }
  const converted = convertRecords({ ...capture, records: selected }, runnerRoot, referenceRoot, version, commit, runnerSha256);
  return { inputs: converted.inputs, gaps: [...gaps, ...converted.gaps], errors };
}

/** Validate a stored program input file and return its normalized evidence. */
export function verifyProgramFile(path: string) {
  return verifyOfficialJsProgramInput(JSON.parse(readFileSync(path, "utf8")));
}

/** Bind records to independent official execution evidence and to checkout bytes.
 *  This does not replace re-observing the complete VFS/configuration at compileFiles. */
export function reconcileProgramReference(items: readonly OfficialJsProgramInput[], checkout: string, inventory: OfficialJsInventory) {
  const { corpus, execution, runnerSha256 } = inventory.authority;
  if (execution !== "complete" || runnerSha256 === null) throw new Error("Expected an independently executed official inventory");
  if (checkoutCommit(checkout) !== corpus.commit || sha256(readFileSync(join(checkout, "built/local/run.js"))) !== runnerSha256) {
    throw new Error("Independent inventory and pinned runner checkout disagree");
  }
  const entries = new Map(inventory.entries.map((entry) => [entry.id, entry]));
  const claims = new Map<string, number>();
  for (const { id } of items) claims.set(id, (claims.get(id) ?? 0) + 1);
  const identity = (items: readonly { code: number; category?: number }[]) => items.map(({ code, category }) => `${code}:${category}`).sort().join(",");
  const stageGaps: { id: string; stage: "input" | "reference"; reason: string }[] = [];
  let reconciledReferenceIdentities = 0;
  for (const item of items) {
    const { id } = item;
    // The runner and inventory are shared authorities. A missing or changed
    // fixture/baseline, by contrast, must not erase the other instance rows.
    let stage: "input" | "reference" = "input";
    try {
      const entry = entries.get(id);
      if (entry === undefined || claims.get(id) !== 1 || item.corpus !== corpus.version || item.commit !== corpus.commit || item.runnerSha256 !== runnerSha256 ||
          entry.source !== item.source || entry.configuration.label !== item.label || !entry.configuration.execution?.baselinePassed) {
        throw new Error("missing, duplicate or mismatched official execution identity");
      }
      const title = officialJsProgramSuiteTitle({ suite: entry.suite, source: entry.source, label: item.label });
      const source = readFileSync(join(checkout, "tests/cases", entry.source));
      if (item.suiteTitle !== title || sha256(source) !== entry.sourceSha256 ||
          (item.options.configInput !== undefined && item.options.configInput.sourceSha256 !== sha256(decodeCaseText(source)))) {
        throw new Error("capture disagrees with the pinned official source or suite");
      }
      verifyDocumentsAgainstExecution(item, entry.configuration.execution);
      stage = "reference";
      if (item.reference.path !== entry.reference.path || item.reference.sha256 !== entry.reference.sha256 ||
          item.reference.diagnostics.length !== entry.configuration.execution.diagnosticCount) {
        throw new Error("capture disagrees with the configured baseline or executed diagnostic count");
      }
      if (entry.reference.path !== null) {
        const bytes = readFileSync(join(checkout, "tests/baselines/reference", entry.reference.path));
        if (sha256(bytes) !== entry.reference.sha256) throw new Error("official baseline bytes changed");
        const baseline = readOfficialDiagnostics(bytes.toString("utf8"), undefined, { legacyJsPhaseNote: true, legacyJsPretty: true, legacyJsLibPosition: true });
        if (baseline.status !== "ok") throw new Error(baseline.reason);
        if (identity(baseline.diagnostics) !== identity(item.reference.diagnostics) ||
            baseline.diagnostics.find(({ code }) => code === -1)?.message !== item.reference.diagnostics.find(({ code }) => code === -1)?.message) {
          throw new Error("diagnostic codes, categories or phase note disagree with the published baseline");
        }
      }
      reconciledReferenceIdentities++;
    } catch (error) {
      stageGaps.push({ id, stage, reason: error instanceof Error ? error.message : String(error) });
    }
  }
  const observedInventory = [...claims.keys()].filter((id) => entries.has(id)).length;
  return { reconciledReferenceIdentities, unobservedInventoryInstances: entries.size - observedInventory, stageGaps };
}

/**
 * Git HEAD is the only authority for the runner commit. A copied directory with
 * a marker file is not a release checkout; that case fails as unauthenticated
 * rather than promoting a marker to provenance.
 */
export function checkoutCommit(runnerRoot: string): string {
  const run = spawnSync("git", ["-C", runnerRoot, "rev-parse", "HEAD"], { encoding: "utf8", timeout: 10_000 });
  if (run.status !== 0) {
    throw new Error(`cannot read runner checkout HEAD (not authenticated; a marker file is not evidence): ${run.stderr || run.error}`);
  }
  const head = run.stdout.trim();
  if (!/^[a-f0-9]{40}$/.test(head)) throw new Error(`runner checkout HEAD ${head} is not a commit SHA`);
  const marker = join(runnerRoot, ".tsc-compa-runner-commit");
  if (existsSync(marker)) {
    const asserted = readFileSync(marker, "utf8").trim();
    if (asserted !== head) throw new Error(`runner commit marker ${marker} says ${asserted} but git HEAD is ${head}`);
  }
  return head;
}

function capture(): void {
  const [versionArg, runnerRootArg, outputArg, ...rest] = process.argv.slice(3);
  if (!versionArg || !runnerRootArg || !outputArg) throw new Error("Usage: official-js-program.ts capture <5.9.3|6.0.3> <runner-root> <output> [--inventory=PATH] [--grep=REGEX] [--phases]");
  const version = versionArg as OfficialJsVersion;
  const pin = OFFICIAL_JS_CORPORA[version];
  if (pin === undefined) throw new Error(`unknown version ${versionArg}`);
  const runnerRoot = realpathSync(resolve(runnerRootArg));
  const output = resolve(outputArg);
  const grep = rest.find((arg) => arg.startsWith("--grep="))?.slice("--grep=".length);
  const inventoryPath = rest.find((arg) => arg.startsWith("--inventory="))?.slice("--inventory=".length);
  const phases = rest.includes("--phases");
  const shard = rest.find((arg) => arg.startsWith("--shard="))?.slice("--shard=".length);
  if (shard !== undefined && (!inventoryPath || grep !== undefined || !phases)) {
    throw new Error("--shard requires --inventory and --phases, without --grep");
  }
  if (phases && !grep && shard === undefined) throw new Error("--phases requires --grep or --shard");
  const inventory = grep === undefined
    ? inventoryEntries(inventoryPath ?? join(".cache", `official-js-inventory-${version}.json`), version)
    : inventoryPath === undefined ? undefined : inventoryEntries(inventoryPath, version);
  const expected = shard === undefined ? inventory : officialJsProgramShard(inventory!, shard);
  if (grep === undefined && expected === undefined) throw new Error("full program capture requires a verified inventory");
  const commit = checkoutCommit(runnerRoot);
  if (commit !== pin.commit) throw new Error(`runner checkout HEAD ${commit} is not pinned ${pin.commit}`);
  const probeDir = mkdtempSync(join(tmpdir(), "tsc-js-program-capture-"));
  const configPath = join(probeDir, "config.json");
  writeFileSync(configPath, JSON.stringify(PROGRAM_CONFIG));
  const capturePath = join(probeDir, "capture.json");
  try {
    const selection = join(probeDir, "selection.json");
    if (shard !== undefined) writeFileSync(selection, JSON.stringify(expected!.map(officialJsProgramSuiteTitle)));
    const args = [PROGRAM_CAPTURE_SOURCE, runnerRoot, configPath, capturePath, grep ?? "", phases ? "--phases" : ""];
    if (shard !== undefined) args.push(selection);
    // The opt-in observer uses the Node CommonJS loader at the original bundle path.
    const run = spawnSync(phases ? "node" : process.execPath, args, { cwd: runnerRoot, encoding: "utf8", timeout: phases ? 120_000 : 60 * 60_000 });
    if (run.status !== 0) throw new Error(`official program capture failed (${run.status}): ${run.stderr || run.stdout || run.error}`);
    const raw = readCapture(capturePath, version);
    const runnerSha256 = sha256(readFileSync(join(runnerRoot, "built", "local", "run.js")));
    if (phases && raw.runner.observedRunnerSha256 !== runnerSha256) throw new Error("phase observer did not load the authenticated runner bytes");
    const referenceRoot = join(runnerRoot, "tests", "baselines", "reference");
    const converted = expected === undefined
      ? { ...convertRecords(raw, runnerRoot, referenceRoot, version, commit, runnerSha256), errors: [] as string[] }
      : byLabels(raw, expected, runnerRoot, referenceRoot, version, commit, runnerSha256);
    const records = converted.inputs;
    const errors = converted.errors;
    const phaseCounts = phases ? { observed: records.filter((r) => r.phases?.status === "observed").length,
      uncovered: records.filter((r) => r.phases?.status !== "observed").length } : undefined;
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(output, `${JSON.stringify(records, null, 2)}\n`);
    const gapPath = `${output}.gaps.json`;
    if (converted.gaps.length > 0) writeFileSync(gapPath, `${JSON.stringify(converted.gaps, null, 2)}\n`);
    else rmSync(gapPath, { force: true });
    const errorsPath = `${output}.errors.json`;
    if (errors.length > 0) writeFileSync(errorsPath, `${JSON.stringify(errors, null, 2)}\n`);
    else rmSync(errorsPath, { force: true });
    console.log(JSON.stringify({ output, corpus: version, records: records.length, gaps: converted.gaps.length, phaseCounts,
      ...(converted.gaps.length > 0 ? { gapOutput: gapPath } : {}),
      ...(errors.length > 0 ? { errors: errors.length, errorsOutput: errorsPath } : {}),
      officialInventoryInstances: inventory?.length ?? null, ...(shard === undefined ? {} : { shard, selectedInstances: expected!.length }),
      fullInputCapture: shard === undefined && expected !== undefined && converted.gaps.length === 0 && errors.length === 0 }, null, 2));
    if (converted.gaps.length > 0) console.log(converted.gaps.slice(0, 5).map((gap) => `${gap.id}: ${gap.reason}`).join("\n"));
  } finally {
    rmSync(probeDir, { recursive: true, force: true });
  }
}

function main(): void {
  const [command] = process.argv.slice(2);
  if (command === "capture") return capture();
  if (command === "verify") {
    const [path, checkout, inventoryPath, extra] = process.argv.slice(3);
    if (path === undefined || extra !== undefined || (checkout === undefined) !== (inventoryPath === undefined)) {
      throw new Error("Usage: official-js-program.ts verify <input.json> [<pinned-checkout> <executed-inventory.json>]");
    }
    const value = JSON.parse(readFileSync(path, "utf8"));
    const items = Array.isArray(value) ? value : [value];
    const normalized = items.map((item) => verifyOfficialJsProgramInput(item));
    const corroborated = checkout === undefined || inventoryPath === undefined ? null : reconcileProgramReference(normalized,
      realpathSync(checkout), verifyOfficialJsInventory(JSON.parse(readFileSync(inventoryPath, "utf8"))));
    console.log(JSON.stringify({ structurallyValidRecords: normalized.length, referenceIdentityVerification: corroborated,
      programDeliveryVerified: false }, null, 2));
    return;
  }
  throw new Error("Usage: official-js-program.ts capture|verify ...");
}

if (import.meta.main) main();
