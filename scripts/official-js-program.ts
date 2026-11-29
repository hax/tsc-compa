// Capture and verify the exact Program input at the pinned official JavaScript
// compiler runner's `compileFiles` boundary.
//
// Usage:
//   bun scripts/official-js-program.ts capture <5.9.3|6.0.3> <runner-root> <output> \
//     [--inventory=PATH] [--grep=REGEX]
//   bun scripts/official-js-program.ts verify <input.json>
//
// Capture loads the unmodified runner, wraps `Compiler.compileFiles` (and
// `doErrorBaseline`) at runtime, and records the document tree, roots, options,
// cwd, links, and the official comparison result for each instance. It does not
// translate any option into TS7 `RawCompilerOptions`: the JavaScript compiler's
// numeric values are release-specific.
//
// Full capture without `--grep` requires `--inventory=` and must reconcile every
// inventory instance. Any missing record, duplicate, or failed baseline
// comparison aborts instead of silently shrinking coverage.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  OFFICIAL_JS_CORPORA, baselineStem, configuredNameOf, settingsFromLabel, verifyOfficialJsInventory,
  type OfficialJsVersion,
} from "../src/official-js-inventory.ts";
import {
  buildOfficialJsProgramInput, verifyOfficialJsProgramInput,
  type OfficialJsProgramDiagnostic, type RawOfficialJsProgramInput,
} from "../src/official-js-program.ts";
import { sha256 } from "../src/provenance.ts";

export const PROGRAM_CAPTURE_SOURCE = new URL("./fixtures/official-js-program-capture.mjs", import.meta.url).pathname;
export const PROGRAM_CONFIG = { light: true, runners: ["compiler"], runUnitTests: false } as const;

export interface ProgramCompileCall {
  suiteTitle: string;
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
  documents: { unitName: string; content: string }[];
  effectiveOptions: Record<string, unknown> | null;
  programRootFiles: string[] | null;
  programSourceNames: string[] | null;
  fullTitle: string;
  baseline: { configuredName: string; diagnostics: OfficialJsProgramDiagnostic[] } | null;
  baselinePassed: boolean;
  baselineFailure: string | null;
}

export interface ProgramCapture {
  schema: string;
  version: number;
  runner: { root: string; entry: string; packageVersion: string; instrumentation: string };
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
}

function inventoryEntries(path: string, version: OfficialJsVersion): InventoryEntry[] {
  const inventory = verifyOfficialJsInventory(JSON.parse(readFileSync(path, "utf8")));
  if (inventory.authority.corpus.version !== version) throw new Error(`inventory ${path} is for ${inventory.authority.corpus.version}, expected ${version}`);
  return inventory.entries.map((entry) => ({ id: entry.id, source: entry.source, label: entry.configuration.label }));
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
  if (record.baseline.configuredName !== configuredNameOf(source, label)) {
    throw new Error(`${record.baseline.configuredName} does not match ${source} with label ${label}`);
  }
  const rootNames = record.programRootFiles;
  if (rootNames === null) throw new Error(`${record.fullTitle} did not produce a Program`);
  const selected = record.inputFiles.map((file) => file.unitName);
  // When a tsconfig is present the harness normalizes root names against the
  // virtual cwd before creating Program. Compare in that normalized space, but
  // still store the roots exactly as `compileFiles` received them.
  const normalized = selected.map((file) => file.startsWith("/") ? file : `${record.vfsCwd.replace(/\/$/, "")}/${file}`);
  const sameRoots = JSON.stringify(rootNames) === JSON.stringify(selected) ||
    JSON.stringify(rootNames) === JSON.stringify(normalized);
  if (!sameRoots) {
    throw new Error(`${record.fullTitle} Program roots ${JSON.stringify(rootNames)} differ from compileFiles roots ${JSON.stringify(selected)}`);
  }
  const byName = new Map<string, string>();
  for (const document of record.documents) {
    if (byName.has(document.unitName)) throw new Error(`${record.fullTitle} captured duplicate ${document.unitName}`);
    byName.set(document.unitName, document.content);
  }
  for (const file of [...record.inputFiles, ...record.otherFiles]) {
    const content = byName.get(file.unitName);
    if (content === undefined) throw new Error(`${record.fullTitle} did not capture ${file.unitName} in the document tree`);
    if (sha256(content) !== file.sha256) throw new Error(`${record.fullTitle} document ${file.unitName} hash differs from the compileFiles unit`);
  }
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
    otherFiles: record.otherFiles.map((file) => file.unitName),
    documents: record.documents.map((document) => ({
      unitName: document.unitName,
      content: document.content,
      fileOptions: {},
    })),
    runnerSymlinks: record.runnerSymlinks,
    documentSymlinks: record.documentSymlinks,
    harnessSettings: record.harnessSettings,
    rawCompilerOptions: record.rawCompilerOptions,
    effectiveOptions: record.effectiveOptions ?? {},
    reference: {
      path: reference.path,
      sha256: reference.sha256,
      baselineText: reference.path === null ? null : readFileSync(join(referenceRoot, reference.path), "utf8"),
      passed: record.baselinePassed,
      failure: record.baselineFailure,
    },
    officialDiagnostics: record.baseline.diagnostics,
  };
}

function byLabels(capture: ProgramCapture, expected: readonly InventoryEntry[], runnerRoot: string, referenceRoot: string,
  version: OfficialJsVersion, commit: string, runnerSha256: string): RawOfficialJsProgramInput[] {
  if (capture.mocha.failures.length > 0) {
    throw new Error(`official execution had ${capture.mocha.failures.length} failing tests: ${capture.mocha.failures.slice(0, 3).map((failure) => failure.fullTitle).join(", ")}`);
  }
  const records = new Map<string, ProgramCompileCall>();
  for (const record of capture.records) {
    const { source, label } = sourceAndLabelOf(record.suiteTitle);
    const id = `${source}#${label || "default"}`;
    if (records.has(id)) throw new Error(`configuration ${id} was captured more than once`);
    records.set(id, record);
  }
  const expectedIds = expected.map((entry) => entry.id).sort();
  const actualIds = [...records.keys()].sort();
  if (JSON.stringify(expectedIds) !== JSON.stringify(actualIds)) {
    const missing = expectedIds.filter((id) => !actualIds.includes(id));
    const extra = actualIds.filter((id) => !expectedIds.includes(id));
    throw new Error(`program capture does not match the verified inventory (${missing.length} missing, ${extra.length} extra): ${[...missing, ...extra].slice(0, 10).join(", ")}`);
  }
  return [...records.values()].map((record) => recordToInput(record, runnerRoot, referenceRoot, version, commit, runnerSha256));
}

/** Validate a stored program input file and return its normalized evidence. */
export function verifyProgramFile(path: string) {
  return verifyOfficialJsProgramInput(JSON.parse(readFileSync(path, "utf8")));
}

export function checkoutCommit(runnerRoot: string): string {
  const marker = join(runnerRoot, ".tsc-compa-runner-commit");
  if (existsSync(marker)) {
    const commit = readFileSync(marker, "utf8").trim();
    if (!/^[a-f0-9]{40}$/.test(commit)) throw new Error(`runner commit marker ${marker} is not a commit SHA`);
    return commit;
  }
  const run = spawnSync("git", ["-C", runnerRoot, "rev-parse", "HEAD"], { encoding: "utf8", timeout: 10_000 });
  if (run.status !== 0) throw new Error(`cannot read runner checkout HEAD: ${run.stderr || run.error}`);
  return run.stdout.trim();
}

function capture(): void {
  const [versionArg, runnerRootArg, outputArg, ...rest] = process.argv.slice(3);
  if (!versionArg || !runnerRootArg || !outputArg) throw new Error("Usage: official-js-program.ts capture <5.9.3|6.0.3> <runner-root> <output> [--inventory=PATH] [--grep=REGEX]");
  const version = versionArg as OfficialJsVersion;
  const pin = OFFICIAL_JS_CORPORA[version];
  if (pin === undefined) throw new Error(`unknown version ${versionArg}`);
  const runnerRoot = realpathSync(resolve(runnerRootArg));
  const output = resolve(outputArg);
  const grep = rest.find((arg) => arg.startsWith("--grep="))?.slice("--grep=".length);
  const inventoryPath = rest.find((arg) => arg.startsWith("--inventory="))?.slice("--inventory=".length);
  const expected = grep === undefined
    ? inventoryEntries(inventoryPath ?? join(".cache", `official-js-inventory-${version}.json`), version)
    : inventoryPath === undefined ? undefined : inventoryEntries(inventoryPath, version);
  if (grep === undefined && expected === undefined) throw new Error("full program capture requires a verified inventory");
  const commit = checkoutCommit(runnerRoot);
  if (commit !== pin.commit) throw new Error(`runner checkout HEAD ${commit} is not pinned ${pin.commit}`);
  const configPath = join(runnerRoot, "tsc-compa-program.config.json");
  writeFileSync(configPath, JSON.stringify(PROGRAM_CONFIG));
  const probeDir = mkdtempSync(join(tmpdir(), "tsc-js-program-capture-"));
  const capturePath = join(probeDir, "capture.json");
  try {
    const args = [PROGRAM_CAPTURE_SOURCE, runnerRoot, configPath, capturePath];
    if (grep !== undefined) args.push(grep);
    const run = spawnSync(process.execPath, args, { cwd: runnerRoot, encoding: "utf8", timeout: 60 * 60_000 });
    if (run.status !== 0) throw new Error(`official program capture failed (${run.status}): ${run.stderr || run.stdout || run.error}`);
    const raw = readCapture(capturePath, version);
    const runnerSha256 = sha256(readFileSync(join(runnerRoot, "built", "local", "run.js")));
    const referenceRoot = join(runnerRoot, "tests", "baselines", "reference");
    const inputs = expected === undefined
      ? raw.records.map((record) => recordToInput(record, runnerRoot, referenceRoot, version, commit, runnerSha256))
      : byLabels(raw, expected, runnerRoot, referenceRoot, version, commit, runnerSha256);
    const records = inputs.map((input) => buildOfficialJsProgramInput({ ...input, runnerSha256 }));
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(output, `${JSON.stringify(records, null, 2)}\n`);
    console.log(JSON.stringify({ output, corpus: version, records: records.length, fullCoverage: expected !== undefined }, null, 2));
  } finally {
    rmSync(probeDir, { recursive: true, force: true });
    rmSync(configPath, { force: true });
  }
}

function main(): void {
  const [command] = process.argv.slice(2);
  if (command === "capture") return capture();
  if (command === "verify") {
    const path = process.argv[3];
    if (path === undefined) throw new Error("Usage: official-js-program.ts verify <input.json>");
    const value = JSON.parse(readFileSync(path, "utf8"));
    const items = Array.isArray(value) ? value : [value];
    const normalized = items.map((item) => verifyOfficialJsProgramInput(item));
    console.log(JSON.stringify({ verified: normalized.length, complete: normalized.every((item) => item.complete) }, null, 2));
    return;
  }
  throw new Error("Usage: official-js-program.ts capture|verify ...");
}

if (import.meta.main) main();
