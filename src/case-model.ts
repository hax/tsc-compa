// 官方 compiler/conformance 用例的保真模型与官方 runner 条件。
//
// 这不新增一种用例格式：源文本仍以 microsoft/TypeScript 固定提交里的
// `@filename` / `@fileName` 指令为准。这里只把官方 runner（固定提交
// 3e9236361fa97a9e6c685f4833ac457ae2d8c50a 的 tsc/internal/testrunner）
// 已明确的行为显式建模，供 opt-in 的 runner 接线使用。

export interface OfficialEmbeddedConfig {
  /** 项目根相对 POSIX 路径，例如 `tsconfig.json` 或 `src/tsconfig.json`。 */
  path: string;
  /** 原始文本，不解析、不展开 extends、不补默认值。 */
  text: string;
}

/**
 * 官方 inventory 的一条记录。`source` 是 corpus（tests/cases）相对路径。
 * `configuration` 只用于稳定展示 ID；真正执行时传 `configurationOptions`。
 * Map 是官方 `TestConfiguration` 的键值集合；键保留官方写法，值保留原始串。
 */
export type OfficialConfigurationOptions = Readonly<Record<string, string>> | ReadonlyMap<string, string>;

export interface OfficialInventoryEntry {
  source: string;
  configuration: string | null;
  configurationOptions?: OfficialConfigurationOptions;
}

export interface OfficialOverlayOption {
  /** 官方测试配置的原始写法；不是原始 tsconfig 的键。 */
  rawName: string;
  /** 官方解析时使用的小写键。 */
  name: string;
  /** 原样保留的配置值，包括逗号、`*`、`-` 等语法。 */
  value: string;
}

export type OfficialCheckOrder = "default" | "reverse" | "isolated" | "typesfirst" | "editorfirst";

export interface OfficialCheckOrderCondition {
  rawValue: string | null;
  order: OfficialCheckOrder;
  requiresNonDefaultExecution: boolean;
}

export interface OfficialHarnessCondition {
  /**
   * 官方 runner 的 `@noImplicitReferences` 配置值。官方代码只判断
   * `configuration["noimplicitreferences"] != ""`，因此 `false` 也会触发
   * “只编译最后文件”。这是运行器条件，不是编译器默认值。
   */
  noImplicitReferences: boolean;
  rawNoImplicitReferences: string | null;
  /**
   * 显式配置优先；否则报告最后文件内容触发的条件。没有触发时为 null。
   */
  source: "noImplicitReferences" | "last-file-require" | "last-file-reference-path" | null;
  compileLastFileOnly: boolean;
  /** 查询与 emit 顺序属于 runner；非默认顺序不能按普通 Program 执行。 */
  checkOrder: OfficialCheckOrderCondition;
  /** 官方 CompileFiles 固定设置的基线条件，不是编译器默认值。 */
  fixed: {
    newLine: "crlf";
    skipDefaultLibCheck: true;
    noErrorTruncation: true;
  };
}

export interface OfficialCompilerRunnerPlan {
  /** 项目根相对工作目录；默认 `.src`，显式 `@currentDirectory` 在此模型中重基。 */
  cwd: string;
  /** 交给检查器的入口文件（项目根相对）；嵌入配置存在时不使用。 */
  rootFiles: readonly string[];
  /** 官方 runner 的 otherFiles 分区。 */
  otherFiles: readonly string[];
  /** 原始嵌入配置；官方只识别 tsconfig.json / jsconfig.json。 */
  embeddedConfig: OfficialEmbeddedConfig | null;
  /** Original case files and links, before support-library relocation. */
  fixtureFiles: Readonly<Record<string, string>>;
  fixtureLinks: Readonly<Record<string, string>>;
  /** Exact original unit bytes, base64, for the pinned invalid-UTF-8 shape only. */
  fixtureBytes?: Readonly<Record<string, string>>;
  /**
   * 官方 runner 在发现输入文件含 `/.lib/` 时挂载的固定测试库。
   * 项目输入不能携带绝对虚拟路径，因此计划显式记录重基到 `.lib` 的结果；
   * 只有可核实映射到固定 `testdata/tests/lib` 文件时才非 null。
   */
  testLib: {
    /** 官方虚拟路径根。 */
    officialRoot: "/.lib";
    /** ProjectInput 中的重基目录。 */
    projectRoot: ".lib";
    /** 挂载的声明文件数。 */
    fileCount: number;
    /** 逐处重写的 triple-slash 路径引用，供审计。 */
    rewrites: readonly {
      file: string;
      reference: string;
      projectReference: string;
    }[];
  } | null;
  /** 顶层官方测试配置，按出现顺序保留。 */
  overlayOptions: readonly OfficialOverlayOption[];
  /**
   * 官方 compiler runner 的顶层测试配置并非 CLI，而是在进程内叠加到已解析
   * 编译选项上。把每条标量配置编码为真实 `--name value` 参数只是 CLI 入口
   * 的近似还原；“unrepresentable” 表示不能安全编码。
   */
  overlayEncoding: "none" | "cli-args" | "unrepresentable";
  /** 传入的官方 configurationOptions 被直接采用，不自行展开。 */
  overlayVariantCount: 1;
  /**
   * 运行器固定在编译选项上的基线条件。原始 tsconfig 不含它们，ProjectInput
   * 也没有进程内 covered options 字段；direct-program 操作需在首次执行后叠加。
   */
  normalizedHarnessOptions: {
    applyBeforeProgram: true;
    overridesEmbeddedConfig: false;
  };
  harness: OfficialHarnessCondition;
  symlinks: readonly { path: string; target: string }[];
  /** 无法安全还原的官方条件；非空时整个 runner plan 不能执行。 */
  unsupported: readonly string[];
  /** 已识别但不属于输入还原的官方指令；比较层必须显式忽略或另行处理。 */
  unmapped: readonly string[];
  /** 记录入口语义来自官方 compiler runner，避免把 overlay 冒充原始 CLI。 */
  invocationSource: "official-compiler-runner";
}

export interface OfficialCompilerCaseSource {
  /** corpus 相对路径，例如 `compiler/foo.ts`。 */
  sourceId: string;
  /** 官方 inventory 的记录名。只用于结果关联，不参与源文件选择。 */
  configuration?: string | null;
  /** 原始用例文本；给了它就不再读取 `corpusPath`。 */
  text?: string;
  /**
   * Exact source bytes for the pinned invalid-UTF-8 single-unit shape. When
   * present, `text` must be the same bytes' lossy UTF-8 decoding used only to
   * recover the official runner directives; it is never the Program input.
   */
  bytes?: Uint8Array;
  /** 可选 corpus 根；用于读取 `sourceId`，绝对路径不会进入 ProjectInput。 */
  corpusPath?: string;
  /**
   * 可选固定 `testdata/tests/lib` 目录。输入文件含 `/.lib/` 时，官方 runner
   * 会挂载该目录；缺省或路径不在固定检出中时，相关实例记为未覆盖，不生成
   * 看起来像候选缺文件的 TS6053 输入。
   */
  libDir?: string;
  /**
   * 官方 inventory 已经选定的 configuration options map。支持普通对象或
   * Map<string,string>。传入时按原样覆盖同名的顶层 `@` 指令；不自行展开多值。
   */
  configurationOptions?: OfficialConfigurationOptions;
  /** The pinned Program supplies its options separately; do not encode test directives as CLI argv. */
  runnerProvidesProgramOptions?: boolean;
  /** Restore the embedded config-parse tree without projecting its in-process invocation to CLI. */
  restoreEmbeddedInput?: boolean;
  /** This adapter keeps the official virtual root, including absolute `/.lib` references. */
  preserveVirtualRoot?: boolean;
}

export type RestoreOfficialCompilerCaseResult =
  | {
      status: "ok";
      id: string;
      configuration: string | null;
      project: import("./project-input.ts").ProjectInput;
      runner: OfficialCompilerRunnerPlan;
    }
  | {
      status: "unsupported";
      id: string;
      configuration: string | null;
      reason: string;
      details: readonly string[];
    };
