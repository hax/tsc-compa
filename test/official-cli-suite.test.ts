import { expect, test } from "bun:test";
import { plannedOfficialCliCases } from "../scripts/official-cli-suite.ts";
import { verifyCliInventory } from "../scripts/official-cli-inventory.ts";
import { OFFICIAL_CLI_RUNNER_COMMIT } from "../src/official-cli-fixture.ts";

const cwd = "/work/project";
const args = ["--noEmit", "src/main.ts"];
const oneShot = { test: "TestCheck", scenario: "main", baseline: "tsc", id: "TestCheck/tsc/main", baselineId: "tsc/main", kind: "check", args, argsPresent: true,
  cwd, edits: 0, envKeys: [], outputIsTTY: false, ignoreCase: false, windowsStyleRoot: "", restoration: "one-shot-check-candidate" };
const capture = { test: "captured-official-cli", id: oneShot.id, baselineId: oneShot.baselineId, cwd, args, files: [{ path: `${cwd}/src/main.ts`, content: "export {};" }],
  output: "", status: 0, diagnostics: 0 };

function plan(records: readonly unknown[], captured: readonly unknown[] = [capture]) {
  return plannedOfficialCliCases(verifyCliInventory({ runnerCommit: OFFICIAL_CLI_RUNNER_COMMIT, records, captured }));
}

test("CLI suite preserves captured argv and trees; reports unsupported IDs individually", async () => {
  const build = { ...oneShot, baseline: "tsbuild", id: "tsbuild/main", kind: "build", args: ["--build"], restoration: "not-supported", reason: "build not restored" };
  const missingCapture = { ...oneShot, id: "tsc/without-receipt" };
  const cases = plan([oneShot, build, missingCapture]);
  expect(cases.map(({ id }) => id)).toEqual([oneShot.id, build.id, missingCapture.id]);
  expect(await cases[0]!.restore()).toEqual({ status: "ok", input: {
    cwd: ".", invocation: { kind: "cli", args }, files: [{ path: "src/main.ts", text: "export {};" }],
  } });
  expect(await cases[0]!.reference()).toMatchObject({ status: "ok", outcome: { diagnostics: [], fullText: "", exitCode: 0 } });
  expect(await cases[1]!.restore()).toEqual({ status: "uncovered", reason: "build not restored" });
  expect(await cases[2]!.restore()).toMatchObject({ status: "uncovered" });
});

test("calls sharing one baseline remain separate; absent zero evidence is not a comparison", async () => {
  const other = { ...oneShot, id: "OtherTest/tsc/main", test: "OtherTest" };
  expect(plan([oneShot, other]).map(({ id }) => id)).toEqual([oneShot.id, other.id]);
  const [withoutConfirmation] = plan([oneShot], [{ ...capture, diagnostics: undefined }]);
  expect(await withoutConfirmation!.restore()).toMatchObject({ status: "uncovered" });
  expect(await withoutConfirmation!.reference()).toMatchObject({ status: "uncovered" });
});
