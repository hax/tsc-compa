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

test("diagnostic fixture is used only when the current capture matches its bytes, call and output", async () => {
  const diagnostic = { id: oneShot.id, baselineId: oneShot.baselineId, test: oneShot.test, cwd: "." as const,
    sourceCwd: cwd, args, files: [{ path: "src/main.ts", text: "export {};" }],
    expected: { status: 2, stdout: "src/main.ts(1,1): error TS2322: Example.\n", diagnostics: [] } };
  const evidence = { ...capture, output: diagnostic.expected.stdout, status: 2, diagnostics: undefined };
  const inventoryFor = (changed: typeof evidence) => verifyCliInventory({ runnerCommit: OFFICIAL_CLI_RUNNER_COMMIT, records: [oneShot], captured: [changed] });
  const [matched] = plannedOfficialCliCases(inventoryFor(evidence), [diagnostic]);
  expect(await matched!.restore()).toMatchObject({ status: "ok", input: { invocation: { kind: "cli", args } } });
  expect(await matched!.reference()).toMatchObject({ status: "ok", outcome: { exitCode: 2, diagnostics: [{ code: 2322 }] } });
  const [mismatch] = plannedOfficialCliCases(inventoryFor({ ...evidence, output: evidence.output.replace("Example.", "Changed.") }), [diagnostic]);
  expect(await mismatch!.restore()).toMatchObject({ status: "uncovered" });
});
