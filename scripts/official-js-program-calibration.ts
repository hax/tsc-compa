// Ingest the two existing JavaScript Program evidence origins without running
// a compiler. Historical shards contribute their executed rows and receipts;
// the later targeted replays contribute only the historical gaps they cover.
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { gunzipSync } from "node:zlib";
import { canonicalJson } from "../src/official-js-program.ts";
import { verifyOfficialJsInventory } from "../src/official-js-inventory.ts";
import { sha256 } from "../src/provenance.ts";
import {
  JS_PROGRAM_CALIBRATION_PINS, jsProgramCalibrationDetailsSha256, jsProgramCalibrationOriginListSha256,
  jsProgramCalibrationRowsSha256, type JsProgramCalibrationEvidence, type JsProgramCalibrationHistoricalPin,
  type JsProgramCalibrationOrigin, type JsProgramCalibrationRow, type JsProgramCalibrationSupplementPin,
  type JsProgramCalibrationVersion,
} from "./official-js-program-calibration-pins.ts";

const HASH = /^[a-f0-9]{64}$/;
const fail = (message: string): never => { throw new Error(`Invalid JS Program calibration: ${message}`); };
const object = (value: unknown, field: string): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : fail(`${field} must be an object`);
const text = (value: unknown, field: string): string => typeof value === "string" ? value : fail(`${field} must be a string`);
const hash = (value: unknown, field: string): string => {
  const result = text(value, field);
  return HASH.test(result) ? result : fail(`${field} must be a lowercase SHA-256`);
};
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));

/** Files must be explicit inputs. No directory crawling is needed at publish time. */
export interface JsProgramCalibrationInput {
  version: JsProgramCalibrationVersion;
  /** Verified `executed-inventory.json` for the version. */
  inventory: string;
  /** Directory containing `shard-1` ... `shard-N`; historical batch evidence. */
  historicalRoot: string;
  /** Exact shard count in the batch. */
  shards: number;
  /** Reconciled targeted-replay manifest from the bounded gap re-check. */
  supplementReconciled: string;
  /** Directories holding `replay-N/details.json` and `capture-N.json`. */
  supplementRoots: readonly string[];
}

function shardNumber(shard: string, shards: number): number {
  const match = /^(\d+)\/(\d+)$/.exec(shard);
  if (match === null || Number(match![1]) < 1 || Number(match![1]) > shards || Number(match![2]) !== shards) {
    fail(`shard ${JSON.stringify(shard)} is outside 1..${shards}`);
  }
  return Number(match![1]);
}

function loadInventory(path: string, version: JsProgramCalibrationVersion) {
  const bytes = readFileSync(path);
  const inventory = verifyOfficialJsInventory(JSON.parse(bytes.toString("utf8")));
  if (inventory.authority.corpus.version !== version || inventory.authority.execution !== "complete" || inventory.authority.runnerSha256 === null) {
    fail(`${path} is not a complete ${version} official execution inventory`);
  }
  const ids = inventory.entries.map((entry) => entry.id);
  if (inventory.entries.length !== new Set(ids).size) fail("official inventory repeats an instance ID");
  return { inventory, idsSha256: sha256(canonicalJson([...ids].sort())), inventorySha256: sha256(bytes) };
}

function loadHistorical(input: JsProgramCalibrationInput) {
  const pin = JS_PROGRAM_CALIBRATION_PINS[input.version].historical;
  // Same identity construction as the historical batch runner. The receipt
  // batch SHA binds the exact harness commit, runtime and compiler together.
  const batch = sha256(JSON.stringify({ inventorySha256: pin.inventorySha256, runnerSha256: pin.runnerSha256,
    candidate: input.version, binary: pin.compilerSha256, shards: pin.shards, harness: pin.commit,
    runtime: "1.4.4", node: "v26.13.1", platform: "darwin", arch: "arm64" }));
  if (batch !== pin.batch) fail("historical batch identity does not bind the pinned harness");
  if (input.shards !== pin.shards) fail("historical shard count does not match the pinned batch");
  const coveragePath = `${input.historicalRoot}/coverage.json`;
  if (!existsSync(coveragePath)) fail("historical coverage.json is missing");
  const coverage = object(readJson(coveragePath), "historical coverage");
  if (coverage.referenceRunnerSha256 !== pin.runnerSha256) fail("historical coverage runner identity");
  if (text(object(coverage.corpus, "historical corpus").version, "historical corpus version") !== input.version) fail("historical corpus version");
  const candidate = object(coverage.candidate, "historical candidate");
  if (candidate.sha256 !== pin.compilerSha256) fail("historical compiler identity");
  if (!Array.isArray(coverage.records)) fail("historical coverage records must be an array");
  const summaryRecords = coverage.records as unknown[];
  const summaryById = new Map<string, Record<string, unknown>>();
  for (const value of summaryRecords) {
    const row = object(value, "historical coverage row");
    const id = text(row.id, "historical coverage ID");
    if (summaryById.has(id)) fail(`historical coverage repeats ${id}`);
    summaryById.set(id, row);
  }
  const receipts: string[][] = [];
  const detailsById = new Map<string, { id: string; coverage: Record<string, unknown>; verdict: unknown }>();
  const evidenceRows: JsProgramCalibrationRow[] = [];
  for (let index = 1; index <= input.shards; index++) {
    const dir = `${input.historicalRoot}/shard-${index}`;
    if (!existsSync(`${dir}/batch-receipt.json`)) fail(`missing historical shard ${index}`);
    const receiptBytes = readFileSync(`${dir}/batch-receipt.json`);
    const receipt = object(JSON.parse(receiptBytes.toString("utf8")), `shard ${index} receipt`);
    if (receipt.batch !== pin.batch) fail(`shard ${index} is from a different historical batch`);
    if (text(receipt.shard, `shard ${index} receipt shard`) !== `${index}/${input.shards}`) fail(`shard ${index} receipt numbering`);
    for (const [file, expected] of Object.entries(object(receipt.files, `shard ${index} receipt files`))) {
      if (file !== "capture.json.gz" && file !== "capture.json.gaps.json.gz" && file !== "details.json.gz" && file !== "metrics.json"
        && file !== "phases.json.gz" && file !== "report.md" && file !== "scope.json") fail(`shard ${index} has an unexpected receipt member ${file}`);
      if (sha256(readFileSync(`${dir}/${file}`)) !== hash(expected, `shard ${index} ${file}`)) fail(`shard ${index} ${file} changed`);
    }
    const scope = object(readJson(`${dir}/scope.json`), `shard ${index} scope`);
    if (scope.referenceRunnerSha256 !== pin.runnerSha256 || scope.inventorySha256 !== pin.inventorySha256) {
      fail(`shard ${index} runner or inventory identity`);
    }
    const scopeCandidate = object(scope.candidate, `shard ${index} candidate`);
    if (scopeCandidate.sha256 !== pin.compilerSha256) fail(`shard ${index} compiler identity`);
    receipts.push([`${index}/${input.shards}`, sha256(receiptBytes)]);
    const shardDetails = JSON.parse(gunzipSync(readFileSync(`${dir}/details.json.gz`)).toString("utf8"));
    if (!Array.isArray(shardDetails)) fail(`shard ${index} details must be an array`);
    for (const entry of shardDetails) {
      const row = object(entry, `shard ${index} detail`);
      const id = text(row.id, `shard ${index} detail ID`);
      if (detailsById.has(id)) fail(`historical evidence repeats ${id}`);
      const summaryRow = summaryById.get(id);
      if (!summaryRow) fail(`${id} is outside its declared shard`);
      if (summaryRow!.shard !== `${index}/${input.shards}`) fail(`${id} is outside its declared shard`);
      const coverage = object(row.coverage, `${id} coverage`);
      if (!isDeepStrictEqual(coverage, summaryRow!.coverage)) fail(`${id} detail coverage disagrees with the batch summary`);
      let verdict: "pass" | "fail" | null = null;
      if (coverage.result === "compared") {
        if (coverage.restored !== true || coverage.executed !== true) fail(`${id} comparison lacks execution flags`);
        const comparison = object(row.comparison, `${id} comparison`);
        if (comparison.compatibility !== "pass" && comparison.compatibility !== "fail") fail(`${id} comparison lacks a verdict`);
        verdict = comparison.compatibility as "pass" | "fail";
        evidenceRows.push({ id, origin: { kind: "historical", batch: pin.batch, shard: `${index}/${input.shards}`,
          receiptSha256: sha256(receiptBytes) }, coverage: { result: "compared", restored: true, executed: true }, verdict });
      } else if (row.comparison !== null && row.comparison !== undefined) fail(`${id} has a comparison without execution`);
      detailsById.set(id, { id, coverage, verdict });
    }
  }
  const orderedDetails: { id: string; coverage: Record<string, unknown>; verdict: unknown }[] = [];
  const gapRows: { id: string; coverage: Record<string, unknown> }[] = [];
  for (const id of summaryById.keys()) {
    const summary = summaryById.get(id)!;
    const coverage = object(summary.coverage, `${id} summary coverage`);
    const detail = detailsById.get(id);
    if (coverage.result === "compared") {
      if (detail === undefined) fail(`${id} compared without shard details`);
      orderedDetails.push(detail!);
    } else {
      if (coverage.result !== "uncovered") fail(`${id} has an unexpected historical result`);
      if (detail !== undefined && coverage.result === "uncovered") {
        // Some historical shards did leave a detail row for an uncovered case.
        orderedDetails.push(detail);
      } else {
        // The summary is the authority for a case with no emitted detail.
        orderedDetails.push({ id, coverage, verdict: null });
      }
      gapRows.push({ id, coverage });
    }
  }
  const detailsSha = jsProgramCalibrationDetailsSha256(orderedDetails);
  if (detailsSha !== pin.detailsProjectionSha256) fail("historical details do not match the pinned projection");
  const receiptSha = jsProgramCalibrationOriginListSha256(receipts);
  if (receiptSha !== pin.receiptProjectionSha256) fail("historical receipts do not match the pinned projection");
  if (evidenceRows.length !== pin.compared) fail("historical compared count changed");
  if (gapRows.length !== pin.gaps) fail("historical gap count changed");
  return { evidenceRows, receiptSha, detailsSha, compared: evidenceRows.length, gaps: gapRows.length };
}

function loadSupplement(input: JsProgramCalibrationInput, historicalGapIds: ReadonlySet<string>) {
  const pin = JS_PROGRAM_CALIBRATION_PINS[input.version].supplement;
  const reconciledBytes = readFileSync(input.supplementReconciled);
  const reconciled = object(JSON.parse(reconciledBytes.toString("utf8")), "reconciled supplement");
  const targeted = object(reconciled.targeted, "reconciled targeted");
  if (reconciled.referenceRunnerSha256 !== pin.runnerSha256 || reconciled.inventorySha256 !== pin.inventorySha256 ||
      object(reconciled.candidate, "supplement compiler").sha256 !== pin.compilerSha256 ||
      object(reconciled.corpus, "supplement corpus").version !== input.version) fail("supplement runner, inventory or compiler identity");
  if (targeted.harness !== pin.commit) fail("supplement harness does not match the pinned commit");
  if (Array.isArray(targeted.unrecheckedGaps) && targeted.unrecheckedGaps.length !== 0) fail("supplement has unrechecked historical gaps");
  if (!Array.isArray(targeted.evidence)) fail("supplement evidence must be an array");
  const evidenceRows: JsProgramCalibrationRow[] = [];
  const ids = new Set<string>();
  const details: { id: string; coverage: Record<string, unknown>; verdict: unknown }[] = [];
  const entries = targeted.evidence as unknown[];
  const roots = input.supplementRoots.map((path) => { const pathRoot = resolve(path); return { path: pathRoot, real: realpathSync(pathRoot) }; });
  const checkedReplays = new Map<string, { detailsSha: string; captureSha: string; details: Map<string, Record<string, unknown>>; captured: Set<string> }>();
  for (const entry of entries) {
    const record = object(entry, "targeted evidence entry");
    const id = text(record.id, "targeted evidence ID");
    if (!historicalGapIds.has(id)) fail(`${id} is not a historical gap`);
    if (ids.has(id)) fail(`supplement repeats ${id}`);
    ids.add(id);
    const captureSha = hash(record.captureSha256, `${id} captureSha256`);
    const detailsSha = hash(record.detailsSha256, `${id} detailsSha256`);
    const path = text(record.evidence, `${id} evidence`);
    const absolute = resolve(dirname(input.supplementReconciled), path);
    let replayEvidence = checkedReplays.get(absolute);
    if (!replayEvidence) {
      const root = roots.find(({ path }) => /^replay-\d+\/details\.json$/.test(relative(path, absolute).split(sep).join("/")));
      if (!root) return fail(`${id} evidence is outside the declared roots`);
      const replayPath = relative(root.path, absolute);
      const number = /^replay-(\d+)\/details\.json$/.exec(replayPath.split(sep).join("/"))![1];
      const capturePath = resolve(root.path, `capture-${number}.json`);
      if (realpathSync(absolute) !== resolve(root.real, replayPath) || realpathSync(capturePath) !== resolve(root.real, `capture-${number}.json`)) {
        return fail(`${id} evidence redirects outside its recorded path`);
      }
      const detailBytes = readFileSync(absolute), captureBytes = readFileSync(capturePath);
      if (sha256(detailBytes) !== detailsSha || sha256(captureBytes) !== captureSha) fail(`${id} replay details or capture bytes changed`);
      const replay = JSON.parse(detailBytes.toString("utf8")), rows = JSON.parse(captureBytes.toString("utf8"));
      if (!Array.isArray(replay) || !Array.isArray(rows)) return fail(`${id} replay and capture must be arrays`);
      const detailMap = new Map<string, Record<string, unknown>>();
      for (const value of replay) {
        const row = object(value, "supplemental detail");
        const id = text(row.id, "supplemental detail ID");
        if (detailMap.has(id)) fail(`supplemental details repeat ${id}`);
        detailMap.set(id, row);
      }
      const captured = new Set<string>();
      for (const value of rows) {
        const row = object(value, "supplemental capture");
        const id = text(row.id, "supplemental capture ID");
        if (captured.has(id) || row.corpus !== input.version || row.runnerSha256 !== pin.runnerSha256) {
          fail(`${id} is not bound to a unique supplemental runner capture`);
        }
        captured.add(id);
      }
      replayEvidence = { detailsSha, captureSha, details: detailMap, captured };
      checkedReplays.set(absolute, replayEvidence);
    }
    if (replayEvidence.detailsSha !== detailsSha || replayEvidence.captureSha !== captureSha || !replayEvidence.captured.has(id)) {
      fail(`${id} is not bound to its supplemental replay and capture`);
    }
    const rowObject = replayEvidence.details.get(id);
    if (!rowObject) return fail(`${id} is missing from its replay details`);
    const coverage = object(rowObject.coverage, `${id} replay coverage`);
    if (coverage.result !== "compared" || coverage.restored !== true || coverage.executed !== true) fail(`${id} replay did not compare`);
    const comparison = object(rowObject.comparison, `${id} replay comparison`);
    if (comparison.compatibility !== "pass" && comparison.compatibility !== "fail") fail(`${id} replay comparison lacks a verdict`);
    const parsedVerdict = comparison.compatibility as "pass" | "fail";
    details.push({ id, coverage, verdict: parsedVerdict });
    evidenceRows.push({ id, origin: { kind: "supplement", commit: pin.commit, captureSha256: captureSha, detailsSha256: detailsSha },
      coverage: { result: "compared", restored: true, executed: true }, verdict: parsedVerdict });
  }
  if (evidenceRows.length !== pin.compared) fail("supplement compared count changed");
  const detailsSha = jsProgramCalibrationDetailsSha256(details);
  if (detailsSha !== pin.detailsProjectionSha256) fail("supplement details do not match the pinned projection");
  return { evidenceRows };
}

/**
 * Validate both origins, verify disjointness against the official inventory,
 * and return the rows that may be published. No compiler or candidate runs.
 */
export function ingestJsProgramCalibration(input: JsProgramCalibrationInput): {
  evidence: JsProgramCalibrationEvidence; rows: JsProgramCalibrationRow[];
} {
  const pin = JS_PROGRAM_CALIBRATION_PINS[input.version];
  const { inventory, idsSha256, inventorySha256 } = loadInventory(input.inventory, input.version);
  if (inventory.entries.length !== pin.instances || idsSha256 !== pin.idsSha256 || inventorySha256 !== pin.inventorySha256) {
    fail("official inventory does not match the pinned denominator");
  }
  const officialIds = new Set(inventory.entries.map((entry) => entry.id));
  const historical = loadHistorical(input);
  const historicalIds = new Set(historical.evidenceRows.map(({ id }) => id));
  for (const id of historicalIds) if (!officialIds.has(id)) fail(`${id} is outside the official inventory`);
  if (historical.compared + historical.gaps !== officialIds.size) fail("historical rows do not cover the official denominator");
  const gapIds = new Set([...officialIds].filter((id) => !historicalIds.has(id)));
  const supplement = loadSupplement(input, gapIds);
  if (![...supplement.evidenceRows].every(({ id }) => gapIds.has(id))) fail("supplement includes a non-gap ID");
  if (supplement.evidenceRows.length !== gapIds.size) fail("supplement does not cover every historical gap");
  const rows = [...historical.evidenceRows, ...supplement.evidenceRows].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  if (rows.length !== officialIds.size) fail("combined rows do not cover the official denominator");
  if (jsProgramCalibrationRowsSha256(rows) !== pin.rowsSha256) fail("combined rows do not match the pinned projection");
  const historicalPin = pin.historical;
  const supplementPin = pin.supplement;
  const evidence: JsProgramCalibrationEvidence = {
    inventorySha256,
    idsSha256,
    historical: { ...historicalPin, compared: historical.compared, gaps: historical.gaps },
    supplement: { ...supplementPin, compared: supplement.evidenceRows.length, gaps: 0 },
    rowsSha256: jsProgramCalibrationRowsSha256(rows),
  };
  if (evidence.historical.receiptProjectionSha256 !== historical.receiptSha ||
      evidence.historical.detailsProjectionSha256 !== historical.detailsSha) fail("historical evidence lock mismatch");
  if (evidence.supplement.compared !== supplementPin.compared) fail("supplement count mismatch");
  if (evidence.historical.compared !== historicalPin.compared || evidence.historical.gaps !== historicalPin.gaps) fail("historical counts changed");
  return { evidence, rows };
}

/** Validate a stored public row set without re-reading the original shards. */
export function verifyJsProgramCalibrationRows(version: JsProgramCalibrationVersion, value: unknown): JsProgramCalibrationRow[] {
  if (!Array.isArray(value)) fail("rows must be an array");
  const rows = value as unknown[];
  const pin = JS_PROGRAM_CALIBRATION_PINS[version];
  const seen = new Set<string>();
  const parsed = rows.map((value, index) => {
    const row = object(value, `rows[${index}]`);
    const id = text(row.id, `rows[${index}].id`);
    if (seen.has(id)) fail(`rows repeat ${id}`);
    seen.add(id);
    const origin = object(row.origin, `${id}.origin`);
    let parsedOrigin: JsProgramCalibrationOrigin | undefined;
    if (origin.kind === "historical") {
      if (text(origin.batch, `${id}.origin.batch`) !== pin.historical.batch) fail(`${id} historical batch`);
      shardNumber(text(origin.shard, `${id}.origin.shard`), pin.historical.shards!);
      hash(origin.receiptSha256, `${id}.origin.receiptSha256`);
      parsedOrigin = { kind: "historical", batch: text(origin.batch, `${id}.origin.batch`),
        shard: text(origin.shard, `${id}.origin.shard`), receiptSha256: hash(origin.receiptSha256, `${id}.origin.receiptSha256`) };
    } else if (origin.kind === "supplement") {
      if (text(origin.commit, `${id}.origin.commit`) !== pin.supplement.commit) fail(`${id} supplement commit`);
      hash(origin.captureSha256, `${id}.origin.captureSha256`);
      hash(origin.detailsSha256, `${id}.origin.detailsSha256`);
      parsedOrigin = { kind: "supplement", commit: text(origin.commit, `${id}.origin.commit`),
        captureSha256: hash(origin.captureSha256, `${id}.origin.captureSha256`),
        detailsSha256: hash(origin.detailsSha256, `${id}.origin.detailsSha256`) };
    } else fail(`${id}.origin.kind is unknown`);
    if (parsedOrigin === undefined) fail(`${id}.origin.kind is unknown`);
    const coverage = object(row.coverage, `${id}.coverage`);
    if (!isDeepStrictEqual(coverage, { result: "compared", restored: true, executed: true })) fail(`${id} is not a completed comparison`);
    const verdict = row.verdict;
    if (verdict !== "pass" && verdict !== "fail") fail(`${id} has no verdict`);
    return { id, origin: parsedOrigin!, coverage: { result: "compared", restored: true, executed: true } as const, verdict } as JsProgramCalibrationRow;
  });
  if (parsed.length !== pin.instances) fail("rows do not cover the official denominator");
  if (jsProgramCalibrationRowsSha256(parsed) !== pin.rowsSha256) fail("rows do not match the pinned projection");
  return parsed;
}

export function jsProgramCalibrationCounts(rows: readonly JsProgramCalibrationRow[]): {
  compared: number; failures: number; historical: number; supplement: number;
} {
  return {
    compared: rows.length,
    failures: rows.filter(({ verdict }) => verdict === "fail").length,
    historical: rows.filter(({ origin }) => origin.kind === "historical").length,
    supplement: rows.filter(({ origin }) => origin.kind === "supplement").length,
  };
}

export function verifyJsProgramCalibrationEvidence(version: JsProgramCalibrationVersion, evidence: unknown): JsProgramCalibrationEvidence {
  const raw = object(evidence, "evidence");
  const pin = JS_PROGRAM_CALIBRATION_PINS[version];
  if (raw.inventorySha256 !== pin.inventorySha256 || raw.idsSha256 !== pin.idsSha256 || raw.rowsSha256 !== pin.rowsSha256) {
    fail("evidence does not match the pinned inventory or rows");
  }
  for (const origin of ["historical", "supplement"] as const) {
    const value = object(raw[origin], `evidence.${origin}`);
    const expected = pin[origin];
    for (const key of ["commit", "inventorySha256", "runnerSha256", "compilerSha256", "detailsProjectionSha256", "compared", "gaps"] as const) {
      const expectedValue = (expected as unknown as Record<string, unknown>)[key];
      if (expectedValue !== undefined && value[key] !== expectedValue) fail(`evidence.${origin}.${key} changed`);
    }
    if (origin === "historical") {
      const expectedHistorical = expected as JsProgramCalibrationHistoricalPin;
      for (const key of ["batch", "shards", "receiptProjectionSha256"] as const) {
        if (value[key] !== expectedHistorical[key]) fail(`evidence.historical.${key} changed`);
      }
    } else {
      const expectedSupplement = expected as JsProgramCalibrationSupplementPin;
      if (value.commit !== expectedSupplement.commit) fail("evidence.supplement.commit changed");
      if (expectedSupplement.evidenceProjectionSha256 !== undefined && value.evidenceProjectionSha256 !== expectedSupplement.evidenceProjectionSha256) {
        fail("evidence.supplement.evidenceProjectionSha256 changed");
      }
    }
  }
  return { ...(raw as unknown as JsProgramCalibrationEvidence) };
}
