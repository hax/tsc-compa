// tsc-compa 共享类型：用例、诊断、编译选项、适配器结果与协议荷载。
//
// 设计约束：本仓库不绑定任何实现。适配器可以把实现包成进程内的 API、
// 每案起一次的 CLI，或者下面协议定义的批量进程（推荐）。

import type { ProjectInput } from "./project-input.ts";
import type { ApiDiagnosticResponse } from "./adapters/ts7-api.ts";

export type Severity = "error" | "warning";

export interface DiagnosticPosition { line: number; col: number }

export interface MessageChain {
  text: string;
  children?: MessageChain[];
  code?: number;
  category?: number;
  attributes?: Record<string, unknown>;
}

export interface RelatedDiagnostic {
  file?: string;
  line?: number;
  col?: number;
  width?: number;
  end?: DiagnosticPosition;
  code?: number;
  category?: number;
  message: string;
  messageChain?: MessageChain | null;
  attributes?: Record<string, unknown>;
  raw?: unknown;
}

/**
 * 诊断。位置是「用例内相对路径 + 0-based 行列」；宽度只有部分实现给得出
 * （tsc CLI 不给），比较时宽度缺失即跳过宽度比较。message 为可选。
 */
export interface Diagnostic {
  file?: string;
  line?: number;
  col?: number;
  /** null: the checker confirmed there is no source position; omitted: not available. */
  location?: null;
  code: number;
  /** TypeScript DiagnosticCategory: Warning=0, Error=1, Suggestion=2, Message=3. */
  category?: number;
  severity?: Severity;
  /**
   * 主诊断的标记跨度，单位与 col 相同（UTF-16 code unit）。CLI 文本没有范围时
   * 不填；不能用 end - start 之外的字节偏移冒充。
   */
  width?: number;
  /** 0-based UTF-16 position, including spans crossing line boundaries. */
  end?: DiagnosticPosition;
  message?: string;
  /** 结构化消息链。undefined = 接口未提供；null = 明确无链。 */
  messageChain?: MessageChain | null;
  /** 结构化 related info，顺序保留。undefined = 未提供；[] = 明确为空。 */
  related?: RelatedDiagnostic[];
  /** 实现返回的其他结构化属性（source、reportsUnnecessary 等）。未提供为 undefined。 */
  attributes?: Record<string, unknown>;
  /** 实现原始诊断对象（仅留存诊断采集问题，不参与比较）。 */
  raw?: unknown;
  /**
   * 该诊断的完整文本块（首行 + 缩进阐述/related 续行），换行归一为 LF，
   * 不包含空行、计时或调试日志。undefined = 未提供；空串只用于显式空块。
   * 严格比较的「完整诊断输出」使用完整诊断流，见 CaseOutcome.fullText。
   */
  fullText?: string;
}

/** 用例里的一个虚拟文件。 */
export interface CaseFile {
  path: string;
  text: string;
}

export type OptionValue = boolean | string | string[];

/**
 * 一条编译选项。name 用 tsc 的 canonical 拼写（如 strictNullChecks），
 * 便于适配器把它翻译成自己的接受方式。
 */
export interface CompilerOption {
  name: string;
  value: OptionValue;
}

export type CompilerOptions = CompilerOption[];

/** 交给适配器的一个用例。 */
export interface CaseInput {
  /** 用例在语料内的相对路径（`tests/cases/` 之后的部分）。 */
  id: string;
  files: CaseFile[];
  /** 有效编译选项：case 指令按官方语义覆盖默认值之后的结果。 */
  options: CompilerOptions;
  /** 由 options 归一出的 tsc 风格命令行参数（不含文件路径）。 */
  args: string[];
}

export type CandidateProcessFailure =
  | { kind: "deadline"; errorCode: "ETIMEDOUT"; signal: "SIGTERM" | "SIGKILL" }
  | { kind: "deadline"; errorCode: "ETIMEDOUT"; signal: null; exitCode: number }
  | { kind: "signal"; signal: string }
  | { kind: "exit"; exitCode: number };

/** A batch peer's declaration, not proof of diagnostic fields or gate eligibility. */
export interface AdapterCapabilities {
  readonly supportsOptions: boolean;
  readonly supportedOptions: readonly string[];
  readonly responseFields: readonly string[];
  readonly version: string;
}

export type OptionNegotiation = "pending" | "legacy" | "negotiated" | "failed";

export interface OptionRejection {
  kind: "unsupported-option" | "unsupported-value" | "unrecognized-argument";
  source: "preflight" | "worker" | "unchecked-result";
  reason: string;
  /** Omitted if the peer did not identify an option and it cannot be inferred unambiguously. */
  option?: CompilerOption;
  /** Wire evidence as sent, even when an effective option can be inferred. */
  args: string[];
  options: CompilerOptions;
  errorCode?: string;
}

/** Independent file-inclusion evidence from a verified --explainFiles section. */
export interface FileExplanationEntry {
  file: string;
  reasons: readonly string[];
}

export interface FileExplanationEvidence {
  files: readonly FileExplanationEntry[];
}

export type FileExplanationStatus = "equal" | "different" | "uncovered";

/** Per-case assertion result for --explainFiles, separate from diagnostics. */
export interface FileExplanationComparison {
  status: FileExplanationStatus;
  official: FileExplanationEvidence | null;
  candidate: FileExplanationEvidence | null;
  reason?: string;
}

export type OutcomeStatus = "ok" | "skip" | "crash" | "timeout";

/** Exact argv the adapter handed to the child process, after all preparation. */
export interface PreparedInvocationEvidence {
  executable: string;
  args: readonly string[];
  cwd: string;
}

/** Per-case diagnostic and additional invocation assertions. */
export interface CaseAssertions {
  diagnostics: "pass" | "fail" | "unknown" | "not-compared";
  fileExplanation: "equal" | "different" | "uncovered" | "not-requested";
  pipeColor?: FileExplanationStatus;
  moduleResolution?: FileExplanationStatus;
  /** Overall assertion verdict; a verified extra assertion can fail independently. */
  verdict: "pass" | "fail" | "unknown";
  /** True only when every requested assertion was actually compared. */
  complete: boolean;
}

/** A native CLI rejection with no TypeScript diagnostic code. */
export interface CliConfigurationRejection {
  kind: "cli-option-error";
  message: string;
}

/** 适配器对一个用例的答复。非 ok 状态按 SKIP 分类统计，不进入兼容性分母。 */
export interface CaseOutcome {
  id: string;
  status: OutcomeStatus;
  diagnostics: Diagnostic[];
  /** Whether the checker was invoked, if not implied by its result. */
  executed?: boolean;
  /** Exact child argv, recorded by the executor after invocation preparation. */
  preparedInvocation?: PreparedInvocationEvidence;
  /**
   * The selected invocation could not be bound to the prepared argv (for
   * example --explainFiles was dropped). This is a harness/call gap, not a
   * candidate assertion result.
   */
  invocationIssue?: string;
  /** Independent --explainFiles evidence, when the invocation requested it. */
  fileExplanation?: FileExplanationEvidence;
  /** The checker reported a configuration rejection; compare to the reference before treating it as incompatibility. */
  disposition?: "configuration-rejected";
  configurationRejection?: CliConfigurationRejection;
  skipReason?: string;
  message?: string;
  optionRejection?: OptionRejection;
  /** Evidence from the per-case subprocess, not inferred from diagnostic text. */
  processFailure?: CandidateProcessFailure;
  /** Ordered query groups from both completed Program passes. */
  programEvidence?: {
    pre: readonly ProgramGroupReceipt[];
    post: readonly ProgramGroupReceipt[];
    /** Per-case interned SDK responses; exact final raw objects are referenced, not copied. */
    rawDiagnostics: readonly ProgramRawDiagnosticReceipt[];
    /** Only SDK library paths actually named by this case's diagnostic responses. */
    sdkLibraryFiles: readonly string[];
    postEmit: ProgramEmitReceipt;
    preDistinct: number;
    postDistinct: number;
    selected: "pre-emit" | "post-emit";
    diagnosticsSha256: string;
    delivery?: {
      vfsSha256: string;
      pre: ProgramPassReceipt;
      post: ProgramPassReceipt;
    };
  };
  /**
   * 完整诊断输出流（严格比较的 output 字段）：
   * - 与 official `.errors.txt` 摘要区同口径：按输出顺序拼接每条诊断的
   *   首行（用例内相对路径 + 1-based 行列 + severity + TS码 + message）和
   *   该诊断的缩进续行；
   * - 只含诊断摘要，不含 `====` 后的源码标注、空行、--extendedDiagnostics
   *   计时或其他调试日志；
   * - 行尾统一 LF，行内空白/续行顺序原样；
   * - `""` = 已成功取得输出且明确没有诊断；`undefined` = 未提供，不能当作空。
   *
   * 非 pretty CLI 的解析结果符合此契约；official-baseline 的完整文件包含
   * 源码标注，只提供摘要子串（`summaryBlockOf`），标注部分不可得。
   */
  fullText?: string;
  /** 进程原始退出码；null = 进程被信号终止/没有退出码；undefined = 未采集。 */
  exitCode?: number | null;
  /**
   * 实现自报的检查耗时（毫秒，可选）：性能附录的 Check 相位口径。
   * 只有能给出 `--extendedDiagnostics` 类相位数据的适配器才填；
   * 缺失时性能附录退回 wall − 空程序基线的降级口径。
   */
  checkMs?: number;
  /** 实现原始输出的可保留附件（stdout/stderr），用于诊断采集问题，不参与比较。 */
  rawOutput?: { stdout?: string; stderr?: string };
}

/** Ordered SDK response group belonging to the enclosing pre/post Program delivery. */
export interface ProgramGroupReceipt {
  group: string;
  count: number;
  sha256: string;
  /** Order and duplicates matter before canonical sorting/deduplication. */
  diagnosticIndices: readonly number[];
}

export type ProgramRawDiagnosticReceipt =
  | { actualIndex: number }
  | { diagnostic: ApiDiagnosticResponse };

/** Emit completion and its returned diagnostics, not emitted-file compatibility evidence. */
export interface ProgramEmitReceipt {
  completed: true;
  emitSkipped?: boolean;
  count: number;
  sha256: string;
  diagnosticIndices: readonly number[];
}

export interface ProgramPassReceipt {
  id: string;
  snapshotId: number;
  /** Full case tree at the pinned SDK's outgoing JSON-RPC boundary. */
  wireVfsSha256?: string;
  cwd: string;
  roots: readonly string[];
  requestedOptionsSha256: string;
  observedOptionsSha256: string;
  observedRootHashes: Readonly<Record<string, string>>;
  /** Actual loaded case-owned source paths from this Program's getSourceFileNames(). */
  loadedOwnedFiles?: readonly string[];
  /** Actual SDK getSourceFile text hashes for those paths only, not unread files or host SDK libraries. */
  observedOwnedFileHashes?: Readonly<Record<string, string>>;
  /** Only present when this pass consumed an adapter-owned raw-byte source. */
  rawByteTransport?: {
    kind: "adapter-owned-host-mount";
    /** Exact pinned SDK and native backend identities checked before delivery. */
    sdkSha256: string;
    nativeSha256: string;
    /** One host mount, keyed by its verified virtual source path. */
    mounts: Readonly<Record<string, { host: true }>>;
    /** Full request digest including the exact temporary host mount. */
    requestSha256: string;
  };
  /** Exact unit bytes read from this pass's native SourceFile response. */
  rawByteReceipts?: Readonly<Record<string, {
    sha256: string;
    size: number;
    /** Pinned SDK's native 128-bit source content hash (hex). */
    contentHash?: string;
  }>>;
}

export interface ToolIdentity {
  path: string;
  version: string | null;
  sha256: string | null;
  native?: { path: string; sha256: string | null };
  embeddedTypeScript?: string;
  sdk?: { module: string; path: string; version: string; sha256: string };
  /**
   * Present when the candidate ran with an explicit default-lib delivery beside
   * a copied native binary. The manifest is hash-bound to the pinned runner's
   * synthetic library text; this never claims the npm package ships those files.
   */
  fixtureLibs?: {
    manifestSha256: string;
    syntheticLibSha256: string;
    delivered: number;
    sourceNativeSha256: string;
    wrapperSha256: string;
  };
}

/**
 * 适配器接口。
 *
 * - per-case：每个用例单独起进程（v0 的逐案 CLI 适配器）；
 * - batch：一个进程消费多个用例，见 adapters/batch.ts 的 NDJSON 协议（推荐）；
 * - api：实现本身是 JS/TS，进程内调用。
 */
export interface Adapter {
  readonly name: string;
  readonly kind: "per-case" | "batch" | "api";
  /** 是否接受逐案选项；批量协商结果为对端声明，不等于门禁授信。 */
  readonly supportsOptions: boolean;
  readonly capabilities?: AdapterCapabilities;
  readonly optionNegotiation?: OptionNegotiation;
  /** Self-reported peer identity, separate from binary provenance. */
  readonly batchImplementation?: Readonly<{ name?: string; version?: string }>;
  /** 适配器自行选择后端时，提供与启动参数相同的工具来源。 */
  readonly toolIdentity?: ToolIdentity;
  /**
   * supportsOptions=false 时实现实际采用的选项。只用于「刻意对齐」
   * 的冒烟模式（--mode fixed），这种模式的结果不能作为兼容性结论。
   */
  readonly fixedOptions?: CompilerOptions;
  /**
   * The adapter can execute ProjectInput.program (API synthetic program with
   * in-process compiler options). CLI adapters and adapters without a verified
   * Project-diagnostic contract must leave this false.
   */
  readonly supportsProgramInput?: boolean;
  init?(): Promise<void>;
  check(input: CaseInput): Promise<CaseOutcome>;
  checkProject?(id: string, input: ProjectInput): Promise<CaseOutcome>;
  close?(): Promise<void>;
}
