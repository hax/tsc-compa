// Build or verify the durable official-coverage snapshot consumed by Pages.
//
// Inputs are already-produced, commit-pinned evidence directories. This script
// never runs the official harness, downloads an artifact, or reads a workflow
// run URL. It turns accepted producer files into the compact publication
// contract in `stage-public-reports-official.ts`:
//
//   <out>/index.json
//   <out>/evidence/<snapshot-id>.jsonl.gz
//
// Accepted evidence (each directory must declare its own type):
// - `js-inventory=<dir> --version=5.9.3|6.0.3`: the JS artifact directory with
//   `executed-inventory.json` (compiler/conformance reference executions) and,
//   optionally, `projects-inventory.json` from the separate ProjectRunner
//   producer. The latter contributes only `js-projects-reference` evidence.
// - `js-project-calibration`: same-version ProjectRunner diagnostic replay.
// - `--program 7.1.0-beta <summary.json>`: TS7 CI Program aggregate.
// - `--local-program 7.1.0-beta <summary.json>`: locked local TS7 Program replay.
// - `--rc-local 7.1.1-rc <dir>`: locked local RC Program, CLI, Build, Watch and
//   Transpile evidence, with separate inventories and per-case gap reasons. It
//   can be added to a trusted producer build; these snapshots keep producer=null
//   and never inherit the CI run's provenance.
// - `cli-report=<dir> --version=7.1.0-beta`: TS7 real-CLI metrics/details.
//
// The output is written to a fresh or empty directory so a failed verification
// cannot overwrite a previous public snapshot. All counts are recomputed from
// per-case rows; producer summaries are only compared, never trusted alone.
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { gunzipSync, gzipSync } from "node:zlib";
import { TS71_LOCAL_PROGRAM, TS71_LOCAL_PROGRAM_KIND, TS71_LOCAL_PROGRAM_SOURCE,
  TS71RC_LOCAL_PROGRAM, TS71RC_LOCAL_PROGRAM_KIND, TS71RC_LOCAL_PROGRAM_SOURCE, TS71RC_PROGRAM_CANDIDATE } from "./official-ts71-local-program-pins.ts";
import buildLock from "../config/official-ts71-build-inventory.json" with { type: "json" };
import watchLock from "../config/official-ts71-watch-reference.json" with { type: "json" };
import { loadRcCliReference } from "./official-cli-evidence.ts";
import { readPinnedWatchEvidence } from "./official-ts71-watch.ts";
import { JS_PROJECT_CALIBRATION_PINS, JS_PROJECT_CALIBRATION_SOURCE, jsProjectCalibrationProjectionSha256 } from "./official-js-project-calibration-pins.ts";
import { JS_PROGRAM_CALIBRATION_KIND, JS_PROGRAM_CALIBRATION_PINS, JS_PROGRAM_CALIBRATION_SOURCE } from "./official-js-program-calibration-pins.ts";
import { ingestJsProgramCalibration, verifyJsProgramCalibrationRows } from "./official-js-program-calibration.ts";
import { verifyPinnedProgramScope, writeMergedOfficialCoverage, type OfficialCandidateIdentity, type OfficialCoverageIndex,
  type OfficialCoverageSnapshot } from "./stage-public-reports-official.ts";
import { verifyCliInventory } from "./official-cli-inventory.ts";
import { verifyOfficialJsInventory } from "../src/official-js-inventory.ts";
import { OFFICIAL_TRANSPILE_REFERENCE, lockedTranspileProjectionSha256, transpileProjectionSha256,
  verifyOfficialTranspileDenominator } from "./official-transpile-reference.ts";

const HASH = /^[a-f0-9]{64}$/;
const ARTIFACT = /^[a-z0-9][a-z0-9._-]{0,127}$/;
const PINS = {
  "5.9.3": { commit: "c63de15a992d37f0d6cec03ac7631872838602cb", tag: "v5.9.3" },
  "6.0.3": { commit: "050880ce59e30b356b686bd3144efe24f875ebc8", tag: "v6.0.3" },
  "7.1.0-beta": { commit: "3e9236361fa97a9e6c685f4833ac457ae2d8c50a", tag: null },
  "7.1.1-rc": { commit: "75280642094620aaa7fa01077be1f456d0178655", tag: null },
} as const;
/** Producer identity is copied from the trusted run; this script never guesses it. */
export interface OfficialProducerInput {
  runId: number;
  runAttempt: number;
  createdAt: string;
  workflow: string;
  headSha: string;
}

const WORKFLOW = "official-project-coverage";
const STAGES = ["input", "invocation", "reference", "diagnostics"] as const;
const KINDS = ["js-reference", "js-projects-reference", "js-projects-calibration", JS_PROGRAM_CALIBRATION_KIND, "transpile-reference", "ts7-program", TS71_LOCAL_PROGRAM_KIND, TS71RC_LOCAL_PROGRAM_KIND, "ts7-cli", "ts7-cli-fixture", "ts7-cli-rc", "ts7-build-rc", "ts7-watch-rc"] as const;
type Kind = (typeof KINDS)[number];
type Version = keyof typeof PINS;
type Row = Record<string, unknown>;
const TS7_IDENTITY = {
  adapter: "ts7-api",
  version: "7.1.0-beta",
  wrapperSha256: "2219f428a7e55aaf1f7ad85b9b0f0cf5078aeb76ccc9a7c6036c92d48f492ffd",
  sdkSha256: "d28f34c05665541d61360752231611263d60097fbc2039d383d85b352b03fc4f",
  nativeSha256: "a183b1956edbe7e7d98f2249858eedf2d8a9790809cc4909db1276e202faaa70",
} as const;
const TS7_CLI_IDENTITY = {
  adapter: "tsc-cli",
  version: "7.1.0-beta",
  wrapperSha256: "2219f428a7e55aaf1f7ad85b9b0f0cf5078aeb76ccc9a7c6036c92d48f492ffd",
  sdkSha256: null,
  nativeSha256: "a183b1956edbe7e7d98f2249858eedf2d8a9790809cc4909db1276e202faaa70",
} as const;
const TS7RC_CLI_IDENTITY = {
  adapter: "tsc-cli",
  version: "7.1.1-rc",
  wrapperSha256: TS71RC_PROGRAM_CANDIDATE.wrapperSha256,
  sdkSha256: null,
  nativeSha256: TS71RC_PROGRAM_CANDIDATE.nativeSha256,
} as const;
const TS7_CORPUS = `microsoft/TypeScript@${PINS["7.1.0-beta"].commit}`;
const TS7_CLI_ADAPTER = "tsc-cli:node_modules/typescript-7-1/bin/tsc";
const TS7_TRANSPILE_SOURCE_SHA256 = "d273f976c9a84a7796d227ba98f75745ce71530a0262dc6885ea442cfafdaae2";
type CandidateIdentity = { adapter: string; version: string; wrapperSha256: string; sdkSha256: string | null; nativeSha256: string };
type SelfCalibration = { status: "verified" | "unverifiable"; pass: number; fail: number; otherFailures: { id: string; result: "timeout" | "configuration-rejected" | "crash" }[]; differences: { id: string }[] } | null;

const fail = (message: string): never => { throw new Error(`Cannot publish official coverage: ${message}`); };
const object = (value: unknown, field: string): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : fail(`${field} must be an object`);
const array = (value: unknown, field: string): unknown[] => Array.isArray(value) ? value : fail(`${field} must be an array`);
const text = (value: unknown, field: string): string => typeof value === "string" ? value : fail(`${field} must be a string`);
const count = (value: unknown, field: string): number =>
  Number.isSafeInteger(value) && (value as number) >= 0 ? value as number : fail(`${field} must be a non-negative integer`);
const hash = (value: unknown, field: string, nullable = false): string | null => {
  if (value === null && nullable) return null;
  const result = text(value, field);
  return HASH.test(result) ? result : fail(`${field} must be a lowercase SHA-256`);
};
const sha256 = (value: Uint8Array | string): string => createHash("sha256").update(value).digest("hex");
const readJson = (path: string): unknown => {
  try { return JSON.parse(readFileSync(path, "utf8")); }
  catch (error) { return fail(`${path} is not readable JSON: ${error instanceof Error ? error.message : String(error)}`); }
};
const readMaybeGzip = (path: string): Buffer => {
  const bytes = readFileSync(path);
  if (!path.endsWith(".gz")) return bytes;
  try { return gunzipSync(bytes, { maxOutputLength: 128 * 1024 * 1024 }); }
  catch (error) { return fail(`${path} is not readable gzip: ${error instanceof Error ? error.message : String(error)}`); }
};
const readJsonMaybeGzip = (path: string): unknown => {
  try { return JSON.parse(readMaybeGzip(path).toString("utf8")); }
  catch (error) { return fail(`${path} is not readable JSON: ${error instanceof Error ? error.message : String(error)}`); }
};
/** Reject workflow/artifact URLs and candidate fields at every accepted producer input. */
function rejectTransientFile(path: string): void {
  const content = readFileSync(path, "utf8");
  if (/https:\/\/github\.com\/[^\s"]+\/actions\/runs\/\d+/.test(content)) fail(`${path} contains a temporary workflow run URL`);
  if (/https:\/\/[^\s"]+\/actions\/artifacts\/\d+/.test(content)) fail(`${path} contains a temporary artifact URL`);
}
const exactKeys = (value: Row, keys: string): boolean => {
  const expected = new Set(keys.split(" "));
  return Object.keys(value).length === expected.size && Object.keys(value).every((key) => expected.has(key));
};
const timestamp = (value: unknown, field: string): string => {
  const result = text(value, field);
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(result) || !Number.isFinite(Date.parse(result))) {
    fail(`${field} must be an exact UTC timestamp`);
  }
  return result;
};

function pinFor(version: string): Version {
  if (!Object.hasOwn(PINS, version)) fail(`unknown TypeScript version ${version}`);
  return version as Version;
}

const WORKFLOW_NAME = /^(?:\.github\/workflows\/)?[a-z0-9][a-z0-9-]{0,63}(?:\.yml)?$/;
const AGGREGATOR_WORKFLOW = ".github/workflows/official-coverage-evidence.yml";
function sourceWorkflow(value: string | undefined, fallback: string): string {
  const workflow = value ?? fallback;
  if (!WORKFLOW_NAME.test(workflow)) fail("source workflow must be a safe workflow name or path");
  return workflow;
}
function parseProducerInput(value: OfficialProducerInput): OfficialProducerInput {
  if (!Number.isSafeInteger(value.runId) || value.runId <= 0) fail("producer.runId must be a positive integer");
  if (!Number.isSafeInteger(value.runAttempt) || value.runAttempt <= 0 || value.runAttempt > 100) fail("producer.runAttempt must be 1 through 100");
  if (!/^[a-f0-9]{40}$/.test(value.headSha)) fail("producer.headSha must be a full commit SHA");
  if (value.workflow !== AGGREGATOR_WORKFLOW) fail(`producer.workflow must be exactly ${AGGREGATOR_WORKFLOW}`);
  return { runId: value.runId, runAttempt: value.runAttempt,
    createdAt: timestamp(value.createdAt, "producer.createdAt"),
    workflow: value.workflow, headSha: value.headSha };
}

function sourceFor(version: Version, runnerSha256: string | null = null, workflow = WORKFLOW) {
  return { repository: "microsoft/TypeScript" as const, commit: PINS[version].commit, tag: PINS[version].tag,
    runnerSha256, workflow };
}

function rejectTransient(value: unknown, where: string): void {
  const serialized = JSON.stringify(value);
  const forbidden = [
    ["candidate", /"candidate"\s*:/i],
    ["compatibility rate", /"(?:compatibility|passRate|ranking)"\s*:/i],
    ["workflow run URL", /"runUrl"\s*:/i],
    ["artifact URL", /"(?:artifactUrl|artifact)"\s*:\s*"https?:/i],
  ] as const;
  for (const [label, pattern] of forbidden) if (pattern.test(serialized)) fail(`${where} contains a ${label} field`);
  if (/https:\/\/github\.com\/[^\s"]+\/actions\/runs\/\d+/.test(serialized)) fail(`${where} contains a temporary workflow run URL`);
  if (/https:\/\/[^\s"]+\/actions\/artifacts\/\d+/.test(serialized)) fail(`${where} contains a temporary artifact URL`);
}

/* ---------------------------------- JS compiler/conformance ---------------------------------- */

function jsReference(inputDir: string, version: Version, workflowNameOverride?: string) {
  const inventoryPath = join(inputDir, "executed-inventory.json");
  rejectTransientFile(inventoryPath);
  // Rebuild the full verified inventory first. The publication rows are a
  // projection; they are never the only validation of execution evidence.
  const inventory = verifyOfficialJsInventory(readJson(inventoryPath));
  if (inventory.authority.corpus.version !== version || inventory.authority.corpus.commit !== PINS[version].commit) {
    fail("executed inventory does not use the pinned corpus");
  }
  if (inventory.authority.execution !== "complete") fail("executed inventory is not complete");
  const categories = (["compiler", "conformance"] as const).map((name) => ({ name, instances: inventory.categories[name].instances }));
  const rows = inventory.entries.map((entry) => {
    if (entry.reference.status !== "verified-zero" && entry.reference.status !== "verified-nonzero") {
      fail(`${entry.id} is not a verified official reference execution`);
    }
    const execution = entry.configuration.execution;
    if (execution === null || execution.baselinePassed !== true) fail(`${entry.id} lacks passing official execution evidence`);
    const current = execution!;
    return { id: entry.id, source: entry.source, suite: entry.suite, label: entry.configuration.label,
      diagnosticCount: current.diagnosticCount, referenceStatus: entry.reference.status };
  });
  const zero = inventory.summary.verifiedZero;
  const nonzero = inventory.summary.verifiedNonzero;
  return {
    kind: "js-reference" as const,
    version,
    label: `TypeScript ${version} · 官方 compiler/conformance 参考执行`,
    source: sourceFor(version, inventory.authority.runnerSha256, sourceWorkflow(workflowNameOverride, "official-js-reference")),
    categories,
    counts: { enumeratedInstances: rows.length, executedInstances: rows.length, referenceZero: zero, referenceNonzero: nonzero },
    referenceChecks: null,
    selfCalibration: null,
    candidate: null,
    fixture: null as { kind: "fixture-libs"; rawManifestSha256: string; manifestSha256: string; syntheticLibSha256: string;
      delivered: number; scope: string } | null,
    rows,
  };
}

/* ---------------------------------- Official TranspileRunner ---------------------------------- */

type TranspileRecord = { id: string; source: string; configuration: string; kind: "js" | "declaration";
  officialTest: string; coverage: Row; referenceCheck: { status: "passed" | "failed" | "not-verified" };
  sourceSha256: string | null; baselineSha256: string | null };

function transpileSnapshot(inputPath: string, version: Version, workflowNameOverride?: string) {
  const rawBytes = readMaybeGzip(inputPath);
  const inventory = object(JSON.parse(rawBytes.toString("utf8")), "transpile-inventory.json");
  rejectTransient(inventory, "transpile inventory");
  const ts7 = version === "7.1.0-beta" || version === "7.1.1-rc";
  const schema = ts7 ? "tsc-compa-official-ts71-transpile" : "tsc-compa-official-js-transpile";
  if (inventory.schema !== schema || inventory.version !== 1) fail(`${version} transpile inventory has an unexpected schema`);
  const authority = object(inventory.authority, "transpile.authority");
  if (authority.category !== "transpile") fail("transpile inventory is not in the official transpile category");
  const pin = PINS[version];
  const corpus = ts7 ? authority : object(authority.corpus, "transpile.authority.corpus");
  if (corpus.commit !== pin.commit || corpus.version !== version) fail("transpile inventory does not use the pinned corpus");
  const runnerSha256 = ts7 ? null : hash(authority.runnerSha256, "transpile.authority.runnerSha256")!;
  const transpileSourceSha256 = ts7 ? hash(authority.sourceSha, "transpile.authority.sourceSha")! : null;
  if (transpileSourceSha256 !== null && transpileSourceSha256 !== TS7_TRANSPILE_SOURCE_SHA256) {
    fail("TS7 transpile inventory is not the pinned TranspileBaselineRunner source");
  }
  if (ts7 && sha256(rawBytes) !== OFFICIAL_TRANSPILE_REFERENCE[version].inventorySha256) {
    fail("TS7 transpile inventory bytes are not the pinned cached member");
  }
  const rawSources = inventory.sources;
  const sourceHashes = new Map<string, string>();
  if (rawSources !== undefined) {
    for (const [index, entry] of array(rawSources, "transpile.sources").entries()) {
      const source = object(entry, `transpile.sources[${index}]`);
      const path = text(source.source, `transpile.sources[${index}].source`);
      if (!/^transpile\/[A-Za-z0-9_.@+/-]+\.(?:ts|tsx)$/.test(path)) fail(`transpile source ${path} is not a case path`);
      if (sourceHashes.has(path)) fail(`transpile inventory repeats source ${path}`);
      sourceHashes.set(path, hash(source.sha256, `transpile.sources[${index}].sha256`)!);
    }
  }
  const records: TranspileRecord[] = array(inventory.records, "transpile.records").map((entry, index) => {
    const row = object(entry, `transpile.records[${index}]`);
    const id = text(row.id, `transpile.records[${index}].id`);
    const source = text(row.source, `transpile.records[${index}].source`);
    const kind = text(row.kind, `transpile.records[${index}].kind`);
    const officialTest = text(row.officialTest, `transpile.records[${index}].officialTest`);
    if (kind !== "js" && kind !== "declaration") fail(`${id} has an unknown output kind`);
    const prefix = `${source}#`, suffix = `:${kind}`;
    const derivedConfiguration = id.startsWith(prefix) && id.endsWith(suffix) ? id.slice(prefix.length, -suffix.length) : "";
    const configuration = row.configuration === undefined ? derivedConfiguration
      : text(row.configuration, `transpile.records[${index}].configuration`);
    if (configuration.length === 0 || /[\u0000-\u001f]/.test(configuration)) fail(`${id} has an unsafe configuration`);
    if (id !== `${source}#${configuration}:${kind}`) fail(`${id} does not match its source, configuration and output kind`);
    const rowSourceSha = row.sourceSha256 === undefined ? null : hash(row.sourceSha256, `${id}.sourceSha256`);
    if (ts7) {
      if (rowSourceSha === null) fail(`${id} lacks its source hash`);
      const previous = sourceHashes.get(source);
      if (previous !== undefined && previous !== rowSourceSha) fail(`${id} source hash does not match its source`);
      sourceHashes.set(source, rowSourceSha!);
    }
    const expectedSourceSha = sourceHashes.get(source);
    if (expectedSourceSha === undefined) fail(`${id} is not backed by a listed transpile source`);
    if (rowSourceSha !== null && rowSourceSha !== expectedSourceSha) fail(`${id} source hash does not match the listed source`);
    const coverage = object(row.coverage, `${id}.coverage`);
    if (!exactKeys(coverage, "result stage restored executed reason") || coverage.result !== "uncovered" ||
        coverage.stage !== "input" || coverage.restored !== false || coverage.executed !== false ||
        text(coverage.reason, `${id}.coverage.reason`).length === 0) {
      fail(`${id} must remain an unattempted input-stage gap, never a candidate comparison`);
    }
    const rawReference = row.referenceCheck;
    const status = typeof rawReference === "string" ? rawReference
      : text(object(rawReference, `${id}.referenceCheck`).status, `${id}.referenceCheck.status`);
    if (status !== "passed" && status !== "failed" && status !== "not-verified") fail(`${id} has an unknown official output-baseline status`);
    const baselineSha256 = row.baselineSha256 === undefined || row.baselineSha256 === null
      ? null : hash(row.baselineSha256, `${id}.baselineSha256`)!;
    if (status === "passed" && ts7 && baselineSha256 === null) {
      fail(`${id} passed without a baseline hash`);
    }
    return { id, source, configuration, kind: kind as "js" | "declaration", officialTest, coverage,
      referenceCheck: { status: status as "passed" | "failed" | "not-verified" }, sourceSha256: expectedSourceSha!, baselineSha256 };
  });
  const ids = new Set<string>();
  for (const record of records) {
    if (ids.has(record.id)) fail(`transpile inventory has a duplicate ID ${record.id}`);
    ids.add(record.id);
  }
  const coveredSources = new Set(records.map(({ source }) => source));
  for (const source of sourceHashes.keys()) {
    if (!coveredSources.has(source)) fail(`transpile inventory sources includes an uncovered source: ${source}`);
  }
  const passed = records.filter(({ referenceCheck }) => referenceCheck.status === "passed").length;
  const failed = records.filter(({ referenceCheck }) => referenceCheck.status === "failed").length;
  const notRun = records.filter(({ referenceCheck }) => referenceCheck.status === "not-verified").length;
  try {
    verifyOfficialTranspileDenominator(version, records.map(({ id }) => id), [...coveredSources]);
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
  if (ts7) {
    let expectedProjection: string;
    try { expectedProjection = lockedTranspileProjectionSha256(version); }
    catch (error) { return fail(error instanceof Error ? error.message : String(error)); }
    if (transpileProjectionSha256(records as unknown as Row[]) !== expectedProjection) {
      fail("TS7 transpile inventory projection does not match the cached official member");
    }
  }
  const coverage = object(inventory.coverage, "transpile.coverage");
  const sourceCount = coveredSources.size;
  if (count(coverage.sources, "transpile.coverage.sources") !== sourceCount ||
      count(coverage.official, "transpile.coverage.official") !== records.length ||
      count(coverage.restored, "transpile.coverage.restored") !== 0 ||
      count(coverage.executed, "transpile.coverage.executed") !== 0 ||
      count(coverage.compared, "transpile.coverage.compared") !== 0 ||
      count(coverage.uncovered, "transpile.coverage.uncovered") !== records.length) {
    fail("transpile coverage summary contradicts its per-case evidence");
  }
  if (inventory.referenceChecks !== undefined && inventory.referenceChecks !== null) {
    const checks = object(inventory.referenceChecks, "transpile.referenceChecks");
    if (checks.passed !== passed || checks.failed !== failed || checks["not-verified"] !== notRun ||
        array(checks.otherFailures, "transpile.referenceChecks.otherFailures").length !== 0) {
      fail("transpile reference summary contradicts its per-case evidence");
    }
  }
  return {
    kind: "transpile-reference" as const, version,
    label: `TypeScript ${version} · 官方 TranspileRunner 输出基线（参考）`,
    source: sourceFor(version, runnerSha256, sourceWorkflow(workflowNameOverride,
      version === "7.1.1-rc" ? "local-ts71rc-transpile" : version === "7.1.0-beta" ? "official-ts71-transpile" : "official-js-reference")),
    categories: [{ name: "transpile", instances: records.length }],
    counts: { enumeratedInstances: records.length, comparedInstances: 0, uncoveredInstances: records.length },
    referenceOutcomes: { passed, failed, notRun },
    referenceChecks: null, selfCalibration: null, candidate: null, fixture: null,
    rows: records.sort((a, b) => a.id.localeCompare(b.id)),
    transpileSourceSha256,
    release: version === "7.1.0-beta" ? OFFICIAL_TRANSPILE_REFERENCE["7.1.0-beta"].release : null,
    localRelease: version === "7.1.1-rc" ? OFFICIAL_TRANSPILE_REFERENCE["7.1.1-rc"].local : null,
    referenceSourceSha256: transpileSourceSha256,
  };
}

/* ---------------------------------- JS ProjectRunner ---------------------------------- */

function jsProjects(inputPath: string, version: Version, workflowNameOverride?: string) {
  rejectTransientFile(inputPath);
  const inventory = object(readJson(inputPath), "projects-inventory.json");
  if (inventory.schema !== "tsc-compa-official-js-project-inventory" || inventory.version !== 1) fail("projects inventory has an unexpected schema");
  const authority = object(inventory.authority, "projects.authority");
  if (authority.category !== "project" || authority.typescriptVersion !== version || authority.commit !== PINS[version].commit) {
    fail("projects inventory does not use the pinned project category");
  }
  const coverage = object(inventory.coverage, "projects.coverage");
  const records = array(inventory.records, "projects.records");
  if (count(coverage.official, "projects.coverage.official") !== records.length) fail("projects official count does not match its records");
  if (count(coverage.restored, "projects.coverage.restored") !== 0 || count(coverage.executed, "projects.coverage.executed") !== 0 ||
      count(coverage.compared, "projects.coverage.compared") !== 0 || count(coverage.uncovered, "projects.coverage.uncovered") !== records.length) {
    fail("projects inventory must remain candidate-unexecuted");
  }
  const summary = object(inventory.referenceChecks, "projects.referenceChecks");
  const seen = new Set<string>();
  let passed = 0, failed = 0, notRun = 0;
  const rows = records.map((value, index) => {
    const record = object(value, `projects.records[${index}]`);
    const id = text(record.id, `projects.records[${index}].id`);
    if (seen.has(id)) fail(`projects inventory has a duplicate ID ${id}`);
    seen.add(id);
    const check = object(record.referenceCheck, `projects.records[${index}].referenceCheck`);
    const status = text(check.status, `projects.records[${index}].referenceCheck.status`);
    if (status === "passed") passed++;
    else if (status === "failed") failed++;
    else if (status === "not-verified") notRun++;
    else fail(`${id} has an unknown reference check state`);
    return { id, referenceCheck: status === "passed" ? "passed" : status === "failed" ? "failed" : "not-run" };
  });
  if (count(summary.passed, "projects.referenceChecks.passed") !== passed ||
      count(summary.failed, "projects.referenceChecks.failed") !== failed ||
      count(summary["not-verified"], "projects.referenceChecks.not-verified") !== notRun ||
      array(summary.otherFailures, "projects.referenceChecks.otherFailures").length !== 0) {
    fail("projects reference summary contradicts its per-case checks or has unattributed failures");
  }
  return {
    kind: "js-projects-reference" as const,
    version,
    label: `TypeScript ${version} · 官方 ProjectRunner（参考检查，未执行候选）`,
    source: sourceFor(version, hash(authority.runnerSha256, "projects.authority.runnerSha256"), sourceWorkflow(workflowNameOverride, "official-js-reference")),
    categories: [{ name: "project", instances: rows.length }],
    counts: { enumeratedInstances: rows.length },
    referenceChecks: { executed: passed + failed, passed, failed, notRun },
    selfCalibration: null,
    candidate: null,
    fixture: null as { kind: "fixture-libs"; rawManifestSha256: string; manifestSha256: string; syntheticLibSha256: string;
      delivered: number; scope: string } | null,
    rows,
  };
}

function validateProjectDiagnostic(value: unknown, field: string, depth = 0): void {
  if (depth > 32) fail(`${field} ProjectRunner diagnostic nesting exceeds the limit`);
  const item = object(value, field);
  if (!exactKeys(item, "file start length code category message related") ||
      (item.file !== null && (typeof item.file !== "string" || item.file.length === 0)) ||
      (item.start !== null && (!Number.isSafeInteger(item.start) || Number(item.start) < 0)) ||
      (item.length !== null && (!Number.isSafeInteger(item.length) || Number(item.length) < 0)) ||
      !Number.isSafeInteger(item.code) || Number(item.code) < 0 ||
      !Number.isSafeInteger(item.category) || Number(item.category) < 0 || Number(item.category) > 3 ||
      typeof item.message !== "string") fail(`${field} is not a ProjectRunner diagnostic`);
  for (const [i, related] of array(item.related, `${field}.related`).entries()) validateProjectDiagnostic(related, `${field}.related[${i}]`, depth + 1);
}

function jsProjectCalibration(path: string, version: Exclude<Version, "7.1.0-beta" | "7.1.1-rc">, generatedAt: string) {
  const bytes = readFileSync(path);
  const report = object(JSON.parse(bytes.toString("utf8")), "ProjectRunner calibration");
  const pin = JS_PROJECT_CALIBRATION_PINS[version];
  if (report.version !== version || report.scope !== "official-js-project-runner-diagnostics") fail("invalid ProjectRunner calibration scope");
  const authority = object(report.authority, "ProjectRunner calibration authority");
  const compiler = object(report.candidate, "ProjectRunner calibration compiler");
  if (authority.commit !== PINS[version].commit || authority.packageVersion !== version || authority.runnerSha256 !== pin.runnerSha256 ||
      compiler.version !== version || compiler.sha256 !== pin.compilerSha256) fail("ProjectRunner calibration does not use the pinned runner and npm compiler");
  if (report.captureSha256 !== pin.captureSha256) fail("ProjectRunner replay does not identify the pinned official capture");
  const records = array(report.rows, "ProjectRunner rows");
  const rows = records.map((value) => {
    const record = object(value, "ProjectRunner row");
    const id = text(record.id, "ProjectRunner ID");
    const coverage = coverageOf(record.coverage, id);
    if (coverage.result === "compared") {
      const expected = array(record.expected, `${id}.expected`);
      const actual = array(record.actual, `${id}.actual`);
      expected.forEach((item, i) => validateProjectDiagnostic(item, `${id}.expected[${i}]`));
      actual.forEach((item, i) => validateProjectDiagnostic(item, `${id}.actual[${i}]`));
      // The producer uses deep diagnostic comparison, not string formatting.
      const equal = isDeepStrictEqual(expected, actual);
      if (record.equal !== equal) fail(`${id} ProjectRunner verdict contradicts its diagnostics`);
      return { id, coverage, verdict: equal ? "pass" : "fail" };
    }
    if (Object.hasOwn(record, "equal")) fail(`${id} has a ProjectRunner verdict without comparison`);
    return { id, coverage, verdict: coverage.result === "uncovered" ? null : "fail" };
  });
  if (rows.length !== pin.instances || sha256(JSON.stringify(rows.map(({ id }) => id).sort())) !== pin.idsSha256) {
    fail("ProjectRunner calibration does not match the fixed official IDs");
  }
  if (sha256(bytes) !== pin.replaySha256) fail("ProjectRunner replay bytes do not match the pinned verified report");
  if (jsProjectCalibrationProjectionSha256(rows) !== pin.projectionSha256) fail("ProjectRunner replay does not match the pinned published projection");
  const matched = rows.filter(({ verdict }) => verdict === "pass").length;
  const different = rows.filter(({ coverage, verdict }) => coverage.result === "compared" && verdict === "fail").length;
  if (report.matched !== matched || report.different !== different) fail("ProjectRunner calibration totals contradict its cases");
  const coverage = object(report.coverage, "ProjectRunner coverage");
  const n = (key: string) => count(coverage[key], `ProjectRunner coverage.${key}`);
  if (n("official") !== pin.instances || n("records") !== pin.instances) fail("invalid ProjectRunner calibration denominator");
  const snapshot = calibrationCoverage({ kind: "js-projects-calibration", version, generatedAt, label: `TypeScript ${version} · ProjectRunner 诊断自校准`,
    runnerSha256: pin.runnerSha256, categories: [{ name: "project", instances: pin.instances }],
    counts: { enumeratedInstances: pin.instances, executionGatedInstances: 0, plannedInstances: pin.instances,
      restoredInstances: n("restored"), executedInstances: n("executed"), comparedInstances: n("compared"),
      configurationRejectedInstances: n("rejected"), crashedInstances: n("crashed"), timedOutInstances: n("timedOut"),
      uncoveredInstances: n("uncovered"), uncoveredByStage: Object.fromEntries(STAGES.map((stage) => [stage,
        count(object(coverage.byStage, "ProjectRunner coverage.byStage")[stage], `ProjectRunner coverage.byStage.${stage}`)])) }, rows,
    candidate: { adapter: "js-project-runner", version, compilerSha256: pin.compilerSha256 }, selfCalibrationStatus: "verified",
    workflow: JS_PROJECT_CALIBRATION_SOURCE });
  return { ...snapshot, projectCalibrationEvidence: { captureSha256: pin.captureSha256, replaySha256: pin.replaySha256 } };
}

/* ---------------------------------- TS7 Program / CLI ---------------------------------- */

type CoverageRow = { id: string; coverage: Row; verdict?: "pass" | "fail" | null };
type SummaryShape = {
  program: boolean;
  categories: { name: string; instances: number }[];
  counts: Record<string, number | Record<string, number>>;
};

function coverageOf(value: unknown, id: string): Row {
  const coverage = object(value, `${id}.coverage`);
  const result = text(coverage.result, `${id}.coverage.result`);
  if (!["compared", "configuration-rejected", "crash", "timeout", "uncovered"].includes(result)) fail(`${id} has an unknown coverage result`);
  if (result === "uncovered") {
    if (typeof coverage.stage !== "string" || !(STAGES as readonly string[]).includes(coverage.stage) ||
        typeof coverage.reason !== "string" || coverage.reason.length === 0) fail(`${id} uncovered row has no stage or reason`);
    if (coverage.restored !== false && coverage.restored !== true) fail(`${id} uncovered row has an invalid restored flag`);
    if (coverage.executed !== false && coverage.executed !== true) fail(`${id} uncovered row has an invalid executed flag`);
  } else if (coverage.restored !== true || coverage.executed !== true) {
    fail(`${id} non-uncovered row must be restored and executed`);
  }
  return coverage;
}

function calibrationCoverage(input: { kind: Kind; version: Version; label: string;
  runnerSha256: string | null; categories: unknown; counts: Record<string, number | Record<string, number>>;
  rows: unknown[]; generatedAt: string; candidate: OfficialCandidateIdentity | null; selfCalibrationStatus: "verified" | "unverifiable" | null;
  workflow?: string; fixture?: { rawManifestSha256: string; manifestSha256: string; syntheticLibSha256: string;
    delivered: number; scope: string } | null; kindOverride?: Kind }) {
  const seen = new Set<string>();
  const rows: CoverageRow[] = input.rows.map((value, index) => {
    const row = object(value, `evidence[${index}]`);
    const id = text(row.id, `evidence[${index}].id`);
    if (seen.has(id)) fail(`calibration evidence has a duplicate ID ${id}`);
    seen.add(id);
    const coverage = coverageOf(row.coverage, id);
    const result = coverage.result as string;
    const rawVerdict = row.verdict;
    if (rawVerdict !== undefined && rawVerdict !== null && rawVerdict !== "pass" && rawVerdict !== "fail") fail(`${id} has an unknown verdict`);
    if (rawVerdict !== undefined && rawVerdict !== null && result !== "compared" && result !== "timeout" && result !== "crash" && result !== "configuration-rejected") {
      fail(`${id} has a verdict on a result that cannot carry one`);
    }
    if (rawVerdict !== undefined) return { id, coverage, verdict: rawVerdict as "pass" | "fail" | null };
    return { id, coverage };
  });
  const categories = array(input.categories, "categories").map((value, index) => {
    const category = object(value, `categories[${index}]`);
    return { name: text(category.name, `categories[${index}].name`), instances: count(category.instances, `categories[${index}].instances`) };
  });
  const counted = (result: string) => rows.filter(({ coverage }) => coverage.result === result).length;
  const derived: Record<string, number> = {
    restoredInstances: rows.filter(({ coverage }) => coverage.restored === true).length,
    executedInstances: rows.filter(({ coverage }) => coverage.executed === true).length,
    comparedInstances: counted("compared"),
    configurationRejectedInstances: counted("configuration-rejected"),
    crashedInstances: counted("crash"),
    timedOutInstances: counted("timeout"),
    uncoveredInstances: counted("uncovered"),
  };
  for (const [key, value] of Object.entries(derived)) {
    if (input.counts[key] !== value) fail(`${key} contradicts per-case evidence`);
  }
  const stages = Object.fromEntries(STAGES.map((stage) => [stage, rows.filter(({ coverage }) => coverage.result === "uncovered" && coverage.stage === stage).length]));
  const producerStages = input.counts.uncoveredByStage;
  if (typeof producerStages !== "object" || producerStages === null) fail("uncoveredByStage is missing");
  for (const stage of STAGES) if ((producerStages as Record<string, unknown>)[stage] !== stages[stage]) fail(`uncoveredByStage.${stage} contradicts per-case evidence`);
  const compared = rows.filter(({ coverage }) => coverage.result === "compared");
  const otherFailures = rows.filter(({ coverage }) => (coverage.result === "timeout" || coverage.result === "crash" || coverage.result === "configuration-rejected"));
  let selfCalibration: SelfCalibration = null;
  if (input.selfCalibrationStatus === "unverifiable") {
    if (compared.some(({ verdict }) => verdict === "pass" || verdict === "fail")) {
      fail("unverifiable self-calibration must not retain per-case verdicts");
    }
    selfCalibration = { status: "unverifiable", pass: 0, fail: 0,
      otherFailures: otherFailures.map(({ id, coverage }) => ({ id, result: coverage.result as "timeout" | "configuration-rejected" | "crash" })),
      differences: [] };
  } else if (input.selfCalibrationStatus === "verified") {
    const withVerdict = compared.filter(({ verdict }) => verdict === "pass" || verdict === "fail");
    if (withVerdict.length !== compared.length) fail("compared rows must all carry the same self-calibration verdict kind");
    const failed = compared.filter(({ verdict }) => verdict === "fail").map(({ id }) => ({ id })).sort((a, b) => a.id.localeCompare(b.id));
    selfCalibration = {
      status: "verified",
      pass: compared.filter(({ verdict }) => verdict === "pass").length,
      fail: failed.length,
      otherFailures: otherFailures.map(({ id, coverage }) => ({ id, result: coverage.result as "timeout" | "configuration-rejected" | "crash" })),
      differences: failed,
    };
  }
  const counts: Record<string, number | Record<string, number>> = { ...input.counts };
  return {
    kind: input.kindOverride ?? input.kind, version: input.version, label: input.label, generatedAt: input.generatedAt,
    source: sourceFor(input.version, input.runnerSha256, input.workflow ?? WORKFLOW), candidate: input.candidate, categories, counts,
    referenceChecks: null, selfCalibration,
    fixture: input.fixture === undefined ? null : input.fixture as { kind: "fixture-libs"; rawManifestSha256: string;
      manifestSha256: string; syntheticLibSha256: string; delivered: number; scope: string } | null,
    rows,
  };
}

function candidateIdentity(summary: Record<string, unknown>, local: boolean, referenceVersion: Version): CandidateIdentity | null {
  if (summary.evidence === undefined) return null;
  const evidence = object(summary.evidence, "summary.evidence");
  const rawCandidate = evidence.candidate;
  if (rawCandidate === undefined) return null;
  const candidate = object(rawCandidate, "summary.evidence.candidate");
  const adapter = text(candidate.adapter, "summary.evidence.candidate.adapter");
  const version = text(candidate.version, "summary.evidence.candidate.version");
  const wrapperSha256 = hash(candidate.wrapperSha256, "summary.evidence.candidate.wrapperSha256")!;
  const sdkSha256 = hash(candidate.sdkSha256, "summary.evidence.candidate.sdkSha256")!;
  const nativeSha256 = hash(candidate.nativeSha256, "summary.evidence.candidate.nativeSha256")!;
  const pin = local ? (referenceVersion === "7.1.1-rc" ? TS71RC_LOCAL_PROGRAM.candidate : TS71_LOCAL_PROGRAM.candidate) : TS7_IDENTITY;
  if (adapter !== pin.adapter || version !== pin.version || wrapperSha256 !== pin.wrapperSha256 ||
      sdkSha256 !== pin.sdkSha256 || nativeSha256 !== pin.nativeSha256) {
    fail(`Program summary candidate identity does not match the pinned TS7 npm ${local ? TS71_LOCAL_PROGRAM.platform : "Linux/x64"} reference`);
  }
  return { adapter, version, wrapperSha256, sdkSha256, nativeSha256 };
}

function programSnapshot(inputPath: string, version: Version, generatedAt: string, workflowNameOverride?: string, local = false) {
  const raw = local ? readMaybeGzip(inputPath) : null;
  if (raw === null) rejectTransientFile(inputPath);
  else if (/https:\/\/github\.com\/[^\s"]+\/actions\/runs\/\d+|https:\/\/[^\s"]+\/actions\/artifacts\/\d+/.test(raw.toString("utf8"))) {
    fail("local Program aggregate contains a temporary workflow or artifact URL");
  }
  const expectedSummary = version === "7.1.1-rc" ? TS71RC_LOCAL_PROGRAM.summarySha256 : TS71_LOCAL_PROGRAM.summarySha256;
  if (raw !== null && sha256(raw) !== expectedSummary) fail("local Program aggregate does not match the fixed replay");
  const summary = object(raw === null ? readJson(inputPath) : JSON.parse(raw.toString("utf8")), "summary.json");
  const candidate = candidateIdentity(summary, local, version);
  if (local && candidate === null) fail("local Program aggregate requires the pinned compiler identity");
  const selfCalibrationStatus = candidate === null ? "unverifiable" as const : "verified" as const;
  const inventory = object(summary.summary, "summary.summary");
  const coverage = object(summary.coverage, "summary.coverage");
  const records = array(summary.records, "summary.records");
  // An older artifact without candidate identity can publish only its coverage
  // and diagnostics shape. Its verdicts are not self-calibration evidence.
  const rows = candidate === null
    ? records.map((value, index) => {
        const row = object(value, `summary.records[${index}]`);
        const { verdict: _verdict, ...rest } = row;
        return rest;
      })
    : records;
  const categories = array(coverage.enumeratedCategories, "coverage.enumeratedCategories").map((value) => {
    const category = object(value, "coverage.enumeratedCategories entry");
    return { name: text(category.name, "category.name"), instances: count(category.instances, "category.instances") };
  });
  const stages = object(coverage.byStage, "coverage.byStage");
  const counts = {
    enumeratedInstances: count(inventory.enumeratedInstances, "summary.enumeratedInstances"),
    executionGatedInstances: count(inventory.executionGatedInstances, "summary.executionGatedInstances"),
    plannedInstances: count(coverage.records, "coverage.records"),
    restoredInstances: count(coverage.restored, "coverage.restored"),
    executedInstances: count(coverage.executed, "coverage.executed"),
    comparedInstances: count(coverage.compared, "coverage.compared"),
    configurationRejectedInstances: count(coverage.rejected, "coverage.rejected"),
    crashedInstances: count(coverage.crashed, "coverage.crashed"),
    timedOutInstances: count(coverage.timedOut, "coverage.timedOut"),
    uncoveredInstances: count(coverage.uncovered, "coverage.uncovered"),
    uncoveredByStage: Object.fromEntries(STAGES.map((stage) => [stage, count(stages[stage], `coverage.byStage.${stage}`)])),
  };
  const runnerExclusions = summary.runnerExclusions === undefined ? null : array(summary.runnerExclusions, "summary.runnerExclusions");
  const exclusionCounts = runnerExclusions === null ? null : verifyPinnedProgramScope(runnerExclusions, rows, categories,
    version as "7.1.0-beta" | "7.1.1-rc");
  if (exclusionCounts !== null && (exclusionCounts.sources !== count(inventory.runnerSkippedSources, "summary.runnerSkippedSources") ||
      exclusionCounts.configurations !== counts.executionGatedInstances)) fail("Program exclusion totals contradict the runner summary");
  if (summary.executableCategories !== undefined && (exclusionCounts === null ||
      !isDeepStrictEqual(summary.executableCategories, exclusionCounts.executableCategories))) {
    fail("Program executable categories contradict the pinned runner evidence");
  }
  if (local && exclusionCounts === null) fail("local Program aggregate lacks the official exclusions");
  const localKind = version === "7.1.1-rc" ? TS71RC_LOCAL_PROGRAM_KIND : TS71_LOCAL_PROGRAM_KIND;
  const snapshot = calibrationCoverage({
    kind: "ts7-program", ...(local ? { kindOverride: localKind } : {}), version,
    label: local ? `TypeScript ${version} · 官方 Program（macOS arm64 本地自校准）`
      : `TypeScript ${version} · 官方 Program（自校准与测试器覆盖）`,
    runnerSha256: null, categories, counts, rows, generatedAt, candidate, selfCalibrationStatus,
    workflow: sourceWorkflow(workflowNameOverride, "official-project-coverage"),
  });
  return exclusionCounts === null ? snapshot : { ...snapshot,
    executableCategories: exclusionCounts.executableCategories,
    runnerExclusions: { sources: exclusionCounts.sources, configurations: exclusionCounts.configurations },
    rows: [...snapshot.rows, ...runnerExclusions!.map((runnerExclusion) => ({ runnerExclusion }))] };
}

function cliIdentity(meta: Record<string, unknown>, fixture: boolean): CandidateIdentity {
  if (meta.corpus !== TS7_CORPUS) fail("CLI report corpus is not the pinned TypeScript 7.1.0-beta commit");
  if (meta.tscVersion !== "7.1.0-beta" || meta.mode !== "official" || meta.adapter !== TS7_CLI_ADAPTER) {
    fail("CLI report is not the pinned official TS7 tsc-cli adapter");
  }
  if (meta.verdictEligible !== true) fail("CLI report is not verdict-eligible");
  const tools = object(meta.tools, "meta.tools");
  if (tools.platform !== "linux/x64") fail("CLI report was not produced on the pinned linux/x64 platform");
  const reference = object(tools.reference, "meta.tools.reference");
  if (reference.path !== `official-tsctests:${PINS["7.1.0-beta"].commit}` || reference.version !== "7.1.0-beta") {
    fail("CLI report reference is not the pinned official tsctests runner");
  }
  const candidate = object(tools.candidate, "meta.tools.candidate");
  const native = object(candidate.native, "meta.tools.candidate.native");
  const wrapperSha256 = hash(candidate.sha256, "meta.tools.candidate.sha256")!;
  const nativeSha256 = hash(native.sha256, "meta.tools.candidate.native.sha256")!;
  const expectedWrapper = TS7_CLI_IDENTITY.wrapperSha256;
  const expectedNative = TS7_CLI_IDENTITY.nativeSha256;
  const versionOk = fixture ? candidate.version === "7.1.0-beta" : candidate.version === "Version 7.1.0-beta";
  const nativePathOk = fixture
    ? String(native.path).endsWith("/official-cli/fixture-libs/tsc")
    : String(native.path).endsWith("/@typescript/typescript-linux-x64/lib/tsc");
  if (!versionOk || !String(candidate.path).endsWith("/node_modules/typescript-7-1/bin/tsc") || !nativePathOk ||
      wrapperSha256 !== expectedWrapper || nativeSha256 !== expectedNative) {
    fail(fixture
      ? "CLI fixture candidate wrapper/native does not match the pinned TS7 npm Linux/x64 reference"
      : "CLI report candidate is not the pinned TS7 npm Linux/x64 reference");
  }
  if (!fixture && Object.hasOwn(candidate, "fixtureLibs")) fail("A standard CLI report cannot carry fixture-libs evidence");
  if (fixture) {
    const libs = object(candidate.fixtureLibs, "meta.tools.candidate.fixtureLibs");
    if (libs.wrapperSha256 !== expectedWrapper || libs.sourceNativeSha256 !== expectedNative) {
      fail("CLI fixture libs do not describe the pinned wrapper/native source");
    }
    hash(libs.manifestSha256, "meta.tools.candidate.fixtureLibs.manifestSha256");
    hash(libs.syntheticLibSha256, "meta.tools.candidate.fixtureLibs.syntheticLibSha256");
    count(libs.delivered, "meta.tools.candidate.fixtureLibs.delivered");
  }
  return { ...TS7_CLI_IDENTITY, adapter: "tsc-cli", version: "7.1.0-beta", wrapperSha256, nativeSha256 };
}

/**
 * Validate the delivered fixture-libs manifest. It is not the original npm
 * compiler environment: the same native is replayed with pinned synthetic
 * default libraries. Keep the raw manifest hash and the declared pins distinct.
 */
function fixtureIdentity(meta: Record<string, unknown>, path: string) {
  rejectTransientFile(path);
  const bytes = readFileSync(path);
  const rawSha256 = sha256(bytes);
  const manifest = object(readJson(path), "fixture-libs.json");
  if (manifest.schema !== "tsc-compa-official-fixture-libs" || manifest.version !== 1) fail("fixture-libs.json has an unexpected schema");
  const source = object(manifest.source, "fixture-libs.source");
  const native = object(manifest.native, "fixture-libs.native");
  const wrapper = object(native.wrapper, "fixture-libs.native.wrapper");
  const delivered = array(manifest.delivered, "fixture-libs.delivered");
  const syntheticLibSha256 = hash(source.syntheticLibSha256, "fixture-libs.source.syntheticLibSha256")!;
  if (wrapper.sha256 !== TS7_CLI_IDENTITY.wrapperSha256 || native.sourceSha256 !== TS7_CLI_IDENTITY.nativeSha256 ||
      native.copiedSha256 !== TS7_CLI_IDENTITY.nativeSha256) {
    fail("fixture-libs does not bind the pinned wrapper/native");
  }
  const libNames = object(source.libNames, "fixture-libs.source.libNames");
  const sys = object(source.sys, "fixture-libs.source.sys");
  if (syntheticLibSha256 !== "7dee939514de4bde7a51760a39e2b3bfa068bfc4a2939e1dbad2bfdf2dc4662e" ||
      source.syntheticLibBytes !== 651 || delivered.length !== 116 || libNames.count !== delivered.length ||
      sys.sha256 !== "b99b42a196eff312d5942ff5f846d5344897aedc6cac15048f022a91577db7a6" ||
      libNames.sha256 !== "3075c28e2d38744e3da41e4e815c40e41d8eb670dfcbf08c438a8d74b753da30") {
    fail("fixture-libs is not the fixed official synthetic library environment");
  }
  const expectedParsed = object(object(object(meta.tools, "meta.tools").candidate, "meta.tools.candidate").fixtureLibs,
    "meta.tools.candidate.fixtureLibs");
  const manifestSha256 = hash(manifest.manifestSha256, "fixture-libs.manifestSha256")!;
  if (manifestSha256 !== sha256(JSON.stringify({ ...manifest, manifestSha256: "" })) ||
      manifestSha256 !== expectedParsed.manifestSha256 ||
      syntheticLibSha256 !== expectedParsed.syntheticLibSha256 ||
      delivered.length !== expectedParsed.delivered) {
    fail("fixture-libs does not match the report tool evidence");
  }
  const seen = new Set<string>();
  for (const [index, entry] of delivered.entries()) {
    const file = object(entry, `fixture-libs.delivered[${index}]`);
    const name = text(file.name, `fixture-libs.delivered[${index}].name`);
    if (hash(file.sha256, `fixture-libs.delivered[${index}].sha256`) !== syntheticLibSha256 ||
        file.bytes !== 651 || !/^lib\.[a-z0-9._-]+\.ts$/.test(name) || seen.has(name)) {
      fail(`fixture-libs.delivered[${index}] is not the pinned synthetic library`);
    }
    seen.add(name);
  }
  return { kind: "fixture-libs" as const, rawManifestSha256: rawSha256, manifestSha256,
    syntheticLibSha256, delivered: delivered.length,
    scope: "single native under pinned synthetic default libs; not the original npm compiler environment" };
}

function cliSnapshot(inputDir: string, version: Version, generatedAt: string, workflowNameOverride?: string, fixtureLibsPath?: string) {
  if (version !== "7.1.0-beta") fail("TS7 CLI report requires TS 7.1.0-beta");
  rejectTransientFile(join(inputDir, "metrics.json"));
  rejectTransientFile(join(inputDir, "details.json"));
  const metrics = object(readJson(join(inputDir, "metrics.json")), "metrics.json");
  const meta = object(metrics.meta, "metrics.meta");
  const identity = cliIdentity(meta, fixtureLibsPath !== undefined);
  const fixture = fixtureLibsPath === undefined ? null : fixtureIdentity(meta, fixtureLibsPath);
  const coverage = object(meta.coverage, "meta.coverage");
  const categories = array(coverage.enumeratedCategories, "coverage.enumeratedCategories").map((value) => {
    const category = object(value, "coverage.enumeratedCategories entry");
    return { name: text(category.name, "category.name"), instances: count(category.instances, "category.instances") };
  });
  const inventoryPath = [join(inputDir, "inventory.json"), join(dirname(inputDir), "inventory.json")]
    .find((path) => existsSync(path));
  if (inventoryPath === undefined) fail("CLI report has no adjacent official inventory.json");
  const inventoryFile = inventoryPath!;
  rejectTransientFile(inventoryFile);
  const inventoryBytes = readFileSync(inventoryFile);
  const inventory = verifyCliInventory(readJson(inventoryFile));
  const usesReducedLibrary = new Set((inventory.programs ?? []).filter((receipt) => receipt.defaultLibs.length !== 0).map(({ id }) => id));
  const manifest = object(meta.manifest, "meta.manifest");
  const manifestSha256 = text(manifest.sha256, "meta.manifest.sha256");
  if (manifestSha256 !== sha256(inventoryBytes) ||
      manifest.selectedIdsSha256 !== sha256(JSON.stringify(inventory.records.map((record) => record.id))) ||
      manifest.parsedInputsSha256 !== manifestSha256) {
    fail("CLI report is not bound to its official invocation inventory");
  }
  const tools = object(meta.tools, "meta.tools");
  const reference = object(tools.reference, "meta.tools.reference");
  if (reference.sha256 !== manifestSha256) fail("CLI reference evidence is not bound to the invocation inventory");
  const details = array(readJson(join(inputDir, "details.json")), "details.json");
  if (details.length !== inventory.records.length) fail("CLI details do not cover every official invocation");
  const seen = new Set<string>();
  const rows = details.map((value, index) => {
    const row = object(value, `details[${index}]`);
    const id = text(row.id, `details[${index}].id`);
    if (inventory.records[index]?.id !== id || seen.has(id)) fail(`CLI details are reordered, duplicated or outside the official inventory at ${id}`);
    seen.add(id);
    const rowCoverage = object(row.coverage, `${id}.coverage`);
    const result = text(rowCoverage.result, `${id}.coverage.result`);
    if (result === "compared") {
      if (fixture === null && usesReducedLibrary.has(id)) fail(`${id} used reduced official libraries and cannot be published as a standard CLI comparison`);
      const comparison = object(row.comparison, `${id}.comparison`);
      const verdict = text(comparison.compatibility, `${id}.comparison.compatibility`);
      if (verdict !== "pass" && verdict !== "fail") fail(`${id} has no comparable compatibility verdict`);
      return { id, coverage: rowCoverage, verdict };
    }
    return { id, coverage: rowCoverage };
  });
  const stages = object(coverage.byStage, "coverage.byStage");
  const counts = {
    enumeratedInstances: rowsEnumerated(categories),
    executionGatedInstances: 0,
    plannedInstances: count(coverage.records, "coverage.records"),
    restoredInstances: count(coverage.restored, "coverage.restored"),
    executedInstances: count(coverage.executed, "coverage.executed"),
    comparedInstances: count(coverage.compared, "coverage.compared"),
    configurationRejectedInstances: count(coverage.rejected, "coverage.rejected"),
    crashedInstances: count(coverage.crashed, "coverage.crashed"),
    timedOutInstances: count(coverage.timedOut, "coverage.timedOut"),
    uncoveredInstances: count(coverage.uncovered, "coverage.uncovered"),
    uncoveredByStage: Object.fromEntries(STAGES.map((stage) => [stage, count(stages[stage], `coverage.byStage.${stage}`)])),
  };
  return calibrationCoverage({
    kind: "ts7-cli", kindOverride: fixture === null ? undefined : "ts7-cli-fixture", version,
    label: fixture === null
      ? "TypeScript 7.1.0-beta · 真实 CLI（官方自校准与测试器覆盖）"
      : "TypeScript 7.1.0-beta · 真实 CLI 校准（使用官方测试宿主的默认库）",
    runnerSha256: reference.sha256 as string, categories, counts, rows, generatedAt,
    candidate: identity, selfCalibrationStatus: "verified", workflow: sourceWorkflow(workflowNameOverride, "official-ts71-cli"),
    ...(fixture === null ? {} : { fixture }),
  });
}

const publicReason = (value: string): string => value.replace(/(?:\/Users|\/private|\/tmp)\/[^\s"]+/g, "[local path]");

function rcCliSnapshot(directory: string, generatedAt: string) {
  const { lock } = loadRcCliReference();
  const replay = lock.replay!;
  if (replay === undefined) fail("RC CLI publication has no locked replay");
  const dispositionsPath = join(directory, "dispositions.json");
  const detailsPath = join(directory, "details.json.gz");
  const dispositionsBytes = readFileSync(dispositionsPath);
  const detailsBytes = readMaybeGzip(detailsPath);
  if (sha256(dispositionsBytes) !== replay.dispositions.sha256 || sha256(detailsBytes) !== replay.details.rawSha256) {
    fail("RC CLI replay bytes do not match the repository lock");
  }
  const dispositions = object(JSON.parse(dispositionsBytes.toString("utf8")), "RC CLI dispositions");
  const expectedCases = array(dispositions.cases, "RC CLI dispositions.cases").map((entry, index) => {
    const row = object(entry, `RC CLI dispositions.cases[${index}]`);
    return { id: text(row.id, `RC CLI dispositions.cases[${index}].id`),
      kind: text(row.kind, `RC CLI dispositions.cases[${index}].kind`),
      disposition: text(row.disposition, `RC CLI dispositions.cases[${index}].disposition`) };
  });
  const details = array(JSON.parse(detailsBytes.toString("utf8")), "RC CLI details");
  if (details.length !== expectedCases.length || details.length !== replay.summary.records) fail("RC CLI replay does not cover the complete official inventory");
  const rows = details.map((value, index) => {
    const row = object(value, `RC CLI details[${index}]`);
    const id = text(row.id, `RC CLI details[${index}].id`);
    const disposition = expectedCases[index]!;
    if (id !== disposition.id) fail(`RC CLI details are reordered or duplicated at ${id}`);
    const rawCoverage = coverageOf(row.coverage, id);
    const coverage = typeof rawCoverage.reason === "string" ? { ...rawCoverage, reason: publicReason(rawCoverage.reason) } : rawCoverage;
    if (coverage.result !== "compared") return { id, coverage };
    const comparison = object(row.comparison, `${id}.comparison`);
    const verdict = text(comparison.compatibility, `${id}.comparison.compatibility`);
    if (verdict !== "pass" && verdict !== "fail") fail(`${id} has no RC CLI diagnostic verdict`);
    return { id, coverage, verdict };
  });
  const categories = ["check", "build", "watch"].map((name) => ({
    name, instances: count(lock.inventory.summary.byKind[name as "check" | "build" | "watch"], `RC CLI ${name} inventory`),
  }));
  const counts = {
    enumeratedInstances: replay.summary.records, executionGatedInstances: 0, plannedInstances: replay.summary.records,
    restoredInstances: replay.summary.restored, executedInstances: replay.summary.executed,
    comparedInstances: replay.summary.diagnosticCompared, configurationRejectedInstances: 0,
    crashedInstances: 0, timedOutInstances: 0, uncoveredInstances: replay.summary.records - replay.summary.diagnosticCompared,
    uncoveredByStage: Object.fromEntries(STAGES.map((stage) => [stage,
      rows.filter((row) => row.coverage.result === "uncovered" && row.coverage.stage === stage).length])),
  };
  const snapshot = calibrationCoverage({ kind: "ts7-cli-rc", version: "7.1.1-rc",
    label: "TypeScript 7.1.1-rc · 真实 CLI 校准与完整调用清单",
    runnerSha256: null, categories, counts, rows, generatedAt, candidate: TS7RC_CLI_IDENTITY,
    selfCalibrationStatus: "verified", workflow: "local-ts71rc-cli-replay" });
  const metadata = new Map(expectedCases.map((entry) => [entry.id, entry]));
  return { ...snapshot,
    rows: snapshot.rows.map((row) => ({ ...row, officialKind: metadata.get(row.id)!.kind, disposition: metadata.get(row.id)!.disposition })),
    cliLayers: { ...replay.summary, dispositionsSha256: replay.dispositions.sha256,
      detailsSha256: replay.details.rawSha256, fixtureManifestSha256: replay.candidate.fixtureManifestSha256 } };
}

function rcBuildSnapshot(directory: string, generatedAt: string) {
  const path = join(directory, "build-replay.json.gz");
  const raw = readMaybeGzip(path);
  if (sha256(raw) !== buildLock.rc.replay.evidenceSha256) fail("RC Build replay differs from the repository lock");
  const replay = object(JSON.parse(raw.toString("utf8")), "RC Build replay");
  if (replay.release !== "rc" || replay.runnerCommit !== PINS["7.1.1-rc"].commit || replay.inventorySha256 !== buildLock.rc.inventorySha256) {
    fail("RC Build replay identity differs from its inventory");
  }
  const records = array(replay.cases, "RC Build replay.cases");
  const rows = records.map((value, index) => {
    const row = object(value, `RC Build case ${index}`);
    const id = text(row.id, `RC Build case ${index}.id`);
    if (row.status === "diagnostics-and-emit") {
      const diagnostics = object(row.diagnostics, `${id}.diagnostics`);
      const emit = object(row.emit, `${id}.emit`);
      const sequence = row.buildSequence === undefined ? null : object(row.buildSequence, `${id}.buildSequence`);
      const pass = diagnostics.equal === true && emit.scopedEqual === true &&
        (sequence === null || sequence.observedPhasesEqual === true);
      return { id, coverage: { result: "compared", restored: true, executed: true }, verdict: pass ? "pass" as const : "fail" as const };
    }
    if (row.status === "partial") {
      const reason = row.reason ?? row.emitGap ?? object(row.diagnostics, `${id}.diagnostics`).reason;
      return { id, coverage: { result: "uncovered", stage: "diagnostics", restored: true, executed: true,
        reason: text(reason, `${id}.reason`) } };
    }
    if (row.status === "uncovered") {
      return { id, coverage: { result: "uncovered", stage: "input", restored: false, executed: false,
        reason: text(row.reason, `${id}.reason`) } };
    }
    return fail(`${id} has an unsupported RC Build outcome ${String(row.status)}`);
  });
  const compared = rows.filter((row) => row.coverage.result === "compared").length;
  const partial = rows.filter((row) => row.coverage.result === "uncovered" && row.coverage.stage === "diagnostics").length;
  const inputGap = rows.filter((row) => row.coverage.result === "uncovered" && row.coverage.stage === "input").length;
  if (records.length !== buildLock.rc.replay.total || replay.restored !== 68 || replay.executed !== 68 ||
      replay.diagnosticsAndEmit !== compared || replay.partial !== partial || replay.uncovered !== inputGap ||
      replay.crashed !== 0 || replay.timedOut !== 0 || compared !== 53 || partial !== 15 || inputGap !== 232) {
    fail("RC Build replay totals contradict its per-case evidence");
  }
  const counts = {
    enumeratedInstances: records.length, executionGatedInstances: 0, plannedInstances: records.length,
    restoredInstances: 68, executedInstances: 68, comparedInstances: compared,
    configurationRejectedInstances: 0, crashedInstances: 0, timedOutInstances: 0,
    uncoveredInstances: partial + inputGap,
    uncoveredByStage: { input: inputGap, invocation: 0, reference: 0, diagnostics: partial },
  };
  const snapshot = calibrationCoverage({ kind: "ts7-build-rc", version: "7.1.1-rc",
    label: "TypeScript 7.1.1-rc · Build 诊断、产物与序列回放",
    runnerSha256: null, categories: [{ name: "build", instances: records.length }], counts, rows, generatedAt,
    candidate: TS7RC_CLI_IDENTITY, selfCalibrationStatus: "verified", workflow: "local-ts71rc-build-replay" });
  return { ...snapshot, buildLayers: {
    rawEvidenceSha256: buildLock.rc.replay.evidenceSha256, compressedSha256: buildLock.rc.replay.compressedSha256,
    executed: 68, diagnosticsAndEmit: compared, partial, inputGap,
    buildSequencesExecuted: count(replay.buildSequencesExecuted, "RC Build sequences executed"),
    buildSequencesMatchingObservedPhases: count(replay.buildSequencesMatchingObservedPhases, "RC Build matching sequences"),
    diagnosticsCompared: count(replay.diagnosticsCompared, "RC Build diagnosticsCompared"),
    diagnosticsEqual: count(replay.diagnosticsEqual, "RC Build diagnosticsEqual"),
    scopedEmitEqual: count(replay.scopedEmitEqual, "RC Build scopedEmitEqual"),
    coherentScopedMatches: count(replay.coherentScopedMatches, "RC Build coherentScopedMatches"),
  } };
}

function rcWatchSnapshot(directory: string, generatedAt: string) {
  const reference = readPinnedWatchEvidence("rc");
  const startupBytes = readFileSync(join(directory, "watch-startup.json"));
  if (sha256(startupBytes) !== watchLock.rc.startup.evidenceSha256) fail("RC Watch startup report differs from the repository lock");
  const startup = object(JSON.parse(startupBytes.toString("utf8")), "RC Watch startup");
  if (startup.release !== "rc" || startup.runnerCommit !== PINS["7.1.1-rc"].commit ||
      reference.officialInstances !== watchLock.rc.officialInstances || reference.referenceMatched !== reference.officialInstances ||
      reference.phases !== watchLock.rc.phases || reference.candidateExecuted !== 0 || reference.compared !== 0) {
    fail("RC Watch reference or startup identity differs");
  }
  const records = array(startup.records, "RC Watch startup.records");
  const rows = records.map((value, index) => {
    const row = object(value, `RC Watch startup.records[${index}]`);
    const id = text(row.id, `RC Watch startup.records[${index}].id`);
    if (row.status === "compared") {
      const pass = row.equal === true && row.sameExit === true && row.sameTerminal === true && row.sameFiles === true;
      return { id, coverage: { result: "compared", restored: true, executed: true }, verdict: pass ? "pass" as const : "fail" as const };
    }
    if (row.status === "uncovered") {
      return { id, coverage: { result: "uncovered", stage: "invocation", restored: false, executed: false,
        reason: text(row.reason, `${id}.reason`) } };
    }
    return fail(`${id} has an unsupported RC Watch outcome ${String(row.status)}`);
  });
  if (records.length !== watchLock.rc.officialInstances || startup.restored !== 3 || startup.executed !== 3 ||
      startup.compared !== 3 || startup.matched !== 3 || startup.lifecycleCompared !== 0 || startup.uncovered !== 104 ||
      startup.crashed !== 0 || startup.timedOut !== 0) fail("RC Watch startup totals contradict its per-case evidence");
  const counts = {
    enumeratedInstances: records.length, executionGatedInstances: 0, plannedInstances: records.length,
    restoredInstances: 3, executedInstances: 3, comparedInstances: 3,
    configurationRejectedInstances: 0, crashedInstances: 0, timedOutInstances: 0, uncoveredInstances: 104,
    uncoveredByStage: { input: 0, invocation: 104, reference: 0, diagnostics: 0 },
  };
  const snapshot = calibrationCoverage({ kind: "ts7-watch-rc", version: "7.1.1-rc",
    label: "TypeScript 7.1.1-rc · Watch 参考阶段与启动前命令",
    runnerSha256: reference.authority.runnerSha256, categories: [{ name: "watch", instances: records.length }],
    counts, rows, generatedAt, candidate: TS7RC_CLI_IDENTITY, selfCalibrationStatus: "verified", workflow: "local-ts71rc-watch-replay" });
  return { ...snapshot, watchLayers: {
    referenceMatched: reference.referenceMatched, referencePhases: reference.phases,
    lifecycleCompared: 0, startupCompared: 3, uncovered: 104,
    referenceEvidenceSha256: watchLock.rc.evidenceSha256, startupEvidenceSha256: watchLock.rc.startup.evidenceSha256,
  } };
}

const rowsEnumerated = (categories: readonly { instances: number }[]): number =>
  categories.reduce((total, category) => total + category.instances, 0);

type CandidateSnapshot = { kind: Kind; version: Version; label: string; source: ReturnType<typeof sourceFor>;
  categories: { name: string; instances: number }[]; counts: Record<string, number | Record<string, number>>;
  referenceChecks: null; selfCalibration: { status: "verified"; pass: number; fail: number;
    otherFailures: { id: string; result: "timeout" | "crash" | "configuration-rejected" }[]; differences: { id: string }[] };
  candidate: OfficialCandidateIdentity; fixture: null; rows: unknown[]; generatedAt: string;
  jsProgramCalibrationEvidence: OfficialCoverageSnapshot["jsProgramCalibrationEvidence"] };

function jsProgramCalibration(input: JsProgramCalibrationIngestInput, generatedAt: string): CandidateSnapshot {
  const version = input.version as "5.9.3" | "6.0.3";
  const { evidence, rows } = ingestJsProgramCalibration({ ...input, version });
  const pin = JS_PROGRAM_CALIBRATION_PINS[version];
  const failures = rows.filter(({ verdict }) => verdict === "fail").length;
  const categories = [
    { name: "compiler", instances: rows.filter(({ id }) => id.startsWith("compiler/")).length },
    { name: "conformance", instances: rows.filter(({ id }) => id.startsWith("conformance/")).length },
  ];
  const counts = {
    enumeratedInstances: pin.instances,
    executionGatedInstances: 0,
    plannedInstances: pin.instances,
    restoredInstances: rows.length,
    executedInstances: rows.length,
    comparedInstances: rows.length,
    configurationRejectedInstances: 0,
    crashedInstances: 0,
    timedOutInstances: 0,
    uncoveredInstances: 0,
    uncoveredByStage: { input: 0, invocation: 0, reference: 0, diagnostics: 0 },
  };
  return {
    kind: JS_PROGRAM_CALIBRATION_KIND as Kind, version, label: `TypeScript ${version} · compiler/conformance 两来源自校准`,
    generatedAt,
    source: sourceFor(version, pin.historical.runnerSha256, JS_PROGRAM_CALIBRATION_SOURCE),
    categories, counts, referenceChecks: null,
    selfCalibration: { status: "verified" as const, pass: rows.length - failures, fail: failures,
      otherFailures: [],
      differences: rows.filter(({ verdict }) => verdict === "fail").map(({ id }) => ({ id })).sort((a, b) => a.id.localeCompare(b.id)) },
    candidate: { adapter: "js-program-replay" as const, version, compilerSha256: pin.supplement.compilerSha256 },
    fixture: null, rows,
    jsProgramCalibrationEvidence: evidence,
  };
}

/* ---------------------------------- Output ---------------------------------- */

export interface OfficialCoverageGapInput {
  kind: "transpile-reference";
  version: Version;
  artifact: string;
  reason: string;
}

function validateGaps(value: readonly OfficialCoverageGapInput[] | undefined): OfficialCoverageGapInput[] {
  const gaps = value ?? [];
  const seen = new Set<string>();
  return gaps.map((gap) => {
    if (gap.kind !== "transpile-reference") fail("gap kind must be transpile-reference");
    if (gap.version !== "7.1.0-beta") fail("only the TS7 transpile reference can be an optional publication gap");
    if (!ARTIFACT.test(gap.artifact)) fail("gap artifact name is unsafe");
    if (gap.reason.length === 0 || gap.reason.length > 240) fail("gap reason must contain 1 through 240 characters");
    const key = `${gap.kind}:${gap.version}`;
    if (seen.has(key)) fail(`duplicate gap ${key}`);
    seen.add(key);
    return { kind: "transpile-reference" as const, version: gap.version, artifact: gap.artifact, reason: gap.reason };
  });
}

export interface OfficialCoverageBuildOptions {
  jsInventory?: { version: Version; directory: string; workflow?: string }[];
  jsProjects?: { version: Version; file: string; workflow?: string }[];
  jsProjectCalibration?: { version: Version; file: string }[];
  jsProgramCalibration?: { version: Version; input: JsProgramCalibrationIngestInput }[];
  program?: { version: Version; summary: string; workflow?: string };
  localProgram?: { version: Version; summary: string };
  cli?: { version: Version; directory: string; workflow?: string };
  cliFixture?: { version: Version; report: string; libs: string; workflow?: string };
  rcLocal?: { version: "7.1.1-rc"; directory: string };
  transpile?: { version: Version; inventory: string; workflow?: string }[];
  gaps?: OfficialCoverageGapInput[];
  generatedAt?: string;
  producer?: OfficialProducerInput;
}

export type JsProgramCalibrationIngestInput = Parameters<typeof ingestJsProgramCalibration>[0];
export function buildOfficialCoverage(options: OfficialCoverageBuildOptions): {
  index: OfficialCoverageIndex;
  evidence: { id: string; rowCount: number; bytes: Buffer; sha256: string; records: string }[];
} {
  type Candidate = { kind: Kind; version: Version; label: string; source: ReturnType<typeof sourceFor>;
    categories: { name: string; instances: number }[]; counts: Record<string, number | Record<string, number>>;
    referenceChecks: { executed: number; passed: number; failed: number; notRun: number } | null;
    selfCalibration: SelfCalibration;
    candidate: OfficialCandidateIdentity | null;
    fixture: { kind: "fixture-libs"; rawManifestSha256: string; manifestSha256: string; syntheticLibSha256: string;
      delivered: number; scope: string } | null;
    rows: unknown[]; generatedAt?: string; producer: OfficialProducerInput | null;
    transpileSourceSha256?: string | null; release?: unknown; localRelease?: unknown; referenceSourceSha256?: string | null;
    cliLayers?: Record<string, unknown>; buildLayers?: Record<string, unknown>; watchLayers?: Record<string, unknown>;
    projectCalibrationEvidence?: OfficialCoverageSnapshot["projectCalibrationEvidence"];
    jsProgramCalibrationEvidence?: OfficialCoverageSnapshot["jsProgramCalibrationEvidence"];
    runnerExclusions?: { sources: number; configurations: number };
    executableCategories?: { name: string; instances: number }[] };
  const candidates: Candidate[] = [];
  const gaps = validateGaps(options.gaps);
  const generatedAt = options.generatedAt === undefined ? new Date().toISOString() : timestamp(options.generatedAt, "generatedAt");
  const producer = options.producer === undefined ? null : parseProducerInput(options.producer);
  for (const input of options.jsInventory ?? []) {
    if (input.version !== "5.9.3" && input.version !== "6.0.3") fail("JS reference inventory requires TS 5.9.3 or 6.0.3");
    const snapshot = jsReference(input.directory, input.version, input.workflow);
    candidates.push({ ...snapshot, generatedAt, producer });
  }
  for (const input of options.transpile ?? []) {
    const snapshot = transpileSnapshot(input.inventory, input.version, input.workflow);
    candidates.push({ ...snapshot, generatedAt, producer });
  }
  for (const input of options.jsProjects ?? []) {
    if (input.version !== "5.9.3" && input.version !== "6.0.3") fail("JS ProjectRunner requires TS 5.9.3 or 6.0.3");
    const snapshot = jsProjects(input.file, input.version, input.workflow);
    candidates.push({ ...snapshot, generatedAt, producer });
  }
  for (const input of options.jsProjectCalibration ?? []) {
    const { version } = input;
    if (version !== "5.9.3" && version !== "6.0.3") return fail("JS ProjectRunner calibration requires TS 5.9.3 or 6.0.3");
    if (producer !== null) fail("ProjectRunner calibration is fixed local evidence, not a CI producer artifact");
    candidates.push({ ...jsProjectCalibration(input.file, version, generatedAt), producer: null });
  }
  for (const input of options.jsProgramCalibration ?? []) {
    if (input.version !== "5.9.3" && input.version !== "6.0.3") fail("JS Program calibration requires TS 5.9.3 or 6.0.3");
    if (producer !== null) fail("JS Program calibration is fixed local evidence, not a CI producer artifact");
    if (input.version !== input.input.version) fail("JS Program version disagrees with its evidence input");
    candidates.push({ ...jsProgramCalibration(input.input, generatedAt), producer: null });
  }
  if (options.program !== undefined) {
    if (options.program.version !== "7.1.0-beta") fail("Program summary requires TS 7.1.0-beta");
    candidates.push({ ...programSnapshot(options.program.summary, options.program.version, generatedAt, options.program.workflow), producer });
  }
  if (options.localProgram !== undefined) {
    const { version, summary } = options.localProgram;
    if (version !== "7.1.0-beta" && version !== "7.1.1-rc") fail("local Program summary requires TS 7.1.0-beta or 7.1.1-rc");
    if (producer !== null) fail("local Program replay is not a CI producer artifact");
    const workflow = version === "7.1.1-rc" ? TS71RC_LOCAL_PROGRAM_SOURCE : TS71_LOCAL_PROGRAM_SOURCE;
    candidates.push({ ...programSnapshot(summary, version, generatedAt, workflow, true), producer: null });
  }
  if (options.rcLocal !== undefined) {
    const { directory } = options.rcLocal;
    candidates.push({ ...programSnapshot(join(directory, "local-program-summary-darwin-arm64.json.gz"), "7.1.1-rc", generatedAt,
      TS71RC_LOCAL_PROGRAM_SOURCE, true), producer: null });
    candidates.push({ ...rcCliSnapshot(join(directory, "cli"), generatedAt), producer: null });
    candidates.push({ ...rcBuildSnapshot(join(directory, "build-watch"), generatedAt), producer: null });
    candidates.push({ ...rcWatchSnapshot(join(directory, "build-watch"), generatedAt), producer: null });
    candidates.push({ ...transpileSnapshot(join(directory, "transpile", "inventory.json.gz"), "7.1.1-rc",
      "local-ts71rc-transpile"), generatedAt, producer: null });
  }
  if (options.cli !== undefined) {
    if (options.cli.version !== "7.1.0-beta") fail("TS7 CLI report requires TS 7.1.0-beta");
    candidates.push({ ...cliSnapshot(options.cli.directory, options.cli.version, generatedAt, options.cli.workflow), producer });
  }
  if (options.cliFixture !== undefined) {
    if (options.cliFixture.version !== "7.1.0-beta") fail("TS7 CLI fixture requires TS 7.1.0-beta");
    candidates.push({ ...cliSnapshot(options.cliFixture.report, options.cliFixture.version, generatedAt,
      options.cliFixture.workflow, options.cliFixture.libs), producer });
  }
  if (candidates.length === 0) fail("no official coverage inputs were provided");
  for (const version of ["5.9.3", "6.0.3"] as const) {
    const reference = candidates.find((snapshot) => snapshot.kind === "js-reference" && snapshot.version === version);
    const transpile = candidates.find((snapshot) => snapshot.kind === "transpile-reference" && snapshot.version === version);
    if (reference !== undefined && transpile !== undefined && reference.source.runnerSha256 !== transpile.source.runnerSha256) {
      fail(`official JS ${version} TranspileRunner runner SHA-256 is not bound to its sibling execution inventory`);
    }
  }
  const kinds = new Set<string>();
  for (const snapshot of candidates) {
    const key = `${snapshot.kind}:${snapshot.version}`;
    if (kinds.has(key)) fail(`duplicate snapshot ${key}`);
    kinds.add(key);
    rejectTransient(snapshot.source, `${snapshot.kind} source`);
  }
  for (const gap of gaps) {
    if (candidates.some((snapshot) => snapshot.kind === gap.kind && snapshot.version === gap.version)) {
      fail(`gap ${gap.kind}:${gap.version} also has evidence in this build`);
    }
  }
  const evidence = candidates.map((snapshot) => {
    const id = snapshot.kind === "js-reference" ? `js-${snapshot.version}` :
      snapshot.kind === "js-projects-reference" ? `js-projects-${snapshot.version}` :
      snapshot.kind === "js-projects-calibration" ? `js-projects-calibration-${snapshot.version}` :
      snapshot.kind === JS_PROGRAM_CALIBRATION_KIND ? `${JS_PROGRAM_CALIBRATION_KIND}-${snapshot.version}` :
      snapshot.kind === "transpile-reference" ? `transpile-${snapshot.version}` :
      (snapshot.kind === "ts7-program" || snapshot.kind === TS71_LOCAL_PROGRAM_KIND || snapshot.kind === TS71RC_LOCAL_PROGRAM_KIND) ? snapshot.kind :
      snapshot.kind === "ts7-cli-fixture" ? "ts7-cli-fixture" :
      snapshot.kind === "ts7-cli-rc" || snapshot.kind === "ts7-build-rc" || snapshot.kind === "ts7-watch-rc" ? snapshot.kind : "ts7-cli";
    const records = snapshot.rows.map((row) => JSON.stringify(row)).join("\n") + "\n";
    const bytes = gzipSync(Buffer.from(records));
    return { id, snapshot, rowCount: snapshot.rows.length, bytes, sha256: sha256(bytes), records };
  });
  const snapshots = evidence.map(({ id, snapshot, rowCount, bytes, sha256: digest }) => {
    const { rows: _rows, generatedAt, transpileSourceSha256, referenceSourceSha256: _referenceSourceSha256, ...rest } = snapshot;
    return { ...rest, id, generatedAt: generatedAt ?? new Date().toISOString(), fixture: snapshot.fixture ?? null,
      referenceOutcomes: (snapshot as { referenceOutcomes?: unknown }).referenceOutcomes ?? null,
      transpileSourceSha256: transpileSourceSha256 ?? null,
      evidence: { file: `evidence/${id}.jsonl.gz`, format: "jsonl+gzip" as const,
        bytes: bytes.byteLength, records: rowCount, sha256: digest } };
  });
  return { index: { schemaVersion: 1, snapshots: snapshots as never, gaps }, evidence };
}

export function writeOfficialCoverage(out: string, built: ReturnType<typeof buildOfficialCoverage>): void {
  const target = resolve(out);
  const parent = dirname(target);
  mkdirSync(parent, { recursive: true });
  const existing = lstatSync(target, { throwIfNoEntry: false });
  if (existing && (existing.isSymbolicLink() || !existing.isDirectory())) fail("output must be a directory");
  if (existing && readdirSync(target).length !== 0) fail("output directory must be empty");
  const scratch = mkdtempSync(join(tmpdir(), "tsc-official-coverage-build-"));
  try {
    mkdirSync(join(scratch, "evidence"));
    writeFileSync(join(scratch, "index.json"), `${JSON.stringify(built.index, null, 2)}\n`);
    for (const item of built.evidence) writeFileSync(join(scratch, "evidence", `${item.id}.jsonl.gz`), item.bytes);
    if (existing) rmSync(target, { recursive: true, force: true });
    renameSync(scratch, target);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function main(args: string[]): void {
  const options: OfficialCoverageBuildOptions = { jsInventory: [], jsProjects: [] };
  let out: string | undefined;
  let generatedAt: string | undefined;
  let existingData: string | undefined;
  let producer: OfficialProducerInput | undefined;
  for (let index = 0; index < args.length; index++) {
    const flag = args[index]!;
    const value = args[index + 1];
    if (flag === "--out") {
      if (!value) throw new Error("--out requires a directory");
      out = value;
      index++;
      continue;
    }
    if (flag === "--existing-data" || flag.startsWith("--existing-data=")) {
      const supplied = flag.startsWith("--existing-data=") ? flag.slice("--existing-data=".length) : value;
      if (!supplied) throw new Error("--existing-data requires a checkout directory");
      existingData = supplied;
      if (!flag.startsWith("--existing-data=")) index++;
      continue;
    }
    if (flag.startsWith("--producer-")) {
      const supplied = flag.includes("=") ? flag.slice(flag.indexOf("=") + 1) : value;
      if (supplied === undefined || supplied === "") throw new Error(`${flag} requires a value`);
      const field = flag.slice("--producer-".length).split("=", 1)[0];
      producer ??= { runId: 0, runAttempt: 0, createdAt: "", workflow: "", headSha: "" };
      if (field === "run-id") producer.runId = Number(supplied);
      else if (field === "run-attempt") producer.runAttempt = Number(supplied);
      else if (field === "created-at") producer.createdAt = supplied;
      else if (field === "workflow") producer.workflow = supplied;
      else if (field === "head-sha") producer.headSha = supplied;
      else throw new Error(`Unknown producer field ${field}`);
      if (!flag.includes("=")) index++;
      continue;
    }
    if (flag === "--generated-at" || flag.startsWith("--generated-at=")) {
      const supplied = flag.startsWith("--generated-at=") ? flag.slice("--generated-at=".length) : value;
      if (!supplied) throw new Error("--generated-at requires a UTC timestamp");
      generatedAt = supplied;
      if (!flag.startsWith("--generated-at=")) index++;
      continue;
    }
    if (flag === "--gap" || flag.startsWith("--gap=")) {
      const suppliedVersion = flag.startsWith("--gap=") ? flag.slice("--gap=".length) : value;
      if (!suppliedVersion) throw new Error("--gap requires a version, artifact and reason");
      const version = pinFor(suppliedVersion);
      const valueIndex = flag.startsWith("--gap=") ? index + 1 : index + 2;
      const artifact = args[valueIndex];
      const reason = args[valueIndex + 1];
      if (!artifact || !reason) throw new Error("--gap requires a version, artifact and reason");
      (options.gaps ??= []).push({ kind: "transpile-reference", version, artifact, reason });
      index = valueIndex + 1;
      continue;
    }
    const [name, version] = flag.split("=", 2);
    const versionArg = version ?? args[index + 1];
    const valueIndex = version === undefined ? index + 2 : index + 1;
    const versionValue = pinFor(versionArg ?? "");
    const path = args[valueIndex];
    if (!path) throw new Error(`${name} requires a version and a path`);
    if (name === "--js-program-calibration") {
      if (versionValue === "7.1.0-beta") fail("JS Program calibration requires TS 5.9.3 or 6.0.3");
      const [shards, historicalRoot, supplementReconciled, rootList] = args.slice(valueIndex + 1, valueIndex + 5);
      const roots = rootList?.split(",") ?? [];
      if (!historicalRoot || !supplementReconciled || roots.length === 0 || roots.some((root) => !root || root.startsWith("--")) ||
          !shards || !/^\d+$/.test(shards)) {
        throw new Error("--js-program-calibration requires version, inventory, shards, historical root, reconciled file and comma-separated supplement roots");
      }
      const calibrationVersion = versionValue as "5.9.3" | "6.0.3";
      (options.jsProgramCalibration ??= []).push({ version: calibrationVersion, input: {
        version: calibrationVersion, inventory: path, shards: Number(shards), historicalRoot, supplementReconciled, supplementRoots: roots } });
      index = valueIndex + 4;
      continue;
    }
    if (name === "--js-inventory") options.jsInventory!.push({ version: versionValue, directory: path });
    else if (name === "--js-projects") options.jsProjects!.push({ version: versionValue, file: path });
    else if (name === "--js-project-calibration") (options.jsProjectCalibration ??= []).push({ version: versionValue, file: path });
    else if (name === "--program") options.program = { version: versionValue, summary: path };
    else if (name === "--local-program") options.localProgram = { version: versionValue, summary: path };
    else if (name === "--rc-local") {
      if (versionValue !== "7.1.1-rc") fail("RC local evidence requires TS 7.1.1-rc");
      options.rcLocal = { version: "7.1.1-rc", directory: path };
    }
    else if (name === "--cli") options.cli = { version: versionValue, directory: path };
    else if (name === "--transpile") (options.transpile ??= []).push({ version: versionValue, inventory: path });
    else if (name === "--cli-fixture") {
      const libs = args[valueIndex + 1];
      if (!libs) throw new Error("--cli-fixture requires a version, report directory and fixture-libs.json");
      options.cliFixture = { version: versionValue, report: path, libs };
      index = valueIndex + 1;
      continue;
    } else throw new Error(`Unknown argument ${flag}`);
    index = valueIndex;
  }
  if (!out) throw new Error("Missing --out <dir>");
  if (generatedAt !== undefined) options.generatedAt = generatedAt;
  if (producer !== undefined) options.producer = producer;
  const built = buildOfficialCoverage(options);
  if (existingData === undefined) writeOfficialCoverage(out, built);
  else {
    const existingDir = join(existingData, "official-coverage");
    writeMergedOfficialCoverage(out, { index: built.index,
      evidence: built.evidence.map(({ id, bytes }) => ({ file: `evidence/${id}.jsonl.gz`, bytes })) },
      existsSync(existingDir) ? existingDir : null);
  }
  console.log(JSON.stringify({ output: resolve(out), snapshots: built.index.snapshots.length,
    records: built.evidence.reduce((total, item) => total + item.rowCount, 0) }, null, 2));
}
if (import.meta.main) main(process.argv.slice(2));
