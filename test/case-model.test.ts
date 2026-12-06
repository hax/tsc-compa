import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { restoreOfficialCompilerCase, restoreOfficialCompilerCaseFile, restoreOfficialCompilerInventoryEntry } from "../src/case.ts";
import { materializeProjectInput, validateProjectInput } from "../src/project-input.ts";
import { decodeCaseText } from "../src/discover.ts";

// 固定提交 3e9236361fa97a9e6c685f4833ac457ae2d8c50a 的官方 compiler 语料。
// 这些样本在 CI 中可能不在默认路径；只按固定版本语料存在时读取，不下载。
const CORPUS = join(import.meta.dir, "..", ".cache", "corpus", "ts71-3e92363", "tsc", "testdata", "tests", "cases");
const corpusCase = (id: string): string | null => {
  try {
    return decodeCaseText(readFileSync(join(CORPUS, ...id.split("/"))));
  } catch {
    return null;
  }
};
const NODE_NEXT = corpusCase("compiler/nodeNextPackageSelfNameWithOutDir.ts") ?? readFileSync(
  join(import.meta.dir, "fixtures", "official-nodeNextPackageSelfNameWithOutDir.txt"), "utf8",
);

test("单文件用例保留官方 cwd 语义，files 入口只含源码文件，配置不变成目录参数", () => {
  const result = restoreOfficialCompilerCase({
    sourceId: "compiler/nodeNextPackageSelfNameWithOutDir.ts",
    text: NODE_NEXT,
    configurationOptions: { target: "es2015", module: "nodenext", outdir: "./dist" },
  });
  expect(result.status).toBe("ok");
  if (result.status !== "ok") return;
  expect(result.project.cwd).toBe(".src");
  expect(result.project.invocation.kind).toBe("files");
  if (result.project.invocation.kind !== "files") return;
  expect(result.project.invocation.files).toEqual([".src/index.ts"]);
  expect(result.project.invocation.args).toContain("--target");
  expect(result.project.invocation.args).toContain("es2015");
  expect(result.project.files.map((file) => file.path)).toEqual([".src/package.json", ".src/index.ts"]);
  expect(validateProjectInput(result.project).ok).toBe(true);
  expect(result.runner.normalizedHarnessOptions).toEqual({ applyBeforeProgram: true, overridesEmbeddedConfig: false });
});

test("嵌入 tsconfig 原样保留；同名 overlay 不伪装成 CLI 参数，显式未还原", () => {
  const text = [
    "// @target: es2015",
    "// @filename: tsconfig.json",
    "{\"compilerOptions\":{\"strict\":true}}",
    "// @filename: index.ts",
    "export const value = 1;",
  ].join("\n");
  const result = restoreOfficialCompilerCase({
    sourceId: "compiler/embedded.ts",
    text,
    configurationOptions: { target: "es2015" },
  });
  expect(result.status).toBe("unsupported");
  if (result.status !== "unsupported") return;
  expect(result.reason).toContain("嵌入 tsconfig");
});

test("嵌入 tsconfig 单独保留时走 project 调用，不注入默认编译器选项", () => {
  const text = [
    "// @filename: tsconfig.json",
    "{\"compilerOptions\":{\"strict\":true}}",
    "// @filename: index.ts",
    "export const value = 1;",
  ].join("\n");
  const result = restoreOfficialCompilerCase({ sourceId: "compiler/project.ts", text });
  expect(result.status).toBe("ok");
  if (result.status !== "ok") return;
  expect(result.project.invocation).toEqual({ kind: "project", configPath: ".src/tsconfig.json" });
  expect(result.project.files.find((file) => file.path === ".src/tsconfig.json")).toEqual({
    path: ".src/tsconfig.json", text: "{\"compilerOptions\":{\"strict\":true}}", kind: "file",
  });
  expect(result.runner.embeddedConfig?.text).toContain("strict");
  expect(result.runner.overlayOptions).toEqual([]);
  expect(result.runner.normalizedHarnessOptions.applyBeforeProgram).toBe(true);
});

test("嵌入 tsconfig 与纯 harness 记账项保留 project 调用，不伪造成 CLI 参数", () => {
  const text = [
    "// @baselineFile: baseline.txt",
    "// @noTypesAndSymbols: true",
    "// @filename: tsconfig.json",
    "{\"compilerOptions\":{\"strict\":true}}",
    "// @filename: index.ts",
    "export const value = 1;",
  ].join("\n");
  const result = restoreOfficialCompilerCase({ sourceId: "compiler/bookkeeping.ts", text });
  expect(result.status).toBe("ok");
  if (result.status !== "ok") return;
  expect(result.project.invocation).toEqual({ kind: "project", configPath: ".src/tsconfig.json" });
  expect(result.runner.overlayEncoding).toBe("none");
  expect(result.runner.normalizedHarnessOptions.overridesEmbeddedConfig).toBe(false);
  expect(result.runner.overlayOptions.map((option) => option.name)).toContain("baselinefile");
});

test("JSON 辅助文件保留在 files 中，但不出现在直接 rootFiles", () => {
  const text = [
    "// @filename: package.json",
    "{\"name\":\"fixture\"}",
    "// @filename: index.ts",
    "export {};",
  ].join("\n");
  const result = restoreOfficialCompilerCase({ sourceId: "compiler/aux.ts", text });
  expect(result.status).toBe("ok");
  if (result.status !== "ok") return;
  expect(result.project.invocation.kind).toBe("files");
  if (result.project.invocation.kind !== "files") return;
  expect(result.project.invocation.files).toEqual([".src/index.ts"]);
  expect(result.runner.otherFiles).toEqual([".src/package.json"]);
});

test("official noImplicitReferences=false 仍按固定 runner 选择最后一个文件，并保留配置来源", () => {
  const text = [
    "// @noImplicitReferences: false",
    "// @filename: a.ts",
    "export const a = 1;",
    "// @filename: b.ts",
    "export const b = 2;",
  ].join("\n");
  const result = restoreOfficialCompilerCase({ sourceId: "compiler/last.ts", text });
  expect(result.status).toBe("ok");
  if (result.status !== "ok") return;
  expect(result.runner.harness.rawNoImplicitReferences).toBe("false");
  expect(result.runner.harness.noImplicitReferences).toBe(true);
  expect(result.runner.harness.compileLastFileOnly).toBe(true);
  expect(result.project.invocation.kind).toBe("files");
  if (result.project.invocation.kind !== "files") return;
  expect(result.project.invocation.files).toEqual([".src/b.ts"]);
});

test("绝对虚拟路径重基后仍保留嵌套文件；相对 ~ 路径不替检查器解析", () => {
  const text = [
    "// @filename: /project/src/index.ts",
    "import { x } from \"../lib/x\";",
    "// @filename: /project/lib/x.ts",
    "export const x = 1;",
  ].join("\n");
  const result = restoreOfficialCompilerCase({ sourceId: "compiler/abs.ts", text });
  expect(result.status).toBe("ok");
  if (result.status !== "ok") return;
  expect(result.project.files.map((file) => file.path)).toEqual(["project/src/index.ts", "project/lib/x.ts"]);
  expect(result.project.invocation.kind).toBe("files");
});

test("inventory entry 直接接 sourceId 与官方配置 Map，不要求自行展开", () => {
  const result = restoreOfficialCompilerInventoryEntry("/corpus/tests/cases", {
    source: "compiler/inventory.ts",
    configuration: "target=es2020",
    configurationOptions: new Map([["target", "es2020"], ["strict", "true"]]),
  });
  expect(result.status).toBe("unsupported"); // fixture 不存在，但入口接受 Map 且不要求展开
  if (result.status !== "unsupported") return;
  expect(result.reason).toContain("无法读取");

  const local = restoreOfficialCompilerCaseFile("/corpus/tests/cases", "compiler/inventory.ts", new Map([["target", "es2020"]]), "target=es2020");
  expect(local.status).toBe("unsupported");
});


function fixtureLibDir(): string {
  const directory = mkdtempSync(join(tmpdir(), "tsc-lib-fixture-"));
  writeFileSync(join(directory, "react16.d.ts"), 'declare module "react" { export const value: 1; }\n');
  return directory;
}

test("fixed /.lib test library is mounted under .lib and only its triple-slash reference is rebased", () => {
  const libDir = fixtureLibDir();
  try {
    const text = [
      "// @jsx: react",
      "/// <reference path=\"/.lib/react16.d.ts\" />",
      "import React from \"react\";",
      "export const value = <div />;",
    ].join("\n");
    const result = restoreOfficialCompilerCase({ sourceId: "compiler/lib.tsx", text, libDir });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.project.files.map((file) => file.path)).toEqual([".src/lib.tsx", ".lib/react16.d.ts"]);
    const main = result.project.files.find((file) => file.path.endsWith("lib.tsx"));
    expect(main).toMatchObject({ kind: "file", path: ".src/lib.tsx" });
    if (main === undefined || main.kind === "symlink") return;
    expect(main.text).toContain('path="../.lib/react16.d.ts"');
    expect(main.text).not.toContain('path="/.lib/react16.d.ts"');
    expect(result.runner.testLib).toMatchObject({ officialRoot: "/.lib", projectRoot: ".lib", fileCount: 1,
      rewrites: [{ file: ".src/lib.tsx", reference: "/.lib/react16.d.ts", projectReference: "../.lib/react16.d.ts" }] });
    expect(validateProjectInput(result.project).ok).toBe(true);
  } finally { rmSync(libDir, { recursive: true, force: true }); }
});

test("missing fixed test library marks /.lib inputs uncovered, not a candidate TS6053", () => {
  const text = [
    "/// <reference path=\"/.lib/react16.d.ts\" />",
    "export const value = 1;",
  ].join("\n");
  const result = restoreOfficialCompilerCase({ sourceId: "compiler/missing.ts", text });
  expect(result.status).toBe("unsupported");
  if (result.status !== "unsupported") return;
  expect(result.details.join("；")).toContain("未提供固定 testdata/tests/lib");
});

test("a /.lib name absent from the fixed library is never invented", () => {
  const libDir = fixtureLibDir();
  try {
    const text = [
      "/// <reference path=\"/.lib/not-in-the-fixed-tree.d.ts\" />",
      "export const value = 1;",
    ].join("\n");
    const result = restoreOfficialCompilerCase({ sourceId: "compiler/not-found.ts", text, libDir });
    expect(result.status).toBe("unsupported");
    if (result.status !== "unsupported") return;
    expect(result.details.join("；")).toContain("官方测试库映射缺失：/.lib/not-in-the-fixed-tree.d.ts");
  } finally { rmSync(libDir, { recursive: true, force: true }); }
});

test("the mounted files materialize outside .src cwd and resolve through the rebased reference", () => {
  const libDir = fixtureLibDir();
  const root = mkdtempSync(join(tmpdir(), "tsc-lib-project-"));
  try {
    const text = [
      "/// <reference path=\"/.lib/react16.d.ts\" />",
      "export const value = 1;",
    ].join("\n");
    const result = restoreOfficialCompilerCase({ sourceId: "compiler/lib.ts", text, libDir });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    const materialized = materializeProjectInput(root, result.project);
    expect(materialized.cwd).toBe(join(root, ".src"));
    expect(readFileSync(join(root, ".lib/react16.d.ts"), "utf8")).toContain('declare module "react"');
    const main = readFileSync(join(root, ".src/lib.ts"), "utf8");
    expect(main).toContain('path="../.lib/react16.d.ts"');
  } finally {
    rmSync(libDir, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  }
});

test("otherFiles-only /.lib references do not trigger the official mount", () => {
  const libDir = fixtureLibDir();
  try {
    const text = [
      "// @filename: a.ts",
      "/// <reference path=\"/.lib/react16.d.ts\" />",
      "export const a = 1;",
      "// @filename: b.ts",
      "export const b = 2;",
    ].join("\n");
    const result = restoreOfficialCompilerCase({ sourceId: "compiler/other.ts", text, libDir, configurationOptions: { noimplicitreferences: "true" } });
    expect(result.status).toBe("unsupported");
    if (result.status !== "unsupported") return;
    expect(result.details.join("；")).toContain("输入仍有无法重基的官方虚拟根路径 /.lib");
  } finally { rmSync(libDir, { recursive: true, force: true }); }
});


test("a quoted /.lib path outside a triple-slash reference stays uncovered", () => {
  const libDir = fixtureLibDir();
  try {
    const text = [
      "import declaration from \"/.lib/react16.d.ts\";",
      "export const value = declaration;",
    ].join("\n");
    const result = restoreOfficialCompilerCase({ sourceId: "compiler/import.ts", text, libDir });
    expect(result.status).toBe("unsupported");
    if (result.status !== "unsupported") return;
    expect(result.details.join("；")).toContain("输入仍有无法重基的官方虚拟根路径 /.lib");
  } finally { rmSync(libDir, { recursive: true, force: true }); }
});

test("does not rewrite a reference-like string next to a real triple-slash directive", () => {
  const libDir = fixtureLibDir();
  try {
    const text = [
      '/// <reference path="/.lib/react16.d.ts" />',
      'export const value = `reference path="/.lib/react16.d.ts"`;',
    ].join("\n");
    const result = restoreOfficialCompilerCase({ sourceId: "compiler/reference-like-string.ts", text, libDir });
    expect(result.status).toBe("unsupported");
    if (result.status !== "unsupported") return;
    expect(result.details.join("；")).toContain("输入仍有无法重基的官方虚拟根路径 /.lib");
  } finally { rmSync(libDir, { recursive: true, force: true }); }
});

test("preserves the official triple-slash preserve attribute when rebasing its path", () => {
  const libDir = fixtureLibDir();
  try {
    const result = restoreOfficialCompilerCase({ sourceId: "compiler/preserve.tsx", libDir, text:
      '/// <reference path="/.lib/react16.d.ts" preserve="true" />\r\nexport const value = 1;\r\n' });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.project.files[0]).toMatchObject({ text: expect.stringContaining('path="../.lib/react16.d.ts" preserve="true"') });
  } finally { rmSync(libDir, { recursive: true, force: true }); }
});

test.each([
  'export const value = `\n/// <reference path="/.lib/react16.d.ts" />\n`;',
  '/*\n/// <reference path="/.lib/react16.d.ts" />\n*/\nexport const value = 1;',
  'export const value = 1;\n/// <reference path="/.lib/react16.d.ts" />',
])("does not rewrite a reference outside leading comment trivia: %s", (text) => {
  const libDir = fixtureLibDir();
  try {
    const result = restoreOfficialCompilerCase({ sourceId: "compiler/not-pragma.ts", libDir, text });
    expect(result.status).toBe("unsupported");
    if (result.status !== "unsupported") return;
    expect(result.details.join("；")).toContain("输入仍有无法重基的官方虚拟根路径 /.lib");
  } finally { rmSync(libDir, { recursive: true, force: true }); }
});

test("official @symlink aliases and @link arrows preserve direction and absolute virtual roots", () => {
  const source = ["// @filename: /packages/library/index.d.ts", "// @symlink: /app/node_modules/alias/index.d.ts, relative-alias.d.ts",
    "export declare const x: number;", "// @filename: /app/main.ts", "import {x} from 'alias';",
    "// @link: /packages/library -> /app/node_modules/whole", "// @link: local-target -> local-alias"].join("\n");
  const result = restoreOfficialCompilerCase({ sourceId: "compiler/symlinks.ts", text: source });
  expect(result.status).toBe("ok");
  if (result.status !== "ok") return;
  expect(result.runner.symlinks).toEqual([
    { path: "app/node_modules/alias/index.d.ts", target: "../../../packages/library/index.d.ts" },
    { path: ".src/relative-alias.d.ts", target: "../packages/library/index.d.ts" },
    { path: "app/node_modules/whole", target: "../../packages/library" },
    { path: ".src/local-alias", target: "local-target" },
  ]);
  expect(validateProjectInput(result.project).ok).toBe(true);
});

test("a canonical official VFS keeps absolute library references and exact source bytes", () => {
  const libDir = fixtureLibDir();
  try {
    const text = '/// <reference path="/.lib/react16.d.ts" preserve="true" />\nexport const value = 1;';
    const result = restoreOfficialCompilerCase({ sourceId: "compiler/absolute-lib.ts", text, libDir, preserveVirtualRoot: true });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.project.files).toContainEqual({ kind: "file", path: ".src/absolute-lib.ts", text });
    expect(result.project.files.map(({ path }) => path)).toContain(".lib/react16.d.ts");
    expect(result.runner.testLib?.rewrites).toEqual([]);
  } finally { rmSync(libDir, { recursive: true, force: true }); }
});

test("official library receipts have deterministic file order across independent checkouts", () => {
  const libDir = fixtureLibDir();
  try {
    writeFileSync(join(libDir, "aaa.d.ts"), "export {};\n");
    const result = restoreOfficialCompilerCase({ sourceId: "compiler/ordered-lib.ts", libDir, preserveVirtualRoot: true,
      text: '/// <reference path="/.lib/react16.d.ts" />\nexport {};' });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.project.files.map(({ path }) => path)).toEqual([".src/ordered-lib.ts", ".lib/aaa.d.ts", ".lib/react16.d.ts"]);
  } finally { rmSync(libDir, { recursive: true, force: true }); }
});

test("with an official receipt, repeated file declarations follow the runner's last-write VFS", () => {
  const text = "// @filename: a.ts\nexport const a = 1;\n// @filename: a.ts\nexport const a = 2;";
  const unverified = restoreOfficialCompilerCase({ sourceId: "compiler/repeated.ts", text });
  expect(unverified.status).toBe("unsupported");
  const result = restoreOfficialCompilerCase({ sourceId: "compiler/repeated.ts", text, runnerProvidesProgramOptions: true });
  expect(result.status).toBe("ok");
  if (result.status !== "ok") return;
  expect(result.project.files).toEqual([{ kind: "file", path: ".src/a.ts", text: "export const a = 2;" }]);
  expect(result.runner.rootFiles).toEqual([".src/a.ts", ".src/a.ts"]);
});

test("default checkOrder is harness metadata and never becomes CLI argv", () => {
  const result = restoreOfficialCompilerCase({ sourceId: "compiler/order.ts", text: "// @checkOrder: default\nexport {};" });
  expect(result.status).toBe("ok");
  if (result.status !== "ok") return;
  expect(result.runner.harness.checkOrder).toEqual({ rawValue: "default", order: "default", requiresNonDefaultExecution: false });
  expect(result.runner.overlayOptions.map((option) => option.name)).toContain("checkorder");
  expect(result.project.invocation.kind).toBe("files");
  if (result.project.invocation.kind !== "files") return;
  expect(result.project.invocation.args).toEqual([]);
});

test.each(["reverse", "isolated", "typesfirst", "editorfirst"])("non-default checkOrder=%s is explicitly uncovered", (checkOrder) => {
  const result = restoreOfficialCompilerCase({ sourceId: "compiler/order.ts", text: `// @checkOrder: ${checkOrder}\nexport {};` });
  expect(result.status).toBe("unsupported");
  if (result.status !== "unsupported") return;
  expect(result.reason).toContain(`@checkOrder=${checkOrder}`);
  expect(result.reason).toContain("不能按默认 Program 顺序运行");
  expect(result.details.join(" ")).not.toContain("--checkOrder");
});

test("authoritative configurationOptions can reject a non-default checkOrder", () => {
  const result = restoreOfficialCompilerCase({
    sourceId: "compiler/order.ts",
    text: "// @checkOrder: default\nexport {};",
    configurationOptions: { checkOrder: "reverse" },
  });
  expect(result.status).toBe("unsupported");
  if (result.status !== "unsupported") return;
  expect(result.reason).toContain("@checkOrder=reverse");
});

test("dynamic import extension rewriting survives official files restoration as boolean argv", () => {
  const result = restoreOfficialCompilerCase({ sourceId: "compiler/dynamic.ts", text: [
    "// @rewriteRelativeImportExtensions: true",
    "// @disableDynamicImportExtensionRewriting: false",
    "export {};",
  ].join("\n") });
  expect(result.status).toBe("ok");
  if (result.status !== "ok") return;
  expect(result.project.invocation.kind).toBe("files");
  if (result.project.invocation.kind !== "files") return;
  expect(result.project.invocation.args).toEqual([
    "--rewriteRelativeImportExtensions", "true",
    "--disableDynamicImportExtensionRewriting", "false",
  ]);
});
