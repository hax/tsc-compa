// 项目输入的共享契约。
//
// 一份输入由完整文件树、工作目录和一次真实调用组成。这里只描述输入，
// 不补编译器默认值，也不替检查器解析 tsconfig、展开 include 或选择入口。
//
// 路径语义（CLI 与 TypeScript async API 必须一致）：
// - `ProjectFile.path`、`ProjectInput.cwd`、`project.configPath` 和
//   `files.files` 默认使用项目根相对的 POSIX 路径；分隔符只能是 `/`。
//   仅官方 direct-Program 的完整 VFS 可含独立盘符根，例如 `A:/src/a.ts`，不可落盘。
// - `cwd` 必须是目录，允许 `"."`；它表示进程或 API 项目会话的工作目录。
// - `cli.args` / `files.args` 是真实命令行参数。其中的相对路径由调用方
//   按 `cwd` 解释，不能改写成项目根相对路径。
// - 符号链接的 `target` 是相对 `dirname(path)` 的路径，不是项目根相对路径。
//   例如 `path: "src/node_modules/lib"`、`target: "../../lib"` 从
//   `src/node_modules` 解析到项目的 `lib`。CLI 落盘和 API 虚拟文件系统都必须
//   这样解释；本文件的 `lexicalSymlinkTarget` 只用于展示词法拼接，不是
//   真实文件系统解析。真实 `..` 会穿过链接祖先，不能拿词法归一结果替代。
// - `target` 不得是绝对路径。官方用例里的绝对虚拟链接在还原阶段重基；
//   只有重基后目标仍在项目根内、语义不变时才作为可交付输入。

import { lstatSync, mkdirSync, readdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, posix, resolve, sep } from "node:path";
import { sha256 } from "./provenance.ts";

export type ProjectFile =
  | { path: string; text: string; kind?: "file" }
  | { kind: "symlink"; path: string; target: string };

export type ProjectInvocation =
  | { kind: "project"; configPath: string }
  | { kind: "cli"; args: readonly string[] }
  | { kind: "files"; files: readonly string[]; args: readonly string[] };

/**
 * Canonical bytes for one official Program source unit.
 *
 * This is deliberately not a host path or a mount description. The adapter
 * owns the temporary regular file, host mount and cleanup; callers can only
 * supply the logical virtual path, the bytes and their verified identity.
 */
export interface ProjectRawByteFile {
  /** Project-root-relative POSIX path. Must also be one of the Program roots. */
  path: string;
  /** Canonical base64 of the exact unit bytes. */
  contentBase64: string;
  size: number;
  /** SHA-256 of the exact unit bytes before any text decoding. */
  sha256: string;
}

/**
 * Direct-program options for the official compiler runner's two independent
 * programs.
 *
 * compileFilesWithHost creates a pre-emit Program with TraceResolution forced
 * false, collects and sort/deduplicates its diagnostics, then creates a second
 * post-emit Program from the unmodified options and emits on that Program.
 * Reusing one program (pre -> emit -> post) is not equivalent and is rejected
 * by this contract.
 */
export interface ProjectProgramOptions {
  /** Effective post-emit compiler options. */
  compilerOptions: Readonly<Record<string, unknown>>;
  /** Clone used for the independent pre-emit Program; traceResolution=false. */
  preCompilerOptions: Readonly<Record<string, unknown>>;
  /** HarnessOptions.CaptureSuggestions. */
  captureSuggestions?: boolean;
  /**
   * Authority's case sensitivity for the synthetic Program session. Omitted
   * keeps the existing session policy; the official runner receipt sets it.
   */
  caseSensitive?: boolean;
  diagnosticPolicy: "official-program";
  /** pre and post must be separate createProgram instances. */
  programPasses: "independent-pre-post";
  /** Emit runs on the post-emit Program before its diagnostics are queried. */
  emitOn: "post-emit";
  /** At most one verified raw-byte unit; the adapter supplies the only host mount. */
  rawByteFiles?: readonly ProjectRawByteFile[];
}

export interface ProjectInput {
  files: readonly ProjectFile[];
  cwd: string;
  invocation: ProjectInvocation;
  /**
   * API-only synthetic program options. CLI adapters must leave this input
   * unexecuted; silently encoding it into argv changes the test question.
   */
  program?: ProjectProgramOptions;
}

export type ProjectInputIssueCode =
  | "invalid-cwd"
  | "invalid-path"
  | "absolute-path"
  | "path-escape"
  | "duplicate-path"
  | "file-directory-conflict"
  | "symlink-target-escape"
  | "symlink-traversal-ambiguous"
  | "invalid-symlink-target"
  | "invalid-invocation"
  | "invalid-program-options";

export interface ProjectInputIssue {
  code: ProjectInputIssueCode;
  message: string;
  path?: string;
}

export type ProjectInputValidation =
  | { ok: true }
  | { ok: false; issues: readonly ProjectInputIssue[] };

export interface MaterializedProjectSymlink {
  /** 项目根相对链接路径。 */
  path: string;
  /** 原样写进文件系统的相对目标；由链接所在目录解释。 */
  target: string;
  /**
   * 仅作诊断展示的词法拼接结果（`dirname(path) + target` 后归一）。
   * 不是真实解析目标：`..` 可能穿过链接祖先前缀。
   */
  lexicalTarget: string;
}

export type MaterializedProjectInvocation =
  | { kind: "project"; configPath: string }
  | { kind: "cli"; args: readonly string[] }
  | { kind: "files"; files: readonly string[]; args: readonly string[] };

export interface MaterializedProjectInput {
  /** 落盘目录的绝对路径，是项目根。 */
  root: string;
  /** 工作目录的绝对路径。 */
  cwd: string;
  files: readonly string[];
  symlinks: readonly MaterializedProjectSymlink[];
  /** 绝对路径化后的入口；`args` 保持调用方给出的相对形式。 */
  invocation: MaterializedProjectInvocation;
  /**
   * Direct-program options rebased against cwd. Present only for
   * `files` + `program`; CLI consumers must refuse it rather than project it
   * into argv.
   */
  program?: MaterializedProjectProgramOptions;
}

export interface MaterializedProjectProgramOptions {
  compilerOptions: Readonly<Record<string, unknown>>;
  preCompilerOptions: Readonly<Record<string, unknown>>;
  caseSensitive?: boolean;
  diagnosticPolicy: "official-program";
  programPasses: "independent-pre-post";
  emitOn: "post-emit";
}

/** A canonical drive path is a separate virtual root, never a host path. */
export function isVirtualDrivePath(path: string): boolean {
  return /^[A-Za-z]:\//.test(path) && !/[\\\0]/.test(path) && posix.normalize(path) === path &&
    !path.slice(3).split("/").some((part) => part === ".." || part === ".");
}

const PROGRAM_PATH_OPTIONS = new Set(["outdir", "outfile", "rootdir", "declarationdir", "tsbuildinfofile", "baseurl"]);
const PROGRAM_PATH_LIST_OPTIONS = new Set(["rootdirs", "typeroots"]);

export function programOptionsUseVirtualDrive(options: Readonly<Record<string, unknown>>): boolean {
  const drive = (value: unknown) => typeof value === "string" && isVirtualDrivePath(value);
  return Object.entries(options).some(([name, value]) => {
    const key = name.toLowerCase();
    return (PROGRAM_PATH_OPTIONS.has(key) && drive(value)) ||
      (PROGRAM_PATH_LIST_OPTIONS.has(key) && Array.isArray(value) && value.some(drive));
  });
}

export function projectUsesVirtualDrive(input: ProjectInput): boolean {
  return input.files.some(({ path }) => isVirtualDrivePath(path)) ||
    (input.invocation.kind === "files" && input.invocation.files.some(isVirtualDrivePath)) ||
    (input.program !== undefined && (programOptionsUseVirtualDrive(input.program.compilerOptions) ||
      programOptionsUseVirtualDrive(input.program.preCompilerOptions)));
}

/** Raw-byte units are supplied only by the official Program input path. */
export function programRawByteFiles(input: ProjectInput): readonly ProjectRawByteFile[] {
  return input.program?.rawByteFiles ?? [];
}


function isFile(file: ProjectFile): file is { path: string; text: string; kind?: "file" } {
  return file.kind !== "symlink";
}

function pathIssue(code: ProjectInputIssueCode, message: string, path?: string): ProjectInputIssue {
  return path === undefined ? { code, message } : { code, message, path };
}

/** 规范化一个项目根相对 POSIX 路径；`"."` 只允许用于 cwd。 */
function normalizeRelativePath(value: string, what: string, allowDot: boolean): { path: string } | { issue: ProjectInputIssue } {
  if (value.length === 0) return { issue: pathIssue("invalid-path", `${what} 不能为空`) };
  if (value.includes("\\")) return { issue: pathIssue("invalid-path", `${what} 必须使用正斜杠`, value) };
  if (value.includes("\0")) return { issue: pathIssue("invalid-path", `${what} 不能含 NUL`, value) };
  if (posix.isAbsolute(value) || /^[A-Za-z]:/.test(value)) {
    return { issue: pathIssue("absolute-path", `${what} 必须是项目根相对路径`, value) };
  }
  const normalized = posix.normalize(value);
  if (normalized === ".." || normalized.startsWith("../")) {
    return { issue: pathIssue("path-escape", `${what} 不能越出项目根`, value) };
  }
  if (normalized === "." && !allowDot) return { issue: pathIssue("invalid-path", `${what} 不能是目录 "."`, value) };
  if (normalized === "" || normalized.endsWith("/")) return { issue: pathIssue("invalid-path", `${what} 不是有效文件路径`, value) };
  return { path: normalized };
}

/**
 * 符号链接 target 只做词法检查，不在这里充当「解析后目标」。
 *
 * 真正的文件系统解析会经过链接祖先；`a/../../x` 里的 `a` 若本身是链接，
 * `..` 的深度由实际指向决定。把 target 直接拼到链接路径再词法归一，会悄悄
 * 改变 `..` 的语义，因此本函数不在共享契约里做这种归一。需要判断越界时，
 * 由 `materializeProjectInput` 在真实目录上检查（或 API 侧按同一语义检查）。
 */
function validateSymlinkTargetSyntax(target: string): { ok: true } | { issue: ProjectInputIssue } {
  if (target.length === 0 || target.includes("\0") || target.includes("\\")) {
    return { issue: pathIssue("invalid-symlink-target", "符号链接 target 必须是非空 POSIX 相对路径", target) };
  }
  if (posix.isAbsolute(target) || /^[A-Za-z]:/.test(target)) {
    return { issue: pathIssue("invalid-symlink-target", "符号链接 target 必须相对于链接所在目录，不能是绝对路径", target) };
  }
  return { ok: true };
}

/** 词法拼接链接路径和 target；不用于判断真实目标，见上方语义说明。 */
export function lexicalSymlinkTarget(file: Extract<ProjectFile, { kind: "symlink" }>): string {
  return posix.normalize(posix.join(posix.dirname(file.path), file.target));
}

/**
 * 校验共享契约，不访问文件系统。
 *
 * 链接 target 必须按链接所在目录解释、以相对路径给出。这里不把 target 词法
 * 归一成真实目标；target 中含 `..` 且路径祖先本身是链接时，词法归一可能改变
 * `..` 深度。目标是否存在、是否越界由落盘或 API 使用方按真实语义检查。
 */
export function validateProjectInput(input: ProjectInput, options: { stagedOfficialProgram?: boolean; stagedOfficialConfig?: boolean } = {}): ProjectInputValidation {
  const drives = (input.invocation.kind === "files" && (input.program !== undefined || options.stagedOfficialProgram === true)) ||
    (input.invocation.kind === "project" && options.stagedOfficialConfig === true);
  const projectPath = (value: string, what: string) => drives && isVirtualDrivePath(value) && !value.endsWith("/")
    ? { path: value } : normalizeRelativePath(value, what, false);
  const issues: ProjectInputIssue[] = [];
  const cwd = normalizeRelativePath(input.cwd, "cwd", true);
  const cwdValid = !("issue" in cwd);
  if (!cwdValid) issues.push(cwd.issue);

  const seen = new Map<string, ProjectFile>();
  // 这些路径必须能当目录使用：每个条目的全部祖先目录，加上 cwd 及其祖先。
  // 普通嵌套文件只要求父目录存在，不会因为“路径以某个目录前缀开头”而被拒绝。
  // 冲突只发生在某个条目本身恰好占用了这些目录路径时。
  const requiredDirectories = new Set<string>();
  const addAncestors = (path: string): void => {
    for (let dir = posix.dirname(path); dir !== "." && dir !== "/"; dir = posix.dirname(dir)) {
      requiredDirectories.add(dir);
    }
  };
  if (cwdValid && cwd.path !== ".") {
    requiredDirectories.add(cwd.path);
    addAncestors(cwd.path);
  }

  for (const file of input.files) {
    const normalized = projectPath(file.path, "ProjectFile.path");
    if ("issue" in normalized) {
      issues.push(normalized.issue);
      continue;
    }
    if (seen.has(normalized.path)) {
      issues.push(pathIssue("duplicate-path", `项目文件路径重复：${normalized.path}`, normalized.path));
      continue;
    }
    seen.set(normalized.path, file);
    addAncestors(normalized.path);
    if (!isFile(file)) {
      if (isVirtualDrivePath(file.path)) issues.push(pathIssue("invalid-path", "带盘符的虚拟符号链接尚不可交付", file.path));
      const target = validateSymlinkTargetSyntax(file.target);
      if ("issue" in target) issues.push(target.issue);
    }
  }

  for (const path of seen.keys()) {
    if (requiredDirectories.has(path)) {
      issues.push(pathIssue("file-directory-conflict", `文件或链接路径与目录冲突：${path}`, path));
    }
  }

  // `target` 在真实文件系统里按 dirname(path) 解析；`..` 会穿过前面的链接。
  // 如果 target 的第一个普通路径前缀是项目里的链接，词法 `dirname+target` 会
  // 悄悄改变深度。这里保守拒绝，而不是猜测一种可能不等价的落盘结果。
  const symlinkPaths = new Set([...seen].filter(([, file]) => !isFile(file)).map(([path]) => path));
  const hasSymlinkPrefix = (path: string): boolean => {
    let current = "";
    for (const part of path.split("/")) {
      if (part.length === 0 || part === ".") continue;
      current = current.length === 0 ? part : `${current}/${part}`;
      if (symlinkPaths.has(current)) return true;
    }
    return false;
  };
  for (const [path, file] of seen) {
    if (isFile(file)) continue;
    // 词法模拟 target 的遍历，检查每次 '..' 之前已经走过的目录是否含链接。
    // 这不会声称得到最终真实目标，只识别“真实 depth 可能不同”的情形。
    let current = posix.dirname(path);
    if (current === ".") current = "";
    let ambiguous = false;
    let escapes = false;
    for (const part of file.target.split("/")) {
      if (part === "" || part === ".") continue;
      if (part === "..") {
        if (current.length > 0 && hasSymlinkPrefix(current)) {
          ambiguous = true;
          break;
        }
        if (current === "") {
          escapes = true;
          break;
        }
        current = posix.dirname(current);
        if (current === ".") current = "";
      } else {
        current = current.length === 0 ? part : `${current}/${part}`;
      }
    }
    if (escapes) {
      issues.push(pathIssue("symlink-target-escape",
        `符号链接 ${path} 的 target ${file.target} 越出项目根`, path));
    } else if (ambiguous) {
      issues.push(pathIssue("symlink-traversal-ambiguous",
        `符号链接 ${path} 的 target ${file.target} 在 '..' 前经过项目内链接，不能安全词法解释`, path));
    }
  }

  const invocation = input.invocation;
  const checkInvocationPath = (path: string, what: string): void => {
    const normalized = projectPath(path, what);
    if ("issue" in normalized) issues.push(normalized.issue);
  };
  if (invocation.kind === "project") checkInvocationPath(invocation.configPath, "invocation.configPath");
  else if (invocation.kind === "files") {
    if (invocation.files.length === 0) issues.push(pathIssue("invalid-invocation", "files 调用的入口文件不能为空"));
    for (const file of invocation.files) checkInvocationPath(file, "invocation.files");
  }

  if (input.program !== undefined) {
    if (invocation.kind !== "files") {
      issues.push(pathIssue("invalid-program-options", "program 只能与 files 调用一起使用", "program"));
    } else if (invocation.args.length > 0) {
      issues.push(pathIssue("invalid-program-options", "program 输入不能同时携带 CLI args", "program"));
    }
    if (input.program.diagnosticPolicy !== "official-program") {
      issues.push(pathIssue("invalid-program-options", "program.diagnosticPolicy 必须是 official-program", "program.diagnosticPolicy"));
    }
    if (input.program.programPasses !== "independent-pre-post") {
      issues.push(pathIssue("invalid-program-options", "program.programPasses 必须是 independent-pre-post", "program.programPasses"));
    }
    if (input.program.emitOn !== "post-emit") {
      issues.push(pathIssue("invalid-program-options", "program.emitOn 必须是 post-emit", "program.emitOn"));
    }
    for (const [field, options] of [["compilerOptions", input.program.compilerOptions], ["preCompilerOptions", input.program.preCompilerOptions]] as const) {
      if (typeof options !== "object" || options === null || Array.isArray(options)) {
        issues.push(pathIssue("invalid-program-options", `program.${field} 必须是对象`, `program.${field}`));
        continue;
      }
      for (const [name, value] of Object.entries(options)) {
        if (value === undefined || typeof value === "function" || typeof value === "symbol" || typeof value === "bigint") {
          issues.push(pathIssue("invalid-program-options", `program.${field}.${name} 不是可序列化值`, `program.${field}.${name}`));
        } else if (Array.isArray(value) && value.some((item) => typeof item !== "string")) {
          issues.push(pathIssue("invalid-program-options", `program.${field}.${name} 必须是字符串数组`, `program.${field}.${name}`));
        } else if (typeof value === "object" && !Array.isArray(value) && value !== null) {
          issues.push(pathIssue("invalid-program-options", `program.${field}.${name} 不支持嵌套对象`, `program.${field}.${name}`));
        }
      }
    }
    if (input.program.preCompilerOptions.traceResolution !== false) {
      issues.push(pathIssue("invalid-program-options", "program.preCompilerOptions.traceResolution 必须为 false", "program.preCompilerOptions.traceResolution"));
    }
    const rawFiles = input.program.rawByteFiles;
    if (rawFiles !== undefined) {
      if (invocation.kind !== "files") {
        issues.push(pathIssue("invalid-program-options", "rawByteFiles 只适用于 official Program files 调用", "program.rawByteFiles"));
      } else {
        if (rawFiles.length === 0) {
          issues.push(pathIssue("invalid-program-options", "rawByteFiles 不为空时至少包含一个单元", "program.rawByteFiles"));
        }
        if (rawFiles.length > 1) {
          issues.push(pathIssue("invalid-program-options", "当前只承认一个已核实的 official raw-byte 单元", "program.rawByteFiles"));
        }
        const rootPaths = new Set(invocation.files);
        const rawPaths = new Set<string>();
        for (const raw of rawFiles) {
          const normalized = projectPath(raw.path, "program.rawByteFiles.path");
          if ("issue" in normalized) {
            issues.push(normalized.issue);
            continue;
          }
          if (rawPaths.has(normalized.path)) {
            issues.push(pathIssue("duplicate-path", `rawByteFiles 路径重复：${normalized.path}`, normalized.path));
            continue;
          }
          rawPaths.add(normalized.path);
          if (!rootPaths.has(raw.path)) {
            issues.push(pathIssue("invalid-program-options", `rawByteFiles 必须是已声明入口：${raw.path}`, raw.path));
          }
          const projectFile = seen.get(normalized.path);
          if (projectFile === undefined || !isFile(projectFile)) {
            issues.push(pathIssue("invalid-program-options", `rawByteFiles 必须在文本文件树中声明普通文件：${raw.path}`, raw.path));
          }
          if (typeof raw.contentBase64 !== "string" || raw.contentBase64.length === 0) {
            issues.push(pathIssue("invalid-program-options", `rawByteFiles 缺少 canonical bytes：${raw.path}`, raw.path));
            continue;
          }
          const bytes = Buffer.from(raw.contentBase64, "base64");
          if (bytes.toString("base64") !== raw.contentBase64) {
            issues.push(pathIssue("invalid-program-options", `rawByteFiles 不是 canonical base64：${raw.path}`, raw.path));
            continue;
          }
          if (!Number.isSafeInteger(raw.size) || raw.size < 0 || bytes.length !== raw.size) {
            issues.push(pathIssue("invalid-program-options", `rawByteFiles.size 与 bytes 不一致：${raw.path}`, raw.path));
          }
          if (typeof raw.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(raw.sha256) || sha256(bytes) !== raw.sha256) {
            issues.push(pathIssue("invalid-program-options", `rawByteFiles.sha256 与 bytes 不一致：${raw.path}`, raw.path));
          }
        }
      }
    }
  }

  return issues.length === 0 ? { ok: true } : { ok: false, issues };
}

/**
 * 把项目输入落到 `dir`，返回绝对路径入口，供 runner 直接接线。
 *
 * - 先写普通文件，再创建符号链接；这与官方虚拟文件系统在覆盖顺序上的做法一致。
 * - `symlinkSync` 收到的是共享契约里的相对 target，因此链接按自身 dirname 解析。
 * - 文件与链接路径都必须落在 `dir` 内；越界、重复或文件/目录冲突会抛错，
 *   不会静默跳过。
 */
export function materializeProjectInput(dir: string, input: ProjectInput): MaterializedProjectInput {
  const validation = validateProjectInput(input);
  if (!validation.ok) {
    const details = validation.issues.map((issue) => `${issue.code}: ${issue.message}`).join("; ");
    throw new Error(`项目输入无效：${details}`);
  }

  if (projectUsesVirtualDrive(input)) {
    throw new Error("带盘符的官方虚拟文件只允许通过完整 API VFS 交付，不能落盘");
  }
  if (programRawByteFiles(input).length > 0) {
    throw new Error("官方 Program raw-byte 输入只能由已核实的 API 适配器交付，不能落盘或交给 CLI");
  }
  const root = resolve(dir);
  const rootPrefix = root.endsWith(sep) ? root : `${root}${sep}`;
  const absolute = (path: string): string => {
    const full = resolve(root, ...path.split("/"));
    if (full !== root && !full.startsWith(rootPrefix)) throw new Error(`路径越出项目根：${path}`);
    return full;
  };

  const cwd = absolute(input.cwd === "." ? "" : input.cwd);
  mkdirSync(root, { recursive: true });
  // A real volume can alias two different virtual paths (e.g. D.ts/d.ts
  // or src/Src), even though the shared input is valid in a case-sensitive
  // VFS. Fail before running rather than overwrite a file or merge folders.
  const directories = new Set([root]);
  const makeDirectory = (path: string) => {
    if (directories.has(path)) return;
    makeDirectory(dirname(path));
    try {
      mkdirSync(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      if (!readdirSync(dirname(path)).includes(basename(path)) || !lstatSync(path).isDirectory()) {
        throw new Error(`宿主文件系统不能独立创建目录：${path.slice(rootPrefix.length)}`);
      }
    }
    directories.add(path);
  };
  makeDirectory(cwd);

  const filePaths: string[] = [];
  for (const file of input.files) {
    if (!isFile(file)) continue;
    const full = absolute(file.path);
    makeDirectory(dirname(full));
    try {
      writeFileSync(full, file.text, { flag: "wx" });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new Error(`宿主文件系统不能独立创建文件：${file.path}`);
      throw error;
    }
    filePaths.push(full);
  }

  const symlinks: MaterializedProjectSymlink[] = [];
  for (const file of input.files) {
    if (isFile(file)) continue;
    const full = absolute(file.path);
    makeDirectory(dirname(full));
    if (lstatSync(full, { throwIfNoEntry: false }) !== undefined) throw new Error(`符号链接路径已存在：${file.path}`);
    try {
      // 关键：原始 relative target 原样交给文件系统；不先 resolve 再改写，
      // 因为 target 中的 `..` 可能穿过 target 内部的链接。
      symlinkSync(file.target, full);
    } catch (error) {
      throw new Error(`无法创建符号链接 ${file.path} -> ${file.target}：${error instanceof Error ? error.message : String(error)}`);
    }
    symlinks.push({ path: file.path, target: file.target, lexicalTarget: lexicalSymlinkTarget(file) });
  }

  // Check the native resolution after all links are installed. A native
  // volume can resolve aliases differently from the case-sensitive input map.
  // Do not run a checker if a link cannot be verified against this tree.
  const physicalRoot = realpathSync.native(root);
  const physicalPrefix = physicalRoot.endsWith(sep) ? physicalRoot : `${physicalRoot}${sep}`;
  for (const { path, target } of symlinks) {
    let destination: string;
    try { destination = realpathSync.native(absolute(path)); }
    catch { throw new Error(`无法核实符号链接目标：${path} -> ${target}`); }
    if (destination !== physicalRoot && !destination.startsWith(physicalPrefix)) {
      throw new Error(`符号链接目标越出项目根：${path} -> ${target}`);
    }
  }

  let invocation: MaterializedProjectInvocation;
  switch (input.invocation.kind) {
    case "project":
      invocation = { kind: "project", configPath: absolute(input.invocation.configPath) };
      break;
    case "cli":
      invocation = { kind: "cli", args: [...input.invocation.args] };
      break;
    case "files":
      invocation = {
        kind: "files",
        files: input.invocation.files.map(absolute),
        args: [...input.invocation.args],
      };
      break;
  }

  const fromCwd = (path: string): string => {
    const full = resolve(cwd, path);
    if (full !== root && !full.startsWith(rootPrefix)) throw new Error(`program 路径越出项目根：${path}`);
    return full;
  };
  const rebase = (options: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> =>
    Object.fromEntries(Object.entries(options).map(([name, value]) => {
      if (typeof value !== "string" || !PROGRAM_PATH_OPTIONS.has(name.toLowerCase())) return [name, value];
      return [name, fromCwd(value)];
    }));
  const program = input.program === undefined ? undefined : {
    diagnosticPolicy: input.program.diagnosticPolicy,
    programPasses: "independent-pre-post" as const,
    emitOn: "post-emit" as const,
    compilerOptions: rebase(input.program.compilerOptions),
    preCompilerOptions: rebase(input.program.preCompilerOptions),
    ...(input.program.caseSensitive === undefined ? {} : { caseSensitive: input.program.caseSensitive }),
  } as const;

  return { root, cwd, files: filePaths, symlinks, invocation, ...(program === undefined ? {} : { program }) };
}
