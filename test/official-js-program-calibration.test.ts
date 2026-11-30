import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ingestJsProgramCalibration, verifyJsProgramCalibrationRows } from "../scripts/official-js-program-calibration.ts";
import { JS_PROGRAM_CALIBRATION_PINS } from "../scripts/official-js-program-calibration-pins.ts";
import { buildOfficialCoverage, writeOfficialCoverage } from "../scripts/publish-official-coverage.ts";
import { stagePublicOfficialCoverage, writeMergedOfficialCoverage, type OfficialCoverageSnapshot } from "../scripts/stage-public-reports-official.ts";

const sha256 = (value: Uint8Array | string) => createHash("sha256").update(value).digest("hex");
const pin = {
  "5.9.3": { commit: "c63de15a992d37f0d6cec03ac7631872838602cb", tag: "v5.9.3" },
  "6.0.3": { commit: "050880ce59e30b356b686bd3144efe24f875ebc8", tag: "v6.0.3" },
} as const;
const HASH = "a".repeat(64);

function withRoot(check: (root: string) => void) {
  const root = mkdtempSync(join(tmpdir(), "tsc-js-program-calibration-"));
  try { check(root); } finally { rmSync(root, { recursive: true, force: true }); }
}

const evidence = process.env.TSC_JS_PROGRAM_CALIBRATION_EVIDENCE;
test.skipIf(!evidence)("real two-origin ingest binds both sources and rejects a missing shard", () => {
  const [inventory59, historical59, reconciled59, supplement59, inventory60, historical60, reconciled60, supplement60, ...extraRoots]
    = evidence!.split(":");
  const supplement60Roots = [supplement60!, ...extraRoots];
  const ingest = (version: "5.9.3" | "6.0.3", inventory: string, historicalRoot: string, shards: number,
    reconciled: string, roots: string[]) => ingestJsProgramCalibration({ version, inventory, historicalRoot, shards,
      supplementReconciled: reconciled, supplementRoots: roots });
  const result59 = ingest("5.9.3", inventory59!, historical59!, 280, reconciled59!, [supplement59!]);
  expect(result59.rows).toHaveLength(13737);
  expect(result59.evidence.historical.compared).toBe(13620);
  expect(result59.evidence.supplement.compared).toBe(117);
  const result60 = ingest("6.0.3", inventory60!, historical60!, 300, reconciled60!, supplement60Roots);
  expect(result60.rows).toHaveLength(14973);
  expect(result60.evidence.historical.compared).toBe(14950);
  expect(result60.evidence.supplement.compared).toBe(23);
  expect(result59.rows.filter(({ verdict }) => verdict === "fail")).toHaveLength(0);
  expect(result60.rows.filter(({ verdict }) => verdict === "fail")).toHaveLength(0);
  const built = buildOfficialCoverage({ jsProgramCalibration: [
    { version: "5.9.3", input: { version: "5.9.3", inventory: inventory59!, historicalRoot: historical59!, shards: 280,
      supplementReconciled: reconciled59!, supplementRoots: [supplement59!] } },
    { version: "6.0.3", input: { version: "6.0.3", inventory: inventory60!, historicalRoot: historical60!, shards: 300,
      supplementReconciled: reconciled60!, supplementRoots: supplement60Roots } },
  ] });
  expect(built.index.snapshots.map(({ id, evidence }) => [id, evidence.records])).toEqual([
    ["js-program-calibration-5.9.3", 13737], ["js-program-calibration-6.0.3", 14973],
  ]);
  const dir = mkdtempSync(join(tmpdir(), "tsc-js-program-publish-"));
  try {
    const data = join(dir, "data");
    rmSync(data, { recursive: true, force: true });
    writeOfficialCoverage(join(data, "official-coverage"), built);
    expect(stagePublicOfficialCoverage(data, join(dir, "site"))).toEqual({ snapshots: 2, records: 28710 });
    const html = readFileSync(join(dir, "site", "official-coverage", "index.html"), "utf8");
    expect(html).toContain("这不是一次同一提交的全量运行");
    expect(html).toContain("历史批次：比较 13620，缺口 117");
    expect(html).toContain("缺口补测：比较 117，剩余缺口 0");
    const rows = built.evidence[0]!.records.trimEnd().split("\n").map((line) => JSON.parse(line));
    expect(rows.filter(({ origin }) => origin.kind === "historical")).toHaveLength(13620);
    expect(rows.filter(({ origin }) => origin.kind === "supplement")).toHaveLength(117);
    expect(() => ingest("5.9.3", inventory59!, historical59!, 279, reconciled59!, [supplement59!])).toThrow();
    const tampered = built.evidence[0]!.records.replace('"verdict":"pass"', '"verdict":"fail"');
    const index = JSON.parse(readFileSync(join(data, "official-coverage", "index.json"), "utf8"));
    const bytes = gzipSync(Buffer.from(tampered));
    writeFileSync(join(data, "official-coverage", index.snapshots[0].evidence.file), bytes);
    index.snapshots[0].evidence = { ...index.snapshots[0].evidence, bytes: bytes.length, sha256: sha256(bytes) };
    writeFileSync(join(data, "official-coverage", "index.json"), JSON.stringify(index));
    expect(() => stagePublicOfficialCoverage(data, join(dir, "site2"))).toThrow();
  } finally { rmSync(dir, { recursive: true, force: true }); }
}, 120_000);

test("partial merge preserves every existing snapshot byte-for-byte", () => withRoot((root) => {
  const data = join(root, "data");
  mkdirSync(join(data, "official-coverage", "evidence"), { recursive: true });
  const rows = (version: "5.9.3" | "6.0.3", program: string, runId: number) => {
    const id = `js-${version}`;
    const bytes = gzipSync(Buffer.from(JSON.stringify({ id: `compiler/${program}.ts#default`, source: `compiler/${program}.ts`, suite: "compiler",
      label: "", diagnosticCount: 0, referenceStatus: "verified-zero" }) + "\n"));
    const snapshot: OfficialCoverageSnapshot = {
      id, kind: "js-reference", label: `${program} reference`, version, generatedAt: "2026-11-30T00:00:00Z",
      source: { repository: "microsoft/TypeScript", ...pin[version], runnerSha256: HASH, workflow: "official-js-reference" },
      producer: { runId, runAttempt: 1, createdAt: "2026-11-30T00:00:00Z", headSha: "a".repeat(40), workflow: ".github/workflows/official-coverage-evidence.yml" },
      fixture: null, categories: [{ name: "compiler", instances: 1 }],
      counts: { enumeratedInstances: 1, executedInstances: 1, referenceZero: 1, referenceNonzero: 0 },
      referenceChecks: null, referenceOutcomes: null, transpileSourceSha256: null, release: null,
      candidate: null, selfCalibration: null,
      evidence: { file: `evidence/${id}.jsonl.gz`, format: "jsonl+gzip", bytes: bytes.length, records: 1, sha256: sha256(bytes) },
    };
    return { snapshot, bytes };
  };
  const prior = rows("5.9.3", "A", 1), retained = rows("6.0.3", "B", 1), update = rows("5.9.3", "C", 2);
  for (const { snapshot, bytes } of [prior, retained]) writeFileSync(join(data, "official-coverage", snapshot.evidence.file), bytes);
  writeFileSync(join(data, "official-coverage", "index.json"), JSON.stringify({ schemaVersion: 1,
    snapshots: [prior.snapshot, retained.snapshot], gaps: [] }));
  const output = join(root, "merged");
  const merged = writeMergedOfficialCoverage(output, {
    index: { schemaVersion: 1, snapshots: [update.snapshot], gaps: [] },
    evidence: [{ file: update.snapshot.evidence.file, bytes: update.bytes }],
  }, join(data, "official-coverage"));
  expect(merged.snapshots).toEqual([update.snapshot, retained.snapshot]);
  expect(readFileSync(join(output, update.snapshot.evidence.file))).toEqual(update.bytes);
  expect(readFileSync(join(output, retained.snapshot.evidence.file))).toEqual(retained.bytes);
}));

test("Pages rejects a source runner that contradicts the pinned JS Program origins", () => withRoot((root) => {
  const data = join(root, "data");
  const staging = join(data, "official-coverage");
  mkdirSync(staging, { recursive: true });
  const version = "5.9.3";
  const source = { repository: "microsoft/TypeScript", ...pin[version], workflow: "local-js-program-replay",
    runnerSha256: JS_PROGRAM_CALIBRATION_PINS["6.0.3"].historical.runnerSha256 };
  const { instances: _instances, ...jsProgramCalibrationEvidence } = JS_PROGRAM_CALIBRATION_PINS[version];
  writeFileSync(join(staging, "index.json"), JSON.stringify({ schemaVersion: 1, gaps: [], snapshots: [{
    id: `js-program-calibration-${version}`, kind: "js-program-calibration", version, label: "JS Program",
    generatedAt: "2026-11-30T00:00:00Z", source, jsProgramCalibrationEvidence, candidate: null,
    categories: [], counts: {}, referenceChecks: null, selfCalibration: null, evidence: null,
  }] }));
  expect(() => stagePublicOfficialCoverage(data, join(root, "site"))).toThrow("pinned historical reference runner");
}));

test("Pages rejects a two-origin row set whose origin is removed", () => {
  const version = "5.9.3" as const;
  const rows = [
    { id: "compiler/A.ts#default", origin: { kind: "historical", batch: "b".repeat(64), shard: "1/280", receiptSha256: HASH },
      coverage: { result: "compared", restored: true, executed: true }, verdict: "pass" },
  ];
  expect(() => verifyJsProgramCalibrationRows(version, rows.map((row) => ({ ...row, origin: undefined })))).toThrow();
  expect(() => verifyJsProgramCalibrationRows(version, rows)).toThrow("historical batch");
  expect(() => buildOfficialCoverage({ producer: { runId: 1, runAttempt: 1, createdAt: "2026-11-30T00:00:00Z",
    workflow: ".github/workflows/official-coverage-evidence.yml", headSha: "a".repeat(40) },
    jsProgramCalibration: [{ version, input: {} as never }] })).toThrow("not a CI producer artifact");
});
