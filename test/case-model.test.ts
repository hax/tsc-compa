import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { restoreOfficialCompilerCase, restoreOfficialCompilerCaseFile, restoreOfficialCompilerInventoryEntry } from "../src/case.ts";
import { validateProjectInput } from "../src/project-input.ts";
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
