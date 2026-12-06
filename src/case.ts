// 官方用例文件的解析：case 指令、虚拟文件切分与编译选项推导。
//
// 官方 corpus（microsoft/TypeScript 的 tests/cases）用行内指令描述用例：
//
//   // @target: es2015
//   // @strict: true
//   // @filename: a.ts
//   ...a.ts 的内容...
//
// 只有 TS7 Go runner 的 optionRegex 能识别的行才算指令；指令行本身不进入
// 源文本。单文件用例没有 @filename，虚拟文件名取用例文件名。
// 这里只做「把官方声明翻译成 tsc 可接受的选项」；哪些指令在 v0 被支持/跳过/
// 忽略见下方三张表，完整口径与后续对齐计划见 docs/DESIGN.md。

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, posix } from "node:path";
import type { CaseFile, CompilerOption, CompilerOptions, OptionValue } from "./types.ts";
import type { OfficialCheckOrder, OfficialCheckOrderCondition, OfficialCompilerCaseSource, OfficialCompilerRunnerPlan, OfficialEmbeddedConfig, OfficialOverlayOption, RestoreOfficialCompilerCaseResult } from "./case-model.ts";
import { decodeCaseText } from "./discover.ts";
import { isVirtualDrivePath, validateProjectInput, type ProjectFile, type ProjectInput } from "./project-input.ts";
import { isValidCaseId } from "./discover.ts";
import { sha256 } from "./provenance.ts";

// 官方 TS7 Go runner 的 optionRegex 固定在行首并强制 `@name:`：
//   `(?m)^\/{2}\s*@(\w+)\s*:\s*([^\r\n]*)`
// 因此 `// @strict` 这类无冒号行不是元数据，必须作为源文本保留，
// 否则诊断行号会整体偏移。缩进的 `// @internal` 同理是源码注释。
const META = /^\/{2}\s*@(\w+)\s*:\s*([^\r\n]*)/;

interface OptionSpec {
  /** tsc canonical 选项名（命令行参数拼作 --name）；harness 项不生成编译器参数。 */
  name: string;
  kind: "bool" | "string" | "list";
  harness?: "checkOrder";
}

// v0 支持的选项指令。名字按官方写法的小写匹配，flag 用 canonical 拼写。
const OPTION_DIRECTIVES: Record<string, OptionSpec> = {
  strict: { name: "strict", kind: "bool" },
  strictnullchecks: { name: "strictNullChecks", kind: "bool" },
  strictfunctiontypes: { name: "strictFunctionTypes", kind: "bool" },
  strictbindcallapply: { name: "strictBindCallApply", kind: "bool" },
  strictpropertyinitialization: { name: "strictPropertyInitialization", kind: "bool" },
  strictbuiltiniteratorreturn: { name: "strictBuiltinIteratorReturn", kind: "bool" },
  noimplicitany: { name: "noImplicitAny", kind: "bool" },
  noimplicitthis: { name: "noImplicitThis", kind: "bool" },
  alwaysstrict: { name: "alwaysStrict", kind: "bool" },
  useunknownincatchvariables: { name: "useUnknownInCatchVariables", kind: "bool" },
  exactoptionalpropertytypes: { name: "exactOptionalPropertyTypes", kind: "bool" },
  nouncheckedindexedaccess: { name: "noUncheckedIndexedAccess", kind: "bool" },
  nopropertyaccessfromindexsignature: { name: "noPropertyAccessFromIndexSignature", kind: "bool" },
  noimplicitoverride: { name: "noImplicitOverride", kind: "bool" },
  nounusedlocals: { name: "noUnusedLocals", kind: "bool" },
  nounusedparameters: { name: "noUnusedParameters", kind: "bool" },
  nofallthroughcasesinswitch: { name: "noFallthroughCasesInSwitch", kind: "bool" },
  noimplicitreturns: { name: "noImplicitReturns", kind: "bool" },
  esmoduleinterop: { name: "esModuleInterop", kind: "bool" },
  allowsyntheticdefaultimports: { name: "allowSyntheticDefaultImports", kind: "bool" },
  skiplibcheck: { name: "skipLibCheck", kind: "bool" },
  skipdefaultlibcheck: { name: "skipDefaultLibCheck", kind: "bool" },
  usedefineforclassfields: { name: "useDefineForClassFields", kind: "bool" },
  experimentaldecorators: { name: "experimentalDecorators", kind: "bool" },
  isolatedmodules: { name: "isolatedModules", kind: "bool" },
  verbatimmodulesyntax: { name: "verbatimModuleSyntax", kind: "bool" },
  erasablesyntaxonly: { name: "erasableSyntaxOnly", kind: "bool" },
  allowunreachablecode: { name: "allowUnreachableCode", kind: "bool" },
  allowunusedlabels: { name: "allowUnusedLabels", kind: "bool" },
  noresolve: { name: "noResolve", kind: "bool" },
  resolvejsonmodule: { name: "resolveJsonModule", kind: "bool" },
  allowimportingtsextensions: { name: "allowImportingTsExtensions", kind: "bool" },
  rewriterelativeimportextensions: { name: "rewriteRelativeImportExtensions", kind: "bool" },
  disabledynamicimportextensionrewriting: { name: "disableDynamicImportExtensionRewriting", kind: "bool" },
  allowarbitraryextensions: { name: "allowArbitraryExtensions", kind: "bool" },
  nouncheckedsideeffectimports: { name: "noUncheckedSideEffectImports", kind: "bool" },
  preservesymlinks: { name: "preserveSymlinks", kind: "bool" },
  declaration: { name: "declaration", kind: "bool" },
  emitdeclarationonly: { name: "emitDeclarationOnly", kind: "bool" },
  target: { name: "target", kind: "string" },
  module: { name: "module", kind: "string" },
  moduleresolution: { name: "moduleResolution", kind: "string" },
  moduledetection: { name: "moduleDetection", kind: "string" },
  lib: { name: "lib", kind: "list" },
  checkorder: { name: "checkOrder", kind: "string", harness: "checkOrder" },
};

const CHECK_ORDERS = new Set<OfficialCheckOrder>(["default", "reverse", "isolated", "typesfirst", "editorfirst"]);

function checkOrderCondition(rawValue: string | null): OfficialCheckOrderCondition | null {
  if (rawValue === null) return { rawValue, order: "default", requiresNonDefaultExecution: false };
  const order = rawValue.trim().toLowerCase();
  if (!CHECK_ORDERS.has(order as OfficialCheckOrder)) return null;
  return { rawValue, order: order as OfficialCheckOrder, requiresNonDefaultExecution: order !== "default" };
}

// v0 直接跳过的指令：它们改变「被测环境」而不是检查规则本身，skeleton 阶段
// 不对这类用例下结论。每条都给出可读的 skip 原因。
const SKIP_DIRECTIVES: Record<string, string> = {
  allowjs: "@allowJs",
  checkjs: "@checkJs",
  jsx: "@jsx",
  jsximportsource: "@jsxImportSource",
  jsxfactory: "@jsxFactory",
  jsxfragmentfactory: "@jsxFragmentFactory",
  notypesandsymbols: "@noTypesAndSymbols",
  libfiles: "@libFiles",
  symlink: "@symlink",
  link: "@link",
  currentdirectory: "@currentDirectory",
  baselinefile: "@baselineFile",
  includebuiltfile: "@includeBuiltFile",
  fullemitpaths: "@fullEmitPaths",
  noimplicitreferences: "@noImplicitReferences",
  typescriptversion: "@typescriptVersion",
  // 环境相关：依赖 @types 包或工程布局，skeleton 的临时目录环境不具备
  types: "@types",
  typeroots: "@typeRoots",
  paths: "@paths",
  basedir: "@baseUrl",
  baseroot: "@baseUrl",
  rootdirs: "@rootDirs",
};

// 忽略的指令：只影响 emit/诊断文案/速度，不影响 v0 比较的「错误码 + 位置」。
const IGNORED_DIRECTIVES = new Set([
  "declarationmap", "outdir", "outfile",
  "out", "sourcemap", "inlinesourcemap", "maproot", "sourceroot", "removecomments",
  "noemit", "noemitonerror", "noemithelpers", "emitdecoratormetadata",
  "importhelpers", "downleveliteration", "preserveconstenums", "newline",
  "noerrortruncation", "pretty", "traceresolution", "diagnostics",
  "extendeddiagnostics", "generatecpuprofile", "listfiles", "listemittedfiles",
  "explainfiles", "incremental", "composite", "tsbuildinfofile", "watch",
  "preservewatchoutput", "disablesizelimit", "maxnodemoduledepth",
  "disablesourceofprojectreferenceredirect", "assumechangesonlyaffectdirectdependencies",
  "usejsxelementtypes", "comments", "importsnotusedasvalues",
  "preservevalueimports", "noimplicitusestrict",
]);

/** 用例虚拟文件允许的扩展名；其它（.js/.jsx/.json 等）在 v0 直接跳过。 */
const TS_EXT = /\.(ts|mts|cts)$/;

export interface ParsedCase {
  id: string;
  files: CaseFile[];
  /** 由指令推导的选项（不含默认值）。 */
  options: CompilerOptions;
  /** 非 null 时整个用例跳过，值为分类原因。 */
  skip: string | null;
  ignored: string[];
  unknown: string[];
  multiValueDirectives: string[];
  optionSettings?: Record<string, string>;
  absoluteFiles: string[];
}

function parseValue(kind: OptionSpec["kind"], raw: string): OptionValue | null {
  if (kind === "bool") {
    const v = raw.trim().toLowerCase();
    if (v === "" || v === "true") return true;
    if (v === "false") return false;
    return null;
  }
  if (kind === "list") {
    return raw.split(",").map((s) => s.trim()).filter((s) => s.length > 0);
  }
  const v = raw.trim();
  return v.length === 0 ? null : v;
}

/** 规范化虚拟文件路径：去掉前导 `/` 与 `./`；含 `..` 视为越界（跳过）。 */
function normalizeVirtualPath(path: string): { path: string; escapes: boolean } {
  const p = path.trim().replace(/^\.\/+/, "").replace(/^\/+/, "");
  const escapes = p.split("/").some((seg) => seg === "..");
  return { path: p, escapes };
}

export function parseCase(raw: string, id: string): ParsedCase {
  const result: ParsedCase = {
    id,
    files: [],
    options: [],
    skip: null,
    ignored: [],
    unknown: [],
    multiValueDirectives: [],
    absoluteFiles: [],
  };
  const directives = new Map<string, string>();
  const lines = raw.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/);
  let currentPath: string | null = null;
  let buffer: string[] = [];

  for (const line of lines) {
    const m = META.exec(line);
    if (m === null) {
      // 与官方 harness 的 makeUnitsFromTest 对齐：每个单元的首个非空行之前
      // 的空行不进入内容（harness 里 content 在首行之前保持空串，空行被吞），
      // 否则基线行号会整体 +1。
      if (buffer.length === 0 && line.length === 0) continue;
      buffer.push(line);
      continue;
    }
    const key = m[1]!.toLowerCase();
    const value = (m[2] ?? "").trim();
    if (key === "filename") {
      if (currentPath !== null) result.files.push({ path: currentPath, text: buffer.join("\n") });
      const normalized = normalizeVirtualPath(value);
      if (normalized.escapes) result.skip ??= "虚拟文件路径越出用例根";
      if (/^[A-Za-z]:|^\\/.test(value)) result.skip ??= "不支持 Windows 绝对虚拟文件路径";
      if (value.startsWith("/")) result.absoluteFiles.push(value);
      currentPath = normalized.path.length > 0 ? normalized.path : null;
      buffer = [];
      continue;
    }
    if (currentPath !== null) {
      // @filename 之后的指令只作用于后面的文件；v0 视为未知形态，跳过用例。
      result.unknown.push(`@${key}（位于文件内容之间）`);
      continue;
    }
    if (SKIP_DIRECTIVES[key] !== undefined) {
      result.skip ??= SKIP_DIRECTIVES[key]!;
    } else if (OPTION_DIRECTIVES[key] !== undefined) {
      directives.set(key, value);
    } else if (IGNORED_DIRECTIVES.has(key)) {
      result.ignored.push(key);
    } else {
      result.unknown.push(`@${m[1]!}`);
    }
  }

  if (currentPath !== null) {
    result.files.push({ path: currentPath, text: buffer.join("\n") });
  } else {
    result.files.push({ path: basename(id), text: buffer.join("\n") });
  }

  result.optionSettings = Object.fromEntries(directives);
  for (const [key, value] of directives) {
    const spec = OPTION_DIRECTIVES[key]!;
    if (spec.kind !== "list" && value.includes(",")) {
      result.multiValueDirectives.push(`@${key}`);
      continue;
    }
    const parsed = parseValue(spec.kind, value);
    if (parsed === null) {
      result.unknown.push(`@${key} 的值无法解析：${value}`);
      continue;
    }
    if (spec.harness === undefined) result.options.push({ name: spec.name, value: parsed });
  }

  for (const file of result.files) {
    if (!TS_EXT.test(file.path)) result.skip ??= `含非 TS 虚拟文件 ${basename(file.path)}`;
  }
  return result;
}

const OFFICIAL_FILENAME = /^\/\/\s*@(filename)\s*:\s*([^\r\n]*)/i;
const OFFICIAL_OPTION = /^\/\/\s*@(\w+)\s*:\s*([^\r\n]*)/;
const OFFICIAL_LINK = /^\/\/\s*@link\s*:\s*([^\r\n]*?)\s*->\s*([^\r\n]*)/;
const OFFICIAL_CONFIG_NAME = /^(tsconfig|jsconfig)\.json$/i;
const OFFICIAL_DEFAULT_CWD = ".src";

interface OfficialUnit {
  path: string;
  text: string;
  /** 文件级 `@symlink` 目标，按官方顺序保存。 */
  symlinks: string[];
}

interface OfficialScan {
  units: OfficialUnit[];
  /** 全局顶层配置，按出现顺序保存最终值。 */
  options: Map<string, { rawName: string; value: string }>;
  linkDirectives: { path: string; target: string }[];
  unsupported: string[];
}

function posixDirname(path: string): string {
  const normalized = path.replace(/^\/+/, "");
  const slash = normalized.lastIndexOf("/");
  return slash < 0 ? "." : normalized.slice(0, slash);
}

/** 官方 `testdata/tests/lib` 的固定挂载点；项目根重基为 `.lib`。 */
const OFFICIAL_TEST_LIB_ROOT = "/.lib";
const PROJECT_TEST_LIB_ROOT = ".lib";

/** The pinned parser only looks for reference pragmas in leading comment trivia. */
function leadingLineComments(text: string): { start: number; end: number }[] {
  const comments: { start: number; end: number }[] = [];
  const trivia = /[\s\uFEFF]*/y;
  const line = /[^\r\n\u2028\u2029]*/y;
  let pos = text.startsWith("#!") ? text.search(/[\r\n\u2028\u2029]/) : 0;
  if (pos < 0) return comments;
  while (pos < text.length) {
    trivia.lastIndex = pos;
    trivia.exec(text);
    pos = trivia.lastIndex;
    if (text.startsWith("/*", pos)) {
      const end = text.indexOf("*/", pos + 2);
      if (end < 0) break;
      pos = end + 2;
    } else if (text.startsWith("//", pos)) {
      const start = pos;
      line.lastIndex = pos;
      line.exec(text);
      pos = line.lastIndex;
      comments.push({ start, end: pos });
    } else break;
  }
  return comments;
}

/**
 * 官方 harness 的 includeLibDir 只看 inputFiles 内容是否出现 `/.lib/`，
 * 为真时把整个 `testdata/tests/lib` 树复制进虚拟 FS。这里只读取同一目录，
 * 不在仓库内保存这些第三方声明文件。
 */
function testLibFiles(libDir: string | undefined): Map<string, string> {
  const files = new Map<string, string>();
  const walk = (directory: string, prefix: string): void => {
    const entries = readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    for (const entry of entries) {
      const path = prefix.length === 0 ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) walk(join(directory, entry.name), path);
      else files.set(`${OFFICIAL_TEST_LIB_ROOT}/${path}`, decodeCaseText(readFileSync(join(directory, entry.name))));
    }
  };
  if (libDir !== undefined) walk(libDir, "");
  return files;
}

/** 把官方虚拟根路径重基到项目根，同时保留目标的确切相对语义。 */
function rebaseOfficialPath(raw: string, what: string, allowDrive = false): { path: string; absolute: boolean; unsupported?: string } {
  const value = raw.trim();
  if (value.length === 0) return { path: "", absolute: false, unsupported: `${what} 为空` };
  // The official runner canonicalizes separators in virtual file names, not
  // source text. The independent receipt must still match roots and file bytes.
  const drivePath = value.replaceAll("\\", "/");
  if (allowDrive && isVirtualDrivePath(drivePath) && !drivePath.endsWith("/")) return { path: drivePath, absolute: true };
  if (value.includes("\\") || /^[A-Za-z]:/.test(value)) {
    return { path: value, absolute: true, unsupported: `${what} 含 Windows 路径，当前无法安全重基` };
  }
  if (value.startsWith("/")) {
    const normalized = value.replace(/^\/+/, "");
    if (normalized.length === 0) return { path: "", absolute: true, unsupported: `${what} 指向虚拟根` };
    if (isVirtualDrivePath(normalized)) return { path: normalized, absolute: true, unsupported: `${what} 是 POSIX 路径，不能作为独立盘符` };
    return { path: normalized, absolute: true };
  }
  const normalized = value.replace(/^\.\/+/, "");
  return { path: normalized, absolute: false };
}

function relativeSymlinkTarget(fromPath: string, toPath: string): string {
  const from = posixDirname(fromPath).split("/").filter((part) => part.length > 0 && part !== ".");
  const to = toPath.split("/").filter((part) => part.length > 0 && part !== ".");
  let common = 0;
  while (common < from.length && common < to.length && from[common] === to[common]) common++;
  const up = Array.from({ length: from.length - common }, () => "..");
  const down = to.slice(common);
  return [...up, ...down].join("/") || ".";
}

function officialScan(raw: string): OfficialScan {
  // Go test_case_parser.go uses \r?\n: lone CR belongs to the unit text.
  // Its directive regex matches a prefix up to CR, not an entire logical line.
  const lines = raw.replace(/^\uFEFF/, "").split(/\r?\n/);
  const units: OfficialUnit[] = [];
  const options = new Map<string, { rawName: string; value: string }>();
  const linkDirectives: { path: string; target: string }[] = [];
  const unsupported: string[] = [];
  let current: OfficialUnit | null = null;
  let buffer: string[] = [];
  let seenContent = false;
  let sawFilename = false;

  const flush = (): void => {
    if (current !== null) {
      current.text = buffer.join("\n");
      units.push(current);
    }
    buffer = [];
    seenContent = false;
  };

  for (const line of lines) {
    const link = OFFICIAL_LINK.exec(line);
    if (link !== null) {
      const from = link[1]!.trim();
      const to = link[2]!.trim();
      // 官方 linkRegex 匹配后，makeUnitsFromTest 的 link 处理实际把右侧当
      // 链接路径、左侧当目标（symlinks[to] = from）。
      if (from.length === 0 || to.length === 0) unsupported.push(`@link 解析为空：${line}`);
      else linkDirectives.push({ path: to, target: from });
      continue;
    }
    const filename = OFFICIAL_FILENAME.exec(line);
    if (filename !== null) {
      flush();
      sawFilename = true;
      current = { path: filename[2]!.trim(), text: "", symlinks: [] };
      continue;
    }
    const meta = OFFICIAL_OPTION.exec(line);
    if (meta !== null) {
      const rawName = meta[1]!;
      const name = rawName.toLowerCase();
      // 官方 extractCompilerSettings 对值做 TrimSpace 后再去掉一个行尾 `;`。
      const value = meta[2]!.trim().replace(/;$/, "");
      if (name === "symlink") {
        if (current === null) unsupported.push(`@symlink 出现在第一个 @filename 之前：${value}`);
        else {
          for (const part of value.split(",")) {
            const target = part.trim();
            if (target.length > 0) current.symlinks.push(target);
          }
        }
      } else {
        options.set(name, { rawName, value });
      }
      continue;
    }
    if (current === null) {
      // 无 @filename 的用例把全部内容当作隐式首文件；有 @filename 时，
      // 官方 compiler runner 在首个 @filename 前遇到非注释内容会 panic。
      if (sawFilename && line.trim().length > 0 && !line.trimStart().startsWith("//")) {
        unsupported.push("首个 @filename 前含非注释内容");
      }
      if (!seenContent && line.length === 0) continue;
      seenContent = true;
      buffer.push(line);
      continue;
    }
    if (!seenContent && line.length === 0) continue;
    seenContent = true;
    buffer.push(line);
  }
  // 无 @filename：buffer 是隐式唯一文件的内容，不能再用 flush（current 为 null）。
  if (!sawFilename) {
    units.push({ path: "", text: buffer.join("\n"), symlinks: [] });
  } else {
    flush();
  }

  return { units, options, linkDirectives, unsupported };
}

function overlayValueKind(name: string): "bool" | "string" | "list" {
  if (["strict", "noemit", "declaration", "allowjs", "checkjs", "noimplicitreferences", "notypesandsymbols",
    "rewriterelativeimportextensions", "disabledynamicimportextensionrewriting"].includes(name)) return "bool";
  if (["lib", "types", "typeroots"].includes(name)) return "list";
  return "string";
}

function officialOverlayArgs(options: Readonly<Record<string, string>>): { args: string[]; unrepresentable: string[] } {
  const args: string[] = [];
  const unrepresentable: string[] = [];
  for (const [rawName, value] of Object.entries(options)) {
    const name = rawName.toLowerCase();
    if (name === "filename" || name === "symlink" || name === "link" || name === "currentdirectory" ||
        name === "noimplicitreferences" || name === "typescriptversion" || name === "baselinefile" ||
        name === "includebuiltfile" || name === "libfiles" || name === "notypesandsymbols" ||
        name === "fullemitpaths" || name === "usecasesensitivefilenames" || name === "runexternalcode" || name === "checkorder") continue;
    if ((value.includes(",") && overlayValueKind(name) !== "list") || value === "*" || /^\s*[-!]/.test(value)) {
      unrepresentable.push(`@${rawName}: 配置值 ${value} 需要官方展开语义，不能直接编码`);
      continue;
    }
    if (overlayValueKind(name) === "bool" && !/^(?:true|false)$/i.test(value)) {
      unrepresentable.push(`@${rawName}: 布尔值 ${value} 无法直接编码`);
      continue;
    }
    args.push(`--${rawName}`, value);
  }
  return { args, unrepresentable };
}

function isEmbeddedConfig(path: string): boolean {
  return OFFICIAL_CONFIG_NAME.test(basename(path));
}

/**
 * 从官方 inventory 的一条 source + configurationOptions 还原项目输入。
 *
 * 不枚举、不自行展开配置组合；`configurationOptions` 就是该 inventory 项已选定
 * 的官方 TestConfiguration 键值映射。`sourceId` 是 corpus 相对路径，`corpusPath`
 * 仅用于读取源文件。选定的 map 与用例顶层 `@` 指令同名时覆盖指令值。
 */
export function restoreOfficialCompilerCase(source: OfficialCompilerCaseSource): RestoreOfficialCompilerCaseResult {
  const { sourceId } = source;
  if (!isValidCaseId(sourceId)) {
    return { status: "unsupported", id: sourceId, configuration: null, reason: "非法 source ID", details: [sourceId] };
  }
  if (source.text !== undefined && source.corpusPath !== undefined) {
    return { status: "unsupported", id: sourceId, configuration: null, reason: "text 与 corpusPath 只能二选一", details: [] };
  }
  let raw: string;
  let sourceRawBytes: Buffer | undefined;
  try {
    if (source.text !== undefined) raw = source.text;
    else if (source.corpusPath !== undefined) raw = decodeCaseText(readFileSync(join(source.corpusPath, ...sourceId.split("/"))));
    else throw new Error("缺少 text 或 corpusPath");
    sourceRawBytes = source.bytes === undefined ? undefined : Buffer.from(source.bytes);
  } catch (error) {
    return { status: "unsupported", id: sourceId, configuration: null, reason: "无法读取用例源码",
      details: [error instanceof Error ? error.message : String(error)] };
  }

  const scan = officialScan(raw);
  const unsupported = [...scan.unsupported];
  if (scan.units.length === 0) unsupported.push("没有可还原的官方单元");

  // 官方仅把最后一个 @filename 当默认入口（除非显式 noImplicitReferences 等）。
  const units = scan.units.map((unit) => ({ ...unit }));
  if (units.length === 1 && units[0]!.path === "") units[0]!.path = basename(sourceId);

  // CompileFilesEx 只在 inputFiles（toBeCompiled）的内容出现 `/.lib/` 时挂载
  // 整个 testdata/tests/lib。otherFiles 不触发；对应源引用仍会被真实编译器解析。
  // 这里只处理可核实映射：testdata/tests/lib 中不存在的路径不替代、不猜内容，
  // 记为未覆盖，避免把测试器缺文件误报成候选 TS6053。
  const usesTestLib = units.some((unit) => unit.text.includes(OFFICIAL_TEST_LIB_ROOT + "/"));
  let libTree = new Map<string, string>();
  if (usesTestLib && source.libDir !== undefined) {
    try {
      libTree = testLibFiles(source.libDir);
    } catch (error) {
      unsupported.push(`无法读取固定 testdata/tests/lib：${error instanceof Error ? error.message : String(error)}`);
    }
  } else if (usesTestLib) {
    unsupported.push("输入引用官方 /.lib 测试库，但未提供固定 testdata/tests/lib");
  }
  const libRewrites: { file: string; reference: string; projectReference: string }[] = [];

  // 官方 makeUnitsFromTest 只取第一个 tsconfig/jsconfig 作为嵌入配置；若还有
  // 同名配置单元，当前不能把它同时当普通文件与项目入口，显式不还原。
  const embeddedUnits = units.filter((unit) => isEmbeddedConfig(unit.path));
  const preserveEmbedded = source.restoreEmbeddedInput === true && source.runnerProvidesProgramOptions === true && source.preserveVirtualRoot === true;
  if (embeddedUnits.length > 1 && !preserveEmbedded) unsupported.push("用例含多个嵌入 tsconfig/jsconfig，当前不支持");
  const embedded = embeddedUnits[0] ?? null;
  const allUnits = embedded === null ? units : units.filter((unit) => unit !== embedded);
  if (allUnits.length === 0) unsupported.push("用例没有源码单元");

  const optionMap = scan.options;
  if (source.configurationOptions !== undefined) {
    const entries = source.configurationOptions instanceof Map
      ? source.configurationOptions.entries()
      : Object.entries(source.configurationOptions);
    for (const [rawName, value] of entries) {
      if (typeof rawName !== "string" || typeof value !== "string") {
        unsupported.push(`configurationOptions 含非字符串键值：${String(rawName)}`);
        continue;
      }
      optionMap.set(rawName.toLowerCase(), { rawName, value });
    }
  }

  const rawCheckOrder = optionMap.get("checkorder")?.value ?? null;
  const parsedCheckOrder = checkOrderCondition(rawCheckOrder);
  const checkOrder = parsedCheckOrder ?? checkOrderCondition(null)!;
  if (parsedCheckOrder === null) {
    unsupported.push(`官方运行器条件 @checkOrder 的值无效：${rawCheckOrder ?? ""}`);
  } else if (parsedCheckOrder.requiresNonDefaultExecution) {
    unsupported.push(`官方运行器条件 @checkOrder=${parsedCheckOrder.rawValue} 尚未保真执行，不能按默认 Program 顺序运行`);
  }

  // 官方虚拟根是 `/`，compiler runner 默认 cwd 是 `/.src`。项目根代表官方
  // `/`，因此默认 cwd 是 `.src`；相对 @filename 会落在 cwd 下，绝对虚拟路径
  // 相对项目根。显式 @currentDirectory 按官方 ToRootedDirectoryPath 规则重基。
  // 这是运行器条件，不是编译器默认值；注入方式见 runner.harness。
  for (const name of ["libfiles", "includebuiltfile", "usecasesensitivefilenames", "runexternalcode", "capturesuggestions", "reportdiagnostics"]) {
    if (source.runnerProvidesProgramOptions === true && (name === "capturesuggestions" || name === "usecasesensitivefilenames")) continue;
    // Keep the declared input for content-mapper cases without activating or
    // invoking external code. The caller will report an invocation gap.
    if (preserveEmbedded && embedded !== null && name === "runexternalcode") continue;
    if (optionMap.has(name)) unsupported.push(`官方运行器条件 @${name} 尚未还原`);
  }
  const rawCurrent = optionMap.get("currentdirectory")?.value;
  let cwd = OFFICIAL_DEFAULT_CWD;
  if (rawCurrent !== undefined && rawCurrent.length > 0) {
    if (rawCurrent.includes("\\") || /^[A-Za-z]:/.test(rawCurrent)) unsupported.push(`@currentDirectory 含 Windows 路径：${rawCurrent}`);
    else if (rawCurrent.startsWith("/")) {
      const stripped = rawCurrent.replace(/^\/+/, "").replace(/\/+$/, "");
      cwd = stripped.length === 0 ? "." : stripped;
    } else {
      const stripped = rawCurrent.replace(/^\.\/+/, "").replace(/\/+$/, "");
      const joined = `${OFFICIAL_DEFAULT_CWD}/${stripped}`;
      cwd = posix.normalize(joined);
      if (cwd === ".src" && stripped === ".") cwd = OFFICIAL_DEFAULT_CWD;
    }
  }

  const rootedPath = (path: string): string => {
    if (path.startsWith("/")) {
      const stripped = path.replace(/^\/+/, "");
      return stripped.length === 0 ? "." : stripped;
    }
    const relative = path.replace(/^\.\/+/, "");
    return cwd === "." ? relative : posix.normalize(`${cwd}/${relative}`);
  };
  /** 只重写 triple-slash `reference path="/.lib/..."`；不改 import/require 等源码语义。 */
  const rebaseTestLibReference = (text: string, file: string): string => {
    let from = 0;
    let output = "";
    for (const { start, end } of leadingLineComments(text)) {
      const match = /^(\/\/\/[\t ]*<reference[\t ]+(?:preserve[\t ]*=[\t ]*(?:"(?:true|false)"|'(?:true|false)')[\t ]+)?path[\t ]*=[\t ]*)(["'])\/\.lib\/([^"']+)\2(?=(?:[\t ]+preserve[\t ]*=[\t ]*(?:"(?:true|false)"|'(?:true|false)'))?[\t ]*\/>[\t ]*$)/.exec(text.slice(start, end));
      if (!match) continue;
      const [original, prefix, quote, target] = match;
      if (original === undefined || prefix === undefined || quote === undefined || target === undefined) continue;
      const reference = `${OFFICIAL_TEST_LIB_ROOT}/${target}`;
      if (!libTree.has(reference)) {
        unsupported.push(`官方测试库映射缺失：${reference}`);
        continue;
      }
      const projectReference = relativeSymlinkTarget(file, `${PROJECT_TEST_LIB_ROOT}/${target}`);
      libRewrites.push({ file, reference, projectReference });
      output += text.slice(from, start) + `${prefix}${quote}${projectReference}${quote}`;
      from = start + original.length;
    }
    return output + text.slice(from);
  };
  const allowDrive = (embedded === null || preserveEmbedded) && source.preserveVirtualRoot === true && source.runnerProvidesProgramOptions === true;
  const normalizedUnits: { original: string; path: string; text: string; symlinks: string[] }[] = [];
  for (const unit of allUnits) {
    const rebased = rebaseOfficialPath(unit.path, `@filename ${unit.path}`, allowDrive);
    if (rebased.unsupported !== undefined) unsupported.push(rebased.unsupported);
    // 绝对虚拟路径以官方 `/` 为根重基；相对路径以 official cwd（默认 .src）为根。
    const path = rebased.absolute ? rebased.path : rootedPath(rebased.path);
    normalizedUnits.push({ original: unit.path, path, text: unit.text, symlinks: unit.symlinks });
  }
  const embeddedRebased = embedded === null ? null : rebaseOfficialPath(embedded.path, `@filename ${embedded.path}`, allowDrive);
  if (embeddedRebased !== null && embeddedRebased.unsupported !== undefined) unsupported.push(embeddedRebased.unsupported);
  const pathCounts = new Map<string, number>();
  for (const unit of normalizedUnits) pathCounts.set(unit.path, (pathCounts.get(unit.path) ?? 0) + 1);
  for (const [path, count] of pathCounts) {
    if (count > 1 && source.runnerProvidesProgramOptions !== true) unsupported.push(`重基后虚拟文件路径重复：${path}`);
  }

  const projectFiles: ProjectFile[] = [];
  const projectPathSet = new Set<string>();
  const addProjectFile = (file: ProjectFile, what: string): void => {
    if (projectPathSet.has(file.path)) {
      // The official runner assigns into its virtual file map in declaration
      // order. Only use its last-wins representation when the receipts will
      // independently verify the final content and link identity.
      const previous = projectFiles.findIndex((entry) => entry.path === file.path);
      if (source.runnerProvidesProgramOptions === true && previous >= 0 && projectFiles[previous]?.kind !== "symlink" &&
          file.kind !== "symlink" && what.startsWith("@filename ")) {
        projectFiles[previous] = file;
        return;
      }
      unsupported.push(`${what}与用例文件路径重名：${file.path}`);
      return;
    }
    projectPathSet.add(file.path);
    projectFiles.push(file);
  };
  const embeddedProjectPath = embeddedRebased === null ? null
    : embeddedRebased.absolute ? embeddedRebased.path : rootedPath(embeddedRebased.path);
  if (embeddedProjectPath !== null) {
    addProjectFile({ path: embeddedProjectPath, text: embedded.text, kind: "file" }, "嵌入配置");
    for (const [path] of pathCounts) {
      if (path === embeddedProjectPath) unsupported.push(`嵌入配置路径与源码重名：${path}`);
    }
  }
  for (const unit of normalizedUnits) {
    addProjectFile({ path: unit.path, text: unit.text, kind: "file" }, `@filename ${unit.original}`);
    for (const rawLink of unit.symlinks) {
      if (isVirtualDrivePath(unit.path)) { unsupported.push(`带盘符的虚拟符号链接尚不可交付：${rawLink} -> ${unit.path}`); continue; }
      const rebased = rebaseOfficialPath(rawLink, `@symlink ${rawLink}`);
      if (rebased.unsupported !== undefined) unsupported.push(rebased.unsupported);
      if (rebased.path.length === 0) {
        unsupported.push(`@symlink 路径为空：${rawLink}`);
        continue;
      }
      const linkPath = rawLink.startsWith("/") ? rebased.path : rootedPath(rebased.path);
      // The directive lists aliases for the current unit, not targets of it.
      addProjectFile({ kind: "symlink", path: linkPath, target: relativeSymlinkTarget(linkPath, unit.path) }, `@symlink ${rawLink}`);
    }
  }
  for (const link of scan.linkDirectives) {
    const alias = rebaseOfficialPath(link.path, `@link ${link.path}`);
    const target = rebaseOfficialPath(link.target, `@link ${link.target}`);
    if (alias.unsupported !== undefined) unsupported.push(alias.unsupported);
    if (target.unsupported !== undefined) unsupported.push(target.unsupported);
    if (alias.path.length === 0 || target.path.length === 0) {
      unsupported.push(`@link 重基为空：${link.path} -> ${link.target}`);
      continue;
    }
    const linkPath = link.path.startsWith("/") ? alias.path : rootedPath(alias.path);
    const targetPath = link.target.startsWith("/") ? target.path : rootedPath(target.path);
    addProjectFile({ kind: "symlink", path: linkPath, target: relativeSymlinkTarget(linkPath, targetPath) }, `@link ${link.path}`);
  }

  // 官方 runner 识别的入口条件：显式 noImplicitReferences 非空，或最后文件
  // 含 require(/reference path。只在没有嵌入配置时决定 rootFiles。
  const lastUnit = normalizedUnits[normalizedUnits.length - 1];
  const noImplicitRaw = optionMap.get("noimplicitreferences")?.value ?? null;
  const hasNoImplicit = noImplicitRaw !== null && noImplicitRaw !== "";
  const lastHasRequire = lastUnit !== undefined && lastUnit.text.includes("require(");
  const lastHasReference = lastUnit !== undefined && /reference\s+path/.test(lastUnit.text);
  const compileLast = embedded === null && (hasNoImplicit || lastHasRequire || lastHasReference);
  // 官方 CompileFilesEx 把 JSON / .tsbuildinfo 从直接入口中剔除（它们仍留在
  // otherFiles 与文件树里）。rootFiles 只列可直接编译的源码文件。
  const isDirectInput = (path: string): boolean => !/\.json$/i.test(path) && !/\.tsbuildinfo$/i.test(path);
  const rootFiles = embedded !== null ? [] :
    compileLast ? normalizedUnits.filter((unit) => unit === lastUnit).map((unit) => unit.path).filter(isDirectInput) :
    normalizedUnits.map((unit) => unit.path).filter(isDirectInput);
  const otherFiles = embedded !== null ? normalizedUnits.map((unit) => unit.path) :
    compileLast ? normalizedUnits.slice(0, -1).map((unit) => unit.path) : normalizedUnits.filter((unit) => !isDirectInput(unit.path)).map((unit) => unit.path);

  // Save evidence of the original fixture before support libraries and path
  // rewriting are applied. The pinned runner supplies its own independent copy.
  const fixtureFiles: Record<string, string> = {};
  const fixtureLinks: Record<string, string> = {};
  for (const file of projectFiles) {
    const key = isVirtualDrivePath(file.path) ? file.path : `/${file.path}`;
    if (file.kind === "symlink") fixtureLinks[key] = posix.join(posix.dirname(key), file.target);
    else fixtureFiles[key] = sha256(file.text);
  }
  // The verified raw-byte shape is one implicit source file preceded by
  // ASCII option lines. Only remove that prefix; do not decode the unit back
  // into bytes. The independent runner receipt must also match the raw digest.
  const fixtureBytes: Record<string, string> = {};
  if (sourceRawBytes !== undefined) {
    const unit = normalizedUnits[0];
    const boundary = raw.length - (unit?.text.length ?? 0);
    const prefix = sourceRawBytes.subarray(0, boundary);
    const bytes = sourceRawBytes.subarray(boundary);
    if (!source.runnerProvidesProgramOptions || !source.preserveVirtualRoot) {
      unsupported.push("raw source bytes require the pinned official Program receipt path");
    } else if (normalizedUnits.length !== 1 || embedded !== null || rootFiles.length !== 1 ||
        unit?.path !== rootFiles[0] || unit.symlinks.length > 0 || scan.linkDirectives.length > 0 || usesTestLib ||
        prefix.some((byte) => byte >= 0x80) || (boundary > 0 && prefix.at(-1) !== 0x0a) ||
        !prefix.toString("ascii").split("\n").slice(0, -1).every((line) => OFFICIAL_OPTION.test(line) && !OFFICIAL_FILENAME.test(line)) ||
        prefix.toString("ascii") + unit.text !== raw || bytes.toString("utf8") !== unit.text ||
        bytes.equals(Buffer.from(unit.text, "utf8"))) {
      unsupported.push("raw source bytes do not identify the verified implicit single-unit input");
    } else {
      fixtureBytes[`/${unit.path}`] = bytes.toString("base64");
      fixtureFiles[`/${unit.path}`] = sha256(bytes);
    }
  }

  // 官方 includeLibDir 只看 CompileFilesEx 的 inputFiles（这里的 rootFiles）。
  // 从 otherFiles 引用 /.lib 时官方不会挂载测试库，不能替它补文件。此处只
  // 处理 rootFiles 内可核实的 triple-slash 引用替换。
  const rootHasLibReference = (path: string): boolean => {
    const unit = normalizedUnits.find((candidate) => candidate.path === path);
    return unit !== undefined && unit.text.includes(OFFICIAL_TEST_LIB_ROOT + "/");
  };
  const libMounted = rootFiles.some(rootHasLibReference);
  const mountedLibFiles: ProjectFile[] = [];
  if (libMounted) {
    for (const [path, text] of libTree) {
      mountedLibFiles.push({ path: `${PROJECT_TEST_LIB_ROOT}/${path.slice(OFFICIAL_TEST_LIB_ROOT.length + 1)}`, text, kind: "file" });
    }
    for (const file of mountedLibFiles) addProjectFile(file, "官方测试库");
  }
  for (const unit of normalizedUnits) {
    if (source.preserveVirtualRoot === true) break;
    if (!libMounted || !unit.text.includes(OFFICIAL_TEST_LIB_ROOT + "/")) continue;
    const before = unit.text;
    unit.text = rebaseTestLibReference(unit.text, unit.path);
    if (unit.text === before && /["']\/\.lib\//.test(unit.text)) {
      unsupported.push(`输入中的 /.lib 路径不是可重写的 triple-slash 引用：${unit.path}`);
    }
    const projectFile = projectFiles.find((file) => file.kind !== "symlink" && file.path === unit.path);
    if (projectFile !== undefined && projectFile.kind !== "symlink") projectFile.text = unit.text;
  }
  // ProjectInput 不能表达官方虚拟根 `/.lib`。挂载条件未命中，或重写后仍有
  // 非 triple-slash 的绝对路径时，官方语义无法原样交付，不能留给候选去报
  // 一个环境相关的 TS6053。
  for (const unit of normalizedUnits) {
    if (source.preserveVirtualRoot === true) break;
    if (!/["']\/\.lib\//.test(unit.text)) continue;
    unsupported.push(`输入仍有无法重基的官方虚拟根路径 /.lib：${unit.path}`);
  }

  const overlayOptions: OfficialOverlayOption[] = [...optionMap.values()].map(({ rawName, value }) => ({ rawName, name: rawName.toLowerCase(), value }));
  const encoded = source.runnerProvidesProgramOptions === true ? { args: [], unrepresentable: [] }
    : officialOverlayArgs(Object.fromEntries(overlayOptions.map((option) => [option.rawName, option.value])));
  if (encoded.unrepresentable.length > 0) unsupported.push(...encoded.unrepresentable);

  // 嵌入配置以官方根为准：绝对虚拟路径已按项目根重基；相对路径按 runner
  // cwd 落位。原始文本逐字保留，不解析 extends/include，也不补默认值。
  const embeddedConfig: OfficialEmbeddedConfig | null = embeddedRebased === null ? null : {
    path: embeddedRebased.absolute ? embeddedRebased.path : rootedPath(embeddedRebased.path),
    text: embedded.text,
  };

  const runner: OfficialCompilerRunnerPlan = {
    cwd,
    rootFiles,
    otherFiles,
    embeddedConfig,
    fixtureFiles,
    fixtureLinks,
    ...(Object.keys(fixtureBytes).length === 0 ? {} : { fixtureBytes }),
    testLib: libMounted ? {
      officialRoot: OFFICIAL_TEST_LIB_ROOT,
      projectRoot: PROJECT_TEST_LIB_ROOT,
      fileCount: mountedLibFiles.length,
      rewrites: libRewrites,
    } : null,
    overlayOptions,
    overlayEncoding: encoded.unrepresentable.length > 0 ? "unrepresentable" : encoded.args.length > 0 ? "cli-args" : "none",
    normalizedHarnessOptions: { applyBeforeProgram: true, overridesEmbeddedConfig: false },
    overlayVariantCount: 1,
    harness: {
      noImplicitReferences: hasNoImplicit,
      rawNoImplicitReferences: noImplicitRaw,
      source: hasNoImplicit ? "noImplicitReferences" : lastHasRequire ? "last-file-require" : lastHasReference ? "last-file-reference-path" : null,
      compileLastFileOnly: compileLast,
      checkOrder,
      fixed: { newLine: "crlf", skipDefaultLibCheck: true, noErrorTruncation: true },
    },
    symlinks: projectFiles.filter((file): file is Extract<ProjectFile, { kind: "symlink" }> => file.kind === "symlink")
      .map((file) => ({ path: file.path, target: file.target })),
    unsupported,
    unmapped: [],
    invocationSource: "official-compiler-runner",
  };

  if (unsupported.length > 0) {
    return { status: "unsupported", id: sourceId, configuration: source.configuration ?? null, reason: unsupported[0]!, details: unsupported };
  }

  // 嵌入配置只能原样交给检查器；除 harness 记账项外的任何官方 overlay 都会
  // 改变有效编译选项。ProjectInput 没有官方进程内覆盖通道，不能用 CLI 参数
  // 冒充，也不能悄悄丢弃。这里明确记为未还原，不生成看似成功的输入。
  if (embeddedConfig !== null && !preserveEmbedded) {
    const semanticOverlays = overlayOptions.filter((option) => {
      const name = option.name;
      return !["typescriptversion", "baselinefile", "includebuiltfile", "libfiles", "notypesandsymbols",
        "fullemitpaths", "usecasesensitivefilenames", "runexternalcode", "capturesuggestions",
        "reportdiagnostics", "checkorder"].includes(name);
    });
    if (semanticOverlays.length > 0) {
      return { status: "unsupported", id: sourceId, configuration: source.configuration ?? null,
        reason: "嵌入 tsconfig 与官方 overlay 并存，当前 ProjectInput 无法表达官方 runner 的进程内覆盖",
        details: semanticOverlays.map((option) => `@${option.rawName}: ${option.value}`) };
    }
  }

  // files 模式用官方 Program 的 rootFiles 列表，不把文件或目录追加进 args。
  // args 只承载编译选项；rootFiles 必须是非空、精确的文件路径。
  // project 调用只带原始 configPath；官方 overlay 已在上方按语义/记账分开，
  // 不能借 args 传给 config 检查器，否则改变了原始调用优先级。
  const invocation = embeddedConfig !== null
    ? { kind: "project" as const, configPath: embeddedConfig.path }
    : { kind: "files" as const, files: rootFiles, args: encoded.args };
  if (invocation.kind === "files") {
    if (invocation.files.length === 0) {
      return { status: "unsupported", id: sourceId, configuration: source.configuration ?? null,
        reason: "官方直接入口为空（可能只剩 JSON/tsbuildinfo）", details: [] };
    }
    if (invocation.files.some((path) => path === "." || path.endsWith("/"))) {
      return { status: "unsupported", id: sourceId, configuration: source.configuration ?? null,
        reason: "官方 files 入口不能是目录", details: invocation.files };
    }
    if (invocation.args.some((arg) => invocation.files.includes(arg))) {
      return { status: "unsupported", id: sourceId, configuration: source.configuration ?? null,
        reason: "files.args 不能重复携带入口文件", details: invocation.args };
    }
  }
  const project: ProjectInput = { files: projectFiles, cwd, invocation };
  const validation = validateProjectInput(project, { stagedOfficialProgram: allowDrive, stagedOfficialConfig: preserveEmbedded });
  if (!validation.ok) {
    return { status: "unsupported", id: sourceId, configuration: source.configuration ?? null, reason: "项目输入校验失败",
      details: validation.issues.map((issue) => `${issue.code}: ${issue.message}`) };
  }

  return {
    status: "ok",
    id: sourceId,
    configuration: source.configuration ?? null,
    project,
    runner,
  };
}

export function restoreOfficialCompilerCaseFile(
  corpusPath: string,
  sourceId: string,
  configurationOptions?: import("./case-model.ts").OfficialConfigurationOptions,
  configuration: string | null = null,
  libDir?: string,
): RestoreOfficialCompilerCaseResult {
  return restoreOfficialCompilerCase({ corpusPath, sourceId, configuration, ...(configurationOptions === undefined ? {} : { configurationOptions }),
    ...(libDir === undefined ? {} : { libDir }) });
}

export function restoreOfficialCompilerInventoryEntry(
  corpusPath: string,
  entry: import("./case-model.ts").OfficialInventoryEntry,
  libDir?: string,
): RestoreOfficialCompilerCaseResult {
  return restoreOfficialCompilerCase({
    corpusPath,
    sourceId: entry.source,
    configuration: entry.configuration,
    ...(entry.configurationOptions === undefined ? {} : { configurationOptions: entry.configurationOptions }),
    ...(libDir === undefined ? {} : { libDir }),
  });
}

export interface CaseVariant {
  caseId: string;
  variantId: string;
  configName: string;
  fileName: string;
  baselineStem: string;
  settings: Readonly<Record<string, string>>;
  options: CompilerOptions;
  harness: { checkOrder: OfficialCheckOrderCondition };
}

export type CaseVariantExpansion = { status: "ok"; variants: CaseVariant[] } | { status: "unsupported"; reason: string };

/** Expand supported scalar directives; list options (e.g. lib) are one value. */
export function expandCaseVariants(parsed: ParsedCase): CaseVariantExpansion {
  const name = basename(parsed.id);
  const index = name.lastIndexOf(".");
  const stem = index < 0 ? name : name.slice(0, index);
  const extension = index < 0 ? "" : name.slice(index);
  const settings = parsed.optionSettings ?? {};
  const keys = Object.keys(settings).sort();
  const dimensions: [string, string[]][] = [];
  let size = 1;
  for (const key of keys) {
    const spec = OPTION_DIRECTIVES[key];
    const value = settings[key]!;
    if (spec === undefined || spec.kind === "list" || !value.includes(",")) continue;
    const choices = [...new Set(value.split(",").map((item) => item.trim().toLowerCase()))];
    // Do not use raw input as a path component. Official scalar values are identifiers.
    if (choices.some((choice) => !/^[a-z0-9_-]+$/.test(choice) || parseValue(spec.kind, choice) === null ||
        (spec.harness === "checkOrder" && checkOrderCondition(choice) === null))) {
      return { status: "unsupported", reason: `不支持的多值指令 @${key}: ${value}` };
    }
    if (choices.length < 2) return { status: "unsupported", reason: `多值指令 @${key} 缺少不同的配置值` };
    size *= choices.length;
    if (size > 256) return { status: "unsupported", reason: "多值指令的组合数超过 256" };
    dimensions.push([key, choices]);
  }
  if (dimensions.length === 0 && parsed.multiValueDirectives.length > 0) {
    return { status: "unsupported", reason: "多值指令缺少配置值" };
  }
  for (const [key, value] of Object.entries(settings)) {
    if (OPTION_DIRECTIVES[key]?.harness === "checkOrder" && !value.includes(",") && checkOrderCondition(value) === null) {
      return { status: "unsupported", reason: `官方运行器条件 @checkOrder 的值无效：${value}` };
    }
  }
  let combinations: Record<string, string>[] = [{}];
  for (const [key, choices] of dimensions) combinations = combinations.flatMap((values) => choices.map((choice) => ({ ...values, [key]: choice })));
  return {
    status: "ok",
    variants: combinations.map((overrides) => {
      const configName = Object.entries(overrides).map(([key, value]) => `${key}=${value}`).join(",");
      const final = { ...settings, ...overrides };
      const baselineStem = configName === "" ? stem : `${stem}(${configName})`;
      const fileName = baselineStem + extension;
      const options = configName === "" ? parsed.options : Object.entries(final).flatMap(([key, value]) => {
        const spec = OPTION_DIRECTIVES[key]!;
        const option = parseValue(spec.kind, value);
        return option === null || spec.harness !== undefined ? [] : [{ name: spec.name, value: option }];
      });
      const checkOrder = checkOrderCondition(final.checkorder ?? null)!;
      return { caseId: parsed.id, variantId: parsed.id.slice(0, -name.length) + fileName, configName, fileName, baselineStem,
        settings: final, options, harness: { checkOrder } };
    }),
  };
}

/** TS7 resolves Node module kinds to their matching resolver when a case does not set one.
 * Only replace the inherited harness default; explicit overrides and case directives still win. */
export function ts7CaseBaseArgs(base: string[], options: CompilerOptions): string[] {
  const module = options.find((option) => option.name === "module")?.value;
  if (typeof module !== "string") return base;
  const kind = module.toLowerCase();
  const resolution = kind === "nodenext" ? "nodenext" : ["node16", "node18", "node20"].includes(kind) ? "node16" : null;
  if (resolution === null || options.some((option) => option.name === "moduleResolution")) return base;
  return base.flatMap((arg, index) => base[index - 1] === "--moduleResolution" && arg === "bundler" ? [resolution] : [arg]);
}

/** 把选项转成 tsc 风格命令行参数（不含文件路径）。 */
export function toTscArgs(options: CompilerOptions, base: string[] = []): string[] {
  const args = [...base];
  for (const option of options) {
    const flag = `--${option.name}`;
    if (typeof option.value === "boolean") {
      // 显式 false 也必须传：用例可能覆盖默认值（例如 @strict: false）。
      args.push(flag, option.value ? "true" : "false");
    } else if (Array.isArray(option.value)) {
      args.push(flag, option.value.join(","));
    } else {
      args.push(flag, option.value);
    }
  }
  return args;
}

/** v0 的「官方默认」：不额外加选项，让 tsc 的默认值说话。 */
export const OFFICIAL_DEFAULTS: CompilerOptions = [];

/**
 * 固定口径选项：给「实现还不接受外部选项」的适配器做冒烟管线验证用。
 * 固定项为 strict + esnext + Bundler + 空 types；这种模式下的指标不是
 * 兼容性结论，运行器会明确标注。
 */
export const FIXED_STRICT_ESNEXT: CompilerOptions = [
  { name: "strict", value: true },
  { name: "target", value: "esnext" },
  { name: "module", value: "esnext" },
  { name: "moduleResolution", value: "bundler" },
  { name: "skipLibCheck", value: true },
  { name: "types", value: [] },
];

/** 把虚拟文件写到磁盘（适配器与 tsc 都按目录喂），返回绝对路径列表。 */
export function materializeCase(dir: string, files: CaseFile[]): string[] {
  const paths: string[] = [];
  for (const file of files) {
    const full = join(dir, file.path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, file.text);
    paths.push(full);
  }
  return paths;
}
