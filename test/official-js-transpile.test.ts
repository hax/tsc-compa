import { expect, test } from "bun:test";
import { reconcileTranspileReference, transpileRegistrations } from "../scripts/official-js-transpile.ts";

const version = "6.0.3";
function raw() {
  return {
    schema: "tsc-compa-official-js-runner-raw", version: 1, runner: { packageVersion: version }, loadError: null,
    config: { light: true, runUnitTests: false, runners: ["transpile"] },
    registration: { describeCalls: 2, itCalls: 3, errors: [] },
    suite: { title: "<root>", tests: [], suites: [{ title: "transpile tests", tests: [], suites: [{
      title: "tests/cases/transpile/demo.ts", tests: ["transpile test demo(sourceMap=true) has expected js output",
        "transpile test demo(sourceMap=true) has expected declaration output", "transpile test demo(sourceMap=false) has expected js output"], suites: [],
    }] }] },
  };
}

test("official transpile output variants stay distinct and are not candidate execution", () => {
  const registrations = transpileRegistrations(raw(), version);
  expect(registrations.sources).toEqual(["transpile/demo.ts"]);
  expect(registrations.records.map(({ id }) => id)).toEqual(["transpile/demo.ts#sourceMap=true:js",
    "transpile/demo.ts#sourceMap=true:declaration", "transpile/demo.ts#sourceMap=false:js"]);
  const [one, two] = registrations.records;
  const out = reconcileTranspileReference(registrations, { packageVersion: version, results: [
    { title: one!.officialTest, result: "pass" }, { title: two!.officialTest, result: "fail", reason: "emitted baseline differs" },
  ] }, version);
  expect(out.referenceChecks).toEqual({ passed: 1, failed: 1, "not-verified": 1, otherFailures: [] });
  expect(out.records.every(({ coverage }) => coverage.result === "uncovered" && !coverage.executed)).toBe(true);
});

test("rejects count, duplicate and wrong-runner substitutions rather than inventing rows", () => {
  const duplicated = raw();
  duplicated.suite.suites[0]!.suites[0]!.tests[1] = duplicated.suite.suites[0]!.suites[0]!.tests[0]!;
  expect(() => transpileRegistrations(duplicated, version)).toThrow("Duplicate TranspileRunner ID");
  const lost = raw(); lost.suite.suites[0]!.suites[0]!.tests.pop();
  expect(() => transpileRegistrations(lost, version)).toThrow("invocation count");
  expect(() => transpileRegistrations(raw(), "5.9.3")).toThrow("Unverified");
  const registrations = transpileRegistrations(raw(), version);
  const pass = { title: registrations.records[0]!.officialTest, result: "pass" };
  expect(() => reconcileTranspileReference(registrations, { packageVersion: version, results: [pass, pass] }, version)).toThrow("Duplicate");
  expect(() => reconcileTranspileReference(registrations, { packageVersion: version, results: [{ ...pass, title: "another test" }] }, version)).toThrow("Unregistered");
});
