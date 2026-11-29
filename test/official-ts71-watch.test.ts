import { expect, test } from "bun:test";
import { OFFICIAL_CLI_RUNNER_COMMIT } from "../src/official-cli-fixture.ts";
import { sha256 } from "../src/provenance.ts";
import type { CliInventoryEvidence, CliInventoryRecord } from "../scripts/official-cli-inventory.ts";
import { instrumentWatchRunner, readWatchCapture, reconcileWatchObservations } from "../scripts/official-ts71-watch.ts";

const hash = "a".repeat(64);
const id = "TestWatch/tscWatch/modify_file";
const record: CliInventoryRecord = {
  id, test: "TestWatch", scenario: "watch", baseline: "tscWatch", baselineId: "tscWatch/modify file", kind: "watch",
  args: ["--watch"], argsPresent: true, cwd: "/project", edits: 1, envKeys: [], outputIsTTY: false, ignoreCase: false,
  windowsStyleRoot: "", restoration: "not-supported", reason: "watch lifecycle",
};
const inventory: CliInventoryEvidence = { runnerCommit: OFFICIAL_CLI_RUNNER_COMMIT, records: [record], captured: [] };
const phase = { index: -1, caption: "initial", operation: "initial-command", exitStatus: 0, args: ["--watch"], changes: [], before: [], after: [], output: "", registrations: "" };
const makeObservation = () => ({ id, baselinePath: "tscWatch/watch/modify-file.js", baselineSha256: hash, cwd: "/project", caseSensitive: true,
  tty: true, env: null, windowsRoot: "", watcherCreated: true,
  phases: [phase, { ...phase, index: 0, caption: "modify file", operation: "watch-cycle", exitStatus: null, args: null, changes: [{ Path: "/project/a.ts", Deleted: false }] }] });

test("a pinned official Watch baseline produces reference evidence, never a candidate result", () => {
  const reference = (path: string) => path === "tscWatch/watch/modify-file.js" ? hash : null;
  const report = reconcileWatchObservations(inventory, [makeObservation()], reference);
  expect(report).toMatchObject({ officialInstances: 1, referenceMatched: 1, candidateExecuted: 0, compared: 0, coverageComplete: false, issues: [] });
  expect(report.records[0]).toMatchObject({ id, reference: "baseline-matched", observation: { phases: makeObservation().phases } });
});

test("missing, duplicate, unpinned and malformed data cannot count as a reference match", () => {
  const observation = makeObservation();
  const reference = () => hash;
  for (const [observed, reason] of [
    [[], "missing reference observation"],
    [[observation, observation], "duplicate reference observation"],
    [[{ ...observation, baselineSha256: "b".repeat(64) }], "official execution did not match the pinned baseline"],
    [[{ ...observation, phases: [phase] }], "observation disagrees with independent invocation inventory"],
    [[{ ...observation, phases: [{ ...phase, args: ["--build"] }, observation.phases[1]] }], "observation disagrees with independent invocation inventory"],
  ] as const) {
    expect(reconcileWatchObservations(inventory, observed, reference)).toMatchObject({ officialInstances: 1, referenceMatched: 0,
      records: [{ id, reference: "uncovered", reason }] });
  }
  const falseInvocation = { ...observation, phases: [phase, { ...observation.phases[1], args: ["--build"], exitStatus: 0 }] };
  expect(() => reconcileWatchObservations(inventory, [falseInvocation], reference)).toThrow("invalid phase");
  expect(reconcileWatchObservations(inventory, [{ ...observation, windowsRoot: "C:/" }], reference).referenceMatched).toBe(0);
  expect(reconcileWatchObservations(inventory, [{ ...observation, id: "unexpected" }], reference).issues).toHaveLength(1);
  expect(() => reconcileWatchObservations(inventory, [{ ...observation, baselinePath: "tscWatch/../../file.js" }], reference)).toThrow("invalid invocation");
  expect(() => instrumentWatchRunner("unrelated source")).toThrow("official anchor changed");
});


test("stored Watch snapshots retain exact binary bytes and fail closed when content is missing or altered", () => {
  const bytes = Buffer.from([0, 255, 13, 10]);
  const digest = sha256(bytes);
  const row = makeObservation();
  const observations = [{ ...row, phases: [{ ...phase, before: [{ path: "/project/a.ts", kind: "file", sha256: digest }] }, row.phases[1]] }];
  const contents = { [digest]: bytes.toString("base64") };
  expect(readWatchCapture({ observations, contents }).contents).toEqual(contents);
  expect(() => readWatchCapture({ observations, contents: {} })).toThrow("missing content");
  expect(() => readWatchCapture({ observations, contents: { [digest]: "eA==" } })).toThrow("content hash mismatch");
  expect(() => readWatchCapture({ observations, contents: { ...contents, [hash]: "" } })).toThrow("unexpected content entry");
});
