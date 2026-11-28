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

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, posix, relative, resolve, sep } from "node:path";
import type {
  ApiClientLike,
  ApiDiagnosticResponse,
  ApiFormatHost,
  ApiProgramLike,
} from "./ts7-api.ts";
import { validateProjectInput, type ProjectInput } from "../project-input.ts";
import type { CaseOutcome, Diagnostic, DiagnosticPosition, MessageChain, RelatedDiagnostic } from "../types.ts";

export interface ProjectApiSnapshotLike {
  getProjects(): readonly ProjectApiProjectLike[];
  getConfiguredProject?(configFileName: string): ProjectApiProjectLike | undefined;
  dispose(): Promise<void> | void;
}

export interface ProjectApiProjectLike {
  readonly configFileName?: string;
  readonly currentDirectory: string;
  readonly parsedCommandLine: {
    readonly fileNames: readonly string[];
    readonly errors: readonly ApiDiagnosticResponse[];
    readonly options?: Record<string, unknown>;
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
    createPrograms?: readonly { rootFiles: readonly string[] | null; compilerOptions: Record<string, unknown> }[];
    openFiles?: readonly string[];
    ensurePrograms?: boolean;
  }): Promise<ProjectApiSnapshotLike>;
  createBuildOrchestrator?(rootNames: readonly string[] | null, options: { cwd?: string }): Promise<ProjectBuildOrchestratorLike>;
}

export interface RequestFileSystemLike {
  kind: "full" | "layer";
  files: Record<string, string>;
  symlinks?: Record<string, { target: string }>;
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
  createFileSystem?: (files: readonly (readonly [string, string])[], options: { symlinks?: Record<string, { target: string }> }) => RequestFileSystemLike;
  formatter?: ApiDiagnosticFormatter;
  tempPrefix?: string;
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
  /** API 由调用方管理；适配器不关闭它。 */
  ownApi?: boolean;
  /** Recreate the API after a timed-out transport; only safe when `apiFactory` is supplied. */
  recreateOnTimeout?: boolean;
  /** False when the host owns the API lifecycle (e.g. Ts7ApiAdapter sharing its session). */
  manageApi?: boolean;
}


interface ApiProcessLike {
  stdin?: { end(): void; destroyed?: boolean } | null;
  kill?(signal?: NodeJS.Signals): boolean;
  unref?(): void;
}

interface ApiClientInternals extends ProjectApiClientLike {
  client?: { process?: ApiProcessLike | null };
}
const DEFAULT_TEMP_PREFIX = "tsc-compa-project-async-";
const DEFAULT_TIMEOUT_MS = 30_000;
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

function mapRelated(d: ApiDiagnosticResponse, root: string): RelatedDiagnostic {
  const out: RelatedDiagnostic = {
    message: projectText(root, flattenMessage(d, "\n")),
    category: d.category,
    messageChain: mapMessageChain(d, root),
    attributes: attributesOf(d),
    raw: d,
  };
  if (typeof d.fileName === "string" && d.fileName.length > 0) {
    const file = projectRelative(root, d.fileName);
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
  const prefix = root.endsWith(sep) ? root : `${root}${sep}`;
  return text.split(prefix).join("");
}

function mapDiagnostic(d: ApiDiagnosticResponse, root: string, raw: ApiDiagnosticResponse): Diagnostic {
  const file = typeof d.fileName === "string" && d.fileName.length > 0 ? projectRelative(root, d.fileName) : undefined;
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
    related: (d.relatedInformation ?? []).map((related) => mapRelated(related, root)),
    attributes: attributesOf(d),
    raw,
  };
  const end = endPositionOf(d);
  if (end !== undefined) out.end = end;
  const width = sameLineWidth(d);
  if (width !== undefined) out.width = width;
  return out;
}

function formatBlock(d: ApiDiagnosticResponse, root: string, formatter: ApiDiagnosticFormatter, host: ApiFormatHost): string {
  return projectText(root, stripTrailingNewline(formatter([d], host)));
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

/** Query/project credentials that belong to one snapshot, never the shared API session. */
function snapshotRoot(project: ProjectApiProjectLike, fallback: string): string {
  return project.currentDirectory.length > 0 ? project.currentDirectory : fallback;
}

function declarationRequested(options: Record<string, unknown> | undefined): boolean {
  return options?.declaration === true || options?.composite === true || (options?.emitDeclarationOnly === true && options?.declaration !== false);
}

async function collectDeclarationDiagnostics(program: ApiProgramLike, options: Record<string, unknown> | undefined,
  early: readonly ApiDiagnosticResponse[], semantic: readonly ApiDiagnosticResponse[]) {
  if (!declarationRequested(options)) return [];
  const noEmit = options?.noEmit === true;
  const noEmitOnError = options?.noEmitOnError === true;
  if ((noEmit || noEmitOnError) && (early.length > 0 || semantic.length > 0)) return [];
  return program.getDeclarationDiagnostics();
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
    const diagnosticRoot = snapshotRoot(project, root);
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
      const mapped = mapDiagnostic(d, diagnosticRoot, d);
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
    rmSync(root, { recursive: true, force: true });
  }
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
  private readonly execution: ProjectExecutionOptions;
  private api: ProjectApiClientLike | null = null;
  private initPromise: Promise<ProjectApiClientLike> | null = null;
  private queue: Promise<void> = Promise.resolve();
  private closed = false;
  private closePromise: Promise<void> | null = null;
  private failedSession: Promise<void> | null = null;

  constructor(options: ProjectAsyncOptions = {}) {
    this.name = options.name ?? "project-async";
    this.moduleName = options.moduleName ?? "typescript-7-1/async";
    this.apiCwd = options.apiCwd ?? process.cwd();
    this.tsserverPath = options.tsserverPath;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.injectedApi = options.api;
    this.apiFactory = options.apiFactory;
    this.manageApi = options.manageApi ?? true;
    this.ownsApi = options.ownApi ?? (options.api === undefined && options.apiFactory === undefined);
    this.recreateOnTimeout = options.recreateOnTimeout ?? (options.apiFactory !== undefined);
    this.execution = {
      createFileSystem: options.createFileSystem,
      formatter: options.formatter,
      tempPrefix: options.tempPrefix,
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
          this.api = await this.apiFactory();
          return this.api;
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
        this.api = new module.API({
          cwd: this.apiCwd,
          ...(this.tsserverPath === undefined ? {} : { tsserverPath: this.tsserverPath }),
        });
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
    const work = (async () => {
      if (this.failedSession !== null) {
        return { id, status: "skip" as const, diagnostics: [], executed: false,
          skipReason: "Project async API 会话不可用；前序请求未完成，未执行此案" };
      }
      const api = await this.ensureApi();
      // The API client handles its own request batching; snapshots are per case.
      return executeProject(api, id, input, this.execution);
    })();
    this.queue = work.then(() => undefined, () => undefined);
    return this.withTimeout(work, id, input);
  }

  private async withTimeout(work: Promise<CaseOutcome>, id: string, _input: ProjectInput): Promise<CaseOutcome> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<CaseOutcome>((resolve) => {
      timer = setTimeout(() => {
        this.failSessionAfterTimeout();
        resolve({
          id, status: "timeout", diagnostics: [], executed: true,
          skipReason: `Project async API 超时（${this.timeoutMs}ms）；该会话不再复用`,
        });
      }, this.timeoutMs);
    });
    try { return await Promise.race([work, timeout]); } finally { if (timer !== undefined) clearTimeout(timer); }
  }

  private ownsProductionApi(_api: ProjectApiClientLike): boolean {
    return this.ownsApi && this.manageApi;
  }

  /**
   * Never queue future work behind a timed-out request on the same session.
   * A self-spawned SDK transport can be terminated and recreated; an injected
   * host client cannot be safely killed, so later cases are truthful uncovered.
   */
  private failSessionAfterTimeout(): void {
    const api = this.api;
    if (api === null) return;
    const process = (api as ApiClientInternals).client?.process;
    if (process !== undefined && process !== null) {
      try { process.stdin?.end(); } catch {}
      try { process.kill?.("SIGKILL"); } catch {}
      try { process.unref?.(); } catch {}
    }
    // An injected host client cannot be killed; mark the session unusable.
    // A factory-produced test/dev transport may be replaced and retried.
    if (!this.ownsProductionApi(api) && !this.recreateOnTimeout) this.failedSession ??= Promise.resolve();
    this.api = null;
  }

  async close(): Promise<void> {
    this.closePromise ??= this.closeWorker();
    return this.closePromise;
  }

  private async closeWorker(): Promise<void> {
    this.closed = true;
    const api = this.api;
    if (api === null) return;
    this.api = null;
    // Never wait for the full queue: a timed-out request may never settle.
    if (!this.ownsProductionApi(api)) {
      if (this.manageApi) await Promise.race([api.close(), new Promise<void>((resolve) => setTimeout(resolve, Math.min(this.timeoutMs, 1_000)))]);
      return;
    }
    const process = (api as ApiClientInternals).client?.process;
    if (process !== undefined && process !== null) {
      try { process.stdin?.end(); } catch {}
      try { process.kill?.("SIGKILL"); } catch {}
      try { process.unref?.(); } catch {}
      return;
    }
    await Promise.race([api.close(), new Promise<void>((resolve) => setTimeout(resolve, Math.min(this.timeoutMs, 1_000)))]);
  }
}
