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
import type { ApiDiagnosticResponse } from "./adapters/ts7-api.ts";
import type { ProjectInput } from "./project-input.ts";
import { validateProjectInput } from "./project-input.ts";
import {
  OFFICIAL_HARNESS_SOURCE_EVIDENCE,
  officialDiagnosticCollectionPlan,
  officialProgramCompilerOptions,
  officialRunnerCompilerOption,
  type OfficialDiagnosticCollectionPlan,
} from "./official-harness-conditions.ts";

function settingsValue(
  settings: Readonly<Record<string, string>> | ReadonlyMap<string, string>,
  name: string,
): string | undefined {
  if (settings instanceof Map) {
    for (const [key, value] of settings) if (key.toLowerCase() === name) return value;
    return undefined;
  }
  for (const [key, value] of Object.entries(settings)) if (key.toLowerCase() === name) return value;
  return undefined;
}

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
 * Authoritative transport supplied by the pinned runner probe. It is used only
 * when present; source directives are never promoted to settings authority.
 * When the probe has not exported it, a variant-less case with source compiler
 * directives is an explicit input gap.
 */
export interface OfficialProgramAuthority {
  compilerOptions: Readonly<Record<string, unknown>>;
  captureSuggestions?: boolean;
  cwd?: string;
  baseDirectory?: string;
  rootFiles?: readonly string[];
  caseSensitive?: boolean;
}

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
  authority?: OfficialProgramAuthority,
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
    compilerOptions = authority === undefined ? officialProgramCompilerOptions(settings) : { ...authority.compilerOptions };
  } catch (error) {
    return { status: "unsupported", input: null,
      reason: `direct-program 编译器选项无法转换：${error instanceof Error ? error.message : String(error)}` };
  }
  const captureSuggestionsValue = settingsValue(settings, "capturesuggestions");
  const captureSuggestions = authority?.captureSuggestions ??
    (captureSuggestionsValue !== undefined && /^(?:true|false)$/i.test(captureSuggestionsValue)
      ? /^true$/i.test(captureSuggestionsValue)
      : false);
  const input: ProjectInput = {
    ...project,
    program: {
      diagnosticPolicy: "official-program",
      programPasses: "independent-pre-post",
      emitOn: "post-emit",
      compilerOptions,
      preCompilerOptions: { ...compilerOptions, traceResolution: false },
      ...(captureSuggestions ? { captureSuggestions: true } : {}),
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

/**
 * The pinned Go runner creates the post Program only after the pre Program's
 * diagnostics are collected. This factory makes that ordering explicit instead
 * of asking a snapshot to build both Programs up front.
 */
export interface OfficialProgramPassFactory<T> {
  pre: () => Promise<OfficialProgramDiagnosticSource<T>>;
  post: () => Promise<OfficialPostProgramDiagnosticSource<T>>;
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
  /** Resolved post Emit response; its diagnostics are not appended to the queried groups. */
  emitResult?: unknown;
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
  signal?: AbortSignal,
): Promise<{ stage: "pre-emit" | "post-emit"; groups: OfficialDiagnosticGroupResult<T>[]; diagnostics: T[] }> {
  const groups: OfficialDiagnosticGroupResult<T>[] = [];
  for (const group of plan.groups) {
    signal?.throwIfAborted();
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
  programs: { pre: OfficialProgramDiagnosticSource<T>; post: OfficialPostProgramDiagnosticSource<T> } |
    OfficialProgramPassFactory<T>,
  options: { emitDeclarations: boolean; captureSuggestions: boolean; sortAndDeduplicate: (diagnostics: readonly T[]) => readonly T[]; signal?: AbortSignal },
): Promise<OfficialProgramDiagnosticResult<T> & { deduplication: "structural-callback" }> {
  const plan = officialDiagnosticCollectionPlan(options);
  options.signal?.throwIfAborted();
  const factory = "pre" in programs && typeof programs.pre === "function";
  const preSource = factory
    ? await (programs as OfficialProgramPassFactory<T>).pre()
    : (programs as { pre: OfficialProgramDiagnosticSource<T> }).pre;
  const preRaw = await collectPass(preSource, "pre-emit", plan.passes[0], options.signal);
  const preSorted = [...options.sortAndDeduplicate(preRaw.diagnostics)];
  // The post Program is distinct, created only after the pre diagnostics, and
  // Emit runs on it before any post query.
  options.signal?.throwIfAborted();
  const postSource = factory
    ? await (programs as OfficialProgramPassFactory<T>).post()
    : (programs as { post: OfficialPostProgramDiagnosticSource<T> }).post;
  if (preSource === postSource) throw new Error("official Program pre/post must be independent instances");
  options.signal?.throwIfAborted();
  const emitResult = await postSource.emit();
  const postRaw = await collectPass(postSource, "post-emit", plan.passes[1], options.signal);
  options.signal?.throwIfAborted();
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
    post: { stage: "post-emit", groups: postRaw.groups, appendOrderCount: postRaw.diagnostics.length, sortedDeduplicatedCount: postSorted.length, emitResult },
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


/** Adapt two materialized programs to the coordinator's exact phase surface. */
export function officialProgramSource(
  program: import("./adapters/ts7-api.ts").ApiProgramLike,
): OfficialProgramDiagnosticSource<ApiDiagnosticResponse> {
  return {
    getConfigFileParsingDiagnostics: () => program.getConfigFileParsingDiagnostics?.() ?? Promise.resolve([]),
    getProgramDiagnostics: () => program.getProgramDiagnostics(),
    getSyntacticDiagnostics: () => program.getSyntacticDiagnostics(),
    getSemanticDiagnostics: () => program.getSemanticDiagnostics(),
    getGlobalDiagnostics: () => program.getGlobalDiagnostics(),
    ...(program.getSuggestionDiagnostics === undefined ? {} : {
      getSuggestionDiagnostics: () => program.getSuggestionDiagnostics!(),
    }),
    getDeclarationDiagnostics: () => program.getDeclarationDiagnostics(),
  };
}

export function officialPostProgramSource(
  program: import("./adapters/ts7-api.ts").ApiProgramLike,
): OfficialPostProgramDiagnosticSource<ApiDiagnosticResponse> {
  return {
    ...officialProgramSource(program),
    emit: async () => {
      if (program.emitToString === undefined) throw new Error("official post Program 缺少 emitToString");
      return await program.emitToString();
    },
  };
}

export function officialProgramSources(
  pre: import("./adapters/ts7-api.ts").ApiProgramLike,
  post: import("./adapters/ts7-api.ts").ApiProgramLike,
): {
  pre: OfficialProgramDiagnosticSource<ApiDiagnosticResponse>;
  post: OfficialPostProgramDiagnosticSource<ApiDiagnosticResponse>;
} {
  return { pre: officialProgramSource(pre), post: officialPostProgramSource(post) };
}

export interface OfficialProgramCaseOutcome {
  status: "ok" | "skip";
  diagnostics: Diagnostic[];
  fullText?: string;
  skipReason?: string;
  message?: string;
  evidence: OfficialProgramDiagnosticResult<ApiDiagnosticResponse>;
}

/**
 * Execute the two Program passes for one already-materialized case and map the
 * selected diagnostics back to project-relative paths. The caller owns the
 * snapshot and must pass two distinct Program objects created for pre and post.
 * `options.emitDeclarations` must come from GetEmitDeclarations(), not a
 * reimplementation of declaration/noEmit inference.
 */
export async function executeOfficialProgramCase(
  id: string,
  input: ProjectInput,
  programs: {
    pre: OfficialProgramDiagnosticSource<ApiDiagnosticResponse>;
    post: OfficialPostProgramDiagnosticSource<ApiDiagnosticResponse>;
  } | OfficialProgramPassFactory<ApiDiagnosticResponse>,
  options: {
    emitDeclarations: boolean;
    captureSuggestions: boolean;
    signal?: AbortSignal;
    mapDiagnostic: (d: ApiDiagnosticResponse, raw: ApiDiagnosticResponse) => Diagnostic | null;
    formatDiagnostic: (d: ApiDiagnosticResponse) => string;
  },
): Promise<OfficialProgramCaseOutcome> {
  if (input.program === undefined) {
    return { status: "skip", diagnostics: [], skipReason: "缺少 official-program 输入", evidence: emptyProgramEvidence() };
  }
  if (input.program.programPasses !== "independent-pre-post" || input.program.emitOn !== "post-emit") {
    return { status: "skip", diagnostics: [], skipReason: "official-program 输入不是两个独立 Program", evidence: emptyProgramEvidence() };
  }
  let evidence: OfficialProgramDiagnosticResult<ApiDiagnosticResponse>;
  try {
    evidence = {
      ...await collectOfficialProgramDiagnostics(programs, {
        ...options,
        sortAndDeduplicate: (diagnostics) => sortApiDiagnostics(diagnostics),
      }),
      // The callback runs on API responses, not Go's MessageIdentity/MessageArgs.
      deduplication: "api-diagnostic-observable-fields",
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { status: "skip", diagnostics: [], skipReason: `official Program 诊断阶段失败：${message}`, message, evidence: emptyProgramEvidence() };
  }
  const diagnostics: Diagnostic[] = [];
  const blocks: string[] = [];
  for (const raw of evidence.selected) {
    const mapped = options.mapDiagnostic(raw, raw);
    if (mapped === null) {
      return {
        status: "skip", diagnostics, skipReason: "official Program 诊断无法映射到项目文件", evidence,
      };
    }
    const block = options.formatDiagnostic(raw);
    mapped.fullText = block;
    diagnostics.push(mapped);
    blocks.push(block);
  }
  if (evidence.countMismatch !== null) {
    // Go selects the shorter pass and appends an ad-hoc diagnostic describing
    // the unmatched excess diagnostics. The async DiagnosticResponse surface
    // cannot reproduce that diagnostic identity, so this case is an explicit
    // diagnostic-stage gap. Returning `ok` would let the runner compare a
    // silently incomplete diagnostic list.
    return {
      status: "skip", diagnostics, fullText: blocks.join("\n"),
      skipReason: "official Program pre/post 排序去重后数量不同；Go ad-hoc 差异诊断尚不能精确复现",
      evidence,
    };
  }
  return { status: "ok", diagnostics, fullText: blocks.join("\n"), evidence };
}

function emptyProgramEvidence(): OfficialProgramDiagnosticResult<ApiDiagnosticResponse> {
  const plan = officialDiagnosticCollectionPlan({ emitDeclarations: false });
  const pass = (stage: "pre-emit" | "post-emit"): OfficialDiagnosticPassResult<ApiDiagnosticResponse> => ({
    stage, groups: [], appendOrderCount: 0, sortedDeduplicatedCount: 0,
  });
  return { plan, pre: pass("pre-emit"), post: pass("post-emit"), selectedPass: "post-emit", selected: [],
    countMismatch: null, deduplication: "api-diagnostic-observable-fields",
    authority: OFFICIAL_HARNESS_SOURCE_EVIDENCE.harnessUtil.compileFilesWithHost };
}

function compareText(left: string | undefined, right: string | undefined): number {
  const a = left ?? "";
  const b = right ?? "";
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareApiDiagnostic(left: ApiDiagnosticResponse, right: ApiDiagnosticResponse, includeRelated = true): number {
  let result = compareText(left.fileName, right.fileName);
  if (result !== 0) return result;
  result = left.pos - right.pos;
  if (result !== 0) return result;
  result = left.end - right.end;
  if (result !== 0) return result;
  result = left.code - right.code;
  if (result !== 0) return result;
  result = left.category - right.category;
  if (result !== 0) return result;
  result = compareText(left.source, right.source);
  if (result !== 0) return result;
  // Go next compares MessageIdentity and MessageArgs, which the pinned async
  // response does not expose. Text is the closest stable observable identity.
  result = compareText(left.text, right.text);
  if (result !== 0) return result;
  const leftChain = left.messageChain ?? [];
  const rightChain = right.messageChain ?? [];
  result = leftChain.length - rightChain.length;
  if (result !== 0) return result;
  for (let index = 0; index < leftChain.length; index++) {
    result = compareApiDiagnostic(leftChain[index]!, rightChain[index]!);
    if (result !== 0) return result;
  }
  if (!includeRelated) return 0;
  const leftRelated = left.relatedInformation ?? [];
  const rightRelated = right.relatedInformation ?? [];
  result = leftRelated.length - rightRelated.length;
  if (result !== 0) return result;
  for (let index = 0; index < leftRelated.length; index++) {
    result = compareApiDiagnostic(leftRelated[index]!, rightRelated[index]!);
    if (result !== 0) return result;
  }
  return 0;
}

/**
 * Approximate compiler.SortAndDeduplicateDiagnostics using every comparable
 * field the async DiagnosticResponse exposes. It follows Go's field order
 * (path, pos, end, code, category, source, message, chain, related). Message
 * identity and message args are unavailable, so this is not byte-for-byte Go
 * identity; callers must retain the `api-diagnostic-observable-fields` label.
 */
export function sortApiDiagnostics(diagnostics: readonly ApiDiagnosticResponse[]): ApiDiagnosticResponse[] {
  const sorted = [...diagnostics].sort((left, right) => compareApiDiagnostic(left, right));
  const deduplicated: ApiDiagnosticResponse[] = [];
  for (let start = 0; start < sorted.length;) {
    const diagnostic = sorted[start]!;
    let end = start + 1;
    while (end < sorted.length && compareApiDiagnostic(diagnostic, sorted[end]!, false) === 0) end++;
    if (end === start + 1) {
      deduplicated.push(diagnostic);
    } else {
      const related = sorted.slice(start, end).flatMap((entry) => entry.relatedInformation ?? [])
        .sort((left, right) => compareApiDiagnostic(left, right));
      const unique = related.filter((entry, index) => index === 0 || compareApiDiagnostic(related[index - 1]!, entry) !== 0);
      deduplicated.push(unique.length === 0 ? diagnostic : { ...diagnostic, relatedInformation: unique });
    }
    start = end;
  }
  return deduplicated;
}
