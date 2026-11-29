import { expect, test } from "bun:test";
import { overlayTranspileSource, reconcileTs71Transpile } from "../scripts/official-ts71-transpile.ts";

const corpus = "/repo";
const parent = "TestTranspile";
const testName = `${parent}/source(sourceMap=true)`;
function event(Action: string, Test: string, Output?: string) { return JSON.stringify({ Action, Test, Output }); }
const source = event("output", testName, 'transpile_runner.go:80: TSC_COMPA_TRANSPILE source "/repo/tsc/testdata/tests/cases/transpile/source.ts"\n');
const js = event("output", testName, 'transpile_runner.go:165: TSC_COMPA_TRANSPILE baseline "source(sourceMap=true).js" false\n');
const declaration = event("output", testName, 'transpile_runner.go:165: TSC_COMPA_TRANSPILE baseline "source(sourceMap=true).d.ts" true\n');
const run = event("run", testName);
const checked = (events: string[], outcome = "pass") => reconcileTs71Transpile([run, ...events, event(outcome, testName), event(outcome, parent)].join("\n"), corpus);

test("derives separate mode IDs from actual Go execution and keeps candidates unexecuted", () => {
  const { officialResult, configuredTests, records } = checked([source, js, declaration]);
  expect(officialResult).toBe("pass");
  expect(configuredTests).toBe(1);
  expect(records.map(({ id, referenceCheck }) => [id, referenceCheck])).toEqual([
    ["transpile/source.ts#source(sourceMap=true):js", "passed"],
    ["transpile/source.ts#source(sourceMap=true):declaration", "passed"],
  ]);
  expect(records.every(({ coverage }) => coverage.result === "uncovered" && !coverage.executed)).toBe(true);
  expect(checked([source, js, declaration], "fail").records.map(({ referenceCheck }) => referenceCheck)).toEqual(["not-verified", "not-verified"]);
});

test("rejects duplicate or incomplete Go runner evidence and unpinned source overlays", () => {
  expect(() => checked([source, js, js])).toThrow("duplicate baseline");
  expect(() => checked([source])).toThrow("Missing official source, mode or completion");
  expect(() => checked([source.replace("/repo/", "/other/"), js])).toThrow("Invalid source");
  expect(() => checked([source, js, run])).toThrow("Duplicate Go test");
  expect(() => overlayTranspileSource("package testrunner")).toThrow("not the pinned version");
});
