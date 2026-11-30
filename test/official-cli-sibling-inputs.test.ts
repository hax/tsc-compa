import { expect, test } from "bun:test";
import { rebaseCapturedVfs } from "../scripts/official-cli-sibling-inputs.ts";

const cwd = "/home/src/projects/myproject";

test("sibling configs stay inside one delivered root while cwd stays a subdirectory", () => {
  const result = rebaseCapturedVfs(cwd, [
    { path: "/home/src/projects/configs/first/tsconfig.json", content: '{"extends":"../second/tsconfig.json"}' },
    { path: "/home/src/projects/configs/second/tsconfig.json", content: '{"files":["${configDir}/main.ts"]}' },
    { path: `${cwd}/tsconfig.json`, content: '{"extends":"../configs/first/tsconfig.json"}' },
    { path: `${cwd}/main.ts`, content: "export {};" },
  ]);
  expect(result).toMatchObject({ status: "ok", root: "/home/src/projects", cwd: "myproject" });
  if (result.status === "ok") {
    expect(result.files).toEqual([
      { path: "configs/first/tsconfig.json", text: '{"extends":"../second/tsconfig.json"}' },
      { path: "configs/second/tsconfig.json", text: '{"files":["${configDir}/main.ts"]}' },
      { path: "myproject/tsconfig.json", text: '{"extends":"../configs/first/tsconfig.json"}' },
      { path: "myproject/main.ts", text: "export {};" },
    ]);
    expect(result.paths.has("myproject/main.ts")).toBe(true);
  }
});

test("pnpm workspace files above the package cwd keep their real relative layout", () => {
  const app = "/home/src/projects/component-type-checker/packages/app";
  const result = rebaseCapturedVfs(app, [
    { path: "/home/src/projects/component-type-checker/node_modules/.pnpm/pkg/package.json", content: "{}" },
    { path: "/home/src/projects/component-type-checker/packages/sdk/src/index.ts", content: "export {};" },
    { path: `${app}/tsconfig.json`, content: '{"files":["src/app.ts"]}' },
    { path: `${app}/src/app.ts`, content: "export {};" },
  ]);
  expect(result).toMatchObject({ status: "ok", root: "/home/src/projects/component-type-checker", cwd: "packages/app" });
  if (result.status === "ok") {
    expect(result.files.map(({ path }) => path)).toEqual([
      "node_modules/.pnpm/pkg/package.json",
      "packages/sdk/src/index.ts",
      "packages/app/tsconfig.json",
      "packages/app/src/app.ts",
    ]);
  }
});

test("sibling symlinks are rebased and escaping links stay uncovered", () => {
  const inside = rebaseCapturedVfs(cwd, [
    { path: `${cwd}/src/main.ts`, content: "export {};" },
    { path: "/home/src/projects/libs/runtime/index.ts", content: "export {};" },
    { path: `${cwd}/node_modules/runtime`, symlink: "/home/src/projects/libs/runtime" },
  ]);
  expect(inside).toMatchObject({ status: "ok", root: "/home/src/projects", cwd: "myproject" });
  if (inside.status === "ok") {
    expect(inside.files[2]).toEqual({ kind: "symlink", path: "myproject/node_modules/runtime", target: "../../libs/runtime" });
  }
  const outside = rebaseCapturedVfs(cwd, [
    { path: `${cwd}/main.ts`, content: "export {};" },
    { path: `${cwd}/node_modules/outside`, symlink: "/home/src/outside" },
  ]);
  expect(outside).toMatchObject({ status: "uncovered" });
  if (outside.status === "uncovered") expect(outside.reason).toBeDefined();
});

test("runner library paths are never delivered as project files", () => {
  const lib = "/home/src/tslibs/TS/Lib/lib.es2026.full.d.ts";
  const result = rebaseCapturedVfs(cwd, [
    { path: `${cwd}/main.ts`, content: "export {};" },
    { path: lib, content: "declare const lib: true;" },
  ]);
  expect(result).toMatchObject({ status: "uncovered", reason: expect.stringContaining("runner-provided library") });
});

test("a captured cwd inside runner libraries is not treated as a project", () => {
  expect(rebaseCapturedVfs("/home/src/tslibs/TS/Lib", [])).toMatchObject({ status: "uncovered" });
});

test("a shared root cannot be widened to runner infrastructure", () => {
  const result = rebaseCapturedVfs(cwd, [
    { path: "/home/src/workspaces/project/main.ts", content: "export {};" },
    { path: `${cwd}/main.ts`, content: "export {};" },
  ]);
  expect(result).toMatchObject({ status: "uncovered" });
  if (result.status === "uncovered") expect(result.reason).toContain("runner infrastructure");
});

test("missing explicit roots retain the captured cwd and an empty input", () => {
  expect(rebaseCapturedVfs(cwd, [])).toEqual({ status: "ok", root: cwd, cwd: ".", files: [], paths: new Set() });
});

test("non-canonical cwd or paths are rejected rather than normalized silently", () => {
  for (const value of ["relative", "/home/src/projects/../x", "/home/src/projects//x", ""]) {
    expect(rebaseCapturedVfs(value, [{ path: `${cwd}/main.ts`, content: "" }])).toMatchObject({ status: "uncovered" });
  }
  expect(rebaseCapturedVfs(cwd, [{ path: "/home/src/projects//x.ts", content: "" }])).toMatchObject({ status: "uncovered" });
});
