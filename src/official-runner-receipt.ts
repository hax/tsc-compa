import { posix } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { OfficialRunnerInput } from "./official-inventory.ts";
import type { OfficialCompilerRunnerPlan } from "./case-model.ts";
import { isVirtualDrivePath, programOptionsUseVirtualDrive, projectUsesVirtualDrive, validateProjectInput, type ProjectInput, type ProjectRawByteFile } from "./project-input.ts";

import { virtualProgramPath } from "./program-receipt.ts";
import { sha256 } from "./provenance.ts";

const pathOptions = new Set(["baseUrl", "declarationDir", "outDir", "outFile", "rootDir", "tsBuildInfoFile"]);
const pathLists = new Set(["rootDirs", "typeRoots"]);

function rootRelative(path: string): string {
  if (!path.startsWith("/") || posix.normalize(path) !== path || path.startsWith("//")) {
    throw new Error(`不能重基官方虚拟路径：${path}`);
  }
  return path === "/" ? "." : path.slice(1);
}

/** Verify the original tree used to parse an embedded config. Receipt roots
 * and options are observations, not values to pass to a different checker. */
export function verifyEmbeddedConfigFixture(input: ProjectInput, fixture: OfficialCompilerRunnerPlan, receipt: OfficialRunnerInput): string | undefined {
  try {
    if (input.invocation.kind !== "project" || fixture.embeddedConfig?.path !== input.invocation.configPath || input.program !== undefined) {
      return "官方嵌入配置入口不一致";
    }
    if (input.cwd !== rootRelative(receipt.cwd)) return "嵌入配置的工作目录与官方运行器不同";
    const path = isVirtualDrivePath(fixture.embeddedConfig.path) ? fixture.embeddedConfig.path : `/${fixture.embeddedConfig.path}`;
    if (receipt.compilerOptions.configFilePath !== path || posix.dirname(path) !== receipt.baseDirectory) {
      return "嵌入配置路径或基准目录与官方运行器不同";
    }
    if (receipt.fixtureFiles === undefined || receipt.fixtureLinks === undefined ||
        !isDeepStrictEqual(fixture.fixtureFiles, receipt.fixtureFiles) || !isDeepStrictEqual(fixture.fixtureLinks, receipt.fixtureLinks)) {
      return "还原的配置解析文件和符号链接与官方运行器不一致";
    }
    const files: Record<string, string> = {}, links: Record<string, string> = {};
    for (const file of input.files) {
      const key = isVirtualDrivePath(file.path) ? file.path : `/${file.path}`;
      if (file.kind === "symlink") links[key] = posix.join(posix.dirname(key), file.target);
      else files[key] = sha256(file.text);
    }
    if (!isDeepStrictEqual(files, receipt.fixtureFiles) || !isDeepStrictEqual(links, receipt.fixtureLinks)) {
      return "实际交付树不是已经核实的配置解析文件树";
    }
  } catch (error) { return error instanceof Error ? error.message : String(error); }
}

/** The runner picks Program options; the adapter only relocates the virtual tree. */
export function applyOfficialRunnerReceipt(input: ProjectInput, receipt: OfficialRunnerInput,
  fixture?: Pick<OfficialCompilerRunnerPlan, "fixtureFiles" | "fixtureLinks" | "fixtureBytes">):
  { status: "ok"; input: ProjectInput } | { status: "uncovered"; reason: string } {
  const gap = (reason: string) => ({ status: "uncovered" as const, reason });
  if (receipt.baseDirectory !== receipt.cwd) return gap("官方 Program 的基准目录不同于运行器工作目录；当前会话未还原");
  if (input.invocation.kind !== "files") return gap("官方 Program 需要原始项目配置及官方运行器条件；当前调用未还原");
  try {
    if (input.cwd !== rootRelative(receipt.cwd)) return gap("还原的工作目录与官方运行器不一致");
    if (!isDeepStrictEqual(input.invocation.files.map(virtualProgramPath), receipt.rootFiles)) {
      return gap("还原的入口文件与官方运行器不一致");
    }
    if (projectUsesVirtualDrive(input) || programOptionsUseVirtualDrive(receipt.compilerOptions)) {
      if (receipt.fixtureFiles === undefined || receipt.fixtureLinks === undefined) {
        return gap("含独立盘符的官方输入缺少运行器的原始文件与符号链接记录");
      }
      for (const file of input.files) {
        if (isVirtualDrivePath(file.path) && (file.kind === "symlink" || receipt.fixtureFiles[file.path] !== sha256(file.text))) {
          return gap(`盘符文件与官方运行器的原始内容不一致：${file.path}`);
        }
      }
    }
    if (receipt.fixtureFiles !== undefined && !isDeepStrictEqual(fixture?.fixtureFiles, receipt.fixtureFiles)) {
      return gap("还原的原始文件路径或内容与官方运行器不一致");
    }
    if (receipt.fixtureLinks !== undefined && !isDeepStrictEqual(fixture?.fixtureLinks, receipt.fixtureLinks)) {
      return gap("还原的符号链接与官方运行器不一致");
    }
    let rawByteFiles: readonly ProjectRawByteFile[] | undefined;
    if (fixture?.fixtureBytes !== undefined) {
      const entries = Object.entries(fixture.fixtureBytes);
      if (entries.length !== 1 || receipt.rootFiles.length !== 1) {
        return gap("当前只承认一个已核实的 official raw-byte 单元");
      }
      const [virtualPath, encoded] = entries[0]!;
      if (virtualPath !== receipt.rootFiles[0]) return gap("raw-byte 单元不是唯一入口");
      const rel = rootRelative(virtualPath);
      if (!input.files.some((file) => file.kind !== "symlink" && file.path === rel)) {
        return gap("raw-byte 单元不在还原文件树中");
      }
      const bytes = Buffer.from(encoded, "base64");
      if (bytes.length === 0 || bytes.toString("base64") !== encoded ||
          sha256(bytes) !== receipt.fixtureFiles?.[virtualPath]) {
        return gap("raw-byte 单元摘要与官方 fixtureFiles 不一致");
      }
      rawByteFiles = [{ path: rel, contentBase64: encoded, size: bytes.length, sha256: sha256(bytes) }];
    }
    const relocated = (path: unknown): string => {
      if (typeof path !== "string") throw new Error("官方路径选项不是字符串");
      if (path === "" || isVirtualDrivePath(path)) return path;
      const relative = rootRelative(path);
      const fromCwd = posix.relative(input.cwd, relative) || ".";
      // A POSIX component containing a colon must not become a distinct drive.
      return isVirtualDrivePath(fromCwd) ? `./${fromCwd}` : fromCwd;
    };
    const compilerOptions = Object.fromEntries(Object.entries(receipt.compilerOptions).map(([name, value]) => {
      if (pathOptions.has(name)) return [name, relocated(value)];
      if (pathLists.has(name)) {
        if (!Array.isArray(value)) throw new Error(`官方路径列表 ${name} 格式不正确`);
        return [name, value.map(relocated)];
      }
      if (["configFilePath", "pathsBasePath", "paths"].includes(name)) throw new Error(`当前 Program 入口无法保真交付 ${name}`);
      if (name === "runExternalCode" && value === true) throw new Error("当前 Program 入口不提供官方内容映射宿主");
      return [name, value];
    }));
    const result: ProjectInput = { ...input, invocation: { ...input.invocation, args: [] }, program: {
      diagnosticPolicy: "official-program", programPasses: "independent-pre-post", emitOn: "post-emit", compilerOptions,
      preCompilerOptions: { ...compilerOptions, traceResolution: false },
      captureSuggestions: receipt.captureSuggestions,
      caseSensitive: receipt.caseSensitive,
      ...(rawByteFiles === undefined ? {} : { rawByteFiles }),
    } };
    const validation = validateProjectInput(result);
    return validation.ok ? { status: "ok", input: result } : gap(validation.issues.map(({ message }) => message).join("；"));
  } catch (error) {
    return gap(error instanceof Error ? error.message : String(error));
  }
}
