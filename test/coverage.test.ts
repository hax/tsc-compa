import { expect, test } from "bun:test";
import { countCoverage, coverageHeadline } from "../src/coverage.ts";

const restored = { restored: true, executed: true } as const;

test("a checked configuration rejection or crash is a candidate result, not a harness gap", () => {
  const measured = countCoverage([
    { ...restored, result: "compared" }, { ...restored, result: "configuration-rejected" },
    { ...restored, result: "crash" }, { ...restored, result: "timeout" },
  ], 4);
  expect(measured).toMatchObject({ official: 4, records: 4, executed: 4, compared: 1, rejected: 1, crashed: 1, timedOut: 1, uncovered: 0 });
  expect(coverageHeadline(measured)).toStartWith("官方范围已全部核对");
});

test("an unverified scope or a missing reference cannot claim complete coverage", () => {
  expect(coverageHeadline(countCoverage([{ ...restored, result: "compared" }], null))).toContain("官方实例总数 尚未核实");
  const measured = countCoverage([
    { restored: false, executed: false, result: "uncovered", stage: "input", reason: "missing fixture" },
    { ...restored, result: "uncovered", stage: "reference", reason: "reference evidence missing" },
  ], 2);
  expect(measured).toMatchObject({ restored: 1, executed: 1, compared: 0, uncovered: 2, byStage: { input: 1, reference: 1 } });
  expect(coverageHeadline(measured)).toStartWith("覆盖不完整");
  expect(() => countCoverage([], 2)).toThrow("not reconciled");
});


test("a verified official shard names its denominator without claiming unobserved IDs", () => {
  const measured = countCoverage([{ ...restored, result: "compared" }], null);
  measured.officialShard = { id: "2/3", totalInstances: 4 };
  expect(coverageHeadline(measured)).toStartWith("覆盖不完整｜官方实例总数 4｜本次分片 2/3：1 条｜其余分片 3 条未在本报告核对");
  expect(measured.uncovered).toBe(0);
});
