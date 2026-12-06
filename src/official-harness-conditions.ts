// 官方 compiler runner 条件与诊断收集阶段的共享模型。
//
// CompileFiles 先在进程内设置 NewLine=CRLF（未设置时）、
// SkipDefaultLibCheck=true（未知时）、NoErrorTruncation=true，然后才解析
// TestConfiguration；runner 扩展选项也由 SetOptionsFromTestConfig 直接写入
// 进程内 CompilerOptions。它们不是 CLI argv 的语义来源。没有等价入口时必须
// 记为“条件未还原”，不能让候选吃一个测试器伪造的参数错误。
//
// Beta 与 RC 的源码身份分别固定，调用方不得靠行号、节点 kind 或文件哈希猜版本。

export interface OfficialHarnessSourceAuthority {
  lines: readonly [number, number];
}

export const OFFICIAL_HARNESS_RELEASE_EVIDENCE = {
  beta: {
    runnerCommit: "3e9236361fa97a9e6c685f4833ac457ae2d8c50a",
    source: {
      harnessUtil: {
        path: "tsc/internal/testutil/harnessutil/harnessutil.go",
        blobSha: "3b86a398b281b22be62989d50b91142d78f17a3d",
        fixedDefaults: { lines: [97, 104] as const },
        extendedCompilerOptions: { lines: [287, 307] as const },
        compileFilesWithHost: { lines: [602, 696] as const },
      },
      compilerRunner: {
        path: "tsc/internal/testrunner/compiler_runner.go",
        blobSha: "6f2712632b5b8aa0024cb84eaefe757b6f69af4a",
        entrySelection: { lines: [288, 303] as const },
      },
      program: {
        path: "tsc/internal/compiler/program.go",
        blobSha: "e1bdecf7c79bdcae5cbb61bc79806d3c47108d34",
        suppressOutputPathCheck: { lines: [1377, 1432] as const },
      },
    },
  },
  rc: {
    runnerCommit: "75280642094620aaa7fa01077be1f456d0178655",
    source: {
      harnessUtil: {
        path: "tsc/internal/testutil/harnessutil/harnessutil.go",
        blobSha: "7ef7bfdf647fe60ae491194d30a211ade2845fae",
        fixedDefaults: { lines: [99, 106] as const },
        extendedCompilerOptions: { lines: [290, 310] as const },
        compileFilesWithHost: { lines: [643, 736] as const },
        checkOrderDeclaration: { lines: [368, 394] as const },
        getCheckerDiagnostics: { lines: [738, 780] as const },
        emitInOrder: { lines: [782, 833] as const },
        queryNodes: { lines: [835, 853] as const },
        makeEditorRequests: { lines: [855, 876] as const },
      },
      checkOrderFuzz: {
        path: "tsc/internal/testutil/harnessutil/checkorderfuzz.go",
        blobSha: "24b3770a055d43a1640c3223d2c7cddab307303a",
        basicQueries: { lines: [264, 279] as const },
      },
      compilerRunner: {
        path: "tsc/internal/testrunner/compiler_runner.go",
        blobSha: "8dbdc2623cc36c1179219bb29591915b3be9f256",
        entrySelection: { lines: [311, 336] as const },
      },
      program: {
        path: "tsc/internal/compiler/program.go",
        blobSha: "30dc4829048161f94bc5bc4d01d61be0f7cd7937",
        suppressOutputPathCheck: { lines: [1532, 1587] as const },
      },
    },
  },
} as const;

export type OfficialHarnessRelease = keyof typeof OFFICIAL_HARNESS_RELEASE_EVIDENCE;
export const OFFICIAL_HARNESS_RUNNER_COMMIT = OFFICIAL_HARNESS_RELEASE_EVIDENCE.rc.runnerCommit;
export const OFFICIAL_HARNESS_SOURCE_EVIDENCE = OFFICIAL_HARNESS_RELEASE_EVIDENCE.rc.source;

export type OfficialCompilerOptionTransport =
  | { kind: "cli-argv"; flag: string; value: "string" | "number" | "boolean" | "enum" | "list" }
  | { kind: "unsupported"; observedCode: number };

export interface OfficialRunnerCompilerOption {
  /** CompilerOptions 的 canonical 拼写；TestConfiguration 键按大小写不敏感匹配。 */
  name: string;
  /** 官方 runner 在公开 compiler options 之外额外声明的选项。 */
  source: "official-runner-extended-compiler-option";
  /** 真实固定 CLI 的入口；unsupported 是实际运行固定 tsc 观察到的错误码。 */
  cli: OfficialCompilerOptionTransport;
  /** pinned TS7 async API 的 RawCompilerOptions 字段名，可直接用于 synthetic program。 */
  apiProgramOption: string;
  /**
   * 当前共享 ProjectInput 实际可送达的入口：
   * - files-args：files 调用的 args 可以原样承载；
   * - project-config-only：只能作为原始 tsconfig 内容，不能模拟进程内覆盖；
   * - missing：当前没有 direct-program compilerOptions 通道。
   */
  projectInputEntrypoint: "files-args" | "project-config-only" | "missing";
  /** 官方在进程内如何解释该值。 */
  officialEffect: string;
}

const RUNNER_COMPILER_OPTIONS: readonly OfficialRunnerCompilerOption[] = [
  {
    name: "allowNonTsExtensions",
    source: "official-runner-extended-compiler-option",
    cli: { kind: "unsupported", observedCode: 5025 },
    apiProgramOption: "allowNonTsExtensions",
    projectInputEntrypoint: "missing",
    officialEffect: "允许 Program 把非 TypeScript 扩展名当作源文件；不是公开 tsc CLI 选项。",
  },
  {
    name: "noErrorTruncation",
    source: "official-runner-extended-compiler-option",
    cli: { kind: "cli-argv", flag: "--noErrorTruncation", value: "boolean" },
    apiProgramOption: "noErrorTruncation",
    projectInputEntrypoint: "files-args",
    officialEffect: "官方默认先强制 true，TestConfiguration 随后的显式 false 可覆盖它。",
  },
  {
    name: "suppressOutputPathCheck",
    source: "official-runner-extended-compiler-option",
    cli: { kind: "unsupported", observedCode: 5023 },
    apiProgramOption: "suppressOutputPathCheck",
    projectInputEntrypoint: "missing",
    officialEffect: "跳过输出路径覆盖/冲突检查以及相关 build-info 路径检查；不是公开 tsc CLI 选项。",
  },
  {
    name: "noCheck",
    source: "official-runner-extended-compiler-option",
    cli: { kind: "cli-argv", flag: "--noCheck", value: "boolean" },
    apiProgramOption: "noCheck",
    projectInputEntrypoint: "files-args",
    officialEffect: "跳过 checker；固定 tsc CLI 接受该选项。",
  },
] as const;

export interface MatchedOfficialRunnerCompilerOption extends OfficialRunnerCompilerOption {
  /** TestConfiguration 原值；false 也保留，不能猜测等同省略。 */
  rawValue: string;
}

/**
 * 当前计划把条件送到哪里：
 * - files-cli：现有 ProjectInput.files + argv，只能承载真实 CLI 接受的选项；
 * - project：现有 project 调用只带 configPath，官方 TestConfiguration overlay 无处送达；
 * - direct-program：建议新增的 API synthetic-program 入口，可直接传 RawCompilerOptions。
 */
export type OfficialConditionDestination = "files-cli" | "project" | "direct-program";

export interface OfficialConditionContext {
  destination?: OfficialConditionDestination;
}

export interface OfficialCompilerConditionAssessment {
  status: "ok" | "unsupported";
  /** 本配置实际出现的 runner 扩展 compiler options，按官方声明顺序。 */
  matched: readonly MatchedOfficialRunnerCompilerOption[];
  /** 当前 ProjectInput 无法送达的条件；非空时不得生成可执行输入。 */
  blocked: readonly MatchedOfficialRunnerCompilerOption[];
  /** blocked 非空时固定为 not-run，明确不是候选配置拒绝或候选失败。 */
  candidateDisposition: "eligible" | "not-run";
  /** 可直接交给 ProjectRestoration.reason；ok 时为 null。 */
  reason: string | null;
}

const byLowerName = new Map(RUNNER_COMPILER_OPTIONS.map((option) => [option.name.toLowerCase(), option]));

/** 查 runner 扩展 compiler option；普通 compiler/test harness 配置返回 undefined。 */
export function officialRunnerCompilerOption(name: string): OfficialRunnerCompilerOption | undefined {
  return byLowerName.get(name.toLowerCase());
}

/**
 * 判定一个官方 TestConfiguration 是否能在当前 ProjectInput 下保真执行。
 *
 * 只为固定 runner 额外声明的四个 compiler options 下结论；其他官方选项由
 * case.ts 的现有分类处理。显式 false 同样算“条件出现”：ProjectInput 没有进程内
 * compilerOptions 覆盖字段时，不能悄悄丢掉它并假定编译器默认值等价。
 */
export function assessOfficialCompilerConditions(
  settings: Readonly<Record<string, string>> | ReadonlyMap<string, string>,
  context: OfficialConditionContext = {},
): OfficialCompilerConditionAssessment {
  const destination = context.destination ?? "files-cli";
  const entries = settings instanceof Map ? [...settings.entries()] : Object.entries(settings);
  const present = new Map(entries.map(([name, value]) => [name.toLowerCase(), value]));
  const matched = RUNNER_COMPILER_OPTIONS.flatMap((option) => {
    const value = present.get(option.name.toLowerCase());
    return value === undefined ? [] : [{ ...option, rawValue: value }];
  });
  // direct-program 可把每个值原样送进 synthetic program；files-cli 只能承载真实
  // argv 接受的项；project 调用没有参数或进程内 overlay，TestConfiguration 全部
  // 属于无法送达的条件。
  const blocked = destination === "direct-program" ? [] : matched.filter((option) =>
    destination === "project" || option.projectInputEntrypoint === "missing");
  if (blocked.length === 0) {
    return { status: "ok", matched, blocked, candidateDisposition: "eligible", reason: null };
  }
  const names = blocked.map((option) => `${option.name}=${option.rawValue}`).join(", ");
  return {
    status: "unsupported",
    matched,
    blocked,
    candidateDisposition: "not-run",
    reason:
      `官方运行器条件未还原：${names}。官方 compiler runner 把它们写入进程内 CompilerOptions；` +
      (destination === "project"
        ? "当前 project 调用只带原始 configPath，不能把 TestConfiguration overlay 改写进配置或 argv；"
        : `真实 tsc CLI 分别报 ${blocked.map((option) => option.cli.kind === "unsupported" ? `TS${option.cli.observedCode}` : option.cli.flag).join(" / ")}，当前 ProjectInput 也没有 direct-program compilerOptions 覆盖入口；`) +
      "因此这是测试器未覆盖，不能作为候选配置拒绝或候选失败。",
  };
}

/** 建议的 API synthetic-program 选项；只包含官方 TestConfiguration 中实际出现的值。 */
export function officialRunnerProgramOptions(
  settings: Readonly<Record<string, string>> | ReadonlyMap<string, string>,
): Readonly<Record<string, boolean>> {
  const entries = settings instanceof Map ? [...settings.entries()] : Object.entries(settings);
  const present = new Map(entries.map(([name, value]) => [name.toLowerCase(), value]));
  return Object.fromEntries(RUNNER_COMPILER_OPTIONS.flatMap((option) => {
    const value = present.get(option.name.toLowerCase());
    if (value === undefined) return [];
    if (!/^(?:true|false)$/i.test(value)) throw new Error(`官方运行器条件 ${option.name} 的布尔值无效：${value}`);
    return [[option.apiProgramOption, value.toLowerCase() === "true"] as const];
  }));
}


/**
 * 官方 TestConfiguration 的字符串选项转换为 pinned TS7 synthetic program 的
 * RawCompilerOptions。这里只覆盖 Program 构造所需的标量与列表；未知选项不猜测，
 * 由调用方显式拒绝。枚举值必须用固定 SDK 的数值，字符串会被 Go 后端 panic。
 *
 * CompileFiles 先设置 newLine/skipDefaultLibCheck/noErrorTruncation 的固定默认，
 * 再应用 TestConfiguration；所以这里也从同一组默认值开始，允许显式覆盖。
 */
const PROGRAM_ENUMS = {
  target: { es5: 1, es6: 2, es2015: 2, es2016: 3, es2017: 4, es2018: 5, es2019: 6, es2020: 7, es2021: 8, es2022: 9, es2023: 10, es2024: 11, es2025: 12, es2026: 13, esnext: 99, latest: 99, json: 100 },
  module: { none: 0, commonjs: 1, amd: 2, umd: 3, system: 4, es6: 5, es2015: 5, es2020: 6, es2022: 7, esnext: 99, node16: 100, node18: 101, node20: 102, nodenext: 199, preserve: 200 },
  moduleresolution: { classic: 1, node10: 2, node: 2, node16: 3, nodenext: 99, bundler: 100 },
  moduledetection: { none: 0, auto: 1, legacy: 2, force: 3 },
  newline: { none: 0, crlf: 1, lf: 2 },
  jsx: { none: 0, preserve: 1, react: 2, "react-native": 3, "react-jsx": 4, "react-jsxdev": 5 },
} as const;

const PROGRAM_STRINGS: Readonly<Record<string, string>> = {
  outdir: "outDir", outfile: "outFile", rootdir: "rootDir", declarationdir: "declarationDir",
  tsbuildinfofile: "tsBuildInfoFile", baseurl: "baseUrl", jsxfactory: "jsxFactory",
  jsxfragmentfactory: "jsxFragmentFactory", jsximportsource: "jsxImportSource",
  reactnamespace: "reactNamespace", sourceroot: "sourceRoot", maproot: "mapRoot",
};
const PROGRAM_LISTS: Readonly<Record<string, string>> = {
  lib: "lib", types: "types", typeroots: "typeRoots", rootdirs: "rootDirs",
  modulesuffixes: "moduleSuffixes", customconditions: "customConditions",
};
const PROGRAM_IGNORED = new Set(["filename", "baselinefile", "includebuiltfile", "libfiles", "notypesandsymbols", "fullemitpaths", "reportdiagnostics", "capturesuggestions", "runexternalcode", "usecasesensitivefilenames", "typescriptversion", "noimplicitreferences", "symlink", "link", "currentdirectory"]);

const PROGRAM_BOOLS: Readonly<Record<string, string>> = {
  allowjs: "allowJs", checkjs: "checkJs", strict: "strict",
  strictnullchecks: "strictNullChecks", strictfunctiontypes: "strictFunctionTypes",
  strictbindcallapply: "strictBindCallApply", strictpropertyinitialization: "strictPropertyInitialization",
  strictbuiltiniteratorreturn: "strictBuiltinIteratorReturn", noimplicitany: "noImplicitAny",
  noimplicitthis: "noImplicitThis", alwaysstrict: "alwaysStrict",
  useunknownincatchvariables: "useUnknownInCatchVariables", exactoptionalpropertytypes: "exactOptionalPropertyTypes",
  nouncheckedindexedaccess: "noUncheckedIndexedAccess",
  nopropertyaccessfromindexsignature: "noPropertyAccessFromIndexSignature",
  noimplicitoverride: "noImplicitOverride", nounusedlocals: "noUnusedLocals",
  nounusedparameters: "noUnusedParameters", nofallthroughcasesinswitch: "noFallthroughCasesInSwitch",
  noimplicitreturns: "noImplicitReturns", esmoduleinterop: "esModuleInterop",
  allowsyntheticdefaultimports: "allowSyntheticDefaultImports", skiplibcheck: "skipLibCheck",
  skipdefaultlibcheck: "skipDefaultLibCheck", usedefineforclassfields: "useDefineForClassFields",
  experimentaldecorators: "experimentalDecorators", isolatedmodules: "isolatedModules",
  verbatimmodulesyntax: "verbatimModuleSyntax", erasablesyntaxonly: "erasableSyntaxOnly",
  allowunreachablecode: "allowUnreachableCode", allowunusedlabels: "allowUnusedLabels",
  noresolve: "noResolve", resolvejsonmodule: "resolveJsonModule",
  allowimportingtsextensions: "allowImportingTsExtensions",
  allowarbitraryextensions: "allowArbitraryExtensions",
  nouncheckedsideeffectimports: "noUncheckedSideEffectImports", preservesymlinks: "preserveSymlinks",
  declaration: "declaration", emitdeclarationonly: "emitDeclarationOnly", noemit: "noEmit",
  noemitonerror: "noEmitOnError", incremental: "incremental", composite: "composite",
  declarationmap: "declarationMap", downleveliteration: "downlevelIteration",
  importhelpers: "importHelpers", removecomments: "removeComments", sourcemap: "sourceMap",
  inlinesourcemap: "inlineSourceMap", traceresolution: "traceResolution",
  suppressoutputpathcheck: "suppressOutputPathCheck", allownontsextensions: "allowNonTsExtensions",
  libreplacement: "libReplacement",
  noerrortruncation: "noErrorTruncation", nocheck: "noCheck",
};

/** The pinned Go LibMap accepts names or filenames; use the real filename values. */
function officialLibFileName(value: string): string {
  const name = value.toLowerCase();
  if (name.startsWith("lib.") && name.endsWith(".d.ts")) return name;
  if (name === "es6") return "lib.es2015.d.ts";
  if (name === "es7") return "lib.es2016.d.ts";
  return `lib.${name}.d.ts`;
}

/** Convert TestConfiguration keys to RawCompilerOptions, preserving exact booleans/lists. */
export function officialProgramCompilerOptions(
  settings: Readonly<Record<string, string>> | ReadonlyMap<string, string>,
): Readonly<Record<string, unknown>> {
  const entries = settings instanceof Map ? [...settings.entries()] : Object.entries(settings);
  // CompileFiles' fixed defaults run before TestConfiguration. Explicit values
  // in settings may override them, including noErrorTruncation=false.
  const out: Record<string, unknown> = { newLine: 1, skipDefaultLibCheck: true, noErrorTruncation: true };
  for (const [rawName, rawValue] of entries) {
    const name = rawName.toLowerCase();
    const value = rawValue.trim();
    if (name === "filename" || PROGRAM_IGNORED.has(name)) continue;
    const enumValues = PROGRAM_ENUMS[name as keyof typeof PROGRAM_ENUMS];
    if (enumValues !== undefined) {
      const numeric = enumValues[value.toLowerCase() as keyof typeof enumValues];
      if (numeric === undefined) throw new Error(`官方 program 选项 ${rawName} 的值无法转换：${rawValue}`);
      out[name === "newline" ? "newLine" : name] = numeric;
      continue;
    }
    const stringName = PROGRAM_STRINGS[name];
    if (stringName !== undefined) { out[stringName] = value; continue; }
    const listName = PROGRAM_LISTS[name];
    if (listName !== undefined) {
      const values = value.split(",").map((item: string) => item.trim());
      out[listName] = listName === "lib"
        ? values.filter(Boolean).map((item: string) => officialLibFileName(item))
        : values.filter(Boolean);
      continue;
    }
    const canonical = PROGRAM_BOOLS[name];
    if (canonical !== undefined) {
      if (!/^(?:true|false)$/i.test(value)) throw new Error(`官方 program 布尔选项 ${rawName} 的值无效：${rawValue}`);
      out[canonical] = value.toLowerCase() === "true";
      continue;
    }
    throw new Error(`官方 program 选项 ${rawName} 尚未映射到 RawCompilerOptions`);
  }
  return out;
}

export type OfficialDiagnosticGroup =
  | "config-file"
  | "program"
  | "syntactic"
  | "semantic"
  | "global"
  | "declaration"
  | "suggestion";

export interface OfficialDiagnosticPassPlan {
  stage: "pre-emit" | "post-emit";
  /** 按 Go 源码 append 顺序；最终会整体 SortAndDeduplicate。 */
  groups: readonly OfficialDiagnosticGroup[];
}

export interface OfficialDiagnosticCollectionPlan {
  /** compileFilesWithHost 无条件保留语法与语义两组，不存在“看到语法就停”的分支。 */
  collectSemanticAfterSyntactic: true;
  /** 这是官方 in-process Program 口径，不等同于固定 tsc CLI 的提前停止口径。 */
  cliSemanticGating: false;
  /** pre/post 是两次独立 createProgram；pre 强制 traceResolution=false。 */
  programCreation: "independent-pre-post";
  /** Emit 在 post Program 上、post 诊断之前执行。 */
  emitOn: "post-emit";
  passes: readonly [OfficialDiagnosticPassPlan, OfficialDiagnosticPassPlan];
  sortAndDeduplicate: true;
  /** 两遍各自 SortAndDeduplicate 后比较数量；相等时始终取 post。 */
  countComparison: "sorted-deduplicated-count";
  equalCountSelection: "post-emit";
  /** post-emit 诊断数不同时，官方取较短一侧并追加一条计数差异诊断。 */
  countMismatch: "shorter-pass-plus-ad-hoc-diagnostic";
  /** 以上均为所选固定版本 compileFilesWithHost 的直接行为。 */
  authority: OfficialHarnessSourceAuthority;
}

/**
 * 固定 runner 的诊断收集计划。
 *
 * `emitDeclarations` 使用 CompilerOptions.GetEmitDeclarations() 的结果，而不是当前
 * 适配器自行推导的 declaration/noEmit 条件；`captureSuggestions` 由
 * HarnessOptions.CaptureSuggestions 控制。
 */
export function officialDiagnosticCollectionPlan(options: {
  emitDeclarations: boolean;
  captureSuggestions?: boolean;
}, release: OfficialHarnessRelease = "rc"): OfficialDiagnosticCollectionPlan {
  const captureSuggestions = options.captureSuggestions ?? false;
  const pre: OfficialDiagnosticPassPlan = {
    stage: "pre-emit",
    groups: [
      "config-file", "program", "syntactic", "semantic", "global",
      ...(captureSuggestions ? ["suggestion" as const] : []),
      ...(options.emitDeclarations ? ["declaration" as const] : []),
    ],
  };
  const post: OfficialDiagnosticPassPlan = {
    stage: "post-emit",
    groups: [
      "config-file", "program", "syntactic", "semantic", "global",
      ...(options.emitDeclarations ? ["declaration" as const] : []),
      ...(captureSuggestions ? ["suggestion" as const] : []),
    ],
  };
  return {
    collectSemanticAfterSyntactic: true,
    cliSemanticGating: false,
    programCreation: "independent-pre-post",
    emitOn: "post-emit",
    passes: [pre, post],
    sortAndDeduplicate: true,
    countComparison: "sorted-deduplicated-count",
    equalCountSelection: "post-emit",
    countMismatch: "shorter-pass-plus-ad-hoc-diagnostic",
    authority: OFFICIAL_HARNESS_RELEASE_EVIDENCE[release].source.harnessUtil.compileFilesWithHost,
  };
}

export type OfficialCheckOrder = "default" | "reverse" | "isolated" | "typesfirst" | "editorfirst";

export interface OfficialCheckOrderExecutionAssessment {
  rawValue: string | null;
  order: OfficialCheckOrder | "invalid";
  status: "eligible" | "uncovered";
  candidateDisposition: "eligible" | "not-run";
  /** RC runner 对诊断与 emit 的实际要求；无效值没有执行计划。 */
  behavior: { diagnostics: string; emit: string } | null;
  reason: string | null;
}

const CHECK_ORDER_BEHAVIOR = {
  default: {
    diagnostics: "按 Program 默认顺序取 semantic，再取 global",
    emit: "对整个 post Program 普通 emit",
  },
  reverse: {
    diagnostics: "过滤 SkipTypeChecking 后按反向文件顺序逐文件取 semantic，最后取 global，并在组内排序去重",
    emit: "outFile/noEmitOnError 时普通 emit；否则按全部 Program 文件的反向顺序逐文件普通 emit 并合并结果",
  },
  isolated: {
    diagnostics: "过滤 SkipTypeChecking 后按文件顺序各建全新 Program，取该文件 semantic 与 global，并在组内排序去重",
    emit: "outFile/noEmitOnError 时普通 emit；否则按文件顺序各建全新 Program 并逐文件普通 emit",
  },
  typesfirst: {
    diagnostics: "反向文件、反向节点先查询 type/symbol/contextual type/resolved signature，再取全 Program semantic/global",
    emit: "emit 前重复相同逐节点查询，然后对整个 post Program 普通 emit",
  },
  editorfirst: {
    diagnostics: "反向文件依次查询每个参数的 signature help、全文件 inlay hints、反向名称 hover，再取 semantic/global",
    emit: "emit 前重复相同编辑器查询，然后对整个 post Program 普通 emit",
  },
} as const;

/** Non-default RC orders stay uncovered until both their query and emit semantics are proven. */
export function assessOfficialCheckOrderExecution(rawValue: string | null): OfficialCheckOrderExecutionAssessment {
  const normalized = rawValue === null ? "default" : rawValue.trim().toLowerCase();
  if (!Object.hasOwn(CHECK_ORDER_BEHAVIOR, normalized)) {
    return { rawValue, order: "invalid", status: "uncovered", candidateDisposition: "not-run", behavior: null,
      reason: `官方运行器条件 @checkOrder 的值无效：${rawValue ?? ""}` };
  }
  const order = normalized as OfficialCheckOrder;
  const behavior = CHECK_ORDER_BEHAVIOR[order];
  if (order === "default") {
    return { rawValue, order, status: "eligible", candidateDisposition: "eligible", behavior, reason: null };
  }
  const limitation = order === "editorfirst"
    ? "当前公开 async API 没有交付这组完整编辑器查询"
    : order === "typesfirst"
      ? "当前尚未证明公开 Checker 与 Go GetTypeCheckerForFile/SkipTypeChecking 的逐文件语义及完整节点序列等价"
      : "当前 async API 没有普通 Emit(TargetSourceFiles) 入口；强制 selected-files emit 会忽略原编译选项，不能替代";
  return {
    rawValue, order, status: "uncovered", candidateDisposition: "not-run", behavior,
    reason: `官方运行器条件 @checkOrder=${rawValue} 尚未保真执行：诊断要求${behavior.diagnostics}；emit 要求${behavior.emit}。${limitation}，因此本案未覆盖，不按默认 Program 运行。`,
  };
}

/**
 * 当前最小接线：official-project-suite 在生成 ProjectInput 前按默认
 * files-cli destination 评估；不可送达时直接返回 ProjectRestoration.status =
 * "uncovered"。direct-program 和 successor 的接线只换 destination，判定语义不变。
 *
 * 后续完整接入点（不在本切片改动）：
 * 1. ProjectInput 增加 direct-program compilerOptions/programOptions 字段；
 *    files 调用的 API 路径把它传给 createSnapshot.createPrograms.compilerOptions。
 *    CLI 路径绝不把该字段编码成 argv。
 * 2. 新增 official-program 诊断策略；在此策略下 syntactic 非空仍请求 semantic，
 *    并按 officialDiagnosticCollectionPlan 处理声明/建议诊断。
 * 3. CLI 没有等价入口时，assessOfficialCompilerConditions 返回 unsupported；
 *    必须记为输入未还原，不能执行候选并记配置拒绝。
 */
export const OFFICIAL_HARNESS_ADAPTER_ADVICE = {
  minimumWiring: "assessOfficialCompilerConditions before ProjectInput; uncovered on unsupported",
  directProgramOptionsField: "programOptions",
  cliProjectionOfProgramOptions: "forbidden",
  diagnosticPolicy: "official-program",
  currentAdaptersMismatch: "syntactic errors suppress semantic diagnostics (CLI-compatible, not official-runner-compatible)",
} as const;
