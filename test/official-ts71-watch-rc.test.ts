import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import lock from "../config/official-ts71-watch-reference.json" with { type: "json" };
import { sha256 } from "../src/provenance.ts";
import { readPinnedWatchEvidence, runWatchReconciliation } from "../scripts/official-ts71-watch.ts";
import { planWatchStartup, runWatchStartup } from "../scripts/official-ts71-watch-startup.ts";
import { loadFixtureLibDelivery } from "../scripts/fixture-lib-candidate.ts";
import type { CliInventoryEvidence } from "../scripts/official-cli-inventory.ts";

const root = new URL("../config/evidence/ts71rc/build-watch/", import.meta.url);
const reference = readPinnedWatchEvidence("rc");
const inventoryBytes = gunzipSync(readFileSync(new URL("build-inventory.json.gz", root)), { maxOutputLength: 64 * 1024 * 1024 });
const inventory = JSON.parse(inventoryBytes.toString("utf8")) as CliInventoryEvidence;

test("RC Watch evidence retains every measured lifecycle phase without candidate coverage", () => {
  expect(sha256(readFileSync(new URL("watch-exact-phases.json.gz", root)))).toBe(lock.rc.compressedSha256);
  expect(reference).toMatchObject({ runnerCommit: "75280642094620aaa7fa01077be1f456d0178655",
    officialInstances: lock.rc.officialInstances, referenceObserved: lock.rc.officialInstances,
    referenceMatched: lock.rc.officialInstances, phases: lock.rc.phases,
    candidateExecuted: 0, compared: 0, coverageComplete: false, source: "local-official-go-runner", issues: [] });
  expect(reference.records.filter((row) => row.observation?.watcherCreated)).toHaveLength(104);
  expect(reference.records.every((row) => row.observation?.phases[0]?.operation === "initial-command")).toBe(true);
  expect(reference.records.filter((row) => row.observation?.watcherCreated)
    .every((row) => row.observation!.phases.slice(1).every((phase) => phase.operation === "watch-cycle"))).toBe(true);
  expect(reference.records.some((row) => row.observation?.phases.some((phase) => phase.changes.length > 0))).toBe(true);
  expect(lock.rc.compressedSha256).not.toBe(lock.watch.compressedSha256);
  expect(lock.rc.baselineMapSha256).not.toBe(lock.watch.baselineMapSha256);
});

test("RC Watch filtering cannot shrink the denominator or turn a watcher startup into lifecycle coverage", () => {
  const observation = reference.records[0]!.observation!;
  const baselines = JSON.parse(readFileSync(new URL("watch-baselines.json", root), "utf8")) as Record<string, string>;
  const report = runWatchReconciliation(inventory, [observation], (path) => baselines[path] ?? null, true, "rc");
  expect(report).toMatchObject({ officialInstances: lock.rc.officialInstances, referenceObserved: 1,
    referenceMatched: 1, candidateExecuted: 0, compared: 0, coverageComplete: false, success: true });
  for (const row of reference.records.filter((entry) => entry.observation?.watcherCreated)) {
    expect(planWatchStartup(row, reference.contents, new Map())).toMatchObject({ status: "uncovered", reason: expect.stringContaining("模拟文件事件") });
  }
});

test("RC pre-watch plans come only from commands that actually exited before watcher creation", () => {
  const starts = reference.records.filter((row) => row.observation && !row.observation.watcherCreated);
  expect(starts).toHaveLength(3);
  for (const row of starts) {
    const before = row.observation!.phases[0]!.before;
    const libs = new Map(before.filter(({ path }) => path.startsWith("/home/src/tslibs/TS/Lib/"))
      .map(({ path, sha256 }) => [path.split("/").at(-1)!, sha256]));
    expect(planWatchStartup(row, reference.contents, libs)).toMatchObject({ status: "ready",
      plan: { args: row.observation!.phases[0]!.args, expected: { exitCode: row.observation!.phases[0]!.exitStatus } } });
  }
});

test("stored RC Startup report is limited to three equal pre-watch commands", () => {
  const bytes = readFileSync(new URL("watch-startup.json", root));
  const report = JSON.parse(bytes.toString("utf8"));
  expect(sha256(bytes)).toBe(lock.rc.startup.evidenceSha256);
  expect(report).toMatchObject({ release: "rc", official: lock.rc.officialInstances,
    referencePhases: lock.rc.phases, restored: 3, executed: 3, compared: 3, matched: 3,
    lifecycleCompared: 0, coverageComplete: false, uncovered: 104, crashed: 0, timedOut: 0 });
  expect(report.records.filter((row: { status: string }) => row.status === "compared")
    .every((row: { sameExit: boolean; sameTerminal: boolean; sameFiles: boolean }) => row.sameExit && row.sameTerminal && row.sameFiles)).toBe(true);
  expect(report.records.filter((row: { observation?: unknown; status: string }) => row.status === "uncovered")
    .every((row: { reason?: string }) => typeof row.reason === "string" && row.reason.length > 0)).toBe(true);
});

const { TSC_RC_PINNED_CORPUS, TSC_OFFICIAL_FIXTURE_MANIFEST } = process.env;
test.skipIf(!TSC_RC_PINNED_CORPUS || !TSC_OFFICIAL_FIXTURE_MANIFEST)("RC native replay reproduces only the three pre-watch commands", () => {
  const fixture = loadFixtureLibDelivery(TSC_OFFICIAL_FIXTURE_MANIFEST!, TSC_RC_PINNED_CORPUS!);
  const report = runWatchStartup(fixture, "rc");
  expect(report).toMatchObject({ official: lock.rc.officialInstances, referencePhases: lock.rc.phases,
    restored: 3, executed: 3, compared: 3, matched: 3, lifecycleCompared: 0,
    coverageComplete: false, uncovered: 104, crashed: 0, timedOut: 0 });
}, 20_000);
