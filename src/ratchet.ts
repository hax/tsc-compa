// 回归记录按用例保存兼容、严格一致和逐字段证据；非门禁更新只升不降。
// 已保护的用例跳过、未进入范围或缺少比较结果时，原证据不变并报告回归。

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { comparisonFields, type ComparisonField, type FieldStatus, type Verdict } from "./comparison.ts";
import type { CaseRecord } from "./compare.ts";

/** 「实现 × 基线」清单的相对路径（相对仓库根）：config/ratchet/<impl>-<baseline>.tsv。
 *  实现名/基线名做文件名安全化（保留字母数字与 . _ -，其余替换为 _）。 */
export function ratchetPathFor(impl: string, baseline: string): string {
  const safe = (value: string): string => value.replace(/[^A-Za-z0-9._-]+/g, "_");
  return join("config", "ratchet", `${safe(impl)}-${safe(baseline)}.tsv`);
}

/** 回归维度：兼容、严格一致，或某一个独立差异项。 */
export type RegressionKind = "compatibility" | "strict" | "field";

/** 回归记录的逐案状态；fields 保存全部差异项。 */
export interface RatchetStateEntry {
  compatibility: Verdict;
  strict: Verdict;
  fields: Record<ComparisonField, FieldStatus>;
}

export type RatchetState = Map<string, RatchetStateEntry>;

export interface RatchetStateRegression {
  id: string;
  kind: RegressionKind;
  /** kind === "field" 时指出具体差异项。 */
  field?: ComparisonField;
  was: Verdict | FieldStatus;
  now: Verdict | FieldStatus;
  reasonKind: "comparison" | "skip" | "out-of-scope" | "missing-comparison";
  reason: string;
}

export interface RatchetStateImprovement {
  id: string;
  kind: RegressionKind;
  field?: ComparisonField;
  was: Verdict | FieldStatus | null;
  now: Verdict | FieldStatus;
}

export interface RatchetStateCheck {
  regressions: RatchetStateRegression[];
  improvements: RatchetStateImprovement[];
  /** 合并历史已验证状态后的下一份记录；未完成/移出的条目保持原状。 */
  next: RatchetState;
  changed: boolean;
  /** 旧记录的条目数（不是本次选中的用例数）。 */
  registered: number;
}

const VERDICTS: readonly Verdict[] = ["pass", "fail", "unknown"];
const FIELD_STATUSES: readonly FieldStatus[] = ["equal", "different", "unavailable"];

const emptyFields = (): Record<ComparisonField, FieldStatus> =>
  Object.fromEntries(comparisonFields.map((field) => [field, "unavailable"])) as Record<ComparisonField, FieldStatus>;

function isVerdict(value: string): value is Verdict {
  return (VERDICTS as readonly string[]).includes(value);
}

function isFieldStatus(value: string): value is FieldStatus {
  return (FIELD_STATUSES as readonly string[]).includes(value);
}

function parseFields(text: string, path: string, line: string): Record<ComparisonField, FieldStatus> {
  const fields = emptyFields();
  if (text === "-") return fields;
  const seen = new Set<string>();
  for (const pair of text.split(",")) {
    const eq = pair.indexOf("=");
    if (eq <= 0) throw new Error(`ratchet 记录里字段状态格式错误：${path} → ${line}`);
    const name = pair.slice(0, eq);
    const status = pair.slice(eq + 1);
    if (!(comparisonFields as readonly string[]).includes(name)) {
      throw new Error(`ratchet 记录里有未知字段：${path} → ${name}`);
    }
    if (seen.has(name)) throw new Error(`ratchet 记录里有重复字段：${path} → ${name}`);
    seen.add(name);
    if (!isFieldStatus(status)) throw new Error(`ratchet 记录里有未知字段状态：${path} → ${status}`);
    fields[name as ComparisonField] = status;
  }
  return fields;
}

/** 仅接受 id、compatibility、strict、fields 四列 TSV。 */
export function readRatchetState(path: string): RatchetState {
  const state: RatchetState = new Map();
  if (!existsSync(path)) return state;
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith("#")) continue;
    const columns = line.split("\t");
    if (columns.length !== 4) {
      throw new Error(`ratchet 记录必须恰好四列（id、compatibility、strict、fields）：${path} → ${line}`);
    }
    const [id, compatibility, strict, fields] = columns as [string, string, string, string];
    if (id.length === 0 || id !== id.trim()) throw new Error(`ratchet 记录用例 ID 无效：${path} → ${line}`);
    if (state.has(id)) throw new Error(`ratchet 记录用例 ID 重复：${path} → ${id}`);
    if (!isVerdict(compatibility) || !isVerdict(strict)) {
      throw new Error(`ratchet 记录里有未知两档状态：${path} → ${line}`);
    }
    state.set(id, { compatibility, strict, fields: parseFields(fields, path, line) });
  }
  return state;
}

export function serializeRatchetState(state: RatchetState): string {
  const rows = [...state.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([id, entry]) => {
      const fields = comparisonFields.map((field) => `${field}=${entry.fields[field]}`).join(",");
      return `${id}\t${entry.compatibility}\t${entry.strict}\t${fields}`;
    });
  return [
    "# tsc-compa ratchet（只升不降）：<case id><TAB><compatibility><TAB><strict><TAB><fields>",
    "# compatibility/strict：pass|fail|unknown；fields：name=equal|different|unavailable（- 表示全部 unavailable）。",
    "# 非门禁更新只合并更高/更完整的已验证状态，不因本次回落降低历史保护。",
    ...rows,
  ].join("\n") + "\n";
}

export function writeRatchetState(path: string, state: RatchetState): void {
  writeFileSync(path, serializeRatchetState(state));
}

function stateEntryOf(record: CaseRecord): RatchetStateEntry | null {
  if (record.status !== "ran" || record.comparison === null) return null;
  return {
    compatibility: record.comparison.compatibility,
    strict: record.comparison.strict,
    fields: { ...record.comparison.fields },
  };
}

const verdictRank: Record<Verdict, number> = { unknown: 0, fail: 1, pass: 2 };
const fieldRank: Record<FieldStatus, number> = { unavailable: 0, different: 1, equal: 2 };

function strongerVerdict(a: Verdict, b: Verdict): Verdict {
  return verdictRank[a] >= verdictRank[b] ? a : b;
}

function strongerField(a: FieldStatus, b: FieldStatus): FieldStatus {
  return fieldRank[a] >= fieldRank[b] ? a : b;
}

/** 合并历史保护和本次已验证状态；历史 pass/equal 不会因本次失败或缺失而降级。 */
export function mergeRatchetStateEntry(previous: RatchetStateEntry, current: RatchetStateEntry): RatchetStateEntry {
  return {
    compatibility: strongerVerdict(previous.compatibility, current.compatibility),
    strict: strongerVerdict(previous.strict, current.strict),
    fields: Object.fromEntries(comparisonFields.map((field) => [
      field,
      strongerField(previous.fields[field], current.fields[field]),
    ])) as Record<ComparisonField, FieldStatus>,
  };
}

function sameEntry(a: RatchetStateEntry, b: RatchetStateEntry): boolean {
  return a.compatibility === b.compatibility && a.strict === b.strict &&
    comparisonFields.every((field) => a.fields[field] === b.fields[field]);
}

function regressionFor(
  id: string,
  kind: RegressionKind,
  was: Verdict | FieldStatus,
  now: Verdict | FieldStatus,
  reasonKind: RatchetStateRegression["reasonKind"],
  reason: string,
  field?: ComparisonField,
): RatchetStateRegression {
  return { id, kind, ...(field !== undefined ? { field } : {}), was, now, reasonKind, reason };
}

function unavailableRegressions(
  id: string,
  previous: RatchetStateEntry,
  reasonKind: "skip" | "out-of-scope" | "missing-comparison",
  reason: string,
): RatchetStateRegression[] {
  const found: RatchetStateRegression[] = [];
  if (previous.compatibility === "pass") {
    found.push(regressionFor(id, "compatibility", "pass", "unknown", reasonKind, `${reason}（兼容未确认）`));
  }
  if (previous.strict === "pass") {
    found.push(regressionFor(id, "strict", "pass", "unknown", reasonKind, `${reason}（严格一致未确认）`));
  }
  for (const field of comparisonFields) {
    if (previous.fields[field] !== "equal") continue;
    found.push(regressionFor(id, "field", "equal", "unavailable", reasonKind, `${reason}（字段 ${field} 未确认）`, field));
  }
  return found;
}

/** 回归记录中已有 pass 历史的条目数；runner 用它填 GateRatchetInput.protected。 */
export function protectedCountsOf(state: RatchetState): { compatibility: number; strict: number } {
  let compatibility = 0;
  let strict = 0;
  for (const entry of state.values()) {
    if (entry.compatibility === "pass") compatibility++;
    if (entry.strict === "pass") strict++;
  }
  return { compatibility, strict };
}

/**
 * 逐案检查两档和逐字段回归，并生成只升不降的下一份记录。
 *
 * 只有此前已验证为 pass/equal 的维度才会产生回归。此前未验证的 strict 或
 * 字段状态，即使本次 fail/different，也只作为新证据写入记录，不伪装成历史保护。
 */
export function checkRatchetState(previous: RatchetState, records: readonly CaseRecord[]): RatchetStateCheck {
  const byId = new Map<string, CaseRecord>();
  for (const record of records) byId.set(record.id, record);
  const next: RatchetState = new Map([...previous.entries()].map(([id, entry]) => [id, {
    ...entry,
    fields: { ...entry.fields },
  }]));
  const regressions: RatchetStateRegression[] = [];
  const improvements: RatchetStateImprovement[] = [];

  for (const [id, was] of previous) {
    const record = byId.get(id);
    if (record === undefined) {
      regressions.push(...unavailableRegressions(id, was, "out-of-scope", "未进入本次执行范围"));
      continue;
    }
    if (record.status === "skip") {
      regressions.push(...unavailableRegressions(id, was, "skip", `跳过：${record.skipReason ?? "unknown"}`));
      continue;
    }
    if (record.comparison === null) {
      regressions.push(...unavailableRegressions(id, was, "missing-comparison", "比较结果缺失"));
      continue;
    }
    const now = record.comparison;
    if (was.compatibility === "pass" && now.compatibility !== "pass") {
      regressions.push(regressionFor(id, "compatibility", "pass", now.compatibility, "comparison",
        `兼容由 pass 变为 ${now.compatibility}`));
    }
    if (was.strict === "pass" && now.strict !== "pass") {
      regressions.push(regressionFor(id, "strict", "pass", now.strict, "comparison",
        `严格一致由 pass 变为 ${now.strict}`));
    }
    for (const field of comparisonFields) {
      if (was.fields[field] !== "equal" || now.fields[field] === "equal") continue;
      regressions.push(regressionFor(id, "field", "equal", now.fields[field], "comparison",
        `字段 ${field} 由 equal 变为 ${now.fields[field]}`, field));
    }
  }

  for (const record of records) {
    const current = stateEntryOf(record);
    if (current === null) continue;
    const was = previous.get(record.id);
    if (was === undefined) {
      next.set(record.id, current);
      if (current.compatibility === "pass") {
        improvements.push({ id: record.id, kind: "compatibility", was: null, now: "pass" });
      }
      if (current.strict === "pass") {
        improvements.push({ id: record.id, kind: "strict", was: null, now: "pass" });
      }
      continue;
    }
    const merged = mergeRatchetStateEntry(was, current);
    next.set(record.id, merged);
    if (was.compatibility !== "pass" && current.compatibility === "pass") {
      improvements.push({ id: record.id, kind: "compatibility", was: was.compatibility, now: "pass" });
    }
    if (was.strict !== "pass" && current.strict === "pass") {
      improvements.push({ id: record.id, kind: "strict", was: was.strict, now: "pass" });
    }
    for (const field of comparisonFields) {
      if (was.fields[field] === "equal" || current.fields[field] !== "equal") continue;
      improvements.push({ id: record.id, kind: "field", field, was: was.fields[field], now: "equal" });
    }
  }

  let changed = next.size !== previous.size;
  if (!changed) {
    for (const [id, entry] of next) {
      const before = previous.get(id);
      if (before === undefined || !sameEntry(before, entry)) {
        changed = true;
        break;
      }
    }
  }
  return { regressions, improvements, next, changed, registered: previous.size };
}
