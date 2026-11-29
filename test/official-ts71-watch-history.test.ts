import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { gunzipSync, gzipSync as gzSync } from "node:zlib";
import { sha256 } from "../src/provenance.ts";
import lock from "../config/official-ts71-watch-reference.json" with { type: "json" };
import { verifyHistoricalWatchEvidence } from "../scripts/official-ts71-watch.ts";

const gzFile = () => readFileSync(new URL("../config/evidence/ts71/watch-exact-phases.json.gz", import.meta.url));
const evidence = () => gunzipSync(gzFile());
const fixture = () => ({
  compressedBytes: gzFile(),
  manifestBytes: readFileSync(new URL("../scripts/fixtures/official-ts71-watch-invocations.jsonl", import.meta.url)),
  probeBytes: readFileSync(new URL("../scripts/fixtures/official-ts71-watch-probe_test.go.txt", import.meta.url)),
  runnerBytes: readFileSync(new URL("../config/evidence/ts71/watch-runner.go", import.meta.url)),
  testMainBytes: readFileSync(new URL("../config/evidence/ts71/watch-testmain_test.go", import.meta.url)),
});

test("historical Watch evidence is locked by raw and compressed SHA-256 without invented run IDs", () => {
  const gz = readFileSync(new URL("../config/evidence/ts71/watch-exact-phases.json.gz", import.meta.url));
  const raw = evidence();
  expect(sha256(gz)).toBe(lock.watch.compressedSha256);
  expect(sha256(raw)).toBe(lock.watch.evidenceSha256);
  const report = JSON.parse(raw.toString("utf8"));
  expect(report).toMatchObject({ schema: lock.watch.schema, version: 1, officialInstances: 107,
    candidateExecuted: 0, compared: 0, coverageComplete: false,
    authority: { inventorySha256: lock.watch.inventorySha256, runnerSha256: lock.watch.runnerSha256,
      testMainSha256: lock.watch.testMainSha256, probeSha256: lock.watch.probeSha256 } });
  expect(lock.watch).not.toHaveProperty("run");
  expect(lock.watch).not.toHaveProperty("artifact");
  expect(lock.watch).not.toHaveProperty("runId");
});

test("historical Watch evidence retains all 107 official invocations and 399 phases without claiming candidate results", () => {
  const report = JSON.parse(evidence().toString("utf8"));
  expect(report.records).toHaveLength(107);
  expect(new Set(report.records.map((row: { id: string }) => row.id)).size).toBe(107);
  expect(report.records.every((row: { reference: string }) => row.reference === "baseline-matched")).toBeTrue();
  expect(report.records.reduce((sum: number, row: { observation: { phases: unknown[] } }) => sum + row.observation.phases.length, 0)).toBe(399);
  expect(report.records.every((row: { observation: { phases: { operation: string }[] } }) =>
    row.observation.phases[0]?.operation === "initial-command")).toBeTrue();
  expect(report.issues).toEqual([]);
});

test("historical verifier requires all 107 baseline matches and rejects injected mismatches", () => {
  const report = JSON.parse(evidence().toString("utf8"));
  const reference = () => null;
  expect(() => verifyHistoricalWatchEvidence(fixture(), { reference })).toThrow();
  const mutated = JSON.parse(JSON.stringify(report));
  mutated.records[0].observation.baselineSha256 = "0".repeat(64);
  const mutatedBytes = Buffer.from(JSON.stringify(mutated));
  const gz = gzSync(mutatedBytes);
  expect(() => verifyHistoricalWatchEvidence({ ...fixture(), compressedBytes: gz }, { reference: () => "a".repeat(64) })).toThrow();
  const wrongBlob = JSON.parse(JSON.stringify(report));
  wrongBlob.records[0].observation.baselinePath = "tscWatch/../../escape.js";
  expect(() => verifyHistoricalWatchEvidence({ ...fixture(), compressedBytes: gzSync(Buffer.from(JSON.stringify(wrongBlob))) },
    { reference: () => "a".repeat(64) })).toThrow();
});

test("historical verifier binds the repo lock by default and checks outer/observation IDs", () => {
  const good = fixture();
  expect(verifyHistoricalWatchEvidence(good)).toMatchObject({ officialInstances: 107, referenceMatched: 107,
    phases: 399, candidateExecuted: 0, compared: 0 });
  const report = JSON.parse(gunzipSync(good.compressedBytes).toString("utf8"));
  report.records[0].observation.id = "mismatch";
  const bad = gzSync(Buffer.from(JSON.stringify(report)));
  expect(() => verifyHistoricalWatchEvidence({ ...good, compressedBytes: bad })).toThrow("compressed historical evidence SHA-256");
  const pin = JSON.parse(JSON.stringify(lock));
  expect(pin.watch).toMatchObject({ manifestSha256: "11a56886451c30233d7ff516f108bd2493dc8c5d12cabb73ece52bef1ee342b5",
    idsSha256: "25e60f0e30a23d4ac3d89cb5dbeee1ee81d01eda21b6c1b245818fbd4fba5799" });
});
