import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import lock from "../config/official-ts71-build-inventory.json" with { type: "json" };
import { sha256 } from "../src/provenance.ts";

const path = new URL("../config/evidence/ts71rc/build-watch/build-replay.json.gz", import.meta.url);
const compressed = readFileSync(path);
const raw = gunzipSync(compressed, { maxOutputLength: 64 * 1024 * 1024 });
const report = JSON.parse(raw.toString("utf8"));

test("RC Build replay is hash-locked and reports measured comparisons separately from gaps", () => {
  expect(sha256(raw)).toBe(lock.rc.replay.evidenceSha256);
  expect(sha256(compressed)).toBe(lock.rc.replay.compressedSha256);
  expect(report).toMatchObject({ release: "rc", runnerCommit: lock.rc.typescriptCommit,
    total: 300, executed: 68, diagnosticsAndEmit: 53, coherentScopedMatches: 51,
    buildSequencesExecuted: 2, buildSequencesMatchingObservedPhases: 2,
    partial: 15, uncovered: 232, crashed: 0, timedOut: 0 });
  expect(report.cases).toHaveLength(report.total);
  expect(report.cases.filter((row: { status: string }) => row.status === "uncovered").every((row: { reason?: string }) => row.reason)).toBe(true);
  expect(report.cases.filter((row: { status: string; executed?: boolean }) => row.status === "uncovered" && row.executed)).toHaveLength(0);
  expect(report.diagnosticsCompared - report.diagnosticsEqual).toBe(2);
  expect(report.scopedEmitEqual).toBe(53);
  expect(report.partialFileEffectsCompared).toBe(0);
});

test("RC multi-stage replay preserves candidate state and all five observed phases", () => {
  const sequences = report.cases.filter((row: { buildSequence?: unknown }) => row.buildSequence !== undefined);
  expect(sequences).toHaveLength(2);
  expect(sequences.map((row: { buildSequence: { phases: unknown[] } }) => row.buildSequence.phases.length).sort()).toEqual([2, 3]);
  for (const row of sequences) {
    expect(row.buildSequence).toMatchObject({ internalStateCompared: false, observedPhasesEqual: true });
    for (const phase of row.buildSequence.phases) {
      expect(phase).toMatchObject({ diagnosticsEqual: true, fileOutputEqual: true,
        preservedPreviousBuildInfo: true, actualExit: phase.expectedExit,
        expectedActions: phase.actualActions, emit: { scopedEqual: true } });
      expect(phase.gap).toBeUndefined();
    }
  }
});
