import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ingestJsProgramCalibration, verifyJsProgramCalibrationRows } from "../scripts/official-js-program-calibration.ts";
import { JS_PROGRAM_CALIBRATION_PINS } from "../scripts/official-js-program-calibration-pins.ts";
import { buildOfficialCoverage, writeOfficialCoverage } from "../scripts/publish-official-coverage.ts";
import { stagePublicOfficialCoverage } from "../scripts/stage-public-reports-official.ts";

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

function inventory(version: "5.9.3" | "6.0.3") {
  const entries = ["compiler/A.ts#default", "compiler/B.ts#default", "conformance/C.ts#default"].map((id, index) => ({
    id, suite: id.split("/", 1)[0], source: id.slice(0, id.indexOf("#")), sourceSha256: String(index + 1).repeat(64).slice(0, 64),
    configuration: { label: "", settings: {}, diagnosticCount: 0, execution: {
      configuredName: id.startsWith("compiler/A.ts") ? "A.ts" : id.startsWith("compiler/B.ts") ? "B.ts" : "C.ts", diagnosticCount: 0,
      inputFiles: [{ name: id.startsWith("compiler/A.ts") ? "A.ts" : id.startsWith("compiler/B.ts") ? "B.ts" : "C.ts", sha256: HASH }],
      baselinePassed: true, baselineFailure: null } },
    reference: { status: "verified-zero", path: null, sha256: null, observedArtifact: null, reason: "zero" },
  }));
  return { schema: "tsc-compa-official-js-inventory", version: 1,
    authority: { corpus: { version, ...pin[version] }, enumeration: "official-js-runner-registration", execution: "complete",
      config: { light: true }, runnerSha256: HASH, suites: ["compiler", "conformance"], unsupportedSuites: [] },
    summary: { files: 3, instances: 3, defaultInstances: 3, namedInstances: 0, withErrorsFile: 0, verifiedZero: 3,
      verifiedNonzero: 0, withErrorsFileZeroSections: 0, inferredZeroWithArtifact: 0, inferredZeroWithoutArtifact: 0,
      unsupportedReference: 0, entries: 3 },
    categories: { compiler: { files: 2, instances: 2, defaultInstances: 2, namedInstances: 0, withErrorsFile: 0, verifiedZero: 2,
      verifiedNonzero: 0, withErrorsFileZeroSections: 0, inferredZeroWithArtifact: 0, inferredZeroWithoutArtifact: 0, unsupportedReference: 0 },
      conformance: { files: 1, instances: 1, defaultInstances: 1, namedInstances: 0, withErrorsFile: 0, verifiedZero: 1,
      verifiedNonzero: 0, withErrorsFileZeroSections: 0, inferredZeroWithArtifact: 0, inferredZeroWithoutArtifact: 0, unsupportedReference: 0 } },
    entries };
}

test("real two-origin ingest binds both sources and rejects a missing shard", () => {
  const evidence = process.env.TSC_JS_PROGRAM_CALIBRATION_EVIDENCE;
  if (!evidence) return;
  const [inventory59, historical59, reconciled59, supplement59, inventory60, historical60, reconciled60, supplement60, ...extraRoots]
    = evidence.split(":");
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
});

test("partial merge preserves every existing snapshot byte-for-byte", () => withRoot((root) => {
  const data = join(root, "data");
  const incoming = join(root, "incoming");
  const prior = { id: "js-reference-test", kind: "js-reference", version: "5.9.3", extraOlderShape: true };
  writeFileSync(join(root, "prior.json"), JSON.stringify(prior));
  mkdirSync(join(data, "official-coverage", "evidence"), { recursive: true });
  const priorBytes = gzipSync(Buffer.from(JSON.stringify({ id: "compiler/A.ts#default", source: "compiler/A.ts", suite: "compiler",
    label: "", diagnosticCount: 0, referenceStatus: "verified-zero" }) + "\n"));
  writeFileSync(join(data, "official-coverage", "evidence", "js-reference-test.jsonl.gz"), priorBytes);
  const priorSnapshot = {
    id: "js-reference-test", kind: "js-reference", label: "older snapshot", version: "5.9.3", generatedAt: "2026-11-30T00:00:00Z",
    source: { repository: "microsoft/TypeScript", commit: pin["5.9.3"].commit, tag: pin["5.9.3"].tag, runnerSha256: HASH, workflow: "official-js-reference" },
    producer: null, fixture: null, categories: [{ name: "compiler", instances: 1 }],
    counts: { enumeratedInstances: 1, executedInstances: 1, referenceZero: 1, referenceNonzero: 0 },
    referenceChecks: null, referenceOutcomes: null, transpileSourceSha256: null, release: null,
    candidate: null, selfCalibration: null,
    evidence: { file: "evidence/js-reference-test.jsonl.gz", format: "jsonl+gzip", bytes: priorBytes.length, records: 1, sha256: sha256(priorBytes) },
  };
  writeFileSync(join(data, "official-coverage", "index.json"), JSON.stringify({ schemaVersion: 1, snapshots: [priorSnapshot], gaps: [] }));
  mkdirSync(join(incoming, "official-coverage", "evidence"), { recursive: true });
  const newSnapshot = { ...priorSnapshot, id: "js-reference-new", label: "new snapshot" };
  const newBytes = gzipSync(Buffer.from(JSON.stringify({ id: "compiler/B.ts#default", source: "compiler/B.ts", suite: "compiler",
    label: "", diagnosticCount: 0, referenceStatus: "verified-zero" }) + "\n"));
  writeFileSync(join(incoming, "official-coverage", "evidence", "js-reference-new.jsonl.gz"), newBytes);
  writeFileSync(join(incoming, "official-coverage", "index.json"), JSON.stringify({ schemaVersion: 1, snapshots: [{
    ...newSnapshot, evidence: { file: "evidence/js-reference-new.jsonl.gz", format: "jsonl+gzip", bytes: newBytes.length, records: 1, sha256: sha256(newBytes) },
  }], gaps: [] }));
  const { writeMergedOfficialCoverage } = require("../scripts/stage-public-reports-official.ts");
  const merged = writeMergedOfficialCoverage(join(root, "merged"), {
    index: JSON.parse(readFileSync(join(incoming, "official-coverage", "index.json"), "utf8")),
    evidence: [{ file: "evidence/js-reference-new.jsonl.gz", bytes: newBytes }],
  }, join(data, "official-coverage"));
  expect(merged.snapshots[0]).toEqual(priorSnapshot);
  expect(readFileSync(join(root, "merged", "evidence", "js-reference-test.jsonl.gz"))).toEqual(priorBytes);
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
