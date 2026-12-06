// 官方 TypeScript 7.1 async API 的项目输入适配器。
//
// 调用方交付完整项目树、工作目录和原始调用；适配器只为该次调用创建一个
// 独立快照，把文件树交给官方 createSnapshot({ fileSystem, openProjects })，
// 让检查器自行读取 tsconfig、extends/include 和入口文件。适配器不展开配置、
// 不根据目录猜文件，也不把 CLI 参数改写成配置。
//
// 本模块的执行核心同时供 ts7-api 与 tsrs-async 使用。cli 调用（包括 -p、
// --build、watch 等）只能由真正的 CLI 执行；async 路径明确返回 executed:false
// 的 skip，交给 runner 另选 CLI。

import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, isAbsolute, join, posix, relative, resolve, sep } from "node:path";
import type {
  ApiClientLike,
  ApiDiagnosticResponse,
  ApiFormatHost,
  ApiProgramLike,
} from "./ts7-api.ts";
import { isVirtualDrivePath, programRawByteFiles, projectUsesVirtualDrive, validateProjectInput, type ProjectInput } from "../project-input.ts";
import { sha256 } from "../provenance.ts";
import { programReceiptHash, programWireOptions, programOwnedSourceLookup, virtualProgramPath } from "../program-receipt.ts";
import { extractPinnedSourceFileBytes, pinnedSourceFileContentHash, pinnedTs7RawByteTransport, type RawByteTransportIdentity, type Ts71RawByteRelease } from "../program-byte-receipt.ts";
import type { CaseOutcome, Diagnostic, DiagnosticPosition, MessageChain, ProgramPassReceipt, RelatedDiagnostic } from "../types.ts";

export interface ProjectApiSnapshotLike {
  readonly id?: number;
  getProjects(): readonly ProjectApiProjectLike[];
  /** Present for snapshots created with createPrograms; order matches the request. */
  operation?: { createdPrograms?: readonly ApiProgramLike[] };
  getConfiguredProject?(configFileName: string): ProjectApiProjectLike | undefined;
  getProject?(id: string): ProjectApiProjectLike | undefined;
  dispose(): Promise<void> | void;
}

export interface ProjectApiProjectReference {
  readonly path: string;
  readonly originalPath?: string;
  readonly circular?: boolean;
}

export interface ProjectApiProjectLike {
  readonly configFileName?: string;
  readonly currentDirectory: string;
  readonly parsedCommandLine: {
    readonly fileNames: readonly string[];
    readonly errors: readonly ApiDiagnosticResponse[];
    readonly options?: Record<string, unknown>;
    readonly projectReferences?: readonly ProjectApiProjectReference[];
  };
  readonly program: ApiProgramLike;
}

export interface ProjectBuildOrchestratorLike {
  build(project?: string): Promise<{ status: number; diagnostics?: readonly ApiDiagnosticResponse[] }>;
  buildReferences(project: string): Promise<{ status: number; diagnostics?: readonly ApiDiagnosticResponse[] }>;
  dispose(): Promise<void> | void;
}

export interface ProjectApiClientLike extends ApiClientLike {
  createSnapshot(params: {
    fileSystem?: RequestFileSystemLike;
    openProjects?: readonly string[];
    createPrograms?: readonly {
      rootFiles: readonly string[] | null;
      compilerOptions: Record<string, unknown>;
      options?: {
        projectReferences?: readonly ProjectApiProjectReference[];
        configFileParsingDiagnostics?: readonly ApiDiagnosticResponse[];
      };
    }[];
    openFiles?: readonly string[];
    ensurePrograms?: boolean;
  }): Promise<ProjectApiSnapshotLike>;
  createBuildOrchestrator?(rootNames: readonly string[] | null, options: { cwd?: string }): Promise<ProjectBuildOrchestratorLike>;
}

export interface RequestFileSystemLike {
  kind: "full" | "layer" | "snapshot";
  files: Record<string, string>;
  symlinks?: Record<string, { target: string; host?: boolean }>;
}

export type ProjectAsyncModule = {
  API?: new (options: { cwd: string; tsserverPath?: string }) => ProjectApiClientLike;
  formatDiagnostics?: ApiDiagnosticFormatter;
};

export type ApiDiagnosticFormatter = (
  diagnostics: readonly ApiDiagnosticResponse[],
  host: ApiFormatHost,
) => string;

export interface ProjectExecutionOptions {
  /** 虚拟文件系统构造器；默认官方 `createFileSystemWithLib`。 */
  createFileSystem?: (files: readonly (readonly [string, string])[], options: { symlinks?: Record<string, { target: string; host?: boolean }> }) => RequestFileSystemLike;
  formatter?: ApiDiagnosticFormatter;
  /** Exact files from the candidate SDK's declaration-library directory. */
  sdkLibraryFiles?: readonly string[];
  tempPrefix?: string;
  /**
   * Stable virtual root shared by program snapshots. Synthetic project cwd is
   * the API session's `--cwd`, so the session must be started at
   * `<programRoot>/<input.cwd>`. Without it official Program execution is an
   * explicit gap rather than running at the host cwd.
   */
  programRoot?: string;
  /** Required exact API session cwd for official synthetic Programs (manifest cwd). */
  programCwd?: string;
  /** Internal cancellation: remove per-case temporary state after a deadline. */
  signal?: AbortSignal;
  /** Set only by a built-in adapter that has verified the pinned SDK/backend. */
  allowRawByteTransport?: boolean;
  /** Explicit SDK/wire-layout version; never inferred from a node kind or digest. */
  rawByteRelease?: Ts71RawByteRelease;
}

export interface ProjectAsyncOptions extends ProjectExecutionOptions {
  name?: string;
  /** 官方 async 模块；默认 `typescript-7-1/async`。 */
  moduleName?: string;
  /** 启动 API 后端的模块宿主 cwd；默认 process.cwd()。 */
  apiCwd?: string;
  /** 传给 API 的 tsserverPath；TSRS 会显式给原生后端。 */
  tsserverPath?: string;
  timeoutMs?: number;
  /** 注入 API（单元测试/宿主集成）。 */
  api?: ProjectApiClientLike;
  apiFactory?: () => Promise<ProjectApiClientLike>;
  /** Whether this adapter owns the API; injected clients default to host-owned. */
  ownApi?: boolean;
  /** Recreate an owned SDK or a fresh factory transport after timeout/death. */
  recreateOnTimeout?: boolean;
  /** False when the host owns the API lifecycle (e.g. Ts7ApiAdapter sharing its session). */
  manageApi?: boolean;
  /** Shared owner must invalidate its cache before this adapter can reacquire a session. */
  retireApi?: (api: ProjectApiClientLike) => Promise<void> | void;
}


interface ApiWritableLike {
  end(): void;
  destroyed?: boolean;
  write?: (...args: any[]) => boolean;
  on?(event: string, listener: (...args: any[]) => void): unknown;
}

interface ApiProcessLike {
  stdin?: ApiWritableLike | null;
  pid?: number;
  exitCode?: number | null;
  signalCode?: NodeJS.Signals | null;
  once?(event: string, listener: (...args: any[]) => void): unknown;
  removeListener?(event: string, listener: (...args: any[]) => void): unknown;
  kill?(signal?: NodeJS.Signals): boolean;
  unref?(): void;
}

interface ApiClientInternals extends ProjectApiClientLike {
  client?: {
    sendRequestWithTiming?(type: { method: string }, params: unknown): Promise<unknown>;
    process?: ApiProcessLike | null;
    closed?: boolean;
    connection?: { dispose(): void; onClose?(listener: () => void): { dispose(): void }; onDispose?(listener: () => void): { dispose(): void } };
  };
}

/** Observe the pinned SDK after createSnapshot preparation and before JSON-RPC send. */
async function observeSnapshotRequest<T>(api: ProjectApiClientLike, observe: (value: unknown) => void, run: () => Promise<T>): Promise<T> {
  const client = (api as ApiClientInternals).client;
  const send = client?.sendRequestWithTiming;
  if (client === undefined || send === undefined) return run();
  const own = Object.getOwnPropertyDescriptor(client, "sendRequestWithTiming");
  const wrapped: typeof send = function (type, params) {
    if (type.method === "createSnapshot") observe(params);
    if (type.method === "batchRequests" && typeof params === "object" && params !== null && "requests" in params && Array.isArray(params.requests)) {
      for (const request of params.requests) if (request?.method === "createSnapshot") observe(request.params);
    }
    return send.call(client, type, params);
  };
  client.sendRequestWithTiming = wrapped;
  try { return await run(); }
  finally {
    if (client.sendRequestWithTiming === wrapped) {
      if (own === undefined) delete client.sendRequestWithTiming;
      else Object.defineProperty(client, "sendRequestWithTiming", own);
    }
  }
}
const DEFAULT_TEMP_PREFIX = "tsc-compa-project-async-";
const DEFAULT_TIMEOUT_MS = 30_000;
const EXIT_EVIDENCE_GRACE_MS = 100;
const PATH_OPTIONS = new Set([
  "baseUrl",
  "declarationDir",
  "generateCpuProfile",
  "generateTrace",
  "outDir",
  "outFile",
  "rootDir",
  "tsBuildInfoFile",
]);
const PATH_LIST_OPTIONS = new Set(["rootDirs", "typeRoots"]);
const CLI_ONLY_FLAGS = new Map<string, string>([
  ["--project", "--project"],
  ["-p", "--project"],
  ["--build", "--build"],
  ["-b", "--build"],
  ["--watch", "--watch"],
  ["-w", "--watch"],
  ["--init", "--init"],
  ["--showconfig", "--showConfig"],
  ["--listfilesonly", "--listFilesOnly"],
  ["--help", "--help"],
  ["-h", "--help"],
  ["--version", "--version"],
  ["-v", "--version"],
]);

function invocationFlag(args: readonly string[]): string | undefined {
  for (const arg of args) {
    const key = arg.split("=", 1)[0]!.toLowerCase();
    const flag = CLI_ONLY_FLAGS.get(key);
    if (flag !== undefined) return flag;
  }
  return undefined;
}

/** 把共享校验后的 project-root-relative path 解析到本次调用独占的临时根下。 */
function rootedPath(root: string, path: string): string {
  const normalized = posix.normalize(path.replaceAll("\\", "/"));
  if (normalized === ".." || normalized.startsWith("../") || isAbsolute(normalized)) {
    throw new Error(`项目路径越出项目根：${path}`);
  }
  return normalized === "." ? root : join(root, normalized);
}

function insideRoot(root: string, file: string): boolean {
  const rel = relative(root, file);
  return rel.length > 0 && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/** 共享校验已拒绝绝对 target 和 root escape；这里只把链接目录相对 target 映射到 VFS。 */
function symlinkTarget(root: string, link: string, target: string): string {
  const resolved = resolve(posix.dirname(link), target);
  if (!insideRoot(root, resolved)) throw new Error(`符号链接目标越出项目根：${link} -> ${target}`);
  return resolved;
}

function projectRelative(root: string, file: string): string | undefined {
  const absolute = isAbsolute(file) ? resolve(file) : resolve(root, file);
  const rel = relative(root, absolute);
  if (rel.length === 0 || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return undefined;
  return rel.split(sep).join("/");
}

/** Exact virtual roots keep the leading slash in diagnostics and options. */
function exactVirtualRoot(root: string): boolean {
  return resolve(root) === resolve("/");
}

/** Resolve project paths while preserving the canonical `/` virtual root. */
function anchoredPath(root: string, path: string): string {
  if (exactVirtualRoot(root)) return virtualProgramPath(path);
  if (isVirtualDrivePath(path)) throw new Error("盘符路径需要完整的官方虚拟根");
  return rootedPath(root, path);
}

/** Enumerate only actual SDK declaration files, not arbitrary host directories. */
export function sdkLibraryFiles(directory: string): readonly string[] {
  const root = realpathSync(directory);
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /^lib(?:\.[a-z0-9._-]+)?\.d\.ts$/i.test(entry.name))
    .map((entry) => join(root, entry.name));
}

/** Use the official SDK's own library mount selection, not a harness path. */
export async function officialSdkLibraryFiles(): Promise<readonly string[]> {
  const { createFileSystemWithLib } = await import("typescript-7-1/fs");
  const mounts = createFileSystemWithLib([]).symlinks ?? {};
  return Object.keys(mounts).filter(isAbsolute).flatMap(sdkLibraryFiles);
}

/** Project identity wins; SDK files get a stable namespace, never a host path. */
export function diagnosticFileIdentity(root: string, file: string, knownLibraries: readonly string[] = []): string | undefined {
  // The SDK's bundled URI is an alias for its known lib directory. Do not
  // treat arbitrary URIs as relative project files or trust basename alone.
  if (file.startsWith("bundled:///libs/")) {
    const name = file.slice("bundled:///libs/".length);
    return knownLibraries.some((library) => basename(library) === name) ? `sdk-lib/${name}` : undefined;
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(file) && !/^[a-z]:[\\/]/i.test(file)) return undefined;
  if (isVirtualDrivePath(file)) return exactVirtualRoot(root) ? file : undefined;
  const absolute = resolve(file);
  if (exactVirtualRoot(root) && knownLibraries.some((library) => resolve(library) === absolute)) {
    return `sdk-lib/${basename(absolute)}`;
  }
  const projectFile = projectRelative(root, file);
  if (projectFile !== undefined) return projectFile;
  return knownLibraries.some((library) => resolve(library) === absolute) ? `sdk-lib/${basename(absolute)}` : undefined;
}

function pathOption(value: unknown, root: string): unknown {
  return typeof value === "string" ? (isAbsolute(value) ? value : resolve(root, value)) : value;
}

function rebaseOptions(options: Record<string, unknown> | undefined, root: string): Record<string, unknown> {
  if (options === undefined) return {};
  const out: Record<string, unknown> = { ...options };
  for (const key of PATH_OPTIONS) out[key] = pathOption(out[key], root);
  for (const key of PATH_LIST_OPTIONS) {
    const value = out[key];
    if (Array.isArray(value)) out[key] = value.map((item) => pathOption(item, root));
  }
  return out;
}

function endPositionOf(d: ApiDiagnosticResponse): DiagnosticPosition | undefined {
  const end = d.endPosition;
  if (end === undefined) return undefined;
  if (!Number.isSafeInteger(end.line) || !Number.isSafeInteger(end.character)) return undefined;
  if (end.line < 0 || end.character < 0) return undefined;
  return { line: end.line, col: end.character };
}

function sameLineWidth(d: ApiDiagnosticResponse): number | undefined {
  const start = d.startPosition;
  const end = d.endPosition;
  if (start === undefined || end === undefined) return undefined;
  if (!Number.isSafeInteger(start.line) || !Number.isSafeInteger(start.character) ||
      !Number.isSafeInteger(end.line) || !Number.isSafeInteger(end.character)) return undefined;
  if (start.line !== end.line || end.character < start.character) return undefined;
  return end.character - start.character;
}

function attributesOf(d: ApiDiagnosticResponse): Record<string, unknown> {
  const attributes: Record<string, unknown> = {};
  if (d.source !== undefined && d.source.length > 0) attributes.source = d.source;
  if (d.reportsUnnecessary !== undefined) attributes.reportsUnnecessary = d.reportsUnnecessary;
  if (d.reportsDeprecated !== undefined) attributes.reportsDeprecated = d.reportsDeprecated;
  return attributes;
}

function mapChain(d: ApiDiagnosticResponse, root: string): MessageChain {
  return {
    text: projectText(root, d.text),
    code: d.code,
    category: d.category,
    attributes: attributesOf(d),
    children: d.messageChain?.map((child) => mapChain(child, root)) ?? [],
  };
}

function mapMessageChain(d: ApiDiagnosticResponse, root: string): MessageChain | null {
  const children = d.messageChain?.map((child) => mapChain(child, root)) ?? [];
  if (children.length === 0) return null;
  return { text: projectText(root, d.text), code: d.code, category: d.category, attributes: attributesOf(d), children };
}

function flattenMessage(d: ApiDiagnosticResponse, newLine: string, indent = 0): string {
  const pad = indent > 0 ? newLine + "  ".repeat(indent) : "";
  return `${pad}${d.text}` + (d.messageChain?.map((child) => flattenMessage(child, newLine, indent + 1)).join("") ?? "");
}

function mapRelated(d: ApiDiagnosticResponse, root: string, knownLibraries: readonly string[]): RelatedDiagnostic {
  const out: RelatedDiagnostic = {
    message: projectText(root, flattenMessage(d, "\n")),
    category: d.category,
    messageChain: mapMessageChain(d, root),
    attributes: attributesOf(d),
    raw: d,
  };
  if (typeof d.fileName === "string" && d.fileName.length > 0) {
    const file = diagnosticFileIdentity(root, d.fileName, knownLibraries);
    if (file !== undefined) out.file = file;
  }
  if (d.startPosition !== undefined && Number.isSafeInteger(d.startPosition.line) && Number.isSafeInteger(d.startPosition.character) &&
      d.startPosition.line >= 0 && d.startPosition.character >= 0) {
    out.line = d.startPosition.line;
    out.col = d.startPosition.character;
  }
  const end = endPositionOf(d);
  if (end !== undefined) out.end = end;
  const width = sameLineWidth(d);
  if (width !== undefined) out.width = width;
  if (typeof d.code === "number") out.code = d.code;
  return out;
}

function categoryName(category: number): string {
  switch (category) {
    case 0: return "warning";
    case 1: return "error";
    case 2: return "suggestion";
    case 3: return "message";
    default: return `category-${category}`;
  }
}

function severityOf(category: number): Diagnostic["severity"] | undefined {
  return category === 0 ? "warning" : category === 1 ? "error" : undefined;
}

/** 与 TS7 `formatDiagnostics` 的纯文本分支同形。 */
function fallbackFormatDiagnostics(diagnostics: readonly ApiDiagnosticResponse[], host: ApiFormatHost): string {
  const newLine = host.getNewLine();
  return diagnostics.map((d) => {
    const message = flattenMessage(d, newLine);
    const prefix = `${categoryName(d.category)} ${d.source || "TS"}${d.code}: ${message}${newLine}`;
    if (d.fileName === undefined || d.startPosition === undefined) return prefix;
    return `${d.fileName}(${d.startPosition.line + 1},${d.startPosition.character + 1}): ${prefix}`;
  }).join("");
}

function stripTrailingNewline(text: string): string {
  return text.endsWith("\n") ? text.slice(0, -1) : text;
}

/** Keep compiler messages environment-independent; raw diagnostics retain the original text. */
function projectText(root: string, text: string): string {
  if (exactVirtualRoot(root)) return text;
  const prefix = root.endsWith(sep) ? root : `${root}${sep}`;
  return text.split(prefix).join("");
}

export function mapDiagnostic(d: ApiDiagnosticResponse, root: string, raw: ApiDiagnosticResponse, knownLibraries: readonly string[]): Diagnostic {
  const file = typeof d.fileName === "string" && d.fileName.length > 0 ? diagnosticFileIdentity(root, d.fileName, knownLibraries) : undefined;
  const start = d.startPosition;
  const hasPosition = start !== undefined && Number.isSafeInteger(start.line) && Number.isSafeInteger(start.character) &&
    start.line >= 0 && start.character >= 0;
  const out: Diagnostic = {
    ...(file === undefined ? {} : { file }),
    ...(hasPosition ? { line: start.line, col: start.character } : { location: null }),
    code: d.code,
    category: d.category,
    ...(severityOf(d.category) === undefined ? {} : { severity: severityOf(d.category) }),
    message: projectText(root, d.text),
    messageChain: mapMessageChain(d, root),
    related: (d.relatedInformation ?? []).map((related) => mapRelated(related, root, knownLibraries)),
    attributes: attributesOf(d),
    raw,
  };
  const end = endPositionOf(d);
  if (end !== undefined) out.end = end;
  const width = sameLineWidth(d);
  if (width !== undefined) out.width = width;
  return out;
}

export function formatBlock(d: ApiDiagnosticResponse, root: string, formatter: ApiDiagnosticFormatter, host: ApiFormatHost): string {
  const formatted = projectText(root, stripTrailingNewline(formatter([d], host)));
  // At the canonical root, the diagnostic message must retain absolute module
  // specifiers such as `/foo`; only the leading virtual path of the location
  // line is project-relative.
  if (!exactVirtualRoot(root) || typeof d.fileName !== "string" || !d.fileName.startsWith("/")) return formatted;
  const file = d.fileName;
  return formatted
    .replaceAll(`${file}(`, `${file.slice(1)}(`)
    .replaceAll(`${file}:`, `${file.slice(1)}:`);
}

function configRejected(parsedErrors: readonly ApiDiagnosticResponse[], configDiagnostics: readonly ApiDiagnosticResponse[]): boolean {
  return [...parsedErrors, ...configDiagnostics].some((d) => d.category === 1);
}

function mergeDiagnostics(...groups: readonly (readonly ApiDiagnosticResponse[])[]): ApiDiagnosticResponse[] {
  return groups.flatMap((group) => [...group]);
}

/** Collect config/global/syntactic first; follow the CLI and stop before semantic on syntax errors. */
export async function collectProgramDiagnostics(program: ApiProgramLike): Promise<readonly ApiDiagnosticResponse[]> {
  const [programDiagnostics, globalDiagnostics, configDiagnostics, syntacticDiagnostics] = await Promise.all([
    program.getProgramDiagnostics(),
    program.getGlobalDiagnostics(),
    program.getConfigFileParsingDiagnostics?.() ?? Promise.resolve([]),
    program.getSyntacticDiagnostics(),
  ]);
  const semanticDiagnostics = syntacticDiagnostics.length > 0 ? [] : await program.getSemanticDiagnostics();
  return mergeDiagnostics(programDiagnostics, globalDiagnostics, configDiagnostics, syntacticDiagnostics, semanticDiagnostics);
}

export function projectInvocationSkip(input: ProjectInput): string | undefined {
  if (input.invocation.kind === "cli") {
    const flag = invocationFlag(input.invocation.args);
    return flag === undefined
      ? "Project async API 未执行 CLI 参数调用；请由 runner 选择 CLI"
      : `Project async API 未执行 CLI-only 调用 ${flag}；请由 runner 选择 CLI`;
  }
  if (input.invocation.kind === "files") {
    const flag = invocationFlag(input.invocation.args);
    if (flag !== undefined) return `Project async API 未执行 CLI-only 调用 ${flag}；请由 runner 选择 CLI`;
    if (input.invocation.args.length > 0) {
      return "Project async API 不把 files 调用的 CLI 参数解释成 harness 直接入口；请由 runner 选择 CLI";
    }
  }
  return undefined;
}

export function isProjectApi(api: ApiClientLike): api is ProjectApiClientLike {
  return typeof (api as Partial<ProjectApiClientLike>).createSnapshot === "function";
}

/** Go CompilerOptions.GetEmitDeclarations: declaration || composite. */
function declarationRequested(options: Record<string, unknown> | undefined): boolean {
  return options?.declaration === true || options?.composite === true;
}

async function collectDeclarationDiagnostics(program: ApiProgramLike, options: Record<string, unknown> | undefined,
  early: readonly ApiDiagnosticResponse[], semantic: readonly ApiDiagnosticResponse[]) {
  if (!declarationRequested(options)) return [];
  const noEmit = options?.noEmit === true;
  const noEmitOnError = options?.noEmitOnError === true;
  if ((noEmit || noEmitOnError) && (early.length > 0 || semantic.length > 0)) return [];
  return program.getDeclarationDiagnostics();
}


/** Execute an official two-Program input while the caller owns the API session. */
export async function executeOfficialProgramInput(
  api: ProjectApiClientLike,
  id: string,
  input: ProjectInput,
  options: ProjectExecutionOptions = {},
): Promise<CaseOutcome> {
  if (input.program === undefined) {
    return { id, status: "skip", diagnostics: [], executed: false, skipReason: "缺少 official-program 输入" };
  }
  if (input.invocation.kind !== "files") {
    return { id, status: "skip", diagnostics: [], executed: false,
      skipReason: "official Program 需要 files 入口；project 调用尚未取得等价 Program 选项" };
  }
  const validation = validateProjectInput(input);
  if (!validation.ok) {
    return { id, status: "skip", diagnostics: [], executed: false,
      skipReason: `项目输入无效：${validation.issues.map((issue) => `${issue.code}: ${issue.message}`).join("; ")}` };
  }
  if (options.programRoot === undefined) {
    return { id, status: "skip", diagnostics: [], executed: false,
      skipReason: "official Program 需要固定虚拟根与匹配的 API --cwd；当前适配器未配置 programRoot" };
  }
  const root = resolve(options.programRoot);
  if (!exactVirtualRoot(root) && projectUsesVirtualDrive(input)) {
    return { id, status: "skip", diagnostics: [], executed: false, skipReason: "盘符路径需要完整的官方虚拟根" };
  }
  const cwdRoot = exactVirtualRoot(root)
    ? (input.cwd === "." ? "/" : resolve("/", input.cwd))
    : rootedPath(root, input.cwd);
  const fixedCwd = options.programCwd;
  if (fixedCwd !== undefined && resolve(fixedCwd) !== cwdRoot) {
    return { id, status: "skip", diagnostics: [], executed: false,
      skipReason: `official Program 的 API --cwd 与用例 cwd 不一致（${fixedCwd} != ${cwdRoot}）；需要按 cwd 独立会话` };
  }
  type ProgramPass = { program: ApiProgramLike; dispose(): Promise<void> | void; receipt?: ProgramPassReceipt };
  const aborted = () => options.signal?.aborted === true;
  let prePass: ProgramPass | undefined;
  let postPass: ProgramPass | undefined;
  let executed = false;
  let rawScratch: string | undefined;
  const removeRawScratch = (): void => {
    if (rawScratch === undefined) return;
    try { rmSync(rawScratch, { recursive: true, force: true }); } catch {}
    rawScratch = undefined;
  };
  options.signal?.addEventListener("abort", removeRawScratch, { once: true });
  try {
    const files = new Map<string, string>();
    const symlinks: Record<string, { target: string; host?: boolean }> = {};
    const rawPaths = new Set(programRawByteFiles(input).map((file) => virtualProgramPath(file.path)));
    for (const file of input.files) {
      const path = anchoredPath(root, file.path);
      if (file.kind === "symlink") symlinks[path] = { target: symlinkTarget(root, path, file.target) };
      else if (!rawPaths.has(path)) files.set(path, file.text);
    }
    const rootFileNames = input.invocation.files.map((file) => anchoredPath(root, file));
    const rawUnits = programRawByteFiles(input);
    let rawTransport: RawByteTransportIdentity | undefined;
    if (rawUnits.length > 0) {
      if (rawUnits.length !== 1) throw new Error("当前只承认一个已核实的 official raw-byte 单元");
      if (options.allowRawByteTransport !== true || options.rawByteRelease === undefined) {
        throw new Error("当前 API 传输不是已核实的 TS7 SDK/原生后端，或缺少显式版本声明，拒绝 raw-byte 交付");
      }
      const raw = rawUnits[0]!;
      rawTransport = pinnedTs7RawByteTransport(options.rawByteRelease);
      if (rawTransport === undefined) throw new Error("当前后端不是已核实的指定 TS7 SDK/原生后端，拒绝 raw-byte 交付");
      if (options.createFileSystem !== undefined || options.sdkLibraryFiles === undefined) {
        throw new Error("raw-byte 交付只适用于内置官方 fs 与已核实的 SDK 声明库");
      }
      const virtualRawPath = anchoredPath(root, raw.path);
      if (!rootFileNames.includes(virtualRawPath)) throw new Error("raw-byte 单元不是 Program 入口");
      if (Object.keys(symlinks).length > 0) throw new Error("raw-byte 交付暂不与其他符号链接组合");
      // Keep the host mount target realpath-stable so the pinned SDK does not
      // observe a different spelling of the same adapter-owned file.
      rawScratch = mkdtempSync(join(tmpdir(), `${options.tempPrefix ?? DEFAULT_TEMP_PREFIX}raw-bytes-`));
      const scratchRoot = realpathSync(rawScratch);
      const hostFile = join(scratchRoot, "source");
      const bytes = Buffer.from(raw.contentBase64, "base64");
      writeFileSync(hostFile, bytes, { flag: "wx", mode: 0o600 });
      const hostSha256 = sha256(bytes);
      const verifyHost = () => sha256(readFileSync(hostFile)) === hostSha256;
      if (!verifyHost()) throw new Error("raw-byte 临时文件写入后摘要不一致");
      // Keep the text copy out of the VFS; the single adapter-owned host mount
      // is the source of bytes for the pinned backend.
      // The only host:true mount is this adapter-owned path at the verified
      // virtual root. The caller never supplies a host path or a mount target.
      symlinks[virtualRawPath] = { target: hostFile, host: true } as never;
      if (!verifyHost()) throw new Error("raw-byte 临时文件在交付前被修改");
    }
    const fsOptions = Object.keys(symlinks).length === 0 ? {} : { symlinks };
    const fileSystem = options.createFileSystem
      ? options.createFileSystem([...files], fsOptions)
      : (await import("typescript-7-1/fs")).createFileSystemWithLib([...files], fsOptions);
    if (fileSystem.kind !== "full") throw new Error("official Program requires an isolated full VFS");
    const deliveredVfs = (fs = fileSystem) => programReceiptHash({ files: fs.files,
      symlinks: Object.fromEntries(Object.entries(fs.symlinks ?? {}).filter(([, link]) => !("host" in link && link.host === true))
        .map(([path, link]) => [path, link.target])) });
    const vfsSha256 = deliveredVfs();
    const fullRequestVfsSha256 = programReceiptHash(fileSystem);
    // Ownership comes from the case, not the SDK's loaded file list or a host mount.
    const ownedSource = programOwnedSourceLookup(Object.fromEntries(files),
      Object.fromEntries(Object.entries(symlinks).map(([path, link]) => [path, link.target])), input.program.caseSensitive ?? true);
    const sourceKey = (path: string) => input.program?.caseSensitive === false ? path.toLowerCase() : path;
    const sdkFiles = new Set((options.sdkLibraryFiles ?? []).map(sourceKey));
    // Synthetic Program project directory is the SDK session cwd, not a
    // compilerOptions.cwd field (which RawCompilerOptions does not have).
    //
    // compileFilesWithHost does not create both Programs up front: post exists
    // only after the pre diagnostics have been collected. Create two ordered
    // snapshots on the same full VFS to preserve that boundary.
    const createProgram = async (compilerOptions: Readonly<Record<string, unknown>>): Promise<ProgramPass> => {
      if (aborted()) throw new Error("official Program 请求已取消");
      const requested = { rootFiles: rootFileNames, compilerOptions: programWireOptions(compilerOptions, cwdRoot) };
      const sentTrees: (string | undefined)[] = [];
      let rawRequestSha256: string | undefined;
      const programSnapshot = await observeSnapshotRequest(api, (params) => {
        const wire = (params as { fileSystem?: RequestFileSystemLike } | undefined)?.fileSystem;
        sentTrees.push(wire?.kind === "full" && programReceiptHash(wire) === fullRequestVfsSha256 ? deliveredVfs(wire) : undefined);
        if (rawUnits.length > 0 && wire?.kind === "full" && programReceiptHash(wire) === fullRequestVfsSha256) {
          rawRequestSha256 = programReceiptHash(wire);
        }
      }, () => api.createSnapshot({ fileSystem, createPrograms: [requested], ensurePrograms: true }));
      executed = true;
      if (aborted()) {
        try { await programSnapshot.dispose(); } catch {}
        throw new Error("official Program 请求已取消");
      }
      const created = programSnapshot.operation?.createdPrograms;
      if (created === undefined || created.length !== 1 || created[0] === undefined) {
        try { await programSnapshot.dispose(); } catch {}
        throw new Error("official Program snapshot 没有返回一个 createdProgram");
      }
      const program = created[0] as ApiProgramLike & { id?: string; getSourceFile?(path: string): Promise<{ text: string } | undefined>; getSourceFileNames?(): Promise<readonly string[]> };
      try {
        if (vfsSha256 !== deliveredVfs()) throw new Error("official Program VFS changed during delivery");
        const project = program.id === undefined ? undefined : programSnapshot.getProject?.(program.id);
        let receipt: ProgramPassReceipt | undefined;
        if (project !== undefined && program.id !== undefined && programSnapshot.id !== undefined && program.getSourceFile !== undefined && program.getSourceFileNames !== undefined) {
          const loadedOwnedFiles: string[] = [];
          const observedOwnedFileHashes: Record<string, string> = {};
          const rawSources = new Map<string, { text: string }>();
          const hashesByKey = new Map<string, string>();
          const hashesByOwnedPath = new Map<string, string>();
          // One enumeration per pass, then one cached SDK read per distinct loaded
          // owned source. Never fetch SDK libraries, unknown files, or unread fixtures.
          for (const name of await program.getSourceFileNames()) {
            if (aborted()) throw new Error("official Program 请求已取消");
            const owned = ownedSource(name);
            if (sdkFiles.has(sourceKey(name)) || owned === undefined) continue;
            const path = isVirtualDrivePath(name) ? name : resolve(name);
            if (hashesByKey.has(sourceKey(path))) continue;
            const source = await program.getSourceFile(name);
            if (source === undefined) throw new Error(`official Program 没有返回已加载用例文件：${name}`);
            rawSources.set(sourceKey(path), source);
            const hash = sha256(source.text);
            loadedOwnedFiles.push(path);
            observedOwnedFileHashes[path] = hash;
            hashesByKey.set(sourceKey(path), hash);
            hashesByOwnedPath.set(sourceKey(owned.path), hash);
          }
          const observedRootHashes = Object.fromEntries(project.parsedCommandLine.fileNames.flatMap((path) => {
            const owned = ownedSource(path);
            const hash = owned === undefined ? undefined : hashesByOwnedPath.get(sourceKey(owned.path));
            return hash === undefined ? [] : [[path, hash]];
          }));
          let rawByteReceipts: NonNullable<ProgramPassReceipt["rawByteReceipts"]> | undefined;
          if (rawUnits.length > 0) {
            const rawPath = rawUnits[0]!.path;
            const virtualRawPath = anchoredPath(root, rawPath);
            const source = rawSources.get(sourceKey(virtualRawPath)) ?? await program.getSourceFile(virtualRawPath);
            if (source === undefined) throw new Error("official Program 没有返回 raw-byte 单元");
            const captured = options.rawByteRelease === undefined ? undefined : extractPinnedSourceFileBytes(source, options.rawByteRelease);
            if (captured === undefined) throw new Error("无法从已核实的 SDK SourceFile 读取原始字节");
            if (captured.length !== rawUnits[0]!.size || sha256(captured) !== rawUnits[0]!.sha256) {
              throw new Error("official Program 的 SourceFile 原始字节与输入不一致");
            }
            rawByteReceipts = { [virtualRawPath]: {
              sha256: sha256(captured), size: captured.length,
              ...(pinnedSourceFileContentHash(source) === undefined ? {} : { contentHash: pinnedSourceFileContentHash(source)! }),
            } };
          }
          receipt = { id: program.id, snapshotId: programSnapshot.id, cwd: project.currentDirectory, roots: project.parsedCommandLine.fileNames,
            ...(sentTrees.length === 1 && sentTrees[0] !== undefined ? { wireVfsSha256: sentTrees[0] } : {}),
            requestedOptionsSha256: programReceiptHash(requested.compilerOptions),
            observedOptionsSha256: programReceiptHash(project.parsedCommandLine.options ?? {}), observedRootHashes,
            loadedOwnedFiles, observedOwnedFileHashes,
            ...(rawTransport === undefined || rawRequestSha256 === undefined ? {} : {
              rawByteTransport: {
                kind: "adapter-owned-host-mount" as const, sdkSha256: rawTransport.sdkSha256, nativeSha256: rawTransport.nativeSha256,
                mounts: Object.fromEntries(rawUnits.map((file) => [anchoredPath(root, file.path), { host: true as const }])),
                requestSha256: rawRequestSha256,
              },
            }),
            ...(rawByteReceipts === undefined ? {} : { rawByteReceipts }) };
        }
        return { program, dispose: () => programSnapshot.dispose(), receipt };
      } catch (error) {
        try { await programSnapshot.dispose(); } catch {}
        throw error;
      }
    };
    const formatter = options.formatter ?? fallbackFormatDiagnostics;
    const host: ApiFormatHost = {
      getCurrentDirectory: () => root,
      getCanonicalFileName: (fileName) => api.getCanonicalFileName?.(fileName) ?? fileName,
      getNewLine: () => "\n",
    };
    const { executeOfficialProgramCase, officialProgramSource, officialPostProgramSource } = await import("../official-program.ts");
    const outcome = await executeOfficialProgramCase(id, input, {
      pre: async () => {
        prePass = await createProgram(input.program!.preCompilerOptions);
        if (aborted()) throw new Error("official Program 请求已取消");
        return officialProgramSource(prePass.program);
      },
      post: async () => {
        if (aborted()) throw new Error("official Program 请求已取消");
        postPass = await createProgram(input.program!.compilerOptions);
        if (prePass !== undefined && postPass.program === prePass.program) {
          throw new Error("official Program 需要两个独立 Program，不能复用同一个 program");
        }
        return officialPostProgramSource(postPass.program);
      },
    }, {
      emitDeclarations: declarationRequested(input.program.compilerOptions),
      captureSuggestions: input.program.captureSuggestions === true,
      ...(options.signal === undefined ? {} : { signal: options.signal }),
      mapDiagnostic: (d: ApiDiagnosticResponse, raw: ApiDiagnosticResponse) => {
        const mapped = mapDiagnostic(d, root, raw, options.sdkLibraryFiles ?? []);
        mapped.fullText = formatBlock(d, root, formatter, host);
        return mapped;
      },
      formatDiagnostic: (d: ApiDiagnosticResponse) => formatBlock(d, root, formatter, host),
    });
    return {
      id,
      status: outcome.status,
      diagnostics: outcome.diagnostics,
      executed,
      ...(outcome.evidence.pre.groups.length === 0 || outcome.evidence.post.groups.length === 0 ? {} : {
        programEvidence: {
          ...(await import("../program-phase-evidence.ts")).programPhaseEvidence(outcome.evidence, outcome.diagnostics, options.sdkLibraryFiles ?? []),
          preDistinct: outcome.evidence.pre.sortedDeduplicatedCount, postDistinct: outcome.evidence.post.sortedDeduplicatedCount,
          selected: outcome.evidence.selectedPass, diagnosticsSha256: sha256(JSON.stringify(outcome.diagnostics)),
          ...(prePass?.receipt === undefined || postPass?.receipt === undefined ? {} : {
            delivery: { vfsSha256, pre: prePass.receipt, post: postPass.receipt },
          }),
        },
      }),
      ...(outcome.fullText === undefined ? {} : { fullText: outcome.fullText }),
      ...(outcome.skipReason === undefined ? {} : { skipReason: outcome.skipReason }),
      ...(outcome.message === undefined ? {} : { message: outcome.message }),
      ...(outcome.evidence.countMismatch !== null ? {
        message: `${outcome.message ?? ""} pre=${outcome.evidence.countMismatch.pre} post=${outcome.evidence.countMismatch.post}`.trim(),
      } : {}),
    };
  } catch (error) {
    const failure = backendDeath(api, id);
    if (failure !== undefined) return failure;
    const message = error instanceof Error ? error.message : String(error);
    return { id, status: "skip", diagnostics: [], executed,
      skipReason: executed
        ? `official Program 诊断阶段失败：${message}`
        : "official Program 执行前失败",
      message };
  } finally {
    // Dispose post before pre to mirror reverse creation order. Both snapshots
    // shared the same full VFS; neither owns the virtual root itself.
    for (const pass of [postPass, prePass]) {
      if (pass === undefined) continue;
      try { await pass.dispose(); } catch {}
    }
    options.signal?.removeEventListener("abort", removeRawScratch);
    removeRawScratch();
  }
}

/** Execute one project input with an existing async API instance. One snapshot per call. */
export async function executeProject(
  api: ProjectApiClientLike,
  id: string,
  input: ProjectInput,
  options: ProjectExecutionOptions = {},
): Promise<CaseOutcome> {
  const invocationSkip = projectInvocationSkip(input);
  if (invocationSkip !== undefined) {
    return { id, status: "skip", diagnostics: [], executed: false, skipReason: invocationSkip };
  }
  if (input.invocation.kind === "files" && input.invocation.files.length === 0) {
    return {
      id, status: "skip", diagnostics: [], executed: false,
      skipReason: "Project async API 的 files 调用没有可检查的文件",
    };
  }

  const validation = validateProjectInput(input);
  if (!validation.ok) {
    const details = validation.issues.map((issue) => `${issue.code}: ${issue.message}`).join("; ");
    return {
      id, status: "skip", diagnostics: [], executed: false,
      skipReason: `项目输入无效：${details}`,
    };
  }

  const root = mkdtempSync(join(tmpdir(), options.tempPrefix ?? DEFAULT_TEMP_PREFIX));
  let snapshot: ProjectApiSnapshotLike | null = null;
  let executed = false;
  const cleanup = () => rmSync(root, { recursive: true, force: true });
  options.signal?.addEventListener("abort", cleanup, { once: true });
  try {
    const cwdRoot = rootedPath(root, input.cwd);
    const files = new Map<string, string>();
    const symlinks: Record<string, { target: string }> = {};
    for (const file of input.files) {
      const path = rootedPath(root, file.path);
      if (file.kind === "symlink") {
        symlinks[path] = { target: symlinkTarget(root, path, file.target) };
      } else {
        files.set(path, file.text);
      }
    }
    const fsOptions = Object.keys(symlinks).length === 0 ? {} : { symlinks };
    const fileSystem = options.createFileSystem
      ? options.createFileSystem([...files], fsOptions)
      : (await import("typescript-7-1/fs")).createFileSystemWithLib([...files], fsOptions);

    let configPath: string | undefined;
    if (input.invocation.kind === "project") {
      configPath = rootedPath(root, input.invocation.configPath);
      snapshot = await api.createSnapshot({ fileSystem, openProjects: [configPath], ensurePrograms: true });
    } else if (input.invocation.kind === "files") {
      // files.kind is harness-selected direct roots, not a CLI invocation. Any
      // real CLI args were rejected above instead of being approximated here.
      const fileEntries = input.invocation.files.map((file: string) => rootedPath(root, file));
      snapshot = await api.createSnapshot({
        fileSystem,
        createPrograms: [{ rootFiles: fileEntries, compilerOptions: { cwd: cwdRoot } }],
      });
    } else {
      throw new Error("CLI invocation reached project execution");
    }
    executed = true;
    if (options.signal?.aborted) return { id, status: "skip", diagnostics: [], executed,
      skipReason: "本次 API 请求已取消" };

    const projects = snapshot.getProjects();
    const requestedConfig = input.invocation.kind === "project" ? input.invocation.configPath : undefined;
    const project = configPath === undefined
      ? projects[0]
      : snapshot.getConfiguredProject?.(configPath) ??
        projects.find((candidate) => candidate.configFileName !== undefined &&
          projectRelative(root, candidate.configFileName) === projectRelative(root, configPath));
    if (project === undefined) {
      return {
        id, status: "skip", diagnostics: [], executed,
        skipReason: requestedConfig === undefined
          ? "Project async API 没有返回可检查项目"
          : `Project async API 未返回请求的配置项目：${requestedConfig}`,
      };
    }

    const formatter = options.formatter ?? fallbackFormatDiagnostics;
    const diagnosticRoot = root;
    const host: ApiFormatHost = {
      getCurrentDirectory: () => root,
      getCanonicalFileName: (fileName) => api.getCanonicalFileName?.(fileName) ?? fileName,
      getNewLine: () => "\n",
    };
    const [programDiagnostics, globalDiagnostics, configDiagnostics, syntacticDiagnostics] = await Promise.all([
      project.program.getProgramDiagnostics(),
      project.program.getGlobalDiagnostics(),
      project.program.getConfigFileParsingDiagnostics?.() ?? Promise.resolve([]),
      project.program.getSyntacticDiagnostics(),
    ]);
    const semanticDiagnostics = syntacticDiagnostics.length > 0 ? [] : await project.program.getSemanticDiagnostics();
    const early = mergeDiagnostics(programDiagnostics, globalDiagnostics, configDiagnostics, syntacticDiagnostics);
    const declarations = await collectDeclarationDiagnostics(
      project.program, project.parsedCommandLine.options, early, semanticDiagnostics,
    );
    const selected = mergeDiagnostics(early, semanticDiagnostics, declarations);
    const diagnostics = selected.map((d) => {
      const mapped = mapDiagnostic(d, diagnosticRoot, d, options.sdkLibraryFiles ?? []);
      mapped.fullText = formatBlock(d, diagnosticRoot, formatter, host);
      return mapped;
    });
    const rejected = configRejected(project.parsedCommandLine.errors, configDiagnostics);
    return {
      id,
      status: "ok",
      diagnostics,
      executed,
      fullText: diagnostics.map((d) => d.fullText ?? "").join("\n"),
      ...(rejected ? { disposition: "configuration-rejected" as const } : {}),
    };
  } catch (error) {
    const failure = backendDeath(api, id);
    if (failure !== undefined) return failure;
    return {
      id,
      status: "skip",
      diagnostics: [],
      executed,
      skipReason: executed
        ? "Project async API 在检查过程中异常；无后端死亡证据，记为未覆盖"
        : "Project async API 启动/输入阶段异常；未进入可核实检查，记为未覆盖",
      message: error instanceof Error ? error.message : String(error),
    };
  } finally {
    if (snapshot !== null) {
      try { await snapshot.dispose(); } catch { /* preserve the collected result */ }
    }
    options.signal?.removeEventListener("abort", cleanup);
    cleanup();
  }
}

/** SDK internals are inspected only for process evidence and transport teardown. */
export function backendDeath(api: ApiClientLike, id: string): CaseOutcome | undefined {
  const process = (api as ApiClientInternals).client?.process;
  if (process?.signalCode) return {
    id, status: "crash", diagnostics: [], executed: true, exitCode: null,
    processFailure: { kind: "signal", signal: process.signalCode },
    skipReason: `API 后端被信号终止（${process.signalCode}）`,
  };
  if (typeof process?.exitCode === "number" && process.exitCode < 0) return {
    id, status: "skip", diagnostics: [], executed: false,
    skipReason: `API 后端未能启动（status=${process.exitCode}）`,
  };
  if (typeof process?.exitCode === "number") return {
    id, status: "crash", diagnostics: [], executed: true, exitCode: process.exitCode,
    processFailure: { kind: "exit", exitCode: process.exitCode },
    skipReason: `API 后端在请求期间退出（status=${process.exitCode}）`,
  };
  return undefined;
}

/**
 * Protect the owned SDK's stdin before its first request. A writer suspended
 * between header and body survives connection disposal. Quarantine its writes
 * as soon as that connection fails, independently of the case's later backend
 * death inference and retirement. Live writes still report their own errors.
 */
interface ApiTransportGuard {
  readonly failed: boolean;
  quarantine(): void;
  retire(): void;
}
const apiTransports = new WeakMap<ApiClientLike, ApiTransportGuard>();
function guardApiTransport(api: ApiClientLike): ApiTransportGuard | undefined {
  const existing = apiTransports.get(api);
  if (existing !== undefined) return existing;
  const client = (api as ApiClientInternals).client;
  if (client === undefined) return undefined;
  let quarantined = false;
  let retired = false;
  const guardedStreams = new WeakSet<ApiWritableLike>();
  const quarantinedStreams = new WeakSet<ApiWritableLike>();
  type Connection = NonNullable<typeof client.connection>;
  const guardedConnections = new WeakSet<Connection>();
  const prepareProcess = (process: ApiProcessLike | null | undefined) => {
    const stream = process?.stdin;
    if (stream && typeof stream.write === "function" && !guardedStreams.has(stream)) {
      guardedStreams.add(stream);
      const write = stream.write;
      stream.write = function (...args: any[]): boolean {
        const callback = typeof args[args.length - 1] === "function" ? args[args.length - 1] : undefined;
        if (quarantined) {
          // The failed connection cancels its public RPCs. A detached writer
          // must settle without touching the pipe or escaping its request.
          if (callback) queueMicrotask(() => callback());
          return true;
        }
        if (callback) args[args.length - 1] = (...result: any[]) => callback(...(quarantined ? [] : result));
        return write.apply(this, args);
      };
    }
    // OS callbacks can arrive after connection disposal but before the backend
    // exits. Only this failed session's stream errors are drained; no kill or
    // pipe end here can interfere with the observer's exit evidence window.
    if (quarantined && stream && !quarantinedStreams.has(stream)) {
      quarantinedStreams.add(stream);
      stream.on?.("error", () => {});
    }
    if (!retired) return;
    try { stream?.end(); } catch {}
    if (process?.exitCode == null && process?.signalCode == null) {
      try { process?.kill?.("SIGKILL"); } catch {}
    }
    try { process?.unref?.(); } catch {}
  };
  const quarantine = () => {
    if (quarantined) return;
    quarantined = true;
    client.closed = true;
    prepareProcess(client.process);
  };
  const prepareConnection = (connection: typeof client.connection) => {
    if (connection !== undefined && !guardedConnections.has(connection)) {
      guardedConnections.add(connection);
      // Install at assignment, before SDK initialization can send its first
      // request. Polling the observer is too late for a close/write race.
      connection.onClose?.(() => {
        quarantine();
        // JSON-RPC onClose alone does not reject pending public requests.
        try { connection.dispose(); } catch {}
      });
      connection.onDispose?.(quarantine);
    }
    if (quarantined) try { connection?.dispose(); } catch {}
  };
  type Client = NonNullable<ApiClientInternals["client"]>;
  const guard = <K extends "process" | "connection">(key: K, prepare: (value: Client[K]) => void) => {
    let value = client[key];
    const descriptor = Object.getOwnPropertyDescriptor(client, key);
    if (descriptor?.configurable !== false && (descriptor === undefined || "value" in descriptor)) {
      Object.defineProperty(client, key, {
        configurable: true, enumerable: descriptor?.enumerable ?? true,
        get: () => value,
        set: (next: Client[K]) => { value = next; prepare(next); },
      });
    }
    prepare(value);
  };
  const transport = { get failed() { return quarantined; }, quarantine, retire() {
    if (retired) return;
    // Protect in-flight callbacks BEFORE disposal rejects their public RPCs.
    quarantine();
    retired = true;
    prepareConnection(client.connection);
    prepareProcess(client.process);
  } };
  apiTransports.set(api, transport);
  guard("connection", prepareConnection);
  guard("process", prepareProcess);
  return transport;
}

/** Retire owned resources, including a process created by an in-flight connect. */
export function terminateApiTransport(api: ApiClientLike): void {
  guardApiTransport(api)?.retire();
}

async function boundedClose(api: ApiClientLike, timeoutMs: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.resolve().then(() => api.close()).catch(() => {}),
      new Promise<void>((resolve) => { timer = setTimeout(resolve, Math.min(timeoutMs, 1_000)); }),
    ]);
  } finally { if (timer !== undefined) clearTimeout(timer); }
}

function observeBackend(api: ProjectApiClientLike, id: string) {
  const transport = guardApiTransport(api);
  let process: ApiProcessLike | null | undefined;
  let connection: NonNullable<ApiClientInternals["client"]>["connection"];
  let subscriptions: { dispose(): void }[] = [];
  let transportClosed = false;
  let resolve!: (outcome: CaseOutcome) => void;
  const result = new Promise<CaseOutcome>((done) => { resolve = done; });
  const exit = (code: number | null, signal: NodeJS.Signals | null) => {
    transport?.quarantine();
    resolve({
      id, status: "crash", diagnostics: [], executed: true, exitCode: code,
      ...(signal ? { processFailure: { kind: "signal" as const, signal } }
        : typeof code === "number" ? { processFailure: { kind: "exit" as const, exitCode: code } } : {}),
      skipReason: signal ? `API 后端被信号终止（${signal}）` : `API 后端在请求期间退出（status=${code}）`,
    });
  };
  const error = (error: Error) => {
    if (process?.pid === undefined) resolve({ id, status: "skip", diagnostics: [], executed: false,
      skipReason: "API 后端未能启动", message: error.message });
  };
  const detachProcess = () => { process?.removeListener?.("exit", exit); process?.removeListener?.("error", error); };
  const detachConnection = () => { for (const subscription of subscriptions) subscription.dispose(); subscriptions = []; };
  const inspect = () => {
    const client = (api as ApiClientInternals).client;
    const current = client?.process;
    if (current !== process) {
      detachProcess();
      process = current;
      process?.once?.("exit", exit);
      process?.once?.("error", error);
    }
    if (client?.connection !== connection) {
      detachConnection();
      connection = client?.connection;
      const closed = connection?.onClose?.(() => {
        transportClosed = true;
        transport?.quarantine();
        // JSON-RPC onClose alone does not reject its pending requests.
        try { connection?.dispose(); } catch {}
      });
      const disposed = connection?.onDispose?.(() => {
        transportClosed = true;
        transport?.quarantine();
      });
      if (closed) subscriptions.push(closed);
      if (disposed) subscriptions.push(disposed);
    }
    const death = backendDeath(api, id);
    if (death !== undefined) {
      transport?.quarantine();
      resolve(death);
    }
  };
  inspect();
  const poll = setInterval(inspect, 5);
  return {
    result,
    // The assignment guard can see closure before this observer's first poll.
    get transportClosed() { return transportClosed || transport?.failed === true; },
    async confirmFailure(): Promise<CaseOutcome | undefined> {
      inspect();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        // A rejected request may precede the child exit event. Keep evidence
        // attached to this case; do not hand its broken session to the next one.
        return await Promise.race([
          result,
          new Promise<undefined>((done) => { timer = setTimeout(() => done(undefined), EXIT_EVIDENCE_GRACE_MS); }),
        ]);
      } finally { if (timer !== undefined) clearTimeout(timer); }
    },
    dispose() { clearInterval(poll); detachProcess(); detachConnection(); },
  };
}

export class ProjectAsyncAdapter {
  readonly name: string;
  readonly kind = "api" as const;
  readonly supportsOptions = true;
  private readonly moduleName: string;
  private readonly apiCwd: string;
  private readonly tsserverPath?: string;
  private readonly timeoutMs: number;
  private readonly injectedApi?: ProjectApiClientLike;
  private readonly apiFactory?: () => Promise<ProjectApiClientLike>;
  private readonly manageApi: boolean;
  private readonly ownsApi: boolean;
  private readonly recreateOnTimeout: boolean;
  private readonly retireApi?: ProjectAsyncOptions["retireApi"];
  private readonly retired = new WeakSet<ProjectApiClientLike>();
  private readonly execution: ProjectExecutionOptions;
  private api: ProjectApiClientLike | null = null;
  private initPromise: Promise<ProjectApiClientLike> | null = null;
  private queue: Promise<void> = Promise.resolve();
  private closed = false;
  private closePromise: Promise<void> | null = null;
  private failedSession: Promise<void> | null = null;
  private active: { cancel(): void } | null = null;

  constructor(options: ProjectAsyncOptions = {}) {
    this.name = options.name ?? "project-async";
    this.moduleName = options.moduleName ?? "typescript-7-1/async";
    this.apiCwd = options.apiCwd ?? process.cwd();
    this.tsserverPath = options.tsserverPath;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.injectedApi = options.api;
    this.apiFactory = options.apiFactory;
    this.manageApi = options.manageApi ?? true;
    this.ownsApi = options.ownApi ?? (options.api === undefined);
    this.recreateOnTimeout = options.recreateOnTimeout ?? (options.api === undefined);
    this.retireApi = options.retireApi;
    this.execution = {
      createFileSystem: options.createFileSystem,
      formatter: options.formatter,
      sdkLibraryFiles: options.sdkLibraryFiles,
      tempPrefix: options.tempPrefix,
      programRoot: options.programRoot,
      programCwd: options.programCwd,
      allowRawByteTransport: options.allowRawByteTransport,
      rawByteRelease: options.rawByteRelease,
    };
  }

  async init(): Promise<void> {
    await this.ensureApi();
  }

  private async ensureApi(): Promise<ProjectApiClientLike> {
    if (this.api !== null) return this.api;
    if (this.initPromise === null) {
      this.initPromise = (async () => {
        if (this.apiFactory !== undefined) {
          const api = await this.apiFactory();
          if (this.closed || this.failedSession !== null) {
            await this.retireSession(api);
            throw new Error("API 会话创建期间适配器已关闭或初始化超时");
          }
          if (this.retired.has(api)) throw new Error("API factory 返回了已废弃的后端会话");
          this.api = api;
          return api;
        }
        if (this.injectedApi !== undefined) {
          this.api = this.injectedApi;
          return this.api;
        }
        const module = (await import(this.moduleName)) as ProjectAsyncModule;
        if (typeof module.API !== "function") throw new Error(`${this.moduleName} 没有导出 API 类`);
        if (this.execution.formatter === undefined && typeof module.formatDiagnostics === "function") {
          this.execution.formatter = module.formatDiagnostics;
        }
        if (this.execution.sdkLibraryFiles === undefined && this.moduleName === "typescript-7-1/async") {
          this.execution.sdkLibraryFiles = await officialSdkLibraryFiles();
        }
        this.api = new module.API({
          cwd: this.apiCwd,
          ...(this.tsserverPath === undefined ? {} : { tsserverPath: this.tsserverPath }),
        });
        if (this.closed || this.failedSession !== null) {
          await this.retireSession(this.api);
          throw new Error("API 会话创建期间适配器已关闭或初始化超时");
        }
        return this.api;
      })();
    }
    try { return await this.initPromise; } finally { this.initPromise = null; }
  }

  async checkProject(id: string, input: ProjectInput): Promise<CaseOutcome> {
    if (this.closed || this.failedSession !== null) {
      return {
        id, status: "skip", diagnostics: [], executed: false,
        skipReason: "Project async API 会话不可用；前序请求未完成，未执行此案",
      };
    }
    const invocationSkip = projectInvocationSkip(input);
    if (invocationSkip !== undefined) {
      return { id, status: "skip", diagnostics: [], executed: false, skipReason: invocationSkip };
    }
    // Serialize snapshots. A deadline must not strand the next case behind the
    // unresolved SDK request; queue only the bounded case result.
    const work = this.queue.then(() => this.checkOnce(id, input));
    this.queue = work.then(() => undefined, () => undefined);
    return work;
  }

  private async checkOnce(id: string, input: ProjectInput): Promise<CaseOutcome> {
    if (this.closed || this.failedSession !== null) return {
      id, status: "skip", diagnostics: [], executed: false,
      skipReason: "Project async API 会话不可用；未执行此案",
    };
    // A stalled SDK import/factory is an invocation gap, not checker execution.
    // Quarantine until its eventual result can be retired; never launch unbounded
    // replacement factories while the previous initialization is unresolved.
    let api: ProjectApiClientLike;
    let initTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      api = await Promise.race([
        this.ensureApi(),
        new Promise<never>((_, reject) => {
          initTimer = setTimeout(() => {
            this.failedSession ??= Promise.resolve();
            reject(new Error(`API 会话初始化超时（${this.timeoutMs}ms）`));
          }, this.timeoutMs);
        }),
      ]);
    } catch (error) {
      return { id, status: "skip", diagnostics: [], executed: false,
        skipReason: "Project async API 会话无法创建", message: String(error) };
    } finally { if (initTimer !== undefined) clearTimeout(initTimer); }
    if (this.closed) return { id, status: "skip", diagnostics: [], executed: false,
      skipReason: "本次 API 请求由适配器关闭而取消" };
    const observer = observeBackend(api, id);
    const abort = new AbortController();
    let cancel!: (outcome: CaseOutcome) => void;
    const cancelled = new Promise<CaseOutcome>((resolve) => { cancel = resolve; });
    const active = { cancel() {
      // Stop evidence collection BEFORE the owner sends an intentional SIGKILL.
      observer.dispose();
      abort.abort();
      cancel({ id, status: "skip", diagnostics: [], executed: false,
        skipReason: "本次 API 请求由适配器关闭而取消" });
    } };
    this.active = active;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<CaseOutcome>((resolve) => {
        timer = setTimeout(() => resolve(backendDeath(api, id) ?? {
          id, status: "timeout", diagnostics: [], executed: true,
          skipReason: `Project async API 超时（${this.timeoutMs}ms）；该会话不再复用`,
        }), this.timeoutMs);
      });
      const execution = (async () => {
        // Program inputs use the same serialized, observed, bounded path as
        // config/file inputs. Never give synthetic Programs a separate queue or
        // an unbounded request path.
        const outcome = input.program === undefined
          ? await executeProject(api, id, input, { ...this.execution, signal: abort.signal })
          : await executeOfficialProgramInput(api, id, input, { ...this.execution, signal: abort.signal });
        if (outcome.status === "skip" && outcome.message !== undefined && !abort.signal.aborted) {
          return await observer.confirmFailure() ?? outcome;
        }
        return outcome;
      })();
      const outcome = await Promise.race([execution, observer.result, timeout, cancelled]);
      // Detach before intentionally killing the process so our SIGKILL cannot
      // be mistaken for an independently observed candidate crash.
      observer.dispose();
      if (timer !== undefined) clearTimeout(timer);
      if (!this.closed && (outcome.status === "timeout" || outcome.status === "crash" || observer.transportClosed)) {
        abort.abort();
        await this.retireSession(api);
      }
      return outcome;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      observer.dispose();
      if (this.active === active) this.active = null;
    }
  }

  private async retireSession(api: ProjectApiClientLike): Promise<void> {
    this.retired.add(api);
    if (this.api === api) this.api = null;
    if (!this.recreateOnTimeout) this.failedSession ??= Promise.resolve();
    if (this.retireApi !== undefined) {
      // Shared owner invalidates every cached reference, including the legacy
      // per-case entry. It also decides whether it owns this transport.
      await this.retireApi(api);
    } else if (this.manageApi && this.ownsApi) {
      terminateApiTransport(api);
      await boundedClose(api, this.timeoutMs);
    }
  }

  async close(): Promise<void> {
    this.closePromise ??= this.closeWorker();
    return this.closePromise;
  }

  private async closeWorker(): Promise<void> {
    this.closed = true;
    this.active?.cancel();
    const api = this.api;
    if (api === null) return;
    this.api = null;
    // A shared owner closes its session. Do not kill an injected host's process.
    if (!this.manageApi) return;
    if (this.ownsApi) terminateApiTransport(api);
    await boundedClose(api, this.timeoutMs);
  }
}
