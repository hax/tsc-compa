import { expect, test } from "bun:test";
import { overlayTranspileSource, reconcileTs71Transpile } from "../scripts/official-ts71-transpile.ts";

const corpus = "/repo";
const parent = "TestTranspile";
const testName = `${parent}/source(sourceMap=true)`;
function event(Action: string, Test: string, Output?: string) { return JSON.stringify({ Action, Test, Output }); }
const message = (text: string) => event("output", testName, `transpile_runner.go:80: TSC_COMPA_TRANSPILE ${text}\n`);
const source = message('source "/repo/tsc/testdata/tests/cases/transpile/source.ts"');
const js = '"source(sourceMap=true).js" false';
const declaration = '"source(sourceMap=true).d.ts" true';
const run = event("run", testName);
const plan = [run, source, message(`plan ${js}`), message(`plan ${declaration}`), event("pass", testName), event("pass", parent)].join("\n");
const checked = (events: string[], outcome = "pass") => reconcileTs71Transpile(plan, [run, ...events, event(outcome, testName), event(outcome, parent)].join("\n"), corpus);

test("binds separate output modes to the independently enumerated plan", () => {
  const { officialResult, configuredTests, records } = checked([source, message(`begin ${js}`), message(`finish ${js} pass`),
    message(`begin ${declaration}`), message(`finish ${declaration} pass`)]);
  expect(officialResult).toBe("pass");
  expect(configuredTests).toBe(1);
  expect(records.map(({ id, referenceCheck }) => [id, referenceCheck])).toEqual([
    ["transpile/source.ts#source(sourceMap=true):js", "passed"],
    ["transpile/source.ts#source(sourceMap=true):declaration", "passed"],
  ]);
  expect(records.every(({ coverage }) => coverage.result === "uncovered" && !coverage.executed)).toBe(true);
});

test("preserves the denominator on failure, truncated output or one missing mode", () => {
  const failed = checked([source, message(`begin ${js}`), message(`finish ${js} fail`)], "fail");
  expect(failed.records.map(({ referenceCheck }) => referenceCheck)).toEqual(["failed", "not-verified"]);
  expect(failed.records[1]!.referenceReason).toContain("未收到");
  const missing = checked([source, message(`begin ${js}`), message(`finish ${js} pass`)]);
  expect(missing.records.map(({ referenceCheck }) => referenceCheck)).toEqual(["passed", "not-verified"]);
  const noRun = reconcileTs71Transpile(plan, "", corpus);
  expect(noRun.officialResult).toBe("not-verified");
  expect(noRun.records.map(({ referenceCheck }) => referenceCheck)).toEqual(["not-verified", "not-verified"]);
});

test("rejects duplicate or cross-mode, cross-source and cross-configuration evidence", () => {
  expect(() => checked([source, message(`begin ${js}`), message(`begin ${js}`)])).toThrow("Duplicate mode");
  expect(() => checked([source.replace("/source.ts", "/other.ts"), message(`begin ${js}`)])).toThrow("Invalid source");
  expect(() => checked([source, message(`begin ${js.replace("false", "true")}`)])).toThrow("Invalid baseline or mode");
  expect(() => checked([source, message(`begin ${js.replace("true)", "false)")}`)])).toThrow("Invalid baseline or mode");
  expect(() => checked([source, message(`finish ${js} pass`)])).toThrow("Unbound");
  expect(() => checked([source, run])).toThrow("Duplicate Go test");
  expect(() => overlayTranspileSource("package testrunner")).toThrow("not the pinned version");
});

test("a panic or incomplete Go stream cannot certify a mode as passed", () => {
  const started = [run, source, message(`begin ${js}`), message(`finish ${js} pass`)];
  const interrupted = reconcileTs71Transpile(plan, started.join("\n"), corpus);
  expect(interrupted.records.map(({ referenceCheck }) => referenceCheck)).toEqual(["not-verified", "not-verified"]);
  expect(interrupted.records[0]!.referenceReason).toContain("缺少完整结束记录");
  const panicBeforeBaselineReturn = checked([source, message(`begin ${js}`)], "fail");
  expect(panicBeforeBaselineReturn.records.map(({ referenceCheck }) => referenceCheck)).toEqual(["not-verified", "not-verified"]);
  const laterFailure = checked([source, message(`begin ${js}`), message(`finish ${js} pass`),
    message(`begin ${declaration}`), message(`finish ${declaration} fail`)], "fail");
  expect(laterFailure.records.map(({ referenceCheck }) => referenceCheck)).toEqual(["passed", "failed"]);
});


test("a passing Go parent may contain a skipped child; keep its complete planned rows", () => {
  const log = [run, source, message(`begin ${js}`), message(`finish ${js} not-verified`),
    event("skip", testName), event("pass", parent)].join("\n");
  const result = reconcileTs71Transpile(plan, log, corpus);
  expect(result.records.map(({ referenceCheck, referenceReason }) => [referenceCheck, referenceReason])).toEqual([
    ["not-verified", "官方测试跳过"], ["not-verified", "官方测试跳过"],
  ]);
  const absentChild = reconcileTs71Transpile(plan, event("pass", parent), corpus);
  expect(absentChild.records.every(({ referenceCheck }) => referenceCheck === "not-verified")).toBe(true);
  expect(() => reconcileTs71Transpile(plan, log.replace('"Action":"skip"', '"Action":"fail"'), corpus)).toThrow("Contradictory Go completion");
});
