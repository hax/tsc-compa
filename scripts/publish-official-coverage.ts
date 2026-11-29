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
// - `program-summary=<summary.json> --version=7.1.0-beta`: TS7 Program aggregate.
// - `cli-report=<dir> --version=7.1.0-beta`: TS7 real-CLI metrics/details.
//
// The output is written to a fresh or empty directory so a failed verification
// cannot overwrite a previous public snapshot. All counts are recomputed from
// per-case rows; producer summaries are only compared, never trusted alone.
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { verifyCliInventory } from "./official-cli-inventory.ts";
import { verifyOfficialJsInventory } from "../src/official-js-inventory.ts";

const HASH = /^[a-f0-9]{64}$/;
const PINS = {
  "5.9.3": { commit: "c63de15a992d37f0d6cec03ac7631872838602cb", tag: "v5.9.3" },
  "6.0.3": { commit: "050880ce59e30b356b686bd3144efe24f875ebc8", tag: "v6.0.3" },
  "7.1.0-beta": { commit: "3e9236361fa97a9e6c685f4833ac457ae2d8c50a", tag: null },
} as const;
const WORKFLOW = "official-project-coverage";
const STAGES = ["input", "invocation", "reference", "diagnostics"] as const;
const KINDS = ["js-reference", "js-projects-reference", "ts7-program", "ts7-cli"] as const;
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
const TS7_CORPUS = `microsoft/TypeScript@${PINS["7.1.0-beta"].commit}`;
const TS7_CLI_ADAPTER = "tsc-cli:node_modules/typescript-7-1/bin/tsc";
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

function sourceFor(version: Version, runnerSha256: string | null = null) {
  return { repository: "microsoft/TypeScript" as const, commit: PINS[version].commit, tag: PINS[version].tag,
    runnerSha256, workflow: WORKFLOW };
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

function jsReference(inputDir: string, version: Version) {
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
    source: sourceFor(version, inventory.authority.runnerSha256),
    categories,
    counts: { enumeratedInstances: rows.length, executedInstances: rows.length, referenceZero: zero, referenceNonzero: nonzero },
    referenceChecks: null,
    selfCalibration: null,
    candidate: null,
    rows,
  };
}

/* ---------------------------------- JS ProjectRunner ---------------------------------- */

function jsProjects(inputPath: string, version: Version) {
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
    source: sourceFor(version, hash(authority.runnerSha256, "projects.authority.runnerSha256")),
    categories: [{ name: "project", instances: rows.length }],
    counts: { enumeratedInstances: rows.length },
    referenceChecks: { executed: passed + failed, passed, failed, notRun },
    selfCalibration: null,
    candidate: null,
    rows,
  };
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

function ts7Coverage(input: { kind: "ts7-program" | "ts7-cli"; version: Version; label: string;
  runnerSha256: string | null; categories: unknown; counts: Record<string, number | Record<string, number>>;
  rows: unknown[]; generatedAt: string; candidate: CandidateIdentity | null; selfCalibrationStatus: "verified" | "unverifiable" | null }) {
  const seen = new Set<string>();
  const rows: CoverageRow[] = input.rows.map((value, index) => {
    const row = object(value, `evidence[${index}]`);
    const id = text(row.id, `evidence[${index}].id`);
    if (seen.has(id)) fail(`TS7 evidence has a duplicate ID ${id}`);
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
    kind: input.kind, version: input.version, label: input.label, generatedAt: input.generatedAt,
    source: sourceFor(input.version, input.runnerSha256), candidate: input.candidate, categories, counts,
    referenceChecks: null, selfCalibration, rows,
  };
}

function candidateIdentity(summary: Record<string, unknown>, requireTs7: boolean): CandidateIdentity | null {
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
  if (requireTs7 && (adapter !== TS7_IDENTITY.adapter || version !== TS7_IDENTITY.version ||
      wrapperSha256 !== TS7_IDENTITY.wrapperSha256 || sdkSha256 !== TS7_IDENTITY.sdkSha256 || nativeSha256 !== TS7_IDENTITY.nativeSha256)) {
    fail("Program summary candidate identity does not match the pinned TS7 npm Linux/x64 reference");
  }
  return { adapter, version, wrapperSha256, sdkSha256, nativeSha256 };
}

function programSnapshot(inputPath: string, version: Version, generatedAt: string) {
  rejectTransientFile(inputPath);
  const summary = object(readJson(inputPath), "summary.json");
  const candidate = candidateIdentity(summary, true);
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
  return ts7Coverage({
    kind: "ts7-program", version, label: "TypeScript 7.1.0-beta · 官方 Program（自校准与测试器覆盖）",
    runnerSha256: null, categories, counts, rows, generatedAt, candidate, selfCalibrationStatus,
  });
}

function cliIdentity(meta: Record<string, unknown>): CandidateIdentity {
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
  if (candidate.version !== "Version 7.1.0-beta" ||
      !String(candidate.path).endsWith("/node_modules/typescript-7-1/bin/tsc") ||
      !String(native.path).endsWith("/@typescript/typescript-linux-x64/lib/tsc") ||
      wrapperSha256 !== TS7_CLI_IDENTITY.wrapperSha256 || nativeSha256 !== TS7_CLI_IDENTITY.nativeSha256) {
    fail("CLI report candidate is not the pinned TS7 npm Linux/x64 reference");
  }
  return { ...TS7_CLI_IDENTITY, adapter: "tsc-cli", version: "7.1.0-beta", wrapperSha256, nativeSha256 };
}

function cliSnapshot(inputDir: string, version: Version, generatedAt: string) {
  if (version !== "7.1.0-beta") fail("TS7 CLI report requires TS 7.1.0-beta");
  rejectTransientFile(join(inputDir, "metrics.json"));
  rejectTransientFile(join(inputDir, "details.json"));
  const metrics = object(readJson(join(inputDir, "metrics.json")), "metrics.json");
  const meta = object(metrics.meta, "metrics.meta");
  const identity = cliIdentity(meta);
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
  return ts7Coverage({
    kind: "ts7-cli", version, label: "TypeScript 7.1.0-beta · 真实 CLI（官方自校准与测试器覆盖）",
    runnerSha256: reference.sha256 as string, categories, counts, rows, generatedAt,
    candidate: identity, selfCalibrationStatus: "verified",
  });
}

const rowsEnumerated = (categories: readonly { instances: number }[]): number =>
  categories.reduce((total, category) => total + category.instances, 0);

/* ---------------------------------- Output ---------------------------------- */

export interface OfficialCoverageBuildOptions {
  jsInventory?: { version: Version; directory: string }[];
  jsProjects?: { version: Version; file: string }[];
  program?: { version: Version; summary: string };
  cli?: { version: Version; directory: string };
  generatedAt?: string;
}

export function buildOfficialCoverage(options: OfficialCoverageBuildOptions): {
  index: { schemaVersion: number; snapshots: Record<string, unknown>[] };
  evidence: { id: string; rowCount: number; bytes: Buffer; sha256: string; records: string }[];
} {
  type Candidate = { kind: Kind; version: Version; label: string; source: ReturnType<typeof sourceFor>;
    categories: { name: string; instances: number }[]; counts: Record<string, number | Record<string, number>>;
    referenceChecks: { executed: number; passed: number; failed: number; notRun: number } | null;
    selfCalibration: SelfCalibration;
    candidate: CandidateIdentity | null;
    rows: unknown[]; generatedAt?: string };
  const candidates: Candidate[] = [];
  const generatedAt = options.generatedAt === undefined ? new Date().toISOString() : timestamp(options.generatedAt, "generatedAt");
  for (const input of options.jsInventory ?? []) {
    if (input.version === "7.1.0-beta") fail("JS reference inventory requires TS 5.9.3 or 6.0.3");
    const snapshot = jsReference(input.directory, input.version);
    candidates.push({ ...snapshot, generatedAt });
  }
  for (const input of options.jsProjects ?? []) {
    if (input.version === "7.1.0-beta") fail("JS ProjectRunner requires TS 5.9.3 or 6.0.3");
    const snapshot = jsProjects(input.file, input.version);
    candidates.push({ ...snapshot, generatedAt });
  }
  if (options.program !== undefined) {
    if (options.program.version !== "7.1.0-beta") fail("Program summary requires TS 7.1.0-beta");
    candidates.push(programSnapshot(options.program.summary, options.program.version, generatedAt));
  }
  if (options.cli !== undefined) {
    if (options.cli.version !== "7.1.0-beta") fail("TS7 CLI report requires TS 7.1.0-beta");
    candidates.push(cliSnapshot(options.cli.directory, options.cli.version, generatedAt));
  }
  if (candidates.length === 0) fail("no official coverage inputs were provided");
  const kinds = new Set<string>();
  for (const snapshot of candidates) {
    const key = `${snapshot.kind}:${snapshot.version}`;
    if (kinds.has(key)) fail(`duplicate snapshot ${key}`);
    kinds.add(key);
    rejectTransient(snapshot.source, `${snapshot.kind} source`);
  }
  const evidence = candidates.map((snapshot) => {
    const id = snapshot.kind === "js-reference" ? `js-${snapshot.version}` :
      snapshot.kind === "js-projects-reference" ? `js-projects-${snapshot.version}` :
      snapshot.kind === "ts7-program" ? "ts7-program" : "ts7-cli";
    const records = snapshot.rows.map((row) => JSON.stringify(row)).join("\n") + "\n";
    const bytes = gzipSync(Buffer.from(records));
    return { id, snapshot, rowCount: snapshot.rows.length, bytes, sha256: sha256(bytes), records };
  });
  const snapshots = evidence.map(({ id, snapshot, rowCount, bytes, sha256: digest }) => {
    const { rows: _rows, generatedAt, ...rest } = snapshot;
    return { ...rest, id, generatedAt: generatedAt ?? new Date().toISOString(),
      evidence: { file: `evidence/${id}.jsonl.gz`, format: "jsonl+gzip" as const,
        bytes: bytes.byteLength, records: rowCount, sha256: digest } };
  });
  return { index: { schemaVersion: 1, snapshots }, evidence };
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
  for (let index = 0; index < args.length; index++) {
    const flag = args[index]!;
    const value = args[index + 1];
    if (flag === "--out") {
      if (!value) throw new Error("--out requires a directory");
      out = value;
      index++;
      continue;
    }
    if (flag === "--generated-at" || flag.startsWith("--generated-at=")) {
      const supplied = flag.startsWith("--generated-at=") ? flag.slice("--generated-at=".length) : value;
      if (!supplied) throw new Error("--generated-at requires a UTC timestamp");
      generatedAt = supplied;
      if (!flag.startsWith("--generated-at=")) index++;
      continue;
    }
    const [name, version] = flag.split("=", 2);
    const versionArg = version ?? args[index + 1];
    const versionValue = pinFor(versionArg ?? "");
    const valueIndex = version === undefined ? index + 2 : index + 1;
    const path = args[valueIndex];
    if (!path) throw new Error(`${name} requires a version and a path`);
    if (name === "--js-inventory") options.jsInventory!.push({ version: versionValue, directory: path });
    else if (name === "--js-projects") options.jsProjects!.push({ version: versionValue, file: path });
    else if (name === "--program") options.program = { version: versionValue, summary: path };
    else if (name === "--cli") options.cli = { version: versionValue, directory: path };
    else throw new Error(`Unknown argument ${flag}`);
    index = valueIndex;
  }
  if (!out) throw new Error("Missing --out <dir>");
  if (generatedAt !== undefined) options.generatedAt = generatedAt;
  const built = buildOfficialCoverage(options);
  writeOfficialCoverage(out, built);
  console.log(JSON.stringify({ output: resolve(out), snapshots: built.index.snapshots.length,
    records: built.evidence.reduce((total, item) => total + item.rowCount, 0) }, null, 2));
}
if (import.meta.main) main(process.argv.slice(2));
