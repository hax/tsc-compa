import { expect, test } from "bun:test";
import { projectRegistrations } from "../scripts/official-js-project-inventory.ts";

const path = "tests/cases/project/extends.json";
const makeSuite = (module: string) => ({
  title: `Compiling project for extends (in project): testcase ${path} (@module: ${module})`,
  tests: ["Correct module resolution tracing", "Correct errors", "Correct JS output", "Correct declarations"].map((label) => `${label} for ${path}`),
  suites: [],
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
