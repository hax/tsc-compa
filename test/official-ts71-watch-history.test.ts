import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { sha256 } from "../src/provenance.ts";
import lock from "../config/official-ts71-watch-reference.json" with { type: "json" };
import { verifyHistoricalWatchEvidence } from "../scripts/official-ts71-watch.ts";

const evidence = () => gunzipSync(readFileSync(new URL("../config/evidence/ts71/watch-exact-phases.json.gz", import.meta.url)));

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
  expect(() => verifyHistoricalWatchEvidence(report, { reference, expectedInventorySha256: lock.watch.inventorySha256 })).toThrow();
  const mutated = JSON.parse(JSON.stringify(report));
  mutated.records[0].observation.baselineSha256 = "0".repeat(64);
  expect(() => verifyHistoricalWatchEvidence(mutated, { reference: () => "a".repeat(64) })).toThrow();
  const wrongBlob = JSON.parse(JSON.stringify(report));
  wrongBlob.records[0].observation.baselinePath = "tscWatch/../../escape.js";
  expect(() => verifyHistoricalWatchEvidence(wrongBlob, { reference: () => "a".repeat(64) })).toThrow();
});
