// 期望 vs 实际：匹配规则与指标汇总。
//
// compareDiagnostics 提供兼容与严格一致两档判定，以及逐字段比较。
// 多报错误、漏报、错锚按新的对应关系汇总；错锚仍不重复计入 fp/miss。

import { comparisonFields, compareDiagnostics, type ComparisonField, type ComparisonOptions, type DiagnosticComparison, type FieldStatus, type Verdict } from "./comparison.ts";
import { coverageHeadline, type CaseCoverage, type CoverageSummary } from "./coverage.ts";
import { formatDiagnosticLocation } from "./diagnostic.ts";
import type { GateProfile, GateReport } from "./gate.ts";
import type { RatchetStateRegression } from "./ratchet.ts";
import type { CaseAssertions, CaseOutcome, CompilerOptions, Diagnostic, FileExplanationComparison, OptionRejection, PreparedInvocationEvidence, ToolIdentity } from "./types.ts";
import { verdictBasisText, type OptionAssessment } from "./verdict.ts";
export type { ToolIdentity } from "./types.ts";

export interface CaseRecord {
  id: string;
  status: "ran" | "skip";
  skipReason?: string;
  /** Per-case restoration and execution evidence, independent of diagnostics. */
  coverage?: CaseCoverage;
  /** Independent file-inclusion assertion, when --explainFiles was part of the call. */
  fileExplanation?: FileExplanationComparison;
  /** Diagnostics and additional assertions are recorded separately. */
  assertions?: CaseAssertions;
  /** Exact child argv after the adapter prepared the invocation. */
  preparedInvocation?: PreparedInvocationEvidence;
  /** Selected invocation could not be bound to the prepared argv. */
  invocationIssue?: string;
  /** Structured evidence that the candidate declined this configuration. */
  optionRejection?: OptionRejection;
  /** 静态 + 运行期标签，见 src/classify.ts。 */
  classes: string[];
  expected: Diagnostic[];
  actual: Diagnostic[];
  comparison: DiagnosticComparison | null;
  /** 各适配器实际提供的诊断输出；null 不是空输出。 */
  expectedOutput: string | null;
  actualOutput: string | null;
  expectedRawOutput?: CaseOutcome["rawOutput"];
  actualRawOutput?: CaseOutcome["rawOutput"];
  expectedExitCode: number | null;
  actualExitCode: number | null;
  options?: CompilerOptions;
  expectedArgs?: string[];
  actualArgs?: string[];
  /** 多报的诊断（假阳性）；错锚已从中剔除。 */
  fp: Diagnostic[];
  /** 官方期望里没被命中的诊断（漏报）；错锚已从中剔除。 */
  missed: Diagnostic[];
  hits: number;
  /** 同文件同码、位置不同：成对计数，既不算 fp 也不算 miss。 */
  misanchor: number;
}

interface CompareCaseOptions extends ComparisonOptions {
  expectedExitCode?: number | null;
  actualExitCode?: number | null;
}

export function compareCase(
  id: string,
  expected: Diagnostic[],
  actual: Diagnostic[],
  classes: string[] = [],
  options: CompareCaseOptions = {},
): CaseRecord {
  const comparison = compareDiagnostics(expected, actual, options);
  const movedExpected = new Set(comparison.positionDifferences.map((pair) => pair.expected));
  const movedActual = new Set(comparison.positionDifferences.map((pair) => pair.actual));
  const missed = comparison.missing.filter((i) => !movedExpected.has(i)).map((i) => expected[i]!);
  const fp = comparison.extraErrors.filter((i) => !movedActual.has(i)).map((i) => actual[i]!);
  return {
    id,
    status: "ran",
    classes,
    expected,
    actual,
    comparison,
    expectedOutput: options.expectedOutput ?? null,
    actualOutput: options.actualOutput ?? null,
    expectedExitCode: options.expectedExitCode ?? null,
    actualExitCode: options.actualExitCode ?? null,
    fp,
    missed,
    hits: comparison.matches.length,
    misanchor: comparison.positionDifferences.length,
  };
}

export function skipRecord(id: string, reason: string, classes: string[] = []): CaseRecord {
  return {
    id,
    status: "skip",
    skipReason: reason,
    classes,
    expected: [],
    actual: [],
    comparison: null,
    expectedOutput: null,
    actualOutput: null,
    expectedExitCode: null,
    actualExitCode: null,
    fp: [],
    missed: [],
    hits: 0,
    misanchor: 0,
  };
}

export interface RunMeta {
  suite: string;
  corpus: string;
  adapter: string;
  mode: "official" | "fixed";
  /** Diagnostic verdict eligibility; for negotiated batch, only the compared subset. */
  verdictEligible: boolean;
  /** Local option negotiation evidence; absent for static adapters and old reports. */
  optionAssessment?: OptionAssessment;
  tscVersion: string;
  tscBin: string;
  /** 基线名（config/baselines.json 的 id）；不指定时为空。 */
  baseline?: string;
  /** 语料来源版本（repo@ref），用于多基线时区分语料。 */
  corpusRef?: string;
  /** 期望来源；缺省（旧记录）视为 tsc。 */
  expectationSource?: "tsc" | "official-baseline" | "ts7-api";
  generatedAt: string;
  selectedCases: number;
  coverage?: CoverageSummary;
  executionFailures?: { id: string; side: "reference" | "candidate"; status: "crash" | "timeout"; reason: string }[];
  manifest?: { path: string; sha256: string; selectedIdsSha256: string; selectedTargetsSha256?: string; parsedInputsSha256: string; officialInputsSha256?: string };
  options?: { strategy: "defaults" | "aligned"; referenceBaseArgs: string[]; sharedArgs: string[]; candidateArgs: string[]; candidateEnvArgs: string[]; candidateEnvArgsIgnored?: true; onlyClasses: string[]; excludeClasses: string[] };
  tools?: { runner: string; platform: string; reference: ToolIdentity; candidate: ToolIdentity | null };
  /** 设置了 --ratchet / --ratchet-impl 时的对比结果。 */
  ratchet?: {
    path: string;
    /** 按实现分账时的实现名（config/implementations.json 的 key 或自定义名）。 */
    impl?: string;
    /** 本次运行是否首次创建清单（只登记当前档位、不作回落判定）。 */
    initialized?: boolean;
    regressions: number;
    profile?: GateProfile;
    blockingRegressions?: number;
    regressionDetails?: (RatchetStateRegression & { blocking: boolean })[];
    improvements: number;
    wrote: boolean;
  };
  /** 设置了 --gate 时的门禁结论（逐项检查结果，CI 用它判断红绿）。 */
  gate?: GateReport;
}

type VerdictCounts = Record<Verdict, number>;
export interface ComparisonTotals {
  compatibility: VerdictCounts;
  strict: VerdictCounts;
  fields: Record<ComparisonField, Record<FieldStatus, number>>;
}
const verdictCounts = (): VerdictCounts => ({ pass: 0, fail: 0, unknown: 0 });

export interface ClassTotals {
  cases: number;
  ran: number;
  skipped: number;
  fpCases: number;
  fpTotal: number;
  expectTotal: number;
  hitTotal: number;
  missTotal: number;
  misanchorCases: number;
  misanchorTotal: number;
  coverage: number | null;
  compatibility: VerdictCounts;
  strict: VerdictCounts;
}

export interface Metrics {
  meta: RunMeta;
  totals: {
    cases: number;
    ran: number;
    skipped: number;
    /** 兼容通过的用例数；严格一致见 comparison.strict。 */
    passCases: number;
    /** fp=0 的用例数（允许漏报与错锚）。 */
    fpFreeCases: number;
    fpCases: number;
    fpTotal: number;
    /** 含错锚的用例数与错锚条数（错锚不计入 fp/miss）。 */
    misanchorCases: number;
    misanchorTotal: number;
    expectTotal: number;
    hitTotal: number;
    missTotal: number;
    /** 匹配诊断中首行文案不同的条数。 */
    messageMismatch: number;
    /** hit / expect；无期望诊断时记 null。 */
    coverage: number | null;
  };
  comparison: ComparisonTotals;
  /** Option rejections are a subset of skipped, not diagnostic failures or compared configurations. */
  optionCoverage?: { compared: number; rejected: number; byCategory: [string, number][] };
  /** 按标签聚合；标签正交，数字不可相加。 */
  byClass: Record<string, ClassTotals>;
  byCode: { fp: [string, number][]; miss: [string, number][] };
  skips: [string, number][];
  samples: { fp: string[]; miss: string[]; messageDiff: string[] };
}

const fmtDiag = (id: string, d: Diagnostic): string => [id, formatDiagnosticLocation(d), `TS${d.code}`].filter(Boolean).join(" ");

const topEntries = (m: Map<number, number>, n: number): [string, number][] =>
  [...m.entries()]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, n)
    .map(([code, count]) => [`TS${code}`, count]);

interface ClassAcc {
  cases: number;
  ran: number;
  skipped: number;
  fpCases: number;
  fpTotal: number;
  expectTotal: number;
  hitTotal: number;
  missTotal: number;
  misanchorCases: number;
  misanchorTotal: number;
  compatibility: VerdictCounts;
  strict: VerdictCounts;
}

export function summarize(records: CaseRecord[], meta: RunMeta): Metrics {
  let ran = 0;
  let compared = 0;
  let rejected = 0;
  const rejections = new Map<OptionRejection["kind"], number>();
  let passCases = 0;
  let fpFreeCases = 0;
  let fpCases = 0;
  let fpTotal = 0;
  let misanchorCases = 0;
  let misanchorTotal = 0;
  let expectTotal = 0;
  let hitTotal = 0;
  let missTotal = 0;
  const fpByCode = new Map<number, number>();
  const missByCode = new Map<number, number>();
  const skips = new Map<string, number>();
  const fpSamples: string[] = [];
  const missSamples: string[] = [];
  const messageDiffSamples: string[] = [];
  let messageMismatch = 0;
  const classAcc = new Map<string, ClassAcc>();
  const comparison: ComparisonTotals = {
    compatibility: verdictCounts(), strict: verdictCounts(),
    fields: Object.fromEntries(comparisonFields.map((f) => [f, { equal: 0, different: 0, unavailable: 0 }])) as ComparisonTotals["fields"],
  };

  for (const r of records) {
    for (const tag of r.classes) {
      const acc =
        classAcc.get(tag) ??
        {
          cases: 0,
          ran: 0,
          skipped: 0,
          fpCases: 0,
          fpTotal: 0,
          expectTotal: 0,
          hitTotal: 0,
          missTotal: 0,
          misanchorCases: 0,
          misanchorTotal: 0,
          compatibility: verdictCounts(),
          strict: verdictCounts(),
        };
      acc.cases++;
      if (r.status === "skip") acc.skipped++;
      else {
        acc.ran++;
        if (r.comparison !== null) {
          const verdict = r.assertions !== undefined && !r.assertions.complete ? "unknown"
            : r.assertions?.verdict === "fail" ? "fail" : r.comparison.compatibility;
          acc.compatibility[verdict]++;
          acc.strict[r.assertions?.verdict === "fail" ? "fail" : r.comparison.strict]++;
        }
        acc.expectTotal += r.expected.length;
        acc.hitTotal += r.hits;
        acc.missTotal += r.missed.length;
        acc.misanchorTotal += r.misanchor;
        if (r.fp.length > 0) {
          acc.fpCases++;
          acc.fpTotal += r.fp.length;
        }
        if (r.misanchor > 0) acc.misanchorCases++;
      }
      classAcc.set(tag, acc);
    }

    if (r.status === "skip") {
      if (r.optionRejection !== undefined) {
        const { kind } = r.optionRejection;
        rejected++;
        rejections.set(kind, (rejections.get(kind) ?? 0) + 1);
      }
      const reason = r.skipReason ?? "unknown";
      skips.set(reason, (skips.get(reason) ?? 0) + 1);
      continue;
    }
    ran++;
    // Diagnostics and additional assertions are counted independently. A
    // missing --explainFiles comparison leaves the diagnostic result visible
    // but prevents a fully compared case/pass.
    if (r.comparison !== null) {
      compared++;
      const verdict = r.assertions !== undefined && !r.assertions.complete ? "unknown"
        : r.assertions?.verdict === "fail" ? "fail" : r.comparison.compatibility;
      comparison.compatibility[verdict]++;
      comparison.strict[r.assertions?.verdict === "fail" ? "fail" : r.comparison.strict]++;
      for (const field of comparisonFields) comparison.fields[field][r.comparison.fields[field]]++;
    }
    expectTotal += r.expected.length;
    hitTotal += r.hits;
    missTotal += r.missed.length;
    misanchorTotal += r.misanchor;
    for (const match of r.comparison?.matches ?? []) {
      if (match.fields.message !== "different") continue;
      messageMismatch++;
      if (messageDiffSamples.length < 40) {
        const d = r.expected[match.expected]!;
        const a = r.actual[match.actual]!;
        messageDiffSamples.push(`${fmtDiag(r.id, d)} expected=${JSON.stringify(d.message)} actual=${JSON.stringify(a.message)}`);
      }
    }
    if (r.misanchor > 0) misanchorCases++;
    if (r.fp.length === 0) fpFreeCases++;
    if ((r.assertions?.verdict ?? r.comparison?.compatibility) === "pass") passCases++;
    if (r.fp.length > 0) {
      fpCases++;
      fpTotal += r.fp.length;
      for (const d of r.fp) {
        fpByCode.set(d.code, (fpByCode.get(d.code) ?? 0) + 1);
        if (fpSamples.length < 40) fpSamples.push(fmtDiag(r.id, d));
      }
    }
    for (const d of r.missed) {
      missByCode.set(d.code, (missByCode.get(d.code) ?? 0) + 1);
      if (missSamples.length < 40) missSamples.push(fmtDiag(r.id, d));
    }
  }

  const byClass: Record<string, ClassTotals> = {};
  for (const [tag, acc] of [...classAcc.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    byClass[tag] = {
      ...acc,
      coverage: acc.expectTotal === 0 ? null : acc.hitTotal / acc.expectTotal,
    };
  }

  return {
    meta,
    totals: {
      cases: records.length,
      ran,
      skipped: records.length - ran,
      passCases,
      fpFreeCases,
      fpCases,
      fpTotal,
      misanchorCases,
      misanchorTotal,
      expectTotal,
      hitTotal,
      missTotal,
      messageMismatch,
      coverage: expectTotal === 0 ? null : hitTotal / expectTotal,
    },
    comparison,
    ...(meta.optionAssessment !== undefined || rejected > 0 ? { optionCoverage: {
      compared, rejected, byCategory: [...rejections.entries()].sort(([a], [b]) => a.localeCompare(b)),
    } } : {}),
    byClass,
    byCode: { fp: topEntries(fpByCode, 15), miss: topEntries(missByCode, 15) },
    skips: [...skips.entries()].sort((a, b) => b[1] - a[1]),
    samples: { fp: fpSamples, miss: missSamples, messageDiff: messageDiffSamples },
  };
}

export function formatSummary(m: Metrics): string {
  const t = m.totals;
  const pct = (x: number | null): string => (x === null ? "n/a" : `${(x * 100).toFixed(1)}%`);
  const lines = [
    `tsc-compa ${m.meta.suite} — ${t.cases} 条记录：已比较 ${t.ran}，未比较 ${t.skipped}`,
    `兼容：${m.comparison.compatibility.pass} 通过 / ${m.comparison.compatibility.fail} 失败 / ${m.comparison.compatibility.unknown} 无法确认；` +
      `严格一致：${m.comparison.strict.pass} 通过 / ${m.comparison.strict.fail} 失败 / ${m.comparison.strict.unknown} 无法确认`,
    `假阳性 ${t.fpCases} 用例 / ${t.fpTotal} 条；诊断命中 ${t.hitTotal}/${t.expectTotal} = ${pct(t.coverage)}；漏报 ${t.missTotal}；错锚 ${t.misanchorCases} 用例 / ${t.misanchorTotal} 条（不计入 fp/miss）`,
  ];
  if (m.meta.coverage !== undefined) lines.unshift(coverageHeadline(m.meta.coverage));
  if (m.byCode.fp.length > 0) lines.push(`top fp：${m.byCode.fp.map(([c, n]) => `${c}×${n}`).join(" ")}`);
  if (m.byCode.miss.length > 0) lines.push(`top miss：${m.byCode.miss.map(([c, n]) => `${c}×${n}`).join(" ")}`);
  for (const tag of ["suite:compiler", "suite:conformance"]) {
    const cls = m.byClass[tag];
    if (cls === undefined) continue;
    lines.push(
      `分类 ${tag}：跑 ${cls.ran}，假阳性 ${cls.fpCases} 例 / ${cls.fpTotal} 条，诊断命中率 ${pct(cls.coverage)}，错锚 ${cls.misanchorTotal} 条`,
    );
  }
  if (m.skips.length > 0) lines.push(`未比较原因：${m.skips.map(([r, n]) => `${r}×${n}`).join("、")}`);
  if (m.optionCoverage !== undefined) {
    const { compared, rejected, byCategory } = m.optionCoverage;
    lines.push(`选项口径：实际比较 ${compared} 项；选项拒绝 ${rejected} 项（属于跳过，不进入比较分母）` +
      (byCategory.length === 0 ? "" : `：${byCategory.map(([reason, count]) => `${JSON.stringify(reason)}×${count}`).join("、")}`));
  }
  if (m.meta.optionAssessment !== undefined) {
    lines.push(`选项协商：${m.meta.optionAssessment.negotiation}；${verdictBasisText(m.meta.optionAssessment.basis)}；不授权门禁或回归记录写回`);
  }
  lines.push(
    `口径：adapter=${m.meta.adapter} mode=${m.meta.mode}` +
      (m.meta.baseline !== undefined ? ` baseline=${m.meta.baseline}` : "") +
      ` tsc=${m.meta.tscVersion}` +
      (m.meta.optionAssessment?.comparedSubsetEligible ? "（仅已比较子集可作本地兼容性证据）"
        : m.meta.verdictEligible ? "" : "（本次运行不能作为兼容性结论）"),
  );
  return lines.join("\n");
}
