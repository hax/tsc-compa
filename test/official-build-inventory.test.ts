import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import buildLock from "../config/official-ts71-build-inventory.json" with { type: "json" };
import watchLock from "../config/official-ts71-watch-reference.json" with { type: "json" };
import { sha256 } from "../src/provenance.ts";

const root = new URL("../config/evidence/ts71rc/build-watch/", import.meta.url);
const compressed = readFileSync(new URL("build-inventory.json.gz", root));
const bytes = gunzipSync(compressed, { maxOutputLength: 64 * 1024 * 1024 });
const inventory = JSON.parse(bytes.toString("utf8"));
const summary = JSON.parse(readFileSync(new URL("inventory-summary.json", root), "utf8"));

test("RC Build/Watch inventory is a fresh locked projection with measured counts", () => {
  expect(inventory.runnerCommit).toBe(buildLock.rc.typescriptCommit);
  expect(inventory.release).toBe("rc");
  expect(inventory.typescriptVersion).toBe("7.1.1-rc");
  expect(sha256(bytes)).toBe(buildLock.rc.inventorySha256);
  expect(gunzipSync(compressed)).toEqual(bytes);
  expect(sha256(compressed)).toBe(buildLock.rc.compressedSha256);
  expect(summary).toMatchObject({ build: 300, watch: 107, records: 407, buildCaptures: 67, recoveredLinkCases: 0 });
  expect(inventory.records.filter((row: { kind: string }) => row.kind === "build")).toHaveLength(summary.build);
  expect(inventory.records.filter((row: { kind: string }) => row.kind === "watch")).toHaveLength(summary.watch);
  expect(inventory.captured).toHaveLength(summary.buildCaptures);
});

test("RC Watch manifest and effective probe are rebound to the projected inventory", () => {
  const manifestBytes = readFileSync(new URL("watch-invocations.jsonl", root));
  const rows = manifestBytes.toString("utf8").trimEnd().split("\n").map((line) => JSON.parse(line));
  const expected = inventory.records.filter((row: { kind: string }) => row.kind === "watch")
    .sort((a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id));
  expect(rows.map((row) => row.id)).toEqual(expected.map((row: { id: string }) => row.id));
  expect(sha256(manifestBytes)).toBe(watchLock.rc.manifestSha256);
  expect(sha256(JSON.stringify(rows.map((row) => row.id)))).toBe(watchLock.rc.idsSha256);
  const probe = readFileSync(new URL("build-inventory-probe_test.go", root));
  expect(sha256(probe)).toBe(buildLock.rc.probeSha256);
  expect(probe.toString("utf8")).toContain(buildLock.rc.typescriptCommit);
  expect(inventory.sources.find((row: { path: string }) => row.path.endsWith("official-cli-inventory-probe_test.go.txt")).sha256)
    .toBe(buildLock.rc.probeTemplateSha256);
  expect(inventory.probeSha256).toBe(buildLock.rc.probeSha256);
  expect(inventory.probeTemplateSha256).toBe(buildLock.rc.probeTemplateSha256);
});

test("RC Build captures retain exact initial and final symlink evidence", () => {
  const linked = inventory.captured.filter((capture: { files: { symlink?: string }[] }) => capture.files.some((file) => file.symlink !== undefined));
  expect(linked.length).toBeGreaterThan(0);
  for (const capture of linked) {
    const initial = capture.files.filter((file: { symlink?: string }) => file.symlink !== undefined)
      .map((file: { path: string; symlink: string }) => [file.path, file.symlink]);
    const final = capture.postFiles.filter((file: { symlink?: string }) => file.symlink !== undefined)
      .map((file: { path: string; symlink: string }) => [file.path, file.symlink]);
    expect(final).toEqual(initial);
  }
});
