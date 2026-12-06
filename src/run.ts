// tsc-compa 冒烟运行器：发现用例 → 生成期望 → 驱动适配器 → 汇总指标。
//
// 用法（在仓库根）：
//   TSC_COMPA_CORPUS=/path/to/typescript/tests/cases \
//   bun src/run.ts --baseline 6.0.3 --adapter tsc-cli:node_modules/typescript-6-0/bin/tsc
//
//   # 或显式指定 tsc 与期望参数（不读 config/baselines.json）
//   CHECKER_BIN=/path/to/checker bun src/run.ts --adapter checker-cli --mode fixed --cases config/smoke-cases.json
//
// 运行结果写 <out>/metrics.json 与 <details.json>，并在 stdout 打印摘要。
// --report-md / --report-html（或 --report-out <dir>）用同一份结果生成人类可读报告
// （不重跑套件，见 src/report.ts）；报告写盘失败会让进程非零退出。
// 默认退出码为 0（除非运行本身失败）；--gate 打开兼容性门禁：ratchet 回落、
// 假阳性/漏报/错锚超限、覆盖率不足、口径不可作结论等任一命中即非零退出，
// 并在 stdout 与 metrics.meta.gate 里给出逐项结论（见 docs/CI.md）。

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { formatDiagnosticLocation } from "./diagnostic.ts";
import { createAdapter } from "./adapters/index.ts";
import { Ts7ApiAdapter } from "./adapters/ts7-api.ts";
import { compareCase, formatSummary, skipRecord, summarize, type CaseRecord, type Metrics, type RunMeta } from "./compare.ts";
import { evaluateGate, formatGate, isBlockingRegression, type GateProfile, type GateRatchetInput, type GateThresholds } from "./gate.ts";
import { readRunData, REPORT_HTML_FILENAME, REPORT_MD_FILENAME, writeReport } from "./report.ts";
import { checkRatchetState, protectedCountsOf, ratchetPathFor, readRatchetState, writeRatchetState } from "./ratchet.ts";
import { corpusRefOf, findBaseline, loadBaselines, resolveBaselineTsc, REPO_ROOT } from "./baselines.ts";
import { classifyCase, exclusionOf, parseTagList, runtimeTags } from "./classify.ts";
import { loadCaseTargets, resolveCaseTarget } from "./case-targets.ts";
import { loadManifest, readCase } from "./discover.ts";
import { expectationOf, resolveTscPath, shortCaseName, tscVersionOf, type ExpectationResult } from "./tsc.ts";
import {
  baselineFileOf, expectationFromOfficialBaseline, expectationFromOfficialVariantBaseline,
  lookupOfficialVariantBaseline, officialBaselineDirOf, summaryBlockOf,
} from "./officialBaseline.ts";
import { identifyTool, sha256 } from "./provenance.ts";
import { expandCaseVariants, toTscArgs, ts7CaseBaseArgs, type CaseVariant, type ParsedCase } from "./case.ts";
import {
  buildPerfReport,
  planPerfOrder,
  runReference,
  selectPerfSample,
  type PerfCaseMeta,
  type ReferenceRun,
} from "./perf.ts";
import type { Adapter, CaseFile, CaseOutcome } from "./types.ts";
import { finalizeOptionAssessment, verdictBasisText } from "./verdict.ts";
import { ACTIVE_TS71_RELEASE, isTs71OfficialBaseline, ts71AsyncModule, ts71ReleaseForBaseline } from "./ts71-release.ts";

const DEFAULT_BASE_ARGS = ["--noEmit", "--ignoreConfig", "--pretty", "false"];

interface Args {
  corpus: string;
  cases?: string;
  caseTargets?: string;
  tsc?: string;
  adapter: string;
  mode: "official" | "fixed";
  optionStrategy: "defaults" | "aligned";
  out: string;
  limit?: number;
  verbose: boolean;
  baseline?: string;
  excludeClasses: string[];
  onlyClasses: string[];
  /** 追加到基础参数上的覆盖项（--base-arg name=value），期望与适配器两侧都用。 */
  baseArgsExtra: string[];
  /** 只加给适配器侧的参数（--adapter-arg name=value），用于跨版本对齐实验。 */
  adapterArgsExtra: string[];
  /** 期望来源：现场跑 tsc CLI，或直接消费官方 errors 基线子集。 */
  expectationSource: "tsc" | "official-baseline" | "ts7-api";
  /** 已验证状态 TSV；记录回归，仅 --gate 阻断，非门禁可写回改善。 */
  ratchet?: string;
  /** 按「实现 × 基线」分账：推导 config/ratchet/<impl>-<baseline>.tsv；清单不存在时自动初始化。 */
  ratchetImpl?: string;
  /** 允许 --ratchet 显式路径不存在时初始化（--ratchet-impl 隐含此语义）。 */
  ratchetInit: boolean;
  /** 附带性能附录：固定样本上跑官方 tsc 参考，输出实现/官方比值（不作门禁）。 */
  perfRatio: boolean;
  perfSample: number;
  perfSeed: string;
  perfTimeoutMs: number;
  /** CI 兼容性门禁：任一检查失败即非零退出（见 src/gate.ts）。 */
  gate: boolean;
  gateProfile: GateProfile;
  /** 门禁阈值（显式给出时覆盖默认值；缺省见 resolveGateThresholds）。 */
  gateMaxFp?: number;
  gateMaxMiss?: number;
  gateMaxMisanchor?: number;
  gateMinCoverage?: number;
  /** 人类可读报告：显式 Markdown / HTML 路径，或 --report-out 指定目录。 */
  reportMd?: string;
  reportHtml?: string;
  reportOut?: string;
  /** 上次运行数据（metrics.json 或运行输出目录），用于报告里的 delta。 */
  prevReport?: string;
  /** 报告里的实现显示名与二进制路径（缺省用适配器中性名，二进制从 `:<bin>` 推断）。 */
  reportImplName?: string;
  reportImplBin?: string;
}

/** 非负整数参数。 */
function nonNegativeInt(value: string, flag: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) throw new Error(`${flag} 需要非负整数，收到 ${value}`);
  return n;
}

/** 覆盖率参数：0~1 的比例，或 >1 时按百分数（也接受 `98.5%` 写法）。 */
function coverageRatio(value: string): number {
  const trimmed = value.trim();
  const isPercent = trimmed.endsWith("%");
  const raw = isPercent ? trimmed.slice(0, -1) : trimmed;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) {
    throw new Error(`--gate-min-coverage 需要 0~1 的比例或百分数，收到 ${value}`);
  }
  const ratio = n > 1 || isPercent ? n / 100 : n;
  if (ratio > 1) throw new Error(`--gate-min-coverage 不能超过 100%，收到 ${value}`);
  return ratio;
}

/** 解析 ratchet 清单路径（--ratchet 与 --ratchet-impl 二选一）。 */
function resolveRatchetPath(args: Args): string | undefined {
  if (args.ratchet !== undefined && args.ratchetImpl !== undefined) {
    throw new Error("--ratchet 与 --ratchet-impl 只能二选一");
  }
  if (args.ratchet !== undefined) return args.ratchet;
  if (args.ratchetImpl !== undefined) {
    if (args.baseline === undefined) throw new Error("--ratchet-impl 需要 --baseline（用于推导清单路径）");
    return resolve(REPO_ROOT, ratchetPathFor(args.ratchetImpl, args.baseline));
  }
  return undefined;
}

/**
 * 门禁阈值：显式参数优先；否则没配 ratchet 时用「零差异」自检口径
 * （fp/漏报/错锚全 0），配了 ratchet 时逐例严格性由清单承载、不再设条数上限。
 */
function resolveGateThresholds(args: Args, hasRatchet: boolean): GateThresholds {
  const countDefault = hasRatchet ? null : 0;
  return {
    maxFp: args.gateMaxFp ?? countDefault,
    maxMiss: args.gateMaxMiss ?? countDefault,
    maxMisanchor: args.gateMaxMisanchor ?? countDefault,
    minCoverage: args.gateMinCoverage ?? null,
  };
}

function parseArgs(argv: string[]): Args {
  const args: Args = {
    corpus: process.env.TSC_COMPA_CORPUS ?? "",
    cases: undefined,
    tsc: process.env.TSC_BIN || undefined,
    adapter: process.env.TSC_COMPA_ADAPTER ?? "tsc-cli",
    mode: "official",
    optionStrategy: "defaults",
    out: ".cache/run",
    verbose: false,
    baseline: process.env.TSC_COMPA_BASELINE,
    excludeClasses: [],
    onlyClasses: [],
    baseArgsExtra: [],
    adapterArgsExtra: [],
    expectationSource: "tsc",
    ratchetInit: false,
    perfRatio: false,
    perfSample: 300,
    perfSeed: "tsc-compa-v1",
    perfTimeoutMs: 120_000,
    gate: false,
    gateProfile: "compatibility",
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    const next = (): string => {
      const value = argv[++i];
      if (value === undefined) throw new Error(`${arg} 需要一个值`);
      return value;
    };
    switch (arg) {
      case "--corpus":
        args.corpus = next();
        break;
      case "--cases":
        args.cases = next();
        break;
      case "--case-targets":
        args.caseTargets = next();
        break;
      case "--tsc":
        args.tsc = next();
        break;
      case "--baseline":
        args.baseline = next();
        break;
      case "--base-arg": {
        const value = next();
        const eq = value.indexOf("=");
        if (eq <= 0) throw new Error(`--base-arg 需要 name=value，收到 ${value}`);
        args.baseArgsExtra.push(`--${value.slice(0, eq)}`, value.slice(eq + 1));
        break;
      }
      case "--expectation-source": {
        const value = next();
        if (value !== "tsc" && value !== "official-baseline" && value !== "ts7-api") {
          throw new Error(`--expectation-source 只接受 tsc / official-baseline / ts7-api，收到 ${value}`);
        }
        args.expectationSource = value;
        break;
      }
      case "--adapter-arg": {
        const value = next();
        const eq = value.indexOf("=");
        if (eq <= 0) throw new Error(`--adapter-arg 需要 name=value，收到 ${value}`);
        args.adapterArgsExtra.push(`--${value.slice(0, eq)}`, value.slice(eq + 1));
        break;
      }
      case "--exclude-class":
        args.excludeClasses = parseTagList(next(), "--exclude-class");
        break;
      case "--only-class":
        args.onlyClasses = parseTagList(next(), "--only-class");
        break;
      case "--adapter":
        args.adapter = next();
        break;
      case "--option-strategy": {
        const value = next();
        if (value !== "defaults" && value !== "aligned") throw new Error("--option-strategy 只接受 defaults / aligned");
        args.optionStrategy = value;
        break;
      }
      case "--mode": {
        const value = next();
        if (value !== "official" && value !== "fixed") throw new Error(`--mode 只接受 official / fixed，收到 ${value}`);
        args.mode = value;
        break;
      }
      case "--out":
        args.out = next();
        break;
      case "--ratchet":
        args.ratchet = next();
        break;
      case "--ratchet-impl":
        args.ratchetImpl = next();
        break;
      case "--ratchet-init":
        args.ratchetInit = true;
        break;
      case "--limit":
        args.limit = Number(next());
        if (!Number.isInteger(args.limit!) || args.limit! <= 0) throw new Error("--limit 需要正整数");
        break;
      case "--perf-ratio":
        args.perfRatio = true;
        break;
      case "--perf-sample": {
        const value = Number(next());
        if (!Number.isInteger(value) || value <= 0) throw new Error("--perf-sample 需要正整数");
        args.perfSample = value;
        break;
      }
      case "--perf-seed":
        args.perfSeed = next();
        break;
      case "--perf-timeout": {
        const value = Number(next());
        if (!Number.isInteger(value) || value <= 0) throw new Error("--perf-timeout 需要正整数（毫秒）");
        args.perfTimeoutMs = value;
        break;
      }
      case "--gate":
        args.gate = true;
        break;
      case "--gate-profile": {
        const value = next();
        if (value !== "compatibility" && value !== "strict") throw new Error("--gate-profile 只接受 compatibility / strict");
        args.gateProfile = value;
        break;
      }
      case "--gate-max-fp":
        args.gateMaxFp = nonNegativeInt(next(), "--gate-max-fp");
        break;
      case "--gate-max-miss":
        args.gateMaxMiss = nonNegativeInt(next(), "--gate-max-miss");
        break;
      case "--gate-max-misanchor":
        args.gateMaxMisanchor = nonNegativeInt(next(), "--gate-max-misanchor");
        break;
      case "--gate-min-coverage":
        args.gateMinCoverage = coverageRatio(next());
        break;
      case "--report-md":
        args.reportMd = next();
        break;
      case "--report-html":
        args.reportHtml = next();
        break;
      case "--report-out":
        args.reportOut = next();
        break;
      case "--prev-report":
        args.prevReport = next();
        break;
      case "--report-impl-name":
        args.reportImplName = next();
        break;
      case "--report-impl-bin":
        args.reportImplBin = next();
        break;
      case "--verbose":
        args.verbose = true;
        break;
      case "--help":
      case "-h":
        console.log(
          "用法：bun src/run.ts [--corpus <tests/cases>] [--baseline <id>] [--cases <manifest> | --case-targets <manifest>] [--tsc <bin>] " +
            "[--adapter <name>] [--mode official|fixed] [--base-arg name=value]... [--adapter-arg name=value]... " +
            "[--expectation-source tsc|official-baseline|ts7-api] [--option-strategy defaults|aligned] [--exclude-class <tags>] [--only-class <tags>] " +
            "[--ratchet <file> | --ratchet-impl <impl>] [--ratchet-init] [--perf-ratio] [--perf-sample N] [--perf-seed <s>] [--perf-timeout ms] " +
            "[--gate] [--gate-profile compatibility|strict] [--gate-max-fp N] [--gate-max-miss N] [--gate-max-misanchor N] [--gate-min-coverage P] " +
            "[--report-md <path>] [--report-html <path>] [--report-out <dir>] [--prev-report <path>] " +
            "[--report-impl-name <name>] [--report-impl-bin <path>] " +
            "[--out <dir>] [--limit N] [--verbose]",
        );
        console.log(
          "基线见 config/baselines.json；标签见 src/classify.ts 的 CASE_TAGS；门禁语义见 docs/CI.md；报告见 README「Reports」。",
        );
        process.exit(0);
      default:
        throw new Error(`未知参数 ${arg}`);
    }
  }
  if (args.baseline === undefined && args.tsc === undefined) args.baseline = ACTIVE_TS71_RELEASE.baselineId;
  if (args.caseTargets !== undefined && (args.cases !== undefined || args.limit !== undefined ||
      args.onlyClasses.length || args.excludeClasses.length || args.mode !== "official")) {
    throw new Error("--case-targets requires official mode and cannot be combined with --cases, --limit or class filters");
  }
  if (args.corpus === "") {
    throw new Error("缺少语料目录：用 --corpus 或环境变量 TSC_COMPA_CORPUS 指定 tests/cases");
  }
  if (
    !args.gate &&
    (args.gateMaxFp !== undefined ||
      args.gateMaxMiss !== undefined ||
      args.gateMaxMisanchor !== undefined ||
      args.gateMinCoverage !== undefined)
  ) {
    throw new Error("--gate-max-fp / --gate-max-miss / --gate-max-misanchor / --gate-min-coverage 需要配合 --gate 使用");
  }
  return args;
}

/** 性能附录：固定样本上跑官方 tsc 参考，与实现侧免费计时算比值（不参与退出码）。
 *
 * 参考 tsc 的逐案调用与实现侧逐案调用**交错**在同一循环里（每案 impl check
 * 之后立刻跑同案 tsc），避免实现侧早跑、参考侧晚跑带来的页缓存/JIT 系统偏差。
 */
async function runPerfAppendix(opts: {
  adapter: Adapter;
  args: Args;
  tscBin: string;
  perfBaseArgs: string[];
  perfCandidateBaseArgs: string[];
  candidateEnvArgs: string[];
  implWalls: Map<string, number>;
  implCheckMs: Map<string, number>;
  reference: Map<string, ReferenceRun>;
  meta: Map<string, PerfCaseMeta> | null;
  order: Map<string, "ref-first" | "impl-first">;
  records: CaseRecord[];
  failed: number;
}): Promise<ReturnType<typeof buildPerfReport>> {
  const { adapter, args, tscBin, perfBaseArgs, perfCandidateBaseArgs, candidateEnvArgs, implWalls, implCheckMs, reference, meta, order, records, failed } = opts;
  const warnings: string[] = [];
  if (args.optionStrategy !== "aligned" || args.adapterArgsExtra.length > 0 || candidateEnvArgs.length > 0) {
    warnings.push("参考和候选的默认设置或附加参数可能不同；请结合运行配置解读性能比值");
  }
  if (args.expectationSource === "ts7-api") warnings.push("诊断参考为 TS7 API，性能参考仍为逐案 tsc CLI");
  if (adapter.kind !== "per-case") warnings.push(`候选以 ${adapter.kind} 方式调用，参考逐案启动；实际耗时包含不同的进程成本`);
  if (args.mode === "fixed") warnings.push("fixed 模式下实现忽略用例选项，性能比值仅作流水线参考");
  const sampleIds = [...order.keys()];
  const emptyFiles: CaseFile[] = [{ path: "empty.ts", text: "export {};\n" }];

  // 空程序基线取多次的最小值：单次会被冷启动/负载噪声放大，可能把分母推成负数。
  const EMPTY_REPS = 3;
  let implEmptyWallMs: number | null = null;
  try {
    const emptyArgs = toTscArgs(args.mode === "fixed" ? (adapter.fixedOptions ?? []) : [], perfCandidateBaseArgs);
    for (let i = 0; i < EMPTY_REPS; i++) {
      const started = performance.now();
      const outcome = await adapter.check({ id: `__perf_empty_${i}__`, files: emptyFiles, options: [], args: emptyArgs });
      if (outcome.status !== "ok") {
        warnings.push(`实现空程序基线返回 ${outcome.status}，wall-adjusted ratio 不可用`);
        implEmptyWallMs = null;
        break;
      }
      const wall = performance.now() - started;
      if (implEmptyWallMs === null || wall < implEmptyWallMs) implEmptyWallMs = wall;
    }
  } catch (e) {
    warnings.push(`实现空程序基线运行抛错：${e instanceof Error ? e.message : String(e)}`);
  }

  // 参考空程序基线与实现侧相邻测量（都在样本之后），多次取最小。
  let refEmptyBest: ReferenceRun | null = null;
  for (let i = 0; i < 5; i++) {
    const run = runReference(tscBin, emptyFiles, [...perfBaseArgs, "--extendedDiagnostics"], args.perfTimeoutMs);
    if (run.status !== "ok") continue;
    if (refEmptyBest === null || run.wallMs < refEmptyBest.wallMs) refEmptyBest = run;
  }
  if (refEmptyBest !== null) reference.set("__empty__", refEmptyBest);

  const agreementIds = new Set(
    records
      .filter((r) => r.comparison?.compatibility === "pass")
      .map((r) => r.id),
  );
  const report = buildPerfReport({
    seed: args.perfSeed,
    requested: args.perfSample,
    sampleIds,
    implWalls,
    implCheckMs,
    implEmptyWallMs,
    reference,
    agreementIds,
    meta: meta ?? undefined,
    order,
    warnings,
  });

  const fmt = (v: number | null): string => (v === null ? "n/a" : v.toFixed(3));
  const agg = (a: { median: number; geomean: number; p25: number; p75: number } | null): string =>
    a === null ? "n/a" : `median=${fmt(a.median)} geomean=${fmt(a.geomean)} P25=${fmt(a.p25)} P75=${fmt(a.p75)}`;
  console.log(
    `性能附录（样本 ${report.sample.size}/${sampleIds.length}、参考失败 ${failed}）：` +
      `实现 ${report.impl.meanWallMs.toFixed(1)}ms/案、tsc ${report.reference.meanWallMs.toFixed(1)}ms/案；` +
      `累加 Check=${fmt(report.ratio.check)}、wall=${fmt(report.ratio.wall)}、wall-adj=${fmt(report.ratio.wallAdjusted)}；` +
      `逐案 check[${agg(report.ratio.perCase.check)}]、wall[${agg(report.ratio.perCase.wallAdjusted)}]；` +
      `兼容子集 ${report.ratio.agreementSubset.cases} 例 check=${fmt(report.ratio.agreementSubset.check)}`,
  );
  const comp = report.sample.composition;
  console.log(
    `性能样本组成：suite=${JSON.stringify(comp.suite)} 行数档=${JSON.stringify(comp.lineBucket)} ` +
      `错误=${JSON.stringify(comp.errorPresence)} 顺序=${JSON.stringify(comp.order)}`,
  );
  for (const w of report.warnings) console.warn(`性能附录警告：${w}`);
  return report;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  // ratchet 路径与门禁前置条件在跑之前解析：--gate 要求清单已入库，避免 CI 里
  // 因清单缺失被自动初始化成「永远通过」的假门禁（初始化是本地接入动作）。
  const ratchetPath = resolveRatchetPath(args);
  if (args.gate && ratchetPath !== undefined && !existsSync(ratchetPath)) {
    throw new Error(
      `门禁模式要求 ratchet 清单已入库：${ratchetPath} 不存在。` +
        "首次接入请先去掉 --gate 跑一次（--ratchet-impl 会自动初始化），提交清单后再开门禁。",
    );
  }
  const gateThresholds = args.gate ? resolveGateThresholds(args, ratchetPath !== undefined) : null;
  if (args.expectationSource === "official-baseline") {
    const dir = officialBaselineDirOf(args.corpus);
    if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) {
      throw new Error(`官方基线目录不存在：${dir}；不能把整个目录缺失视为零诊断`);
    }
  }

  // 基线是 (tsc, baseArgs, 语料 tag, manifest) 的具名组合；未给 --baseline 或
  // --tsc / TSC_BIN 时使用活动 RC。显式 --tsc 保持旧的独立参考入口与基础参数。
  //
  // 注意：baseline.baseArgs 是「期望侧的官方默认值」，只喂给期望生成；适配器
  // 侧只接用例指令与显式的 --base-arg / --adapter-arg，用自己的版本默认值，
  // 否则跨版本对照会把期望版本的默认口径强加到实现上（5.9 的 --target es5
  // 会被 6.0/7.1 直接判成配置错误）。
  const config = loadBaselines();
  const baseline = args.baseline !== undefined ? findBaseline(config, args.baseline) : null;
  const ts71Release = ts71ReleaseForBaseline(baseline?.id);
  const baseArgs = [...(baseline?.baseArgs ?? DEFAULT_BASE_ARGS), ...args.baseArgsExtra];
  const tscBin = resolveTscPath(args.tsc ?? (baseline !== null ? resolveBaselineTsc(baseline) : undefined));
  const tscVersion = tscVersionOf(tscBin);
  const corpusRef = baseline !== null ? corpusRefOf(config, baseline) : undefined;
  const referenceIdentity = identifyTool(tscBin, tscVersion)!;
  let apiReference: Adapter | null = null;
  if (args.expectationSource === "ts7-api") {
    if (ts71Release === undefined || tscVersion !== ts71Release.npmVersion || args.tsc !== undefined) {
      throw new Error("ts7-api 参考来源需要使用匹配的 TS7 Beta/RC 基线与后端（不能用 --tsc 或 TSC_BIN 覆盖）");
    }
    apiReference = new Ts7ApiAdapter({ moduleName: ts71AsyncModule(ts71Release) });
  }
  const equivalentCodes = Object.hasOwn(config.equivalentDiagnosticCodesByTscVersion ?? {}, tscVersion)
    ? config.equivalentDiagnosticCodesByTscVersion?.[tscVersion] : undefined;
  const candidateBaseArgs = [
    ...(args.optionStrategy === "aligned" ? (baseline?.baseArgs ?? DEFAULT_BASE_ARGS) : []),
    ...args.baseArgsExtra,
    ...args.adapterArgsExtra,
  ];
  const casesPath =
    args.caseTargets ?? args.cases ?? (baseline !== null ? join(REPO_ROOT, baseline.manifest) : join(REPO_ROOT, "config/smoke-cases.json"));

  const adapter: Adapter = args.adapter === "ts7-api" && ts71Release !== undefined
    ? new Ts7ApiAdapter({ moduleName: ts71AsyncModule(ts71Release) })
    : await createAdapter(args.adapter);
  await using activeCandidate = { [Symbol.asyncDispose]: async () => { await adapter.close?.(); } };
  await using activeReference = { [Symbol.asyncDispose]: async () => { await apiReference?.close?.(); } };
  await adapter.init?.();

  if (args.mode === "fixed" && adapter.fixedOptions === undefined) {
    throw new Error(`适配器 ${adapter.name} 没有声明 fixedOptions，不能用 --mode fixed`);
  }
  if (args.mode === "official" && adapter.name !== "checker-batch" && !adapter.supportsOptions) {
    console.warn(
      `警告：适配器 ${adapter.name} 不接受外部编译选项，official 模式下 case 指令会被实现忽略；本次结果不能作为兼容性结论。`,
    );
  }

  const exact = args.caseTargets ? loadCaseTargets(casesPath) : undefined;
  const ids = exact?.map((target) => target.source) ?? loadManifest(casesPath).slice(0, args.limit ?? Number.POSITIVE_INFINITY);
  const parsedInputs = createHash("sha256");
  const officialInputs = createHash("sha256");
  const requestedCandidateEnvArgs = (process.env.TSC_COMPA_ADAPTER_ARGS ?? "").split(/\s+/).filter(Boolean);
  // checker-batch consumes the per-case NDJSON args, not this CLI env override.
  const candidateEnvArgsIgnored = adapter.name === "checker-batch" && requestedCandidateEnvArgs.length > 0;
  const candidateEnvArgs = candidateEnvArgsIgnored ? [] : requestedCandidateEnvArgs;
  const adapterTarget = (args.adapter.includes(":") ? args.adapter.slice(args.adapter.indexOf(":") + 1) : ({
    "tsc-cli": process.env.TSC_COMPA_ADAPTER_TSC ?? process.env.TSC_BIN,
    "bun-check": process.env.BUN_CHECK_BIN,
    "ts7-api": resolve(REPO_ROOT, "node_modules", ts71Release?.packageAlias ?? ACTIVE_TS71_RELEASE.packageAlias, "bin", "tsc"),
    "checker-cli": process.env.CHECKER_BIN,
    "checker-batch": process.env.CHECKER_BATCH_BIN ?? process.env.CHECKER_BIN,
    "mock-batch": join(import.meta.dir, "adapters", "mock-batch.ts"),
  } as Record<string, string | undefined>)[args.adapter]) ?? args.reportImplBin;
  const candidateIdentity = adapter.toolIdentity ?? identifyTool(adapterTarget);
  const bunIdentity = args.adapter.startsWith("bun-check") && candidateIdentity !== null
    ? (() => {
      const exact = spawnSync(candidateIdentity.path, ["-p", "JSON.stringify({version: Bun.version, revision: Bun.revision, typescript: process.versions.typescript, path: process.execPath})"], { encoding: "utf8", timeout: 5_000 });
      try {
        const info = JSON.parse(exact.stdout ?? "");
        if (exact.status !== 0 || typeof info.version !== "string") return null;
        return { version: `Bun ${info.version} (${info.revision})`, embeddedTypeScript: String(info.typescript ?? "unknown"), native: info.path === candidateIdentity.path ? undefined : identifyTool(info.path, info.version) ?? undefined };
      } catch { return null; }
    })() : null;
  // 清单保留源文件 ID；每个实际配置有独立的比较、计时和回归记录 ID。
  const executions: { parsed: ParsedCase; variant?: CaseVariant; reason?: string }[] = [];
  const executionIds = new Set<string>();
  for (const [index, id] of ids.entries()) {
    const parsed = readCase(args.corpus, id);
    parsedInputs.update(`${JSON.stringify([id, parsed])}\n`);
    const reason = parsed.skip ?? (parsed.unknown[0] === undefined ? null : `未知指令 ${parsed.unknown[0]}`);
    const expanded = exact ? { status: "ok" as const, variants: [resolveCaseTarget(parsed, exact[index]!)] }
      : reason === null ? expandCaseVariants(parsed) : { status: "unsupported" as const, reason };
    const entries = expanded.status === "ok"
      ? expanded.variants.map((variant) => ({ parsed, variant }))
      : [{ parsed, reason: expanded.reason }];
    for (const entry of entries) {
      const executionId = "variant" in entry ? entry.variant.variantId : id;
      if (executionIds.has(executionId)) throw new Error(`用例变体 ID 重复：${executionId}`);
      executionIds.add(executionId);
      executions.push(entry);
    }
  }

  // 以展开后的配置 ID 抽样，避免同一个源文件的不同配置覆盖计时。
  let perfMeta: Map<string, PerfCaseMeta> | null = null;
  let perfSampleIds: Set<string> | null = null;
  let perfOrder = new Map<string, "ref-first" | "impl-first">();
  if (args.perfRatio) {
    perfMeta = new Map<string, PerfCaseMeta>();
    for (const { parsed, variant } of executions) {
      if (variant === undefined) continue;
      const lines = parsed.files.reduce((n, file) => n + file.text.split("\n").length, 0);
      let hasErrors: boolean | undefined;
      if (args.expectationSource === "official-baseline") {
        if (variant.configName === "") hasErrors = baselineFileOf(args.corpus, variant.caseId) !== null;
        else {
          const lookup = lookupOfficialVariantBaseline(args.corpus, variant);
          if (lookup.status !== "unsupported") hasErrors = lookup.status === "found";
        }
      }
      perfMeta.set(variant.variantId, { lines, hasErrors });
    }
    const sample = selectPerfSample([...perfMeta.keys()], args.perfSample, args.perfSeed, perfMeta);
    perfSampleIds = new Set(sample);
    perfOrder = planPerfOrder(sample, args.perfSeed);
  }
  const perfReference = new Map<string, ReferenceRun>();
  // 候选专有开关（例如 --singleThreaded）不会偷偷传给参考侧。
  const perfBaseArgs = toTscArgs([], baseArgs);
  let perfReferenceFailed = 0;
  const records: CaseRecord[] = [];
  const executionFailures: NonNullable<RunMeta["executionFailures"]> = [];
  const candidateProcessFailures = new Map<string, NonNullable<CaseOutcome["processFailure"]>>();
  let optionDirectiveIgnored = 0;
  let compared = 0;
  let negotiatedComparisons = 0;
  let candidateOverrideComparisons = 0;
  let excludedStatic = 0;
  let excludedRuntime = 0;
  // 性能附录的数据在正常兼容跑里免费收集：实现每案 wall + 参考 tsc 需要的输入。
  const perfImplWalls = new Map<string, number>();
  const perfImplChecks = new Map<string, number>();

  for (const { parsed, variant, reason } of executions) {
    const id = variant?.variantId ?? parsed.id;
    const staticTags = classifyCase(parsed.id, variant === undefined ? parsed : { ...parsed, options: variant.options });
    if (variant === undefined) {
      records.push(skipRecord(id, reason ?? "未产生可执行配置", staticTags));
      continue;
    }
    if (variant.harness.checkOrder.requiresNonDefaultExecution) {
      records.push(skipRecord(id, `官方运行器条件 @checkOrder=${variant.harness.checkOrder.rawValue} 尚未保真执行，不按默认 Program 运行`, staticTags));
      continue;
    }
    if (variant.configName !== "" && args.mode === "fixed") {
      records.push(skipRecord(id, "fixed 模式不执行官方配置变体", staticTags));
      continue;
    }
    const staticExclusion = exclusionOf(staticTags, args.excludeClasses, args.onlyClasses);
    if (staticExclusion !== null) {
      excludedStatic++;
      records.push(skipRecord(id, `类排除:${staticExclusion}`, staticTags));
      continue;
    }
    const options = args.mode === "fixed" ? adapter.fixedOptions! : variant.options;
    if (args.mode === "fixed" && variant.options.length > 0) optionDirectiveIgnored++;
    const inherited = baseline?.baseArgs ?? DEFAULT_BASE_ARGS;
    const referenceDefaults = isTs71OfficialBaseline(baseline?.id) ? ts7CaseBaseArgs(inherited, options) : inherited;
    const expectationArgs = toTscArgs(options, [...referenceDefaults, ...args.baseArgsExtra]);
    // 用例选项始终最后追加：CaseInput.args 的 last-wins 结果要与 CaseInput.options
    // 一致（见 docs/REFERENCE.md 的「选项来源与优先级」「批量选项协商」）。
    const adapterArgs = toTscArgs(options, [...(args.optionStrategy === "aligned" ? referenceDefaults : []), ...args.baseArgsExtra, ...args.adapterArgsExtra]);
    let expectation: ExpectationResult;
    if (args.expectationSource === "official-baseline") {
      const official = variant.configName === ""
        ? expectationFromOfficialBaseline(args.corpus, parsed.id, parsed)
        : parsed.absoluteFiles.length > 0 || parsed.id.endsWith(".d.ts")
          ? { status: "skip" as const, reason: "绝对路径或 d.ts 用例暂不接官方基线" }
          : expectationFromOfficialVariantBaseline(args.corpus, variant);
      if (official.status === "skip") {
        records.push({ ...skipRecord(id, `官方基线:${official.reason}`, staticTags), options, expectedArgs: expectationArgs, actualArgs: adapterArgs });
        continue;
      }
      officialInputs.update(`${JSON.stringify([id, official.text])}\n`);
      expectation = { status: "ok", diagnostics: official.diagnostics, fullText: official.text === null ? "" : summaryBlockOf(official.text) };
    } else if (apiReference !== null) {
      const referenceOutcome = await apiReference.check({ id, files: parsed.files, options, args: expectationArgs });
      const { status } = referenceOutcome;
      expectation = { ...referenceOutcome, status: status === "skip" ? "unsupported" : status };
    } else {
      expectation = expectationOf(id, parsed.files, options, {
        tscBin,
        tscVersion,
        compilerIdentity: referenceIdentity.native?.sha256 ?? referenceIdentity.sha256 ?? undefined,
        args: expectationArgs,
        cacheDir: join(".cache", "expectations"),
      });
    }
    const tags = [...staticTags, ...runtimeTags(expectation)];
    if (expectation.status !== "ok") {
      const reason =
        expectation.status === "syntax"
          ? "tsc 语法解析失败"
          : expectation.status === "timeout"
            ? "参考侧超时"
            : expectation.status === "unsupported" ? `参考不支持该输入${expectation.message ? `：${expectation.message}` : ""}`
            : `参考侧异常${expectation.message ? `：${expectation.message}` : ""}`;
      if (expectation.status === "crash" || expectation.status === "timeout") executionFailures.push({ id, side: "reference", status: expectation.status, reason });
      records.push({ ...skipRecord(id, reason, tags), options, expectedArgs: expectationArgs, actualArgs: adapterArgs,
        expected: expectation.diagnostics, expectedOutput: expectation.fullText ?? null, expectedExitCode: expectation.exitCode ?? null,
        expectedRawOutput: expectation.rawOutput });
      continue;
    }
    const runtimeExclusion = exclusionOf(tags, args.excludeClasses, args.onlyClasses);
    if (runtimeExclusion !== null) {
      excludedRuntime++;
      records.push(skipRecord(id, `类排除:${runtimeExclusion}`, tags));
      continue;
    }
    const perfOrderKind = perfSampleIds !== null && perfSampleIds.has(id) ? perfOrder.get(id) : undefined;
    let refRun: ReferenceRun | undefined;
    if (perfOrderKind === "ref-first") {
      // 顺序对冲的前一半：先跑官方参考，再跑实现（同参数、同案、紧邻）。
      refRun = runReference(tscBin, parsed.files, [...expectationArgs, "--extendedDiagnostics"], args.perfTimeoutMs);
    }
    const implStarted = performance.now();
    const outcome = await adapter.check({ id, files: parsed.files, options, args: adapterArgs });
    const implWallMs = performance.now() - implStarted;
    const { optionRejection } = outcome;
    if (outcome.status === "skip" && optionRejection !== undefined) {
      records.push({ ...skipRecord(id, `选项拒绝：${optionRejection.kind}`, tags),
        optionRejection: structuredClone(optionRejection), expected: expectation.diagnostics, expectedRawOutput: expectation.rawOutput,
        expectedOutput: expectation.fullText ?? null, expectedExitCode: expectation.exitCode ?? null,
        options, expectedArgs: expectationArgs, actualArgs: adapterArgs });
      continue;
    }
    if (args.perfRatio && outcome.status === "ok") {
      perfImplWalls.set(id, implWallMs);
      if (typeof outcome.checkMs === "number") perfImplChecks.set(id, outcome.checkMs);
      if (perfOrderKind !== undefined) {
        // 后一半：实现刚跑完，紧接着跑官方 tsc（同参数），两侧经历同一时间窗。
        refRun ??= runReference(tscBin, parsed.files, [...expectationArgs, "--extendedDiagnostics"], args.perfTimeoutMs);
        perfReference.set(id, refRun);
        if (refRun.status !== "ok") perfReferenceFailed++;
      }
    }
    if (outcome.status !== "ok") {
      const reason = outcome.skipReason ?? `实现返回 ${outcome.status}`;
      if (outcome.status !== "skip") {
        executionFailures.push({ id, side: "candidate", status: outcome.status, reason });
        if (outcome.processFailure) candidateProcessFailures.set(id, outcome.processFailure);
      }
      records.push({ ...skipRecord(id, reason, tags),
        expected: expectation.diagnostics, actual: outcome.diagnostics,
        expectedRawOutput: expectation.rawOutput, actualRawOutput: outcome.rawOutput,
        expectedOutput: expectation.fullText ?? null, actualOutput: outcome.fullText ?? null,
        expectedExitCode: expectation.exitCode ?? null, actualExitCode: outcome.exitCode ?? null,
        options, expectedArgs: expectationArgs, actualArgs: adapterArgs });
      continue;
    }
    const record = compareCase(id, expectation.diagnostics, outcome.diagnostics, tags, {
      equivalentCodes,
      expectedOutput: expectation.fullText,
      actualOutput: outcome.fullText,
      expectedExitCode: expectation.exitCode,
      actualExitCode: outcome.exitCode,
    });
    Object.assign(record, {
      options, expectedArgs: expectationArgs, actualArgs: adapterArgs,
      expectedRawOutput: expectation.rawOutput, actualRawOutput: outcome.rawOutput,
    });
    if (args.verbose) {
      console.log(
        `${shortCaseName(id)}: [${tags.join(" ")}] expect=${record.expected.length} actual=${record.actual.length} ` +
          `fp=${record.fp.length} miss=${record.missed.length} misanchor=${record.misanchor} 兼容=${record.comparison?.compatibility} 严格=${record.comparison?.strict}`,
      );
    }
    records.push(record);
    compared++;
    if (adapter.optionNegotiation === "negotiated" && adapter.supportsOptions) {
      negotiatedComparisons++;
      // Do not infer option equivalence from mismatched argument vectors. The
      // historical defaults/aligned policy still applies in the absence of an
      // explicit candidate-only override, and static adapters are unchanged.
      if (args.adapterArgsExtra.length > 0 &&
          (adapterArgs.length !== expectationArgs.length || adapterArgs.some((arg, i) => arg !== expectationArgs[i]))) {
        candidateOverrideComparisons++;
      }
    }
  }
  // Performance probes are not suite configurations and cannot establish their
  // option coverage or retroactively upgrade their eligibility.
  const { policy, assessment } = finalizeOptionAssessment(args.mode, adapter, { compared, negotiatedComparisons, candidateOverrideComparisons });
  if (args.mode === "official" && assessment?.negotiation === "legacy") {
    console.warn(`警告：适配器 ${adapter.name} 不接受外部编译选项，official 模式下 case 指令会被实现忽略；本次结果不能作为兼容性结论。`);
  }
  let perf: ReturnType<typeof buildPerfReport> | undefined;
  if (args.perfRatio) {
    perf = await runPerfAppendix({
      adapter,
      args,
      tscBin,
      perfBaseArgs,
      perfCandidateBaseArgs: candidateBaseArgs,
      candidateEnvArgs,
      implWalls: perfImplWalls,
      implCheckMs: perfImplChecks,
      reference: perfReference,
      meta: perfMeta,
      order: perfOrder,
      records,
      failed: perfReferenceFailed,
    });
  }

  const meta: RunMeta = {
    suite: args.cases === undefined && exact === undefined ? "smoke" : "manifest",
    corpus: args.corpus,
    adapter: adapter.name,
    mode: args.mode,
    verdictEligible: policy.comparedSubsetEligible,
    ...(assessment === undefined ? {} : { optionAssessment: assessment }),
    tscVersion,
    tscBin,
    baseline: args.baseline,
    corpusRef,
    expectationSource: args.expectationSource,
    generatedAt: new Date().toISOString(),
    selectedCases: ids.length,
    executionFailures,
    manifest: {
      path: casesPath, sha256: sha256(readFileSync(casesPath)), selectedIdsSha256: sha256(JSON.stringify(ids)),
      ...(exact ? { selectedTargetsSha256: sha256(JSON.stringify(exact)) } : {}),
      parsedInputsSha256: parsedInputs.digest("hex"),
      officialInputsSha256: args.expectationSource === "official-baseline" ? officialInputs.digest("hex") : undefined,
    },
    options: { strategy: args.optionStrategy, referenceBaseArgs: baseArgs, sharedArgs: args.baseArgsExtra, candidateArgs: candidateBaseArgs,
      candidateEnvArgs, ...(candidateEnvArgsIgnored && { candidateEnvArgsIgnored: true }),
      onlyClasses: args.onlyClasses, excludeClasses: args.excludeClasses },
    tools: { runner: `Bun ${Bun.version} (${Bun.revision})`, platform: `${process.platform}/${process.arch}`, reference: referenceIdentity, candidate: candidateIdentity === null ? null : { ...candidateIdentity, ...bunIdentity } },
  };
  const metrics = summarize(records, meta) as Metrics & { perf?: ReturnType<typeof buildPerfReport> };
  if (perf !== undefined) metrics.perf = perf;
  let exitCode = 0;
  let ratchetGateInput: GateRatchetInput | null = null;
  if (ratchetPath !== undefined) {
    const existed = existsSync(ratchetPath);
    if (!existed && args.ratchetImpl === undefined && !args.ratchetInit) {
      throw new Error(
        `ratchet 清单不存在：${ratchetPath}（首次接入请加 --ratchet-init，或改用 --ratchet-impl <impl> 按实现分账自动初始化）`,
      );
    }
    const previous = readRatchetState(ratchetPath);
    const check = checkRatchetState(previous, records);
    const regressionDetails = check.regressions.map((regression) => ({
      ...regression, blocking: args.gate && isBlockingRegression(regression, args.gateProfile),
    }));
    const blockingRegressions = regressionDetails.filter((r) => r.blocking).length;
    ratchetGateInput = { path: ratchetPath, registered: previous.size, protected: protectedCountsOf(previous), regressions: check.regressions };
    let wrote = false;
    // 门禁模式只读；只升不降的记录保留旧证据，完整本次结果在 details.json。
    if ((check.changed || !existed) && !args.gate && policy.ratchetWriteAuthorized) {
      mkdirSync(dirname(ratchetPath), { recursive: true });
      writeRatchetState(ratchetPath, check.next);
      wrote = true;
    }
    meta.ratchet = {
      path: ratchetPath,
      impl: args.ratchetImpl,
      initialized: !existed && (assessment === undefined || wrote),
      profile: args.gateProfile,
      regressions: regressionDetails.length,
      blockingRegressions,
      regressionDetails,
      improvements: check.improvements.length,
      wrote,
    };
    console.log(`ratchet：${regressionDetails.length} 项回归（${blockingRegressions} 项阻断），${check.improvements.length} 项改善` +
      (wrote ? `；已写入 ${ratchetPath}` : args.gate ? "；门禁模式不写回清单" :
        assessment !== undefined && !policy.ratchetWriteAuthorized ? "；批量模式不授权写回清单" : "；清单未变"));
    for (const r of regressionDetails.slice(0, 20)) {
      console.log(`  [${r.blocking ? "阻断" : "报告"}] ${r.id}：${r.reason}`);
    }
  }
  if (args.gate && gateThresholds !== null) {
    const gate = evaluateGate({
      profile: args.gateProfile,
      totals: metrics.totals,
      comparison: metrics.comparison,
      executionFailures,
      verdictEligible: policy.gateAuthorized,
      ...(assessment !== undefined && { verdictRefusal: `${verdictBasisText(assessment.basis)}；批量协商不授权门禁` }),
      mode: meta.mode,
      ratchet: ratchetGateInput,
      thresholds: gateThresholds,
    });
    meta.gate = gate;
    console.log(formatGate(gate));
    if (!gate.passed) exitCode = 1;
  }
  if (args.mode === "fixed") {
    console.warn(`提示：--mode fixed 下共忽略 ${optionDirectiveIgnored} 个用例的编译选项指令；结果只用于验证流水线。`);
  }
  if (excludedStatic + excludedRuntime > 0) {
    console.log(`类排除：静态 ${excludedStatic} 例、运行期 ${excludedRuntime} 例（--exclude-class / --only-class）`);
  }

  const namedVariants = new Map(executions.flatMap(({ variant }) =>
    variant === undefined || variant.configName === "" ? [] : [[variant.variantId, variant] as const]));
  const failuresById = new Map(executionFailures.map((failure) => [failure.id, failure]));
  const detailsJson = records.map((r) => ({
    id: r.id,
    caseId: namedVariants.get(r.id)?.caseId,
    configuration: namedVariants.get(r.id)?.configName,
    status: r.status,
    skipReason: r.skipReason,
    optionRejection: r.optionRejection,
    executionFailure: failuresById.has(r.id) ? {
      ...failuresById.get(r.id)!, process: candidateProcessFailures.get(r.id),
    } : undefined,
    classes: r.classes,
    expected: r.expected,
    actual: r.optionRejection === undefined ? r.actual : null,
    comparison: r.comparison,
    expectedExitCode: r.expectedExitCode,
    actualExitCode: r.actualExitCode,
    expectedOutput: r.expectedOutput,
    actualOutput: r.actualOutput,
    expectedRawOutput: r.expectedRawOutput,
    actualRawOutput: r.actualRawOutput,
    options: r.options,
    expectedArgs: r.expectedArgs,
    actualArgs: r.actualArgs,
    hits: r.hits,
    fp: r.fp.map((d) => [formatDiagnosticLocation(d), `TS${d.code}`].filter(Boolean).join(" ")),
    missed: r.missed.map((d) => [formatDiagnosticLocation(d), `TS${d.code}`].filter(Boolean).join(" ")),
    misanchor: r.misanchor,
  }));
  mkdirSync(args.out, { recursive: true });
  writeFileSync(join(args.out, "metrics.json"), `${JSON.stringify(metrics, null, 2)}\n`);
  writeFileSync(join(args.out, "details.json"), `${JSON.stringify(detailsJson, null, 2)}\n`);
  console.log(formatSummary(metrics));
  console.log(`结果：${join(args.out, "metrics.json")}`);

  // 人类可读报告：用刚写出的同一份 metrics/details 渲染（不重跑套件）。渲染/写盘
  // 失败直接抛异常 → 进程非零退出；不能为了出报告把门禁或测试失败吞成绿。
  const reportMd = args.reportMd ?? (args.reportOut !== undefined ? join(args.reportOut, REPORT_MD_FILENAME) : undefined);
  const reportHtml =
    args.reportHtml ?? (args.reportOut !== undefined ? join(args.reportOut, REPORT_HTML_FILENAME) : undefined);
  if (reportMd !== undefined || reportHtml !== undefined) {
    let previous = null;
    if (args.prevReport !== undefined) {
      previous = readRunData(args.prevReport);
      if (previous === null) throw new Error(`--prev-report 找不到可读的运行结果：${args.prevReport}`);
    } else {
      // 默认约定：上次结果放在 <out>/prev/metrics.json（存在才算 delta）。
      const defaultPrevious = join(args.out, "prev", "metrics.json");
      if (existsSync(defaultPrevious)) previous = readRunData(defaultPrevious);
    }
    const written = writeReport(
      { md: reportMd, html: reportHtml },
      { metrics, details: detailsJson, source: args.out },
      {
        implName: args.reportImplName,
        implBin: args.reportImplBin,
        previous,
      },
      args.out,
    );
    if (written.md !== undefined) console.log(`报告（Markdown）：${written.md}`);
    if (written.html !== undefined) console.log(`报告（HTML）：${written.html}`);
  }
  if (exitCode !== 0) process.exitCode = exitCode;
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
