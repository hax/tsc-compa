// 官方 compiler runner 的 direct-program 恢复层与诊断阶段协调器。
//
// 固定 submit 的 compileFilesWithHost（harnessutil.go:625-695）不是
// “同一个 Program 先取诊断、再 emit、再取诊断”：
//   1. pre Program 使用 clone 后的选项，并强制 TraceResolution=false；
//   2. 查询 pre 的 config/program/syntactic/semantic/global，再按
//      CaptureSuggestions、GetEmitDeclarations 顺序追加 suggestion/declaration；
//   3. 对 pre 全量 SortAndDeduplicateDiagnostics；
//   4. post Program 用未修改的配置新建，并先 Emit；
//   5. 查询 post 的 config/program/syntactic/semantic/global，再按
//      GetEmitDeclarations、CaptureSuggestions 顺序追加 declaration/suggestion；
//   6. 对 post 全量 SortAndDeduplicateDiagnostics；
//   7. 两遍数量相等时始终采 post；不相等时采较短一侧并追加 Go ad-hoc 差异诊断。
//
// 本模块只协调已经交付的 pre/post 两个独立 Program，不启动进程，也不解析配置。
// CLI 适配器不能消费 ProjectInput.program；那会把进程内条件伪装成 argv。

import type { Diagnostic } from "./types.ts";
import type { ProjectInput } from "./project-input.ts";
import { validateProjectInput } from "./project-input.ts";
import {
  OFFICIAL_HARNESS_SOURCE_EVIDENCE,
  officialDiagnosticCollectionPlan,
  officialProgramCompilerOptions,
  officialRunnerCompilerOption,
  type OfficialDiagnosticCollectionPlan,
} from "./official-harness-conditions.ts";

/** True when the official TestConfiguration contains an option with no CLI argv. */
export function officialProgramRequired(
  settings: Readonly<Record<string, string>> | ReadonlyMap<string, string>,
): boolean {
  const entries = settings instanceof Map ? [...settings.entries()] : Object.entries(settings);
  return entries.some(([name]) => officialRunnerCompilerOption(name)?.projectInputEntrypoint === "missing");
}

export interface OfficialProgramRestoration {
  status: "ok" | "unsupported";
  input: ProjectInput | null;
  reason: string | null;
}

export const OFFICIAL_PROGRAM_CAPABILITY = {
  independentPrePost: true,
  emitOnPost: true,
} as const;

/**
 * Attach the two independent official Programs' option sets to a files input.
 *
 * The input must already have passed `restoreOfficialCompilerCase`. CLI args are
 * dropped because they are only a lossy encoding of TestConfiguration. The
 * adapter is required to pass `preCompilerOptions` to the pre Program and
 * `compilerOptions` to the post Program, and to emit on the post Program.
 */
export function officialProgramProject(
  project: ProjectInput,
  settings: Readonly<Record<string, string>> | ReadonlyMap<string, string>,
): OfficialProgramRestoration {
  if (project.invocation.kind !== "files") {
    return { status: "unsupported", input: null,
      reason: "direct-program 条件只适用于官方 files 入口；project 调用没有进程内编译器选项通道" };
  }
  if (project.invocation.args.length > 0) {
    return { status: "unsupported", input: null,
      reason: "direct-program 条件不能与 CLI argv 同时交付；否则会改变原始调用" };
  }
  let compilerOptions: Readonly<Record<string, unknown>>;
  try {
    compilerOptions = officialProgramCompilerOptions(settings);
  } catch (error) {
    return { status: "unsupported", input: null,
      reason: `direct-program 编译器选项无法转换：${error instanceof Error ? error.message : String(error)}` };
  }
  const input: ProjectInput = {
    ...project,
    program: {
      diagnosticPolicy: "official-program",
      programPasses: "independent-pre-post",
      emitOn: "post-emit",
      compilerOptions,
      preCompilerOptions: { ...compilerOptions, traceResolution: false },
    },
  };
  const validation = validateProjectInput(input);
  if (!validation.ok) {
    return { status: "unsupported", input: null,
      reason: validation.issues.map(({ message }) => message).join("；") };
  }
  return { status: "ok", input, reason: null };
}

/**
 * One already-created Program's diagnostic surface. Pre and post must be two
 * separate Program instances; this layer cannot and does not reuse one.
 */
export interface OfficialProgramDiagnosticSource<T> {
  getConfigFileParsingDiagnostics(): Promise<readonly T[]>;
  getProgramDiagnostics(): Promise<readonly T[]>;
  getSyntacticDiagnostics(): Promise<readonly T[]>;
  getSemanticDiagnostics(): Promise<readonly T[]>;
  getGlobalDiagnostics(): Promise<readonly T[]>;
  getSuggestionDiagnostics?(): Promise<readonly T[]>;
  getDeclarationDiagnostics?(): Promise<readonly T[]>;
}

/** Post must additionally expose Emit; it is called before post diagnostics. */
export interface OfficialPostProgramDiagnosticSource<T> extends OfficialProgramDiagnosticSource<T> {
  emit(): Promise<unknown>;
}

export interface OfficialDiagnosticGroupResult<T> {
  group: string;
  diagnostics: readonly T[];
}

export interface OfficialDiagnosticPassResult<T> {
  stage: "pre-emit" | "post-emit";
  groups: readonly OfficialDiagnosticGroupResult<T>[];
  /** Before SortAndDeduplicate, for evidence only. */
  appendOrderCount: number;
  /** What the official count comparison uses. */
  sortedDeduplicatedCount: number;
}

export interface OfficialProgramDiagnosticResult<T> {
  plan: OfficialDiagnosticCollectionPlan;
  pre: OfficialDiagnosticPassResult<T>;
  post: OfficialDiagnosticPassResult<T>;
  /**
   * Equal counts always select post, even when the contents differ. Unequal
   * counts select the shorter sorted/deduplicated list, matching the Go code.
   */
  selectedPass: "pre-emit" | "post-emit";
  selected: readonly T[];
  /**
   * Go appends an ad-hoc diagnostic describing unmatched excess diagnostics.
   * This layer can tell that the counts differ and which side is shorter, but
   * cannot reproduce that diagnostic's exact identity through the async API.
   */
  countMismatch: { pre: number; post: number; selectedPass: "pre-emit" | "post-emit"; officialBehavior: "shorter-plus-ad-hoc-diagnostic"; unresolved: true } | null;
  /**
   * The Go sorter uses MessageIdentity and MessageArgs, which the pinned async
   * DiagnosticResponse does not expose. Callers must supply the closest
   * structural sorter they can defend; this is not exact Go identity.
   */
  deduplication: "structural-callback" | "api-diagnostic-observable-fields";
  authority: typeof OFFICIAL_HARNESS_SOURCE_EVIDENCE.harnessUtil.compileFilesWithHost;
}

async function collectPass<T>(
  source: OfficialProgramDiagnosticSource<T>,
  stage: "pre-emit" | "post-emit",
  plan: OfficialDiagnosticCollectionPlan["passes"][number],
): Promise<{ stage: "pre-emit" | "post-emit"; groups: OfficialDiagnosticGroupResult<T>[]; diagnostics: T[] }> {
  const groups: OfficialDiagnosticGroupResult<T>[] = [];
  for (const group of plan.groups) {
    let diagnostics: readonly T[];
    switch (group) {
      case "config-file": diagnostics = await source.getConfigFileParsingDiagnostics(); break;
      case "program": diagnostics = await source.getProgramDiagnostics(); break;
      case "syntactic": diagnostics = await source.getSyntacticDiagnostics(); break;
      // compileFilesWithHost never gates semantic on syntactic. Keep the same
      // unconditional request here; the adapter is responsible for returning
      // the semantic diagnostics of this program state.
      case "semantic": diagnostics = await source.getSemanticDiagnostics(); break;
      case "global": diagnostics = await source.getGlobalDiagnostics(); break;
      case "suggestion":
        if (source.getSuggestionDiagnostics === undefined) throw new Error("official runner requested suggestions but the adapter has no getSuggestionDiagnostics");
        diagnostics = await source.getSuggestionDiagnostics(); break;
      case "declaration":
        if (source.getDeclarationDiagnostics === undefined) throw new Error("official runner requested declarations but the adapter has no getDeclarationDiagnostics");
        diagnostics = await source.getDeclarationDiagnostics(); break;
    }
    groups.push({ group, diagnostics });
  }
  return { stage, groups, diagnostics: groups.flatMap(({ diagnostics }) => diagnostics) };
}

function diagnosticKey(diagnostic: Diagnostic): string {
  return JSON.stringify({
    file: diagnostic.file ?? null,
    line: diagnostic.line ?? null,
    col: diagnostic.col ?? null,
    end: diagnostic.end ?? null,
    code: diagnostic.code,
    category: diagnostic.category ?? null,
    severity: diagnostic.severity ?? null,
    message: diagnostic.message ?? null,
    messageChain: diagnostic.messageChain ?? null,
    related: diagnostic.related ?? null,
    attributes: diagnostic.attributes ?? null,
  });
}

/**
 * Conservative sorter/deduplicator for the async API's observable fields.
 * Equal keys collapse to the first diagnostic, matching "differ only by
 * related info" only insofar as related info is observable. It is intentionally
 * labeled non-exact because Go also compares MessageIdentity and MessageArgs.
 */
export function sortAndDeduplicateObservableDiagnostics(diagnostics: readonly Diagnostic[]): Diagnostic[] {
  const byKey = new Map<string, Diagnostic>();
  for (const diagnostic of diagnostics) {
    const key = diagnosticKey(diagnostic);
    if (!byKey.has(key)) byKey.set(key, diagnostic);
  }
  return [...byKey.entries()].sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0).map(([, d]) => d);
}

/**
 * Run the exact compileFilesWithHost phase order against two independent
 * Programs. `pre` and `post` must not be the same instance; callers that only
 * have one snapshot/program must treat the case as an invocation gap rather
 * than use this coordinator.
 *
 * `emitDeclarations` must come from the effective post CompilerOptions
 * GetEmitDeclarations() rule (declaration || composite), not from an adapter's
 * own inference. `captureSuggestions` comes from HarnessOptions.
 */
export async function collectOfficialProgramDiagnostics<T>(
  programs: { pre: OfficialProgramDiagnosticSource<T>; post: OfficialPostProgramDiagnosticSource<T> },
  options: { emitDeclarations: boolean; captureSuggestions: boolean; sortAndDeduplicate: (diagnostics: readonly T[]) => readonly T[] },
): Promise<OfficialProgramDiagnosticResult<T> & { deduplication: "structural-callback" }> {
  const plan = officialDiagnosticCollectionPlan(options);
  const preRaw = await collectPass(programs.pre, "pre-emit", plan.passes[0]);
  const preSorted = [...options.sortAndDeduplicate(preRaw.diagnostics)];
  // The post Program is distinct and Emit runs on it before any post query.
  await programs.post.emit();
  const postRaw = await collectPass(programs.post, "post-emit", plan.passes[1]);
  const postSorted = [...options.sortAndDeduplicate(postRaw.diagnostics)];
  // Equal counts always select post. Only a strictly shorter side wins.
  const selectedPass = postSorted.length <= preSorted.length ? "post-emit" as const : "pre-emit" as const;
  const selected = selectedPass === "post-emit" ? postSorted : preSorted;
  const countMismatch = preSorted.length === postSorted.length ? null : {
    pre: preSorted.length,
    post: postSorted.length,
    selectedPass,
    officialBehavior: "shorter-plus-ad-hoc-diagnostic" as const,
    unresolved: true as const,
  };
  return {
    plan,
    pre: { stage: "pre-emit", groups: preRaw.groups, appendOrderCount: preRaw.diagnostics.length, sortedDeduplicatedCount: preSorted.length },
    post: { stage: "post-emit", groups: postRaw.groups, appendOrderCount: postRaw.diagnostics.length, sortedDeduplicatedCount: postSorted.length },
    selectedPass,
    selected,
    countMismatch,
    deduplication: "structural-callback",
    authority: OFFICIAL_HARNESS_SOURCE_EVIDENCE.harnessUtil.compileFilesWithHost,
  };
}

/**
 * Convenience overload for Diagnostic-shaped data, explicitly labeled as an
 * observable-field approximation rather than Go's exact identity.
 */
export async function collectOfficialProgramDiagnosticsObservable(
  programs: { pre: OfficialProgramDiagnosticSource<Diagnostic>; post: OfficialPostProgramDiagnosticSource<Diagnostic> },
  options: { emitDeclarations: boolean; captureSuggestions: boolean },
): Promise<OfficialProgramDiagnosticResult<Diagnostic> & { deduplication: "api-diagnostic-observable-fields" }> {
  const result = await collectOfficialProgramDiagnostics(programs, {
    ...options, sortAndDeduplicate: sortAndDeduplicateObservableDiagnostics,
  });
  return { ...result, deduplication: "api-diagnostic-observable-fields" };
}
