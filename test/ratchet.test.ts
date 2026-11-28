import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { skipRecord, type CaseRecord } from "../src/compare.ts";
import {
  checkRatchetState,
  protectedCountsOf,
  ratchetPathFor,
  readRatchetState,
  serializeRatchetState,
  writeRatchetState,
  type RatchetState,
  type RatchetStateEntry,
} from "../src/ratchet.ts";
import type { DiagnosticComparison } from "../src/comparison.ts";

describe("按实现分账（ratchet per impl）", () => {
  test("ratchetPathFor：按实现 × 基线推导路径并做文件名安全化", () => {
    expect(ratchetPathFor("tsrs", "7.1.0-beta-official")).toBe(join("config", "ratchet", "tsrs-7.1.0-beta-official.tsv"));
    expect(ratchetPathFor("impl A/b", "7.1 beta")).toBe(join("config", "ratchet", "impl_A_b-7.1_beta.tsv"));
  });
});


describe("两档与逐字段 ratchet", () => {
  const comparison = (patch: Partial<DiagnosticComparison> = {}): DiagnosticComparison => ({
    compatibility: "pass",
    strict: "pass",
    fields: {
      code: "equal", severity: "equal", location: "equal", width: "equal",
      message: "equal", messageChain: "equal", related: "equal", attributes: "equal",
      count: "equal", order: "equal", output: "equal",
    },
    matches: [],
    positionDifferences: [],
    missing: [],
    extraErrors: [],
    extraWarnings: [],
    unclassified: [],
    unresolved: { expected: [], actual: [] },
    ...patch,
  });
  const compared = (id: string, value: DiagnosticComparison | null): CaseRecord => ({
    ...skipRecord(id, "synthetic"),
    status: "ran",
    skipReason: undefined,
    comparison: value,
  });
  const entry = (patch: Partial<DiagnosticComparison> = {}) => {
    const value = comparison(patch);
    return { compatibility: value.compatibility, strict: value.strict, fields: value.fields };
  };

  test("strict pass 跌到仅兼容：记录 strict 回归，兼容保护不阻断", () => {
    const previous: RatchetState = new Map([["a.ts", entry()]]);
    const current = comparison({ strict: "fail", fields: { ...comparison().fields, message: "different" } });
    const check = checkRatchetState(previous, [compared("a.ts", current)]);
    expect(check.regressions.map((r) => [r.kind, r.field, r.was, r.now])).toEqual([
      ["strict", undefined, "pass", "fail"],
      ["field", "message", "equal", "different"],
    ]);
    expect(check.next.get("a.ts")!.strict).toBe("pass");
    expect(check.next.get("a.ts")!.fields.message).toBe("equal");
    expect(check.changed).toBe(false);
  });

  test("兼容 pass 跌到 fail：产生兼容回归；未验证的 strict 不被虚构为回归", () => {
    const previous: RatchetState = new Map([["a.ts", {
      compatibility: "pass", strict: "unknown", fields: {
        ...comparison().fields,
        code: "unavailable", severity: "unavailable", location: "unavailable", width: "unavailable",
        message: "unavailable", messageChain: "unavailable", related: "unavailable", attributes: "unavailable",
        count: "unavailable", order: "unavailable", output: "unavailable",
      },
    }]]);
    const check = checkRatchetState(previous, [compared("a.ts", comparison({ compatibility: "fail", strict: "fail" }))]);
    expect(check.regressions.map((r) => r.kind)).toEqual(["compatibility"]);
    expect(check.next.get("a.ts")!.strict).toBe("fail");
  });

  test("严格退到仅兼容在 compatibility profile 中仍被识别为回归", () => {
    const previous: RatchetState = new Map([["a.ts", entry()]]);
    const check = checkRatchetState(previous, [compared("a.ts", comparison({ strict: "unknown" }))]);
    expect(check.regressions).toEqual([
      expect.objectContaining({ id: "a.ts", kind: "strict", was: "pass", now: "unknown" }),
    ]);
  });

  test("未验证字段变 different 不算回归；已验证 equal 缺证才算", () => {
    const partial: RatchetStateEntry = {
      compatibility: "pass" as const, strict: "unknown" as const, fields: {
        ...comparison().fields, message: "unavailable",
      },
    };
    const check = checkRatchetState(new Map([["a.ts", partial]]), [
      compared("a.ts", comparison({ fields: { ...comparison().fields, message: "different" } })),
    ]);
    expect(check.regressions).toEqual([]);
    const missingField = checkRatchetState(new Map([["a.ts", entry()]]), [compared("a.ts", null)]);
    expect(missingField.regressions.some((r) => r.kind === "field" && r.field === "message")).toBe(true);
  });

  test("跳过、移出范围和比较缺失都按“已证状态变未确认”处理", () => {
    const previous: RatchetState = new Map([["a.ts", entry()]]);
    const skipped = checkRatchetState(previous, [skipRecord("a.ts", "synthetic")]);
    expect(skipped.regressions).toHaveLength(13);
    expect(skipped.regressions.every((r) => r.reasonKind === "skip")).toBe(true);
    const scope = checkRatchetState(previous, []);
    expect(scope.regressions.map((r) => r.reasonKind).every((k) => k === "out-of-scope")).toBe(true);
    expect(scope.next).toEqual(previous);
  });

  test("非 gate 更新不降级历史保护；strict 变差也不覆盖旧 pass", () => {
    const previous: RatchetState = new Map([["a.ts", entry()]]);
    const check = checkRatchetState(previous, [compared("a.ts", comparison({ compatibility: "fail", strict: "fail" }))]);
    expect(check.regressions.every((r) => r.reasonKind === "comparison")).toBe(true);
    expect(check.next.get("a.ts")).toEqual(entry());
    expect(check.changed).toBe(false);
  });

  test("拒绝旧两列、带第五列的记录与尾部附加制表符", () => {
    const dir = mkdtempSync(join(tmpdir(), "tsc-compa-ratchet-"));
    try {
      const path = join(dir, "r.tsv");
      for (const row of ["a.ts\ttext", "a.ts\tpass\tunknown\t-\tlegacy=text", "a.ts\tpass\tunknown\t-\t-", "a.ts\tpass\tunknown\t-\t"]) {
        writeFileSync(path, `# fixture\n${row}\n`);
        expect(() => readRatchetState(path)).toThrow("必须恰好四列");
        expect(readFileSync(path, "utf8")).toContain(row);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("空记录初始化保存已比较证据，但不登记跳过或产生回归", () => {
    const check = checkRatchetState(new Map(), [compared("a.ts", comparison()), skipRecord("b.ts", "synthetic")]);
    expect(check.regressions).toEqual([]);
    expect(check.next).toEqual(new Map([["a.ts", entry()]]));
    expect(check.changed).toBe(true);
  });

  test("首次达到 pass 或由 fail 改善时写回", () => {
    const failed: RatchetState = new Map([["a.ts", {
      compatibility: "fail", strict: "unknown", fields: entry().fields,
    }]]);
    const check = checkRatchetState(failed, [compared("a.ts", comparison())]);
    expect(check.next.get("a.ts")!.compatibility).toBe("pass");
    expect(check.next.get("a.ts")!.strict).toBe("pass");
    expect(check.improvements.map((i) => i.kind)).toEqual(["compatibility", "strict"]);
  });

  test("序列化稳定、字段完整且可回读", () => {
    const state: RatchetState = new Map<string, RatchetStateEntry>([
      ["z.ts", entry({ strict: "fail" })],
      ["a.ts", entry()],
    ]);
    const text = serializeRatchetState(state);
    expect(text.indexOf("a.ts\t")).toBeLessThan(text.indexOf("z.ts\t"));
    expect(text).toContain("message=equal");
    expect(text).toContain("a.ts\tpass\tpass\t");
    expect(text.split("\n").filter((line) => line && !line.startsWith("#")).map((line) => line.split("\t").length)).toEqual([4, 4]);
    const dir = mkdtempSync(join(tmpdir(), "tsc-compa-ratchet-v2-"));
    try {
      const path = join(dir, "r.tsv");
      writeRatchetState(path, state);
      expect(readFileSync(path, "utf8")).toBe(text);
      expect(readRatchetState(path)).toEqual(state);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  test("protected 计数只把已有 pass 证据计入", () => {
    const state = new Map<string, RatchetStateEntry>([
      ["a.ts", { compatibility: "pass", strict: "unknown", fields: entry().fields }],
      ["b.ts", { compatibility: "fail", strict: "pass", fields: entry().fields }],
      ["c.ts", { compatibility: "unknown", strict: "unknown", fields: entry().fields }],
    ]);
    expect(protectedCountsOf(state)).toEqual({ compatibility: 1, strict: 1 });
  });
});
