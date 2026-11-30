/** Counts instances, not diagnostic matches. Unknown official scope is never a completed run. */
export const uncoveredStages = ["input", "invocation", "reference", "diagnostics"] as const;
export type UncoveredStage = typeof uncoveredStages[number];
export type CaseCoverage = { restored: boolean; executed: boolean } & (
  | { result: "compared" | "configuration-rejected" | "crash" | "timeout" }
  | { result: "uncovered"; stage: UncoveredStage; reason: string }
);

export interface CoverageSummary {
  /** null until the configured IDs are reconciled against the official runner. */
  official: number | null;
  records: number;
  /** Known total outside this shard; only `records` IDs have dispositions here. */
  officialShard?: { id: string; totalInstances: number };
  enumeratedCategories?: readonly { name: string; instances: number }[];
  restored: number;
  executed: number;
  compared: number;
  rejected: number;
  crashed: number;
  timedOut: number;
  uncovered: number;
  byStage: Record<UncoveredStage, number>;
}

export function countCoverage(rows: readonly CaseCoverage[], official: number | null): CoverageSummary {
  if (official !== null && official !== rows.length) throw new Error("Official inventory was not reconciled");
  const counts: CoverageSummary = { official, records: rows.length, restored: 0, executed: 0, compared: 0,
    rejected: 0, crashed: 0, timedOut: 0, uncovered: 0, byStage: { input: 0, invocation: 0, reference: 0, diagnostics: 0 } };
  for (const row of rows) {
    if ((!row.restored && row.executed) || (row.result !== "uncovered" && (!row.restored || !row.executed))) {
      throw new Error("Inconsistent case execution evidence");
    }
    counts.restored += Number(row.restored);
    counts.executed += Number(row.executed);
    switch (row.result) {
      case "compared": counts.compared++; break;
      case "configuration-rejected": counts.rejected++; break;
      case "crash": counts.crashed++; break;
      case "timeout": counts.timedOut++; break;
      case "uncovered": counts.uncovered++; counts.byStage[row.stage]++; break;
    }
  }
  return counts;
}

export function coverageHeadline(c: CoverageSummary): string {
  const complete = c.official !== null && c.official > 0 && c.uncovered === 0;
  const categories = c.enumeratedCategories?.map(({ name, instances }) => `${name} ${instances}`).join("、");
  const shard = c.officialShard;
  const edition = shard === undefined ? "" : `本次分片 ${shard.id}：${c.records} 条｜其余分片 ${shard.totalInstances - c.records} 条未在本报告核对｜`;
  return `${complete ? "官方范围已全部核对" : "覆盖不完整"}｜官方实例总数 ${c.official ?? shard?.totalInstances ?? "尚未核实"}｜${edition}` +
    `已还原 ${c.restored}｜已执行 ${c.executed}｜已比较 ${c.compared}｜候选配置拒绝 ${c.rejected}｜` +
    `候选崩溃 ${c.crashed}｜候选超时 ${c.timedOut}｜测试器未覆盖 ${c.uncovered}（本次 ${c.records} 条记录内）${categories ? `｜已枚举的官方类别：${categories}` : ""}`;
}

export const uncoveredStageLabels: Record<UncoveredStage, string> = {
  input: "输入未还原", invocation: "调用未执行", reference: "缺少可核实参考结果", diagnostics: "诊断或附加断言未能比较",
};
