import { expect, test } from "bun:test";
import { loadFixtureLibDelivery } from "../scripts/fixture-lib-candidate.ts";
import { planWatchStartup, runWatchStartup } from "../scripts/official-ts71-watch-startup.ts";
import { readPinnedWatchEvidence } from "../scripts/official-ts71-watch.ts";

const reference = readPinnedWatchEvidence();
const starts = reference.records.filter((row) => row.reference === "baseline-matched").filter(({ observation }) => !observation.watcherCreated);
const fixtureLibs = (row: (typeof starts)[number]) => new Map(row.observation!.phases[0]!.before
  .filter(({ path }) => path.startsWith("/home/src/tslibs/TS/Lib/"))
  .map(({ path, sha256 }) => [path.split("/").at(-1)!, sha256]));

test("only three of the 107 pinned Watch calls exit before creating a watcher", () => {
  expect(reference.phases).toBe(399);
  expect(starts).toHaveLength(3);
  for (const row of starts) {
    const result = planWatchStartup(row, reference.contents, fixtureLibs(row));
    expect(result).toMatchObject({ status: "ready", plan: { args: row.observation!.phases[0]!.args } });
  }
  for (const row of reference.records.filter(({ observation }) => observation?.watcherCreated)) {
    expect(planWatchStartup(row, reference.contents, new Map())).toMatchObject({ status: "uncovered", reason: expect.stringContaining("模拟文件事件") });
  }
});

test("missing file bytes and a changed library or phase never produce a runnable plan", () => {
  const row = starts.find(({ id }) => id.endsWith("Reject_removed_watch_interval_option"))!;
  expect(planWatchStartup(row, {}, fixtureLibs(row))).toMatchObject({ status: "uncovered", reason: expect.stringContaining("缺少内容") });
  expect(planWatchStartup(row, reference.contents, new Map())).toMatchObject({ status: "uncovered", reason: expect.stringContaining("测试库") });
  expect(planWatchStartup({ ...row, observation: { ...row.observation!, tty: false } }, reference.contents, fixtureLibs(row)))
    .toMatchObject({ status: "uncovered", reason: expect.stringContaining("宿主条件") });
});

const { TSC_PINNED_CORPUS, TSC_OFFICIAL_FIXTURE_MANIFEST } = process.env;
test.skipIf(!TSC_PINNED_CORPUS || !TSC_OFFICIAL_FIXTURE_MANIFEST)("pinned release in a raw terminal matches all three pre-watch commands", () => {
  const fixture = loadFixtureLibDelivery(TSC_OFFICIAL_FIXTURE_MANIFEST!, TSC_PINNED_CORPUS!);
  const report = runWatchStartup(fixture);
  expect(report).toMatchObject({ official: 107, referencePhases: 399, lifecycleCompared: 0, coverageComplete: false, restored: 3, executed: 3, compared: 3, matched: 3, uncovered: 104, crashed: 0, timedOut: 0 });
  expect(report.records.every((row) => row.status !== "compared" || (row.sameTerminal && row.sameFiles && row.sameExit))).toBe(true);
});
