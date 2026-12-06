// Generate or verify the pinned TS7 official compiler/conformance inventory.
//
// Authority: the official testrunner itself, via a Go test overlay. The probe
// imports the pinned runner's EnumerateTestFiles, getCompilerFileBasedTest,
// GetFileBasedTestConfigurations, and compilerVaryBy, then writes raw evidence.
// The TS half validates that evidence, resolves baseline artifacts, and emits
// the stable machine-readable envelope. It never treats a missing .errors.txt
// as official zero diagnostics.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import {
  OFFICIAL_REFERENCE_ROOT, OFFICIAL_INVENTORY_RELEASES, OFFICIAL_INVENTORY_VERSION, OFFICIAL_SUITES,
  officialInventoryRelease, officialInventoryReleaseForCommit,
  type OfficialConfiguration, type OfficialExecutionGate, type OfficialInventory, type OfficialInventoryEntry, type OfficialInventoryRelease,
  type OfficialRunnerInput, type OfficialSuite, type ReferenceEvidence,
  executableEntries, parseOfficialRunnerInput, parseRunnerDiagnostics, verifyOfficialInventory,
} from "../src/official-inventory.ts";
import { sha256 } from "../src/provenance.ts";

export const PROBE_SOURCE = new URL("./fixtures/official-inventory-probe_test.go.txt", import.meta.url).pathname;
export const DEFAULT_CORPUS = "reference/corpus";
export const DEFAULT_OUTPUT = ".cache/official-inventory-ts71.json";

interface RawConfig {
  name: string;
  configuredName: string;
  options: Record<string, string>;
  optionsCanonical: Record<string, string>;
  runnerInput?: OfficialRunnerInput;
  diagnosticCount: number;
  diagnostics?: ReferenceEvidence["runnerDiagnostics"];
  skipStatic?: string;
  skipStaticCode?: string;
}
interface RawCase {
  suite: OfficialSuite;
  source: string;
  basename: string;
  sourceSha256: string;
  runnerStatus: "enumerated" | "skipped-by-runner";
  runnerSkip?: string;
  configurations: RawConfig[];
}
interface RawProbe {
  runnerCommit: string;
  suites: string[];
  compilerGlob: string;
  records: RawCase[];
  counts: Record<string, number>;
}

function record(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`${field} must be an object`);
  return value as Record<string, unknown>;
}
function text(value: unknown, field: string): string {
  if (typeof value !== "string") throw new Error(`${field} must be a string`);
  return value;
}
export function rawProbe(value: unknown, release: OfficialInventoryRelease = "beta"): RawProbe {
  const runnerCommit = OFFICIAL_INVENTORY_RELEASES[release].runnerCommit;
  const root = record(value, "raw probe");
  if (root.runnerCommit !== runnerCommit) throw new Error(`raw probe runner commit is not ${runnerCommit}`);
  if (JSON.stringify(root.suites) !== JSON.stringify(OFFICIAL_SUITES)) throw new Error("raw probe suites do not match compiler/conformance");
  if (root.compilerGlob !== "\\.tsx?$") throw new Error("raw probe compiler regex does not match pinned runner");
  if (!Array.isArray(root.records)) throw new Error("raw probe records must be an array");
  const records = root.records.map((entry, index) => {
    const item = record(entry, `records[${index}]`);
    const suite = text(item.suite, `records[${index}].suite`) as OfficialSuite;
    if (!(OFFICIAL_SUITES as readonly string[]).includes(suite)) throw new Error(`records[${index}] has unknown suite`);
    const runnerStatus = text(item.runnerStatus, `records[${index}].runnerStatus`);
    if (runnerStatus !== "enumerated" && runnerStatus !== "skipped-by-runner") throw new Error(`records[${index}] has unknown status`);
    const rawConfigurations = item.configurations;
    if (rawConfigurations !== undefined && !Array.isArray(rawConfigurations)) {
      throw new Error(`records[${index}].configurations must be an array when present`);
    }
    if (runnerStatus === "enumerated" && rawConfigurations === undefined) {
      throw new Error(`records[${index}].configurations must be present for an enumerated source`);
    }
    if (runnerStatus === "skipped-by-runner" && rawConfigurations !== undefined && rawConfigurations.length !== 0) {
      throw new Error(`records[${index}] is runner-skipped but declares configurations`);
    }
    const configurations = (rawConfigurations ?? []).map((entry, configIndex) => {
      const config = record(entry, `records[${index}].configurations[${configIndex}]`);
      if (typeof config.diagnosticCount !== "number" || !Number.isSafeInteger(config.diagnosticCount) || config.diagnosticCount < 0) {
        throw new Error(`records[${index}].configurations[${configIndex}] is missing the official diagnostic count`);
      }
      return {
        name: text(config.name, "configuration.name"),
        configuredName: text(config.configuredName, "configuration.configuredName"),
        options: Object.fromEntries(Object.entries(record(config.options, "configuration.options")).map(([k, v]) => [k, text(v, `configuration.options.${k}`)])),
        optionsCanonical: Object.fromEntries(Object.entries(record(config.optionsCanonical, "configuration.optionsCanonical")).map(([k, v]) => [k, text(v, `configuration.optionsCanonical.${k}`)])),
        ...(config.runnerInput === undefined ? {} : { runnerInput: parseOfficialRunnerInput(config.runnerInput) }),
        diagnosticCount: config.diagnosticCount,
        ...(config.diagnostics === undefined ? {} : { diagnostics: parseRunnerDiagnostics(config.diagnostics) }),
        ...(config.skipStatic === undefined ? {} : { skipStatic: text(config.skipStatic, "configuration.skipStatic") }),
        ...(config.skipStaticCode === undefined ? {} : { skipStaticCode: text(config.skipStaticCode, "configuration.skipStaticCode") }),
      };
    });
    return {
      suite, source: text(item.source, `records[${index}].source`),
      basename: text(item.basename, `records[${index}].basename`), sourceSha256: text(item.sourceSha256, `records[${index}].sourceSha256`),
      runnerStatus: runnerStatus as RawCase["runnerStatus"],
      ...(item.runnerSkip === undefined ? {} : { runnerSkip: text(item.runnerSkip, "runnerSkip") }), configurations,
    };
  });
  return { runnerCommit, suites: [...OFFICIAL_SUITES], compilerGlob: "\\.tsx?$", records,
    counts: Object.fromEntries(Object.entries(record(root.counts, "counts")).map(([k, v]) => [k, Number(v)])) };
}

function referenceFor(corpusRoot: string, entry: RawCase, config: RawConfig): ReferenceEvidence {
  const referenceRoot = join(corpusRoot, OFFICIAL_REFERENCE_ROOT);
  const basename = config.configuredName.slice(config.configuredName.lastIndexOf("/") + 1);
  const errorsName = basename.replace(/\.[^.]+$/, ".errors.txt");
  const stem = basename.replace(/\.[^.]+$/, "");
  const relative = `${entry.suite}/${errorsName}`;
  const full = join(referenceRoot, relative);
  const runnerDiagnosticCount = config.diagnosticCount;
  const runnerDiagnostics = config.diagnostics;
  if (existsSync(full)) {
    return { status: "baseline-file", path: relative, sha256: sha256(readFileSync(full)), reason: null, runnerDiagnosticCount,
      ...(runnerDiagnostics === undefined ? {} : { runnerDiagnostics }) };
  }
  if (config.diagnosticCount === 0 && config.skipStatic === undefined) {
    return { status: "official-run-zero", path: null, sha256: null, reason: "official runner executed this configuration and produced no diagnostics", runnerDiagnosticCount };
  }
  if (runnerDiagnostics?.length && config.skipStatic === undefined) {
    return { status: "official-run-diagnostics", path: null, sha256: null, reason: "diagnostics captured from the official runner execution", runnerDiagnosticCount, runnerDiagnostics };
  }
  const artifact = [".types", ".symbols", ".js", ".d.ts"].some((suffix) => existsSync(join(referenceRoot, entry.suite, `${stem}${suffix}`)));
  if (artifact) return { status: "inferred-zero", path: null, sha256: null, reason: "same-config emitted artifact exists; zero diagnostics is not established", runnerDiagnosticCount };
  return { status: "inferred-unsupported", path: null, sha256: null, reason: "no .errors.txt for this exact configuration", runnerDiagnosticCount };
}

function configurationOf(config: RawConfig): OfficialConfiguration {
  return {
    name: config.name,
    configuredName: config.configuredName,
    settings: Object.fromEntries(Object.entries(config.options).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)),
    executionGate: config.skipStatic === "fatal-unsupported-option" ? "fatal-unsupported-option" : config.skipStatic === "skip-unsupported-option" ? "skip-unsupported-option" : "runs",
    executionGateReason: config.skipStaticCode ?? null,
    ...(config.runnerInput === undefined ? {} : { runnerInput: config.runnerInput }),
  };
}

export function generateOfficialInventory(corpusRoot: string, raw: RawProbe, release: OfficialInventoryRelease = "beta"): OfficialInventory {
  const pinned = OFFICIAL_INVENTORY_RELEASES[release];
  const entries: OfficialInventoryEntry[] = [];
  for (const item of raw.records) {
    if (item.runnerStatus === "skipped-by-runner") {
      entries.push({
        id: `${item.source}#runner-skip`, suite: item.suite, source: item.source, sourceSha256: item.sourceSha256,
        status: "skipped-by-runner", runnerSkipReason: item.runnerSkip ?? "skippedTests", configuration: null,
        reference: { status: "inferred-unsupported", path: null, sha256: null, reason: "official runner excludes this source" },
      });
      continue;
    }
    for (const config of item.configurations) {
      const configuration = configurationOf(config);
      entries.push({
        id: `${item.source}#${configuration.name || "default"}`, suite: item.suite, source: item.source, sourceSha256: item.sourceSha256,
        status: "enumerated", runnerSkipReason: null, configuration, reference: referenceFor(corpusRoot, item, config),
      });
    }
  }
  entries.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const categories = OFFICIAL_SUITES.map((suite) => {
    const own = entries.filter((entry) => entry.suite === suite);
    return {
      name: suite,
      enumeratedSources: new Set(own.filter((entry) => entry.status === "enumerated").map((entry) => entry.source)).size,
      runnerSkippedSources: new Set(own.filter((entry) => entry.status === "skipped-by-runner").map((entry) => entry.source)).size,
      enumeratedInstances: own.filter((entry) => entry.configuration !== null).length,
      executionGatedInstances: own.filter((entry) => entry.configuration !== null && entry.configuration.executionGate !== "runs").length,
    };
  });
  const unsupportedSuites = [
    { name: "transpile", reason: "separate TranspileBaselineRunner; not part of TestLocal compiler/conformance enumeration" },
    { name: "fourslash", reason: "language-service tests, not compiler type-check tests" },
    { name: "lsp", reason: "language server tests, not compiler type-check tests" },
    { name: "tsbuild", reason: "project/build runner not covered by this inventory" },
    { name: "projects", reason: "project baselines not covered by this inventory" },
    { name: "cli", reason: "command-line runner not covered by this inventory" },
  ];
  const totalInstances = categories.reduce((n, category) => n + category.enumeratedInstances, 0);
  return verifyOfficialInventory({
    schema: "tsc-compa-official-inventory", version: OFFICIAL_INVENTORY_VERSION,
    authority: { runnerCommit: pinned.runnerCommit, typescriptVersion: pinned.typescriptVersion, referenceRoot: OFFICIAL_REFERENCE_ROOT,
      enumeration: "official-runner-probe", verified: raw.records.length > 0 && totalInstances > 0,
      expectedSuites: [...OFFICIAL_SUITES], sourceGlob: raw.compilerGlob, categories, unsupportedSuites },
    summary: { enumeratedSources: categories.reduce((n, category) => n + category.enumeratedSources, 0),
      runnerSkippedSources: categories.reduce((n, category) => n + category.runnerSkippedSources, 0),
      enumeratedInstances: totalInstances,
      executionGatedInstances: categories.reduce((n, category) => n + category.executionGatedInstances, 0), entries: entries.length },
    entries,
  }, release);
}

export function officialInventoryProjectionHashes(inventory: OfficialInventory) {
  const executableIds = executableEntries(inventory).map(({ id }) => id).sort();
  type Exclusion = { id: string; suite: OfficialSuite; source: string; kind: "source" | "configuration";
    gate?: Exclude<OfficialExecutionGate, "runs">; reason: string };
  const exclusions = inventory.entries.flatMap<Exclusion>((entry) => {
    if (entry.configuration === null) {
      return [{ id: entry.id, suite: entry.suite, source: entry.source, kind: "source", reason: entry.runnerSkipReason! }];
    }
    if (entry.configuration.executionGate === "runs") return [];
    return [{ id: entry.id, suite: entry.suite, source: entry.source, kind: "configuration",
      gate: entry.configuration.executionGate, reason: entry.configuration.executionGateReason! }];
  }).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return {
    executableIds,
    exclusions,
    executableIdsSha256: sha256(JSON.stringify(executableIds)),
    exclusionsSha256: sha256(JSON.stringify(exclusions.map(({ id, suite, source, kind, gate, reason }) =>
      [id, suite, source, kind, gate ?? null, reason]))),
  };
}

export function officialInvocationGapEvidence(inventory: OfficialInventory, inventorySha256: string, corpusRoot: string) {
  const executable = executableEntries(inventory);
  const row = (entry: OfficialInventoryEntry, reason: string) => {
    const input = entry.configuration!.runnerInput;
    const configured = entry.configuration!.configuredName;
    const basename = configured.slice(configured.lastIndexOf("/") + 1);
    const stem = basename.replace(/\.[^.]+$/, "");
    const baselineRoot = join(corpusRoot, OFFICIAL_REFERENCE_ROOT, entry.suite);
    const officialBaselineKinds = ["errors.txt", "types", "symbols", "trace.json", "js", "sourcemap.txt"]
      .filter((suffix) => existsSync(join(baselineRoot, `${stem}.${suffix}`)));
    return {
      id: entry.id,
      source: entry.source,
      status: "uncovered" as const,
      reason,
      officialDiagnosticCodes: (entry.reference.runnerDiagnostics ?? []).map(({ code }) => code),
      reference: {
        status: entry.reference.status,
        path: entry.reference.path,
        sha256: entry.reference.sha256,
        runnerDiagnosticCount: entry.reference.runnerDiagnosticCount ?? null,
      },
      rootFiles: input?.rootFiles ?? [],
      compilerOptions: input?.compilerOptions ?? {},
      caseSensitive: input?.caseSensitive ?? null,
      captureSuggestions: input?.captureSuggestions ?? null,
      officialBaselineKinds,
    };
  };
  const embedded = executable.filter((entry) => {
    const options = entry.configuration?.runnerInput?.compilerOptions;
    return typeof options?.configFilePath === "string" && options.runExternalCode !== true;
  });
  const mapper = executable.filter((entry) => entry.configuration?.runnerInput?.compilerOptions.runExternalCode === true);
  const checkOrder = executable.filter((entry) => {
    const value = entry.configuration?.settings.checkorder;
    return value !== undefined && value.toLowerCase() !== "default";
  });
  const envelope = (kind: "embedded-config" | "content-mapper" | "check-order", entries: readonly OfficialInventoryEntry[], reason: string) => ({
    schema: "tsc-compa-official-invocation-gaps",
    release: officialInventoryReleaseForCommit(inventory.authority.runnerCommit),
    runnerCommit: inventory.authority.runnerCommit,
    typescriptVersion: inventory.authority.typescriptVersion,
    inventorySha256,
    kind,
    comparisonInstances: 0,
    observations: { caseCount: entries.length, sourceCount: new Set(entries.map(({ source }) => source)).size },
    cases: entries.map((entry) => ({ ...row(entry, reason),
      ...(kind === "check-order" ? { checkOrder: entry.configuration!.settings.checkorder! } : {}) })),
  });
  return {
    embedded: envelope("embedded-config", embedded, "official embedded-config Program invocation is not available through the public API"),
    mapper: envelope("content-mapper", mapper, "the public API does not provide the official in-process content-mapper host"),
    checkOrder: envelope("check-order", checkOrder, "non-default official checkOrder requires faithful execution order"),
  };
}

export function writeOfficialInvocationGapEvidence(outputDirectory: string, inventory: OfficialInventory, inventorySha256: string, corpusRoot: string) {
  const evidence = officialInvocationGapEvidence(inventory, inventorySha256, corpusRoot);
  mkdirSync(outputDirectory, { recursive: true });
  for (const [key, filename] of [["embedded", "embedded-config-gaps.json"], ["mapper", "content-mapper-gaps.json"],
    ["checkOrder", "check-order-gaps.json"]] as const) {
    writeFileSync(join(outputDirectory, filename), `${JSON.stringify(evidence[key], null, 2)}\n`);
  }
  return evidence;
}

export function checkoutCommit(corpusRoot: string): string {
  const run = spawnSync("git", ["-C", corpusRoot, "rev-parse", "HEAD"], { encoding: "utf8", timeout: 10_000 });
  if (run.status !== 0) throw new Error(`cannot read corpus checkout HEAD: ${run.stderr || run.error}`);
  return run.stdout.trim();
}

/** Read-only Go overlay: the virtual path need not exist and is never written to disk. */
export function runProbe(corpusRoot: string, output = join(tmpdir(), `tsc-official-inventory-${process.pid}.json`), goBinary = process.env.GO_BIN ?? "go", release: OfficialInventoryRelease = "beta"): RawProbe {
  const pinned = OFFICIAL_INVENTORY_RELEASES[release];
  const head = checkoutCommit(corpusRoot);
  if (head !== pinned.runnerCommit) throw new Error(`corpus checkout HEAD ${head} is not pinned ${pinned.runnerCommit}`);
  const probe = join(corpusRoot, "tsc/internal/testrunner/official_inventory_probe_test.go");
  const overlayPath = join(mkdtempSync(join(tmpdir(), "tsc-inventory-overlay-")), "overlay.json");
  const env = { ...process.env, GOTOOLCHAIN: "local", GOWORK: "off", GOCACHE: process.env.GOCACHE ?? join(tmpdir(), "tsc-compa-go-build"), GOPATH: process.env.GOPATH ?? join(tmpdir(), "tsc-compa-go-path"), TS_TEST_PROGRAM_SINGLE_THREADED: "true", TSC_INVENTORY_RUNNER_COMMIT: pinned.runnerCommit, TSC_INVENTORY_PROBE_OUT: output };
  try {
    const probeSource = join(dirname(overlayPath), "official_inventory_probe_test.go");
    writeFileSync(probeSource, readFileSync(PROBE_SOURCE));
    writeFileSync(overlayPath, JSON.stringify({ Replace: { [probe]: probeSource } }));
    const run = spawnSync(goBinary, ["test", `-overlay=${overlayPath}`, "./internal/testrunner", "-run", "^TestOfficialInventoryProbe$", "-count=1", "-timeout=30m"], {
      cwd: join(corpusRoot, "tsc"), encoding: "utf8", env, timeout: 35 * 60_000,
    });
    if (run.status !== 0) throw new Error(`official runner probe failed: ${run.error ?? run.stderr ?? run.status}`);
    return rawProbe(JSON.parse(readFileSync(output, "utf8")), release);
  } finally {
    rmSync(dirname(overlayPath), { recursive: true, force: true });
  }
}

function main(): void {
  const positional: string[] = [];
  let release: OfficialInventoryRelease = "beta";
  let rawOutput: string | undefined;
  const args = process.argv.slice(2);
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!;
    if (arg === "--release") release = officialInventoryRelease(args[++index] ?? "");
    else if (arg === "--raw-output") rawOutput = args[++index];
    else if (arg.startsWith("--")) throw new Error(`Unknown option: ${arg}`);
    else positional.push(arg);
  }
  const [command = "generate", corpus = DEFAULT_CORPUS, output = DEFAULT_OUTPUT, extra] = positional;
  if ((command !== "generate" && command !== "verify" && command !== "gaps") || (command !== "gaps" && extra !== undefined) ||
      ((command === "verify" || command === "gaps") && rawOutput !== undefined)) {
    throw new Error("Usage: official-inventory.ts generate|verify [corpus] [output] [--release beta|rc] [--raw-output raw.json]; official-inventory.ts gaps <inventory.json> <output-directory> <corpus> --release beta|rc");
  }
  if (command === "gaps") {
    if (positional.length !== 4 || extra === undefined) throw new Error("gaps requires an inventory, an output directory and the pinned corpus");
    const bytes = readFileSync(resolve(corpus));
    const inventory = verifyOfficialInventory(JSON.parse(bytes.toString("utf8")), release);
    const evidence = writeOfficialInvocationGapEvidence(resolve(output), inventory, sha256(bytes), realpathSync(resolve(extra)));
    process.stdout.write(`${JSON.stringify({ output: resolve(output), embedded: evidence.embedded.observations,
      mapper: evidence.mapper.observations, checkOrder: evidence.checkOrder.observations }, null, 2)}\n`);
    return;
  }
  if (command === "verify") {
    const inventory = verifyOfficialInventory(JSON.parse(readFileSync(resolve(output), "utf8")), release);
    process.stdout.write(`${JSON.stringify({ verified: inventory.authority.verified, summary: inventory.summary }, null, 2)}\n`);
    return;
  }
  const root = realpathSync(resolve(corpus));
  if (rawOutput !== undefined) mkdirSync(dirname(resolve(rawOutput)), { recursive: true });
  const raw = runProbe(root, rawOutput === undefined ? undefined : resolve(rawOutput), process.env.GO_BIN ?? "go", release);
  const inventory = generateOfficialInventory(root, raw, release);
  mkdirSync(dirname(resolve(output)), { recursive: true });
  writeFileSync(resolve(output), `${JSON.stringify(inventory, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify({ output: resolve(output), rawOutput: rawOutput === undefined ? null : resolve(rawOutput), ...inventory.summary }, null, 2)}\n`);
}

if (import.meta.main) main();
