// Execute the pinned official JavaScript compiler runner and record the real
// diagnostics each configuration produced.
//
// Usage:
//   bun scripts/official-js-execution.ts <5.9.3|6.0.3> <runner-root> <output> \
//     [--inventory=PATH] [--grep=REGEX]
//
// The runner is loaded unmodified. The probe wraps the exported
// `Harness.Compiler.doErrorBaseline` at runtime, records the exact input units
// and diagnostics, and then calls the original function so the official
// baseline comparison still decides whether the test passes. A configuration
// only becomes execution evidence when its `Correct errors` test passed.
//
// Without `--grep`, `--inventory` is required and every configuration in that
// verified inventory must have exactly one passing execution record. This is
// the fail-closed path: a missing record aborts the run instead of silently
// shrinking coverage.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  OFFICIAL_JS_CORPORA, baselineStem, configuredNameOf, settingsFromLabel,
  verifyOfficialJsInventory,
  type OfficialJsVersion, type RawOfficialJsConfiguration, type RawOfficialJsFile, type RawOfficialJsRunner,
} from "../src/official-js-inventory.ts";
import { sha256 } from "../src/provenance.ts";
import { diagnosticCountOf } from "./official-js-inventory.ts";

export const EXECUTE_SOURCE = new URL("./fixtures/official-js-runner-execute.mjs", import.meta.url).pathname;
export const EXECUTION_CONFIG = { light: true, runners: ["compiler"], runUnitTests: false } as const;
const CORRECT_ERRORS = "Correct errors for ";

export interface ExecutionRecord {
  configuredName: string;
  suiteTitle: string;
  testTitle: string;
  fullTitle: string;
  inputFiles: { name: string; sha256: string }[];
  diagnosticCount: number;
  baselinePassed: boolean | null;
  baselineFailure: string | null;
}
export interface ExecutionProbe {
  runner: { root: string; packageVersion: string; instrumentation: string };
  registration: { describeCalls: number; itCalls: number; errors: unknown[] };
  mocha: {
    stats: { tests: number; passes: number; failures: number } | null;
    passes: string[];
    failures: { fullTitle: string; message: string | null }[];
  };
  loadError: string | null;
  runError: string | null;
  records: ExecutionRecord[];
}

function object(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`${field} must be an object`);
  return value as Record<string, unknown>;
}

function readExecution(path: string): ExecutionProbe {
  const parsed = object(JSON.parse(readFileSync(path, "utf8")), "execution");
  if (parsed.schema !== "tsc-compa-official-js-runner-execution" || parsed.version !== 1) throw new Error("unexpected execution schema");
  if (parsed.loadError !== null) throw new Error(`official runner failed to load: ${String(parsed.loadError)}`);
  if (parsed.runError !== null) throw new Error(`official runner failed while executing: ${String(parsed.runError)}`);
  const registration = object(parsed.registration, "registration");
  if (!Array.isArray(registration.errors) || registration.errors.length > 0) throw new Error("official runner registered suites with errors");
  const runner = object(parsed.runner, "runner");
  if (typeof runner.packageVersion !== "string") throw new Error("execution probe has no runner package version");
  const mocha = object(parsed.mocha, "mocha");
  if (mocha.stats !== null && (typeof mocha.stats !== "object" || Array.isArray(mocha.stats))) throw new Error("execution probe has invalid mocha stats");
  if (!Array.isArray(mocha.passes) || !Array.isArray(mocha.failures)) throw new Error("execution probe has invalid mocha results");
  if (!Array.isArray(parsed.records)) throw new Error("execution probe has no records array");
  return parsed as unknown as ExecutionProbe;
}

const CASE_SUITE = /^(compiler|conformance) tests for (tests\/cases\/(?:compiler|conformance)\/[^()]+\.tsx?)(?: \((@[a-z][a-zA-Z0-9_]*: .+?(?:, @[a-z][a-zA-Z0-9_]*: .+?)*)\))?$/;

/** Read source and exact configuration label from the official suite title. */
export function sourceAndLabelOf(title: string): { source: string; label: string } {
  const match = CASE_SUITE.exec(title);
  if (match === null) throw new Error(`not an official case suite title: ${title}`);
  return { source: match[2]!.replace(/^tests\/cases\//, ""), label: match[3] ?? "" };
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

export function buildRawExecution(probe: ExecutionProbe, runnerRoot: string, referenceRoot: string, corpus: OfficialJsVersion, commit: string, expected?: readonly InventoryEntry[]): RawOfficialJsRunner {
  if (probe.registration.errors.length > 0) throw new Error("official runner registered suites with errors");
  if (probe.mocha.failures.length > 0) {
    throw new Error(`official execution had ${probe.mocha.failures.length} failing tests: ${probe.mocha.failures.slice(0, 3).map((failure) => failure.fullTitle).join(", ")}`);
  }
  const byConfigured = new Map<string, ExecutionRecord>();
  for (const record of probe.records) {
    // Validate every received record before any flattening, so a hidden row
    // cannot smuggle a wrong suite/test title past the duplicate check.
    if (!record.testTitle.startsWith(CORRECT_ERRORS)) throw new Error(`execution probe ran a non-diagnostics test: ${record.testTitle}`);
    if (record.baselinePassed !== true) throw new Error(`official baseline comparison did not pass for ${record.configuredName}: ${record.baselineFailure}`);
    if (!Array.isArray(record.inputFiles) || record.inputFiles.length === 0) throw new Error(`configuration ${record.configuredName} recorded no input files`);
    if (byConfigured.has(record.configuredName)) {
      // "Exactly one passing record" is the contract; identical repeats are
      // still two executions and must not be silently collapsed.
      throw new Error(`configuration ${record.configuredName} was executed more than once`);
    }
    byConfigured.set(record.configuredName, record);
  }
  if (byConfigured.size === 0) throw new Error("official execution produced no diagnostics records");
  const bySource = new Map<string, { source: string; configurations: RawOfficialJsConfiguration[] }>();
  const errorsByPath = new Map<string, string>();
  for (const record of byConfigured.values()) {
    const { source, label } = sourceAndLabelOf(record.suiteTitle);
    if (configuredNameOf(source, label) !== record.configuredName) {
      throw new Error(`${record.configuredName} does not match ${source} with label ${label}`);
    }
    const expectedTest = `${CORRECT_ERRORS}tests/cases/${source}`;
    if (record.testTitle !== expectedTest) throw new Error(`${record.configuredName} was recorded from ${record.testTitle}, expected ${expectedTest}`);
    const duplicate = bySource.get(source)?.configurations.some((config) => config.label === label);
    if (duplicate === true) throw new Error(`source ${source} configuration ${label} was executed more than once`);
    const entry = bySource.get(source) ?? { source, configurations: [] };
    const reference = referenceOf(referenceRoot, source, label);
    if (reference.errorsPath !== null) {
      const prior = errorsByPath.get(reference.errorsPath);
      if (prior !== undefined && prior !== source) throw new Error(`official baselines collide: ${prior} and ${source} both use ${reference.errorsPath}`);
      errorsByPath.set(reference.errorsPath, source);
    }
    // The baseline file the runner compared against must correspond to the
    // diagnostics it reported. A missing errors file means the official runner
    // compared against "no content", which is only consistent with zero
    // diagnostics; a present file must contain exactly that many diagnostics.
    if (reference.errorsPath === null) {
      if (record.diagnosticCount !== 0) {
        throw new Error(`${record.configuredName} produced ${record.diagnosticCount} diagnostics but has no official errors baseline`);
      }
    } else {
      const baselineCount = diagnosticCountOf(join(referenceRoot, reference.errorsPath));
      if (baselineCount !== record.diagnosticCount) {
        throw new Error(`${record.configuredName} reported ${record.diagnosticCount} diagnostics but ${reference.errorsPath} contains ${baselineCount}`);
      }
    }
    if (!existsSync(join(runnerRoot, "tests", "cases", source))) throw new Error(`executed source ${source} is missing from the checkout`);
    entry.configurations.push({
      label,
      settings: settingsFromLabel(label),
      diagnosticCount: record.diagnosticCount,
      execution: {
        configuredName: record.configuredName,
        diagnosticCount: record.diagnosticCount,
        inputFiles: record.inputFiles,
        baselinePassed: true,
        baselineFailure: null,
      },
      reference,
    });
    bySource.set(source, entry);
  }
  if (expected !== undefined) {
    const expectedIds = expected.map((entry) => entry.id).sort();
    const actualIds = [...bySource.entries()].flatMap(([source, entry]) => entry.configurations.map((config) => `${source}#${config.label || "default"}`)).sort();
    if (JSON.stringify(expectedIds) !== JSON.stringify(actualIds)) {
      const missing = expectedIds.filter((id) => !actualIds.includes(id));
      const extra = actualIds.filter((id) => !expectedIds.includes(id));
      throw new Error(`execution coverage does not match the verified inventory (${missing.length} missing, ${extra.length} extra): ${[...missing, ...extra].slice(0, 10).join(", ")}`);
    }
  }
  const files: RawOfficialJsFile[] = [];
  for (const entry of bySource.values()) {
    const sourcePath = join(runnerRoot, "tests", "cases", entry.source);
    if (!existsSync(sourcePath)) throw new Error(`executed source ${entry.source} is missing from the checkout`);
    files.push({ file: entry.source, sourceSha256: sha256(readFileSync(sourcePath)), configurations: entry.configurations });
  }
  files.sort((a, b) => a.file < b.file ? -1 : a.file > b.file ? 1 : 0);
  const entry = join(runnerRoot, "built", "local", "run.js");
  return {
    corpus,
    commit,
    config: { ...EXECUTION_CONFIG, instrumented: probe.runner.instrumentation },
    runnerSha256: sha256(readFileSync(entry)),
    files,
  };
}

function referenceOf(referenceRoot: string, source: string, label: string) {
  const stem = baselineStem(source, label);
  const errorsPath = `${stem}.errors.txt`;
  if (existsSync(join(referenceRoot, errorsPath))) {
    return { errorsPath, errorsSha256: sha256(readFileSync(join(referenceRoot, errorsPath))), observedArtifact: null };
  }
  for (const suffix of [".js", ".types", ".symbols", ".d.ts"]) {
    if (existsSync(join(referenceRoot, `${stem}${suffix}`))) return { errorsPath: null, errorsSha256: null, observedArtifact: `${stem}${suffix}` };
  }
  return { errorsPath: null, errorsSha256: null, observedArtifact: null };
}

/**
 * Git HEAD is the only authority for the runner commit. A copied directory with
 * a marker file is not a release checkout; that case fails as unauthenticated.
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

function main(): void {
  const [versionArg, runnerRootArg, outputArg, ...rest] = process.argv.slice(2);
  if (!versionArg || !runnerRootArg || !outputArg) throw new Error("Usage: official-js-execution.ts <5.9.3|6.0.3> <runner-root> <output> [--inventory=PATH] [--grep=REGEX]");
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
  if (grep === undefined && expected === undefined) throw new Error("full execution requires a verified inventory");
  const commit = checkoutCommit(runnerRoot);
  if (commit !== pin.commit) throw new Error(`runner checkout HEAD ${commit} is not pinned ${pin.commit}`);
  const configPath = join(runnerRoot, "tsc-compa-execute.config.json");
  writeFileSync(configPath, JSON.stringify(EXECUTION_CONFIG));
  const probeDir = mkdtempSync(join(tmpdir(), "tsc-js-execution-probe-"));
  const probePath = join(probeDir, "execution.json");
  try {
    const args = [EXECUTE_SOURCE, runnerRoot, configPath, probePath];
    if (grep !== undefined) args.push(grep);
    const run = spawnSync(process.execPath, args, { cwd: runnerRoot, encoding: "utf8", timeout: 60 * 60_000 });
    if (run.status !== 0) throw new Error(`official execution probe failed (${run.status}): ${run.stderr || run.stdout || run.error}`);
    const probe = readExecution(probePath);
    if (probe.runner.packageVersion !== pin.version) throw new Error(`probe version ${probe.runner.packageVersion} does not match ${pin.version}`);
    const referenceRoot = join(runnerRoot, "tests", "baselines", "reference");
    const raw = buildRawExecution(probe, runnerRoot, referenceRoot, version, commit, expected);
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(output, `${JSON.stringify(raw, null, 2)}\n`);
    process.stdout.write(`${JSON.stringify({
      output, corpus: version, executedConfigurations: byExecuted(raw),
      fullCoverage: expected !== undefined, failures: probe.mocha.failures.length,
    }, null, 2)}\n`);
  } finally {
    rmSync(probeDir, { recursive: true, force: true });
    rmSync(configPath, { force: true });
  }
}

function byExecuted(raw: RawOfficialJsRunner): number {
  return raw.files.reduce((total, file) => total + file.configurations.filter((config) => config.execution != null).length, 0);
}

if (import.meta.main) main();
