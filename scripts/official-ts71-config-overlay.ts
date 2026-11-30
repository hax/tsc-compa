// Standalone release calibration. A derived config is not the exact official
// Program invocation; these results never enter its coverage counter.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, posix } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { gunzipSync } from "node:zlib";
import { API, type Project, type Snapshot } from "typescript-7-1/async";
import { isIdentifier, isImportDeclaration, isStringLiteral, isVariableStatement } from "typescript-7-1/ast/is";
import { createFileSystemWithLib } from "typescript-7-1/fs";
import pin from "../config/official-ts71-reference.json" with { type: "json" };
import { executableEntries, OFFICIAL_REFERENCE_ROOT, verifyOfficialInventory, type OfficialInventoryEntry } from "../src/official-inventory.ts";
import { collectOfficialProgramDiagnostics, officialProgramSource, officialPostProgramSource, sortApiDiagnostics } from "../src/official-program.ts";
import { virtualProgramPath } from "../src/program-receipt.ts";
import { validateProjectInput, type ProjectInput } from "../src/project-input.ts";
import type { ApiDiagnosticResponse, ApiProgramLike } from "../src/adapters/ts7-api.ts";
import { sha256 } from "../src/provenance.ts";
import { officialProjectCase } from "./official-project-suite.ts";

const target = { target: "es2015" } as const;
const defaults = { newLine: "crlf", skipDefaultLibCheck: true, noErrorTruncation: true } as const;
const release = { version: "7.1.0-beta", adapter: "typescript-7-1/async" };
const emitCase = "compiler/declarationEmitJsReExportDefault.ts#default";
const typesCase = "compiler/tsconfigSimpleTest.ts#default";
const sideEffectCase = "compiler/sideEffectImports2.ts";
const sideEffectBaseline = "e3f8f2693616e9d4db3ea7eef4f8c72cecf94bbd983aae6c07fb9212f5936bf1";
const declarationBaseline = "59e3f99e06ecb93ce1cc4053492bfcea5f49beef7f6d06d3d6354d19f0f175cf";
const variants = [false, true].flatMap((noImplicitAny) => [false, true].map((noUncheckedSideEffectImports) => ({
  id: `${sideEffectCase}#noimplicitany=${noImplicitAny},nouncheckedsideeffectimports=${noUncheckedSideEffectImports}`,
  options: { ...target, module: "nodenext", noEmit: true, noImplicitAny, noUncheckedSideEffectImports },
})));
const typedBaselines = {
  errors: "f0573b9819a85901e22e2ac166e4adcbb1f57d6e1d145b72ec50b576c7a0854a",
  types: "71e1b5ac1495153b098641ed26d4915f6e5aef5c3a3d97019b5549c6709f1a75",
  symbols: "e1c4876eb1a2d865fea5310fef967424f6a2ce4b0911d72d2a1cdcd6c71ef0b3",
  js: "ba7e473361ad946786750fc0c3c562ecdb97a8114e6c5c931e446900698eea98",
} as const;
const multiEmitCases = {
  "compiler/pathMappingWithoutBaseUrl2.ts#default": {
    options: target, baseline: "pathMappingWithoutBaseUrl2.js", sha256: "037c77f58e8904ec8f07ed51ef91e3f1239c5fc74a45dd3a0431f7245d32bdbf",
    outputs: [
      { path: "/other/lib/p1/index.js", source: "/other/lib/p1/index.ts" },
      { path: "/project/index.js", source: "/project/index.ts" },
    ],
  },
  "compiler/selfNameAndImportsEmitInclusion.ts#default": {
    options: target, baseline: "selfNameAndImportsEmitInclusion.js", sha256: "8ac0a1ba5df2d43bc3e8c910a62526b2b94ad48928d46b77c97c427a9e1f9f39",
    outputs: [
      { path: "/dist/indirect1.js", source: "/src/indirect1.ts" },
      { path: "/dist/indirect2.js", source: "/src/indirect2.ts" },
      { path: "/dist/main.js", source: "/src/main.ts" },
    ],
  },
  "compiler/symlinkedPackageReachedRelativelyIsNotExternalLibrary.ts#default": {
    options: {}, baseline: "symlinkedPackageReachedRelativelyIsNotExternalLibrary.js", sha256: "f9c21167f7b4d745b35ee8f9ec22f84b8894fa36f88df62d0c0886ecff782cb1",
    outputs: [
      { path: "/src/out/lib/util.js", source: "/src/lib/util.ts" },
      { path: "/src/out/lib/index.js", source: "/src/lib/index.ts" },
      { path: "/src/out/a.js", source: "/src/a.ts" },
      { path: "/src/out/b.js", source: "/src/b.ts" },
    ],
  },
} satisfies Record<string, { options: Readonly<Record<string, unknown>>; baseline: string; sha256: string;
  outputs: { path: string; source: string }[] }>;
const diagnosticCases = {
  "compiler/tsconfigExtendsPackageJsonExportsWildcard.ts#default": {
    options: { ...target, noEmit: true }, baseline: "tsconfigExtendsPackageJsonExportsWildcard.errors.txt",
    sha256: "bd96bc7bf19a94aab78890df64f81ca850fc79d5040b29ece428aae9d8a8d9e2",
  },
  "compiler/packageJsonImportsWildcardTsExtensionError.ts#default": {
    options: { noEmit: true }, baseline: "packageJsonImportsWildcardTsExtensionError.errors.txt",
    sha256: "4ad3be48752cc03526d854e355449f5fe1d940e4668324e802fb02e1b3db17dc",
    resolution: { from: "/.src/src/index.ts", specifier: "#/foo.ts.omg", target: "/.src/src/foo.ts" },
  },
  "compiler/packageJsonImportsWildcardNoCrash.ts#default": {
    options: { noEmit: true }, baseline: null, sha256: null,
    resolution: { from: "/.src/src/a.ts", specifier: "#/b.", target: "/.src/src/b.ts" },
  },
} satisfies Record<string, { options: Readonly<Record<string, unknown>>; baseline: string | null; sha256: string | null;
  resolution?: { from: string; specifier: string; target: string } }>;
const reviewed = [...variants, { id: emitCase, options: target }, { id: typesCase, options: {} },
  ...Object.entries({ ...diagnosticCases, ...multiEmitCases }).map(([id, { options }]) => ({ id, options }))];

/** Compare observable fields, not transport-only formatting or unknown internals. */
export function overlayDiagnostic(d: ApiDiagnosticResponse): unknown {
  return { file: d.fileName ?? null, pos: d.pos, end: d.end, code: d.code, category: d.category,
    source: d.source ?? null, text: d.text, chain: (d.messageChain ?? []).map(overlayDiagnostic),
    related: (d.relatedInformation ?? []).map(overlayDiagnostic) };
}

export function virtualInheritedConfig(input: ProjectInput, options: Readonly<Record<string, unknown>>) {
  if (!validateProjectInput(input).ok) throw new Error("原项目文件树不合法");
  if (input.invocation.kind !== "project" || input.program !== undefined) throw new Error("必须提供原始项目配置");
  const originalPath = input.invocation.configPath;
  const original = input.files.find(({ path }) => path === originalPath);
  if (!original || original.kind === "symlink") throw new Error("原始配置不是项目中的普通文件");
  const path = posix.join(posix.dirname(originalPath), "tsconfig-cli.json");
  const normalized = path.toLowerCase();
  if (input.files.some(({ path }) => path.toLowerCase() === normalized || path.toLowerCase().startsWith(`${normalized}/`))) {
    throw new Error("虚拟配置路径与原项目冲突");
  }
  const text = JSON.stringify({ extends: `./${posix.basename(originalPath)}`, compilerOptions: options }, null, 2) + "\n";
  return { path, text, originalPath, originalSha256: sha256(original.text), sha256: sha256(text) };
}

function baseline(checkout: string, path: string, expectedHash: string) {
  const bytes = readFileSync(join(checkout, OFFICIAL_REFERENCE_ROOT, "compiler", path));
  if (sha256(bytes) !== expectedHash) throw new Error(`官方基线不符：${path}`);
  return bytes.toString("utf8");
}

// Reference output headers use only basenames. Keep their occurrences in order,
// and independently require the audited full path and originating source.
export function checkEmitSections(baselineText: string, expected: readonly { path: string; source: string }[],
  emitted: ReadonlyMap<string, { text: string; sourceFileName?: string }>) {
  const headers = [...baselineText.matchAll(/^\/\/\/\/ \[([^\]\r\n]+\.js)\]\r\n/gm)];
  if (headers.length !== expected.length || emitted.size !== expected.length || new Set(expected.map(({ path }) => path)).size !== expected.length) {
    throw new Error("JS 输出文件数与官方基线不同");
  }
  const entries = expected.map(({ path, source }, index) => {
    const header = headers[index]!;
    const text = baselineText.slice(header.index + header[0].length, headers[index + 1]?.index);
    const actual = emitted.get(path);
    if (header[1] !== posix.basename(path) || actual?.sourceFileName !== source || actual.text !== text) {
      throw new Error(`JS 文件路径、源或字节与官方基线不同：${path}`);
    }
    return { path, source, sha256: sha256(actual.text) };
  });
  return { entries, outputSha256: sha256(JSON.stringify(entries)) };
}

async function checkTypedBaseline(checkout: string, project: Project, emitted: Awaited<ReturnType<Project["program"]["emitToString"]>>["outputFiles"]) {
  const types = baseline(checkout, "tsconfigSimpleTest.types", typedBaselines.types);
  const symbols = baseline(checkout, "tsconfigSimpleTest.symbols", typedBaselines.symbols);
  const js = baseline(checkout, "tsconfigSimpleTest.js", typedBaselines.js).split("//// [foo.js]\r\n");
  const file = await project.program.getSourceFile("/.src/foo.ts");
  const statement = file?.statements.find(isVariableStatement);
  const declaration = statement?.declarationList.declarations[0];
  if (!file || !declaration || !isIdentifier(declaration.name) || !declaration.initializer || !isIdentifier(declaration.initializer)) {
    throw new Error("未找到官方类型和符号基线中的两个标识符");
  }
  const nodes = [declaration.name, declaration.initializer];
  const typeRows: string[] = [];
  const symbolRows: string[] = [];
  const annotations = (text: string) => text.split(/\r?\n/).filter((line) => line.startsWith(">"));
  for (const node of nodes) {
    const type = await project.checker.getTypeAtLocation(node);
    typeRows.push(`>${node.text} : ${await project.checker.typeToString(type, declaration)}`);
    const symbol = await project.checker.getSymbolAtLocation(node);
    if (!symbol) throw new Error("未找到基线中的符号");
    const decls: string[] = [];
    for (const handle of symbol.declarations) {
      const target = await handle.resolve(project);
      if (!target || String(handle.path) !== file.fileName) throw new Error("符号声明文件与基线不同");
      const { line, character } = file.getLineAndCharacterOfPosition(target.pos);
      decls.push(`Decl(${posix.basename(file.fileName)}, ${line}, ${character})`);
    }
    symbolRows.push(`>${node.text} : Symbol(${[symbol.name, ...decls].join(", ")})`);
  }
  if (!isDeepStrictEqual(typeRows, annotations(types)) || !isDeepStrictEqual(symbolRows, annotations(symbols))) {
    throw new Error("类型或符号断言与官方基线不同");
  }
  const text = [...emitted].find(([name]) => name === "/.src/foo.js")?.[1].text;
  if (js.length !== 2 || emitted.size !== 1 || text === undefined || text !== js[1]) throw new Error("JS 输出与官方基线不同");
  return { assertion: "types-symbols-js-exact", baselines: typedBaselines, types: typeRows, symbols: symbolRows,
    emit: { path: "/.src/foo.js", sha256: sha256(text) } } as const;
}

async function runCase(checkout: string, entry: OfficialInventoryEntry, options: Readonly<Record<string, unknown>>) {
  const restored = officialProjectCase(checkout, entry, { requireRunnerInput: true }).restore();
  const receipt = entry.configuration?.runnerInput;
  if (restored instanceof Promise || restored.status !== "ok" || !restored.blockedInvocation || !receipt || receipt.compilerOptions.runExternalCode) {
    throw new Error("未核实嵌入配置与原始文件树");
  }
  const input = restored.input;
  const compilerOptions = { ...defaults, ...options };
  const pre = virtualInheritedConfig(input, { ...compilerOptions, traceResolution: false });
  const post = virtualInheritedConfig(input, compilerOptions);
  const activePath = virtualProgramPath(post.path);
  const files: [string, string][] = [];
  const symlinks: Record<string, { target: string }> = {};
  for (const file of input.files) {
    const path = virtualProgramPath(file.path);
    if (file.kind === "symlink") symlinks[path] = { target: posix.resolve(posix.dirname(path), file.target) };
    else files.push([path, file.text]);
  }
  const api = new API({ cwd: receipt.cwd, useCaseSensitiveFileNames: receipt.caseSensitive });
  const snapshots: Snapshot[] = [];
  try {
    const open = async (config: typeof post, isPre: boolean) => {
      const snapshot = await api.createSnapshot({ openProjects: [activePath], ensurePrograms: true,
        fileSystem: createFileSystemWithLib([...files, [activePath, config.text]], { symlinks }) });
      snapshots.push(snapshot);
      const project = snapshot.getConfiguredProject(activePath);
      if (!project || !isDeepStrictEqual(project.parsedCommandLine.fileNames, receipt.rootFiles)) throw new Error("实际项目入口与官方不同");
      const { configFilePath, ...actual } = project.program.getCompilerOptions();
      const { configFilePath: original, ...expected } = receipt.compilerOptions;
      if (original !== virtualProgramPath(post.originalPath) || configFilePath !== activePath ||
          !isDeepStrictEqual(actual, isPre ? { ...expected, traceResolution: false } : expected)) throw new Error("实际编译选项与官方不同");
      return project;
    };
    const preProgram = (await open(pre, true)).program;
    let postProject: Awaited<ReturnType<typeof open>> | undefined;
    // SDK diagnostics are structurally the same; our adapter type adds an open index signature.
    const diagnostics = await collectOfficialProgramDiagnostics({ pre: async () => officialProgramSource(preProgram as unknown as ApiProgramLike), post: async () => {
      postProject = await open(post, false);
      return officialPostProgramSource(postProject.program as unknown as ApiProgramLike);
    } }, { emitDeclarations: receipt.compilerOptions.declaration === true || receipt.compilerOptions.composite === true,
      captureSuggestions: receipt.captureSuggestions, sortAndDeduplicate: sortApiDiagnostics });
    if (!postProject || snapshots.length !== 2 || snapshots[0]!.id === snapshots[1]!.id) throw new Error("未获得两个独立的项目快照");
    const postProgram = postProject.program;
    const audited = diagnosticCases[entry.id as keyof typeof diagnosticCases];
    const reference = entry.reference;
    const expected = reference.runnerDiagnostics ?? [];
    if (expected.length !== reference.runnerDiagnosticCount ||
        (expected.length === 0 ? reference.status !== "official-run-zero" : reference.status !== "baseline-file") ||
        diagnostics.countMismatch ||
        !isDeepStrictEqual(diagnostics.selected.map(overlayDiagnostic), sortApiDiagnostics(expected).map(overlayDiagnostic))) {
      throw new Error(`诊断未对上：${diagnostics.selected.map(({ code }) => code).join(", ")}`);
    }
    const emitted = (diagnostics.post.emitResult as Awaited<ReturnType<typeof postProgram.emitToString>>).outputFiles;
    if (audited) {
      if (audited.baseline !== null) {
        if (expected.length === 0 || reference.path !== `compiler/${audited.baseline}` || reference.sha256 !== audited.sha256) {
          throw new Error("官方诊断基线与清单不符");
        }
        baseline(checkout, audited.baseline, audited.sha256!);
      } else if (expected.length !== 0) throw new Error("无基线的用例未证实零诊断");
      if (emitted.size !== 0) throw new Error("noEmit 仍生成了文件");
      const resolution = "resolution" in audited ? audited.resolution : null;
      if (resolution) {
        const file = await postProgram.getSourceFile(resolution.from);
        const declaration = file?.statements.find(isImportDeclaration);
        const specifier = declaration?.moduleSpecifier;
        if (!file || !specifier || !isStringLiteral(specifier) || specifier.text !== resolution.specifier ||
            (await postProgram.getResolvedModuleFromModuleSpecifier(specifier, file.fileName))?.resolvedFileName !== resolution.target) {
          throw new Error("包导入未解析到该用例要求的项目内文件");
        }
      }
      return { id: entry.id, status: "verified-with-overlay", original: { path: post.originalPath, sha256: post.originalSha256 },
        overlays: { pre, post }, roots: receipt.rootFiles, diagnostics: diagnostics.selected.length,
        checks: { assertion: "diagnostics-exact", baselineSha256: audited.sha256, resolution,
          diagnostics: diagnostics.selected.map(overlayDiagnostic) } } as const;
    }
    const emitAudit = multiEmitCases[entry.id as keyof typeof multiEmitCases];
    if (emitAudit) {
      if (expected.length !== 0) throw new Error("本用例应为零诊断");
      const { entries, outputSha256 } = checkEmitSections(baseline(checkout, emitAudit.baseline, emitAudit.sha256), emitAudit.outputs, emitted);
      return { id: entry.id, status: "verified-with-overlay", original: { path: post.originalPath, sha256: post.originalSha256 },
        overlays: { pre, post }, roots: receipt.rootFiles, diagnostics: 0,
        checks: { assertion: "multi-js-exact", baselineSha256: emitAudit.sha256, entries, outputSha256 } } as const;
    }
    if (entry.id === typesCase) {
      if (expected.length === 0 || reference.path !== "compiler/tsconfigSimpleTest.errors.txt" || reference.sha256 !== typedBaselines.errors) {
        throw new Error("官方诊断基线与清单不符");
      }
      baseline(checkout, "tsconfigSimpleTest.errors.txt", typedBaselines.errors);
      const checks = await checkTypedBaseline(checkout, postProject, emitted);
      return { id: entry.id, status: "verified-with-overlay", original: { path: post.originalPath, sha256: post.originalSha256 },
        overlays: { pre, post }, roots: receipt.rootFiles, diagnostics: diagnostics.selected.length,
        checks: { ...checks, diagnostics: diagnostics.selected.map(overlayDiagnostic) } } as const;
    }
    if (expected.length !== 0) throw new Error("本用例应为零诊断");
    const checks = entry.id === emitCase ? (() => {
      const source = baseline(checkout, "declarationEmitJsReExportDefault.js", declarationBaseline).split("//// [index.d.mts]\r\n");
      const path = "/index.d.mts" as const;
      const text = [...emitted].find(([name]) => name === path)?.[1].text;
      if (source.length !== 2 || emitted.size !== 1 || text === undefined || text !== source[1]) throw new Error("声明输出与官方基线不同");
      return { assertion: "declaration-exact", path, sha256: sha256(text), baselineSha256: declarationBaseline };
    })() : await (async () => {
      const stem = posix.basename(entry.configuration!.configuredName, ".ts");
      baseline(checkout, `${stem}.types`, sideEffectBaseline);
      baseline(checkout, `${stem}.symbols`, sideEffectBaseline);
      // The pinned baselines contain only the source line, no annotated type or symbol.
      const file = await postProgram.getSourceFile(receipt.rootFiles[0]!);
      const statement = file?.statements[0];
      if (!file || !statement || !isImportDeclaration(statement) || statement.importClause || !statement.moduleSpecifier ||
          !isStringLiteral(statement.moduleSpecifier)) throw new Error("未读取官方副作用导入");
      const specifier = statement.moduleSpecifier;
      const resolved = await postProgram.getResolvedModuleFromModuleSpecifier(specifier, file.fileName);
      const expected = "/.src/node_modules/source-map-support/register.js";
      if (specifier.text !== "source-map-support/register" || resolved?.resolvedFileName !== expected || emitted.size !== 0) {
        throw new Error("副作用导入没有解析到用例内的 JS，或 noEmit 仍生成了文件");
      }
      return { assertion: "side-effect-import", specifier: specifier.text, resolved: expected, baselineSha256: sideEffectBaseline };
    })();
    return { id: entry.id, status: "verified-with-overlay", original: { path: post.originalPath, sha256: post.originalSha256 },
      overlays: { pre, post }, roots: receipt.rootFiles, diagnostics: 0, checks } as const;
  } finally {
    try { await Promise.all(snapshots.map((snapshot) => snapshot.dispose())); } finally { await api.close(); }
  }
}

async function main([checkout, output, extra]: string[]) {
  if (!checkout || !output || extra !== undefined) throw new Error("用法：bun scripts/official-ts71-config-overlay.ts <固定 TypeScript 检出> <report.json>");
  if (execFileSync("git", ["-C", checkout, "rev-parse", "HEAD"], { encoding: "utf8" }).trim() !== pin.typescriptCommit) {
    throw new Error("TypeScript 检出不是锁定提交");
  }
  const raw = gunzipSync(readFileSync(new URL("../config/evidence/ts71/program.json.gz", import.meta.url)), { maxOutputLength: 64 * 1024 * 1024 });
  if (sha256(raw) !== pin.program.inventorySha256) throw new Error("官方清单摘要不同");
  const entries = new Map(executableEntries(verifyOfficialInventory(JSON.parse(raw.toString("utf8")))).map((row) => [row.id, row]));
  const rows = [];
  for (const { id, options } of reviewed) {
    try {
      const entry = entries.get(id);
      if (!entry) throw new Error("未找到可执行的官方实例");
      rows.push(await runCase(checkout, entry, options));
    } catch (error) {
      rows.push({ id, status: "unverified", reason: error instanceof Error ? error.message : String(error) });
    }
  }
  const verified = rows.filter(({ status }) => status === "verified-with-overlay").length;
  writeFileSync(output, JSON.stringify({ mode: "virtual-inherited-config", release, runnerCommit: pin.typescriptCommit,
    inventorySha256: pin.program.inventorySha256, verified, selected: rows.length, rows }, null, 2) + "\n", { flag: "wx" });
  console.log(`虚拟继承配置验证 ${verified}/${rows.length}（不计为官方原样执行）`);
  if (verified !== rows.length) process.exitCode = 1;
}

if (import.meta.main) await main(process.argv.slice(2));
