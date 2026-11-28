// 匹配规则与指标汇总的单测。

import { describe, expect, test } from "bun:test";
import { compareCase, skipRecord, summarize, type RunMeta } from "../src/compare.ts";
import { parseTscOutputDetailed } from "../src/adapters/tsc-cli.ts";
import { summaryBlockOf } from "../src/officialBaseline.ts";
import type { Diagnostic } from "../src/types.ts";

const meta: RunMeta = {
  suite: "test",
  corpus: "/tmp/corpus",
  adapter: "test",
  mode: "official",
  verdictEligible: true,
  tscVersion: "0",
  tscBin: "tsc",
  generatedAt: "2026-01-01T00:00:00.000Z",
  selectedCases: 2,
};

const d = (patch: Partial<Diagnostic>): Diagnostic => ({
  file: "a.ts",
  line: 0,
  col: 0,
  code: 2322,
  severity: "error",
  ...patch,
});

test("精确命中、漏报、假阳性与错锚分别计数", () => {
  const expected = [d({ line: 1, col: 2 }), d({ line: 3, col: 0, code: 2345 })];
  const actual = [d({ line: 1, col: 2 }), d({ line: 9, col: 0, code: 2339 }), d({ line: 3, col: 5, code: 2345 })];
  const record = compareCase("case-a", expected, actual);
  expect(record.hits).toBe(1);
  expect(record.missed.length).toBe(0);
  expect(record.fp.length).toBe(1);
  // 同文件同码不同位置：TS2345 成对归入错锚，不进 fp/miss
  expect(record.misanchor).toBe(1);
});

test("多个候选位置无法归因时保留漏报和多报，不虚构位置对应", () => {
  const expected = [d({ line: 1 }), d({ line: 2 })];
  const actual = [d({ line: 1 }), d({ line: 5 }), d({ line: 6 })];
  const record = compareCase("case-x", expected, actual);
  expect(record.hits).toBe(1);
  expect(record.misanchor).toBe(0);
  expect(record.missed.length).toBe(1);
  expect(record.fp.length).toBe(2);
  expect(record.comparison?.compatibility).toBe("fail");
});

test("warning 保留；额外 warning 不计多报，error 降级仍算命中", () => {
  const expected = [d({ code: 2322 })];
  const actual = [d({ code: 2322, severity: "warning" }), d({ code: 9999, severity: "warning" })];
  const record = compareCase("case-b", expected, actual);
  expect(record.actual).toEqual(actual);
  expect(record.hits).toBe(1);
  expect(record.fp.length).toBe(0);
  expect(record.comparison?.compatibility).toBe("pass");
  expect(record.comparison?.strict).toBe("fail");
});

test("汇总：覆盖率为空期望时记 null，skip 按原因分类，按类聚合", () => {
  const record = compareCase("case-c", [], [], ["suite:compiler", "files:single"]);
  const metrics = summarize([record, skipRecord("case-d", "@jsx", ["suite:conformance", "files:single"])], meta);
  expect(metrics.totals.passCases).toBe(1);
  expect(metrics.totals.coverage).toBeNull();
  expect(metrics.skips).toEqual([["@jsx", 1]]);
  expect(metrics.byClass["suite:compiler"]!.ran).toBe(1);
  expect(metrics.byClass["suite:conformance"]!.skipped).toBe(1);
  expect(metrics.byClass["files:single"]!.cases).toBe(2);
});

test("完全通过要求 fp、漏报、错锚都为 0", () => {
  const misaligned = compareCase("case-e", [d({ line: 1 })], [d({ line: 2 })]);
  const metrics = summarize([misaligned], meta);
  expect(metrics.totals.passCases).toBe(0);
  expect(metrics.totals.misanchorCases).toBe(1);
  expect(metrics.totals.misanchorTotal).toBe(1);
  expect(metrics.totals.fpTotal).toBe(0);
  expect(metrics.totals.missTotal).toBe(0);
});

describe("parseTscOutputDetailed（严格一致所用的诊断摘要）", () => {
  test("保留续行、重建首行路径、剔除临时目录之外的诊断及其续行", () => {
    const tmp = "/tmp/compa-x";
    const text = [
      `${tmp}/b.ts(2,3): error TS2322: msg b`,
      "  elaboration one",
      "    deeper elaboration",
      `/opt/lib/lib.es5.d.ts(1,1): error TS2314: lib error`,
      "  lib elaboration（应随 lib 诊断一起丢弃）",
      `${tmp}/a.ts(1,1): error TS2322: msg a`,
      "  elaboration a",
      "",
    ].join("\n");
    const parsed = parseTscOutputDetailed(tmp, text);
    expect(parsed.diagnostics.map((d) => d.file)).toEqual(["b.ts", "a.ts"]);
    expect(parsed.diagnostics[0]!.fullText).toBe(
      ["b.ts(2,3): error TS2322: msg b", "  elaboration one", "    deeper elaboration"].join("\n"),
    );
    expect(parsed.rendered).toBe(
      [
        "b.ts(2,3): error TS2322: msg b",
        "  elaboration one",
        "    deeper elaboration",
        "a.ts(1,1): error TS2322: msg a",
        "  elaboration a",
      ].join("\n"),
    );
  });
  test("无诊断时 rendered 为空串", () => {
    const parsed = parseTscOutputDetailed("/tmp/empty", "Files: 1\nCheck time: 0.1s\n");
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.rendered).toBe("");
  });
});

test("首行文案差异取自匹配字段，缺失文案不计差异或样例", () => {
  const expected = [d({ message: "expected" }), d({ line: 1, message: "not supplied" })];
  const actual = [d({ message: "actual" }), d({ line: 1 })];
  const record = compareCase("message.ts", expected, actual);
  expect(record.comparison?.compatibility).toBe("pass");
  expect(record.comparison?.strict).toBe("fail");
  expect(record.comparison?.matches.map(({ fields }) => fields.message)).toEqual(["different", "unavailable"]);
  const metrics = summarize([record], meta);
  expect(metrics.totals.messageMismatch).toBe(1);
  expect(metrics.samples.messageDiff).toEqual(['message.ts a.ts:1:1 TS2322 expected="expected" actual="actual"']);
  expect(Object.keys(metrics.samples).sort()).toEqual(["fp", "messageDiff", "miss"]);
});

test("严格一致保留多行摘要与 related 文本，排除官方正文", () => {
  const anchor = "a.ts(1,1): error TS2322: main diagnostic";
  const elaboration = "  elaboration";
  const relatedLine = "  other.ts(2,2): error TS2724: related";
  const expectedOutput = summaryBlockOf(`${anchor}\r\n${elaboration}\r\n${relatedLine}\r\n\r\n==== a.ts (1 errors) ====\r\n    annotated source\r\n`);
  expect(expectedOutput).toBe([anchor, elaboration, relatedLine].join("\n"));
  const diagnostic = d({ message: "main diagnostic", width: 1, related: [], attributes: {}, messageChain: null });
  const compare = (actualOutput?: string) => compareCase("output.ts", [diagnostic], [diagnostic], [], { expectedOutput, actualOutput });
  expect(compare(expectedOutput)).toMatchObject({ expectedOutput, actualOutput: expectedOutput,
    comparison: { compatibility: "pass", strict: "pass", fields: { output: "equal" } } });
  for (const changed of [anchor, expectedOutput.replace("elaboration", "different elaboration"), expectedOutput.replace("(2,2)", "(3,3)")]) {
    expect(compare(changed)).toMatchObject({ actualOutput: changed,
      comparison: { compatibility: "pass", strict: "fail", fields: { output: "different" } } });
  }
  expect(compare()).toMatchObject({ actualOutput: null,
    comparison: { compatibility: "pass", strict: "unknown", fields: { output: "unavailable" } } });
});

test("结构化 related 位置差异独立于文本输出", () => {
  const related = { file: "other.ts", line: 1, col: 1, width: 1, code: 2724, category: 1, message: "related", attributes: {}, messageChain: null };
  const expected = d({ message: "main", width: 1, attributes: {}, messageChain: null, related: [related] });
  const actual = { ...expected, related: [{ ...related, line: 2 }] };
  expect(compareCase("related.ts", [expected], [actual], [], { expectedOutput: "same", actualOutput: "same" }).comparison)
    .toMatchObject({ compatibility: "pass", strict: "fail", fields: { related: "different", output: "equal" } });
});

test("空诊断的严格一致仍区分明确空输出和输出缺失", () => {
  expect(compareCase("empty.ts", [], [], [], { expectedOutput: "", actualOutput: "" })).toMatchObject({
    expectedOutput: "", actualOutput: "", comparison: { compatibility: "pass", strict: "pass", fields: { output: "equal" } },
  });
  expect(compareCase("missing.ts", [], [], [], { expectedOutput: "" })).toMatchObject({
    expectedOutput: "", actualOutput: null, comparison: { compatibility: "pass", strict: "unknown", fields: { output: "unavailable" } },
  });
});
