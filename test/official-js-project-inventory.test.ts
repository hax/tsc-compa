import { expect, test } from "bun:test";
import { projectRegistrations, reconcileProjectReference } from "../scripts/official-js-project-inventory.ts";

const path = "tests/cases/project/extends.json";
const makeSuite = (module: string) => ({
  title: `Compiling project for extends (in project): testcase ${path} (@module: ${module})`,
  tests: ["Correct module resolution tracing", "Correct errors", "Correct JS output", "Correct declarations"].map((label) => `${label} for ${path}`),
  suites: [],
});

test("reference pass, baseline failure and absent evidence are independently recorded without candidate coverage", () => {
  const planned = projectRegistrations(raw(), "5.9.3", sources);
  const pass = { title: planned[0]!.officialTest, result: "pass" };
  const fail = { title: planned[1]!.officialTest, result: "fail", reason: "Baseline differs" };
  const evidence = (records: unknown[]) => reconcileProjectReference({ packageVersion: "5.9.3", records }, "5.9.3", planned);
  expect(evidence([pass, fail]).records.map(({ referenceCheck }) => referenceCheck)).toEqual([
    { status: "passed" }, { status: "failed", reason: "Baseline differs" },
  ]);
  const missing = evidence([pass, { title: "setup hook", result: "fail", reason: "Missing dependency" }]);
  expect(missing.referenceChecks).toEqual({ passed: 1, failed: 0, "not-verified": 1,
    otherFailures: [{ title: "setup hook", reason: "Missing dependency" }] });
  expect(missing.records[1]!.coverage).toMatchObject({ executed: false, result: "uncovered" });
  expect(() => evidence([pass, pass])).toThrow("Duplicate");
  expect(() => evidence([{ ...pass, title: "wrong" }])).toThrow("Unregistered");
});
const raw = () => ({ schema: "tsc-compa-official-js-runner-raw", version: 1, loadError: null,
  runner: { packageVersion: "5.9.3" }, config: { light: true, runners: ["project"], runUnitTests: false },
  registration: { errors: [], describeCalls: 3, itCalls: 8 },
  suite: { title: "<root>", tests: [], suites: [{ title: "projects tests", tests: [], suites: [makeSuite("commonjs"), makeSuite("amd")] }] },
});
const sources = new Set(["project/extends.json"]);

test("official ProjectRunner variants are distinct incomplete instances", () => {
  const records = projectRegistrations(raw(), "5.9.3", sources);
  expect(records.map(({ id }) => id)).toEqual(["project/extends.json#module=commonjs", "project/extends.json#module=amd"]);
  expect(records.every(({ coverage }) => !coverage.restored && !coverage.executed && coverage.result === "uncovered")).toBe(true);
});

test("missing, extra, duplicate, wrong-version and unverified registrations are rejected", () => {
  expect(() => projectRegistrations(raw(), "6.0.3", sources)).toThrow("not verified");
  expect(() => projectRegistrations(raw(), "5.9.3", new Set([...sources, "project/missing.json"]))).toThrow("does not reconcile");
  const duplicate = raw();
  duplicate.suite.suites[0]!.suites[1] = makeSuite("commonjs");
  expect(() => projectRegistrations(duplicate, "5.9.3", sources)).toThrow("duplicate");
  const wrongFile = raw();
  wrongFile.suite.suites[0]!.suites[1]!.title = "Compiling project for missing: testcase tests/cases/project/missing.json (@module: amd)";
  expect(() => projectRegistrations(wrongFile, "5.9.3", sources)).toThrow("Unexpected");
  const missingCheck = raw();
  missingCheck.suite.suites[0]!.suites[1]!.tests.splice(1, 1);
  expect(() => projectRegistrations(missingCheck, "5.9.3", sources)).toThrow("diagnostic test");
});
