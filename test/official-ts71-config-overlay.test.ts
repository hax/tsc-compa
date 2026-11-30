import { expect, test } from "bun:test";
import { API } from "typescript-7-1/async";
import { createFileSystemWithLib } from "typescript-7-1/fs";
import { checkEmitSections, virtualInheritedConfig } from "../scripts/official-ts71-config-overlay.ts";
import type { ProjectInput } from "../src/project-input.ts";
import { sha256 } from "../src/provenance.ts";

const original = { path: "project/tsconfig.json", text: '{"compilerOptions":{"strictNullChecks":true},"files":["a.ts"]}' };
const input: ProjectInput = { cwd: "project", files: [original, { path: "project/a.ts", text: "const v: string = undefined;" }],
  invocation: { kind: "project", configPath: original.path } };

test("a virtual sibling extends original bytes and cannot shadow a file, directory, or link", () => {
  const old = structuredClone(input);
  const derived = virtualInheritedConfig(input, { strictNullChecks: false });
  expect(derived.path).toBe("project/tsconfig-cli.json");
  expect(derived.originalPath).toBe(original.path);
  expect(derived.originalSha256).toBe(sha256(original.text));
  expect(JSON.parse(derived.text)).toEqual({ extends: "./tsconfig.json", compilerOptions: { strictNullChecks: false } });
  expect(derived.sha256).toBe(sha256(derived.text));
  expect(input).toEqual(old);
  for (const file of [{ path: "project/TSCONFIG-CLI.json", text: "{}" }, { path: "project/tsconfig-cli.json/a.ts", text: "" },
    { kind: "symlink" as const, path: derived.path, target: "tsconfig.json" }]) {
    expect(() => virtualInheritedConfig({ ...input, files: [...input.files, file] }, {})).toThrow("虚拟配置路径与原项目冲突");
  }
});

test("release API explicitly opens each config; overlay changes options without changing base input or file selection", async () => {
  const overlay = virtualInheritedConfig(input, { strictNullChecks: false });
  const fs = createFileSystemWithLib([["/project/tsconfig.json", original.text],
    ["/project/a.ts", "const v: string = undefined;"], [`/${overlay.path}`, overlay.text]]);
  const api = new API({ cwd: "/project" });
  try {
    await using snapshot = await api.createSnapshot({ openProjects: [`/${original.path}`, `/${overlay.path}`], fileSystem: fs, ensurePrograms: true });
    const base = snapshot.getConfiguredProject(`/${original.path}`)!;
    const derived = snapshot.getConfiguredProject(`/${overlay.path}`)!;
    expect([...base.parsedCommandLine.fileNames] as string[]).toEqual(["/project/a.ts"]);
    expect([...derived.parsedCommandLine.fileNames] as string[]).toEqual(["/project/a.ts"]);
    expect((await base.program.getSemanticDiagnostics()).map(({ code }) => code)).toEqual([2322]);
    expect(await derived.program.getSemanticDiagnostics()).toEqual([]);
    expect([...await derived.program.getConfigFileNames()] as string[]).toContain(`/${original.path}`);
  } finally { await api.close(); }
});

test("duplicate emit basenames stay attached to their expected paths and source files", () => {
  const baseline = "//// [index.js]\r\nfirst\r\n//// [index.js]\r\nsecond\r\n";
  const expected = [{ path: "/a/index.js", source: "/a/index.ts" }, { path: "/b/index.js", source: "/b/index.ts" }];
  const files = new Map([["/a/index.js", { text: "first\r\n", sourceFileName: "/a/index.ts" }],
    ["/b/index.js", { text: "second\r\n", sourceFileName: "/b/index.ts" }]]);
  expect(checkEmitSections(baseline, expected, files).entries.map(({ path }) => path)).toEqual(expected.map(({ path }) => path));
  const first = files.get("/a/index.js")!;
  files.set("/a/index.js", { ...first, text: "second\r\n" });
  expect(() => checkEmitSections(baseline, expected, files)).toThrow("JS 文件路径、源或字节与官方基线不同");
  files.set("/a/index.js", { ...first, sourceFileName: "/b/index.ts" });
  expect(() => checkEmitSections(baseline, expected, files)).toThrow("JS 文件路径、源或字节与官方基线不同");
});

const pinnedCheckout = process.env.TSC_TS71_OVERLAY_CHECKOUT;
test.skipIf(!pinnedCheckout)("checks all fifteen fixed cases, including diagnostics, types, symbols and multi-file emit", async () => {
  const { execFileSync } = await import("node:child_process");
  const { mkdtempSync, readFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const root = mkdtempSync(join(tmpdir(), "tsc-overlay-tests-"));
  const output = join(root, "report.json");
  try {
    const script = fileURLToPath(new URL("../scripts/official-ts71-config-overlay.ts", import.meta.url));
    execFileSync(process.execPath, [script, pinnedCheckout!, output]);
    const report = JSON.parse(readFileSync(output, "utf8"));
    expect(report).toMatchObject({ mode: "virtual-inherited-config", verified: 15, selected: 15 });
    const byId = new Map<string, unknown>(report.rows.map((row: { id: string }) => [row.id, row]));
    expect(byId.get("compiler/pathMappingWithoutBaseUrl2.ts#default")).toMatchObject({
      status: "verified-with-overlay", diagnostics: 0,
      checks: { assertion: "multi-js-exact", entries: [{ path: "/other/lib/p1/index.js", source: "/other/lib/p1/index.ts" },
        { path: "/project/index.js", source: "/project/index.ts" }] },
    });
    expect(byId.get("compiler/tsconfigSimpleTest.ts#default")).toMatchObject({
      status: "verified-with-overlay", roots: ["/.src/foo.ts"], diagnostics: 1,
      checks: { assertion: "types-symbols-js-exact", diagnostics: [{ code: 2322, file: "/.src/foo.ts", pos: 17, end: 18 }],
        types: [">x : string", ">undefined : undefined"], symbols: [">x : Symbol(x, Decl(foo.ts, 1, 5))", ">undefined : Symbol(undefined)"],
        emit: { path: "/.src/foo.js" } },
    });
    expect(byId.get("compiler/tsconfigExtendsPackageJsonExportsWildcard.ts#default")).toMatchObject({
      status: "verified-with-overlay", roots: ["/index.ts"], diagnostics: 1,
      checks: { diagnostics: [{ code: 2454, file: "/index.ts", pos: 15, end: 16 }] },
    });
    expect(byId.get("compiler/packageJsonImportsWildcardTsExtensionError.ts#default")).toMatchObject({
      status: "verified-with-overlay", diagnostics: 1,
      checks: { resolution: { target: "/.src/src/foo.ts" }, diagnostics: [{ code: 5097, file: "/.src/src/index.ts", pos: 22, end: 36 }] },
    });
    expect(byId.get("compiler/packageJsonImportsWildcardNoCrash.ts#default")).toMatchObject({
      status: "verified-with-overlay", diagnostics: 0, checks: { baselineSha256: null, resolution: { target: "/.src/src/b.ts" } },
    });
    for (const [n, mode, code] of [[1, "mts", 2552], [2, "cts", 2304], [3, "mts", 2552]] as const) {
      expect(byId.get(`conformance/moduleResolution/resolutionModeTripleSlash${n}.ts#default`)).toMatchObject({
        status: "verified-with-overlay", roots: ["/app.ts"], diagnostics: 1,
        checks: { assertion: "triple-slash-resolution", resolvedFile: `/node_modules/@types/foo/index.d.${mode}`,
          declaration: n === 2 ? { path: "/app.d.ts", sha256: "6a0bcb5d0f9a8115f57b5734e6e32a5bb9aabc5b2eb39c8b4d9119e74fdf91dd" } : null,
          diagnostics: [{ file: "/app.ts", code, related: n === 2 ? [] : [{ file: "bundled:///libs/lib.scripthost.d.ts", code: 2728 }] }],
          sdkLibrarySha256: { "bundled:///libs/lib.scripthost.d.ts": "f13f4b465c99041e912db5c44129a94588e1aafee35a50eab51044833f50b4ee" } },
      });
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
}, 20_000);
