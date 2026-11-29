import { posix } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { OfficialRunnerInput } from "./official-inventory.ts";
import type { OfficialCompilerRunnerPlan } from "./case-model.ts";
import { validateProjectInput, type ProjectInput } from "./project-input.ts";

const pathOptions = new Set(["baseUrl", "declarationDir", "outDir", "outFile", "rootDir", "tsBuildInfoFile"]);
const pathLists = new Set(["rootDirs", "typeRoots"]);

function rootRelative(path: string): string {
  if (!path.startsWith("/") || posix.normalize(path) !== path || path.startsWith("//")) {
    throw new Error(`不能重基官方虚拟路径：${path}`);
  }
  return path === "/" ? "." : path.slice(1);
}

/** The runner picks Program options; the adapter only relocates the virtual tree. */
export function applyOfficialRunnerReceipt(input: ProjectInput, receipt: OfficialRunnerInput,
  fixture?: Pick<OfficialCompilerRunnerPlan, "fixtureFiles" | "fixtureLinks">):
  { status: "ok"; input: ProjectInput } | { status: "uncovered"; reason: string } {
  const gap = (reason: string) => ({ status: "uncovered" as const, reason });
  if (!receipt.caseSensitive) return gap("官方 Program 使用不区分大小写的文件系统；当前会话未还原");
  if (receipt.captureSuggestions) return gap("官方 Program 要求收集建议诊断；当前输入尚未交付这一条件");
  if (receipt.baseDirectory !== receipt.cwd) return gap("官方 Program 的基准目录不同于运行器工作目录；当前会话未还原");
  if (input.invocation.kind !== "files") return gap("官方 Program 需要原始项目配置及官方运行器条件；当前调用未还原");
  try {
    if (input.cwd !== rootRelative(receipt.cwd)) return gap("还原的工作目录与官方运行器不一致");
    if (!isDeepStrictEqual(input.invocation.files, receipt.rootFiles.map(rootRelative))) return gap("还原的入口文件与官方运行器不一致");
    if (receipt.fixtureFiles !== undefined && !isDeepStrictEqual(fixture?.fixtureFiles, receipt.fixtureFiles)) {
      return gap("还原的原始文件路径或内容与官方运行器不一致");
    }
    if (receipt.fixtureLinks !== undefined && !isDeepStrictEqual(fixture?.fixtureLinks, receipt.fixtureLinks)) {
      return gap("还原的符号链接与官方运行器不一致");
    }
    const relocated = (path: unknown): string => {
      if (typeof path !== "string") throw new Error("官方路径选项不是字符串");
      if (path === "") return path;
      const relative = rootRelative(path);
      return posix.relative(input.cwd, relative) || ".";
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
    } };
    const validation = validateProjectInput(result);
    return validation.ok ? { status: "ok", input: result } : gap(validation.issues.map(({ message }) => message).join("；"));
  } catch (error) {
    return gap(error instanceof Error ? error.message : String(error));
  }
}
