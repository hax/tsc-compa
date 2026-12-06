import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { API } from "typescript-7-1/async";
import { createFileSystemWithLib } from "typescript-7-1/fs";
import { checkCompositeEmit, checkEmitSections, overlayOptionsFromSettings, virtualInheritedConfig } from "../scripts/official-ts71-config-overlay.ts";
import { bindingBaselineSections } from "../scripts/official-ts71-overlay-bindings.ts";
import type { ProjectInput } from "../src/project-input.ts";
import { sha256 } from "../src/provenance.ts";
import embeddedScope from "../config/evidence/ts71/embedded-config-gaps.json" with { type: "json" };
import lock from "../config/official-ts71-reference.json" with { type: "json" };
import { readPublishedRcOverlayLedger, rcOverlayPublication } from "../scripts/official-ts71-overlay-public.ts";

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

test("composite output checks both files, without absorbing a separate declaration diagnostic section", () => {
  const source = "/foo/test.ts";
  const paths = ["/foo/test.js", "/foo/out/test.d.ts"] as const;
  const [js, dts] = ["export {};\r\n", "export interface Foo {}\r\n"];
  const baseline = `//// [test.ts]\r\nsource\r\n\r\n//// [test.js]\r\n${js}\r\n\r\n//// [test.d.ts]\r\n${dts}`;
  const outputs = new Map([[paths[0], { text: js, sourceFileName: source }], [paths[1], { text: dts, sourceFileName: source }]]);
  expect(checkCompositeEmit(baseline, paths, source, false, outputs).map(({ sha256 }) => sha256)).toEqual([sha256(js), sha256(dts)]);
  expect(() => checkCompositeEmit(baseline, paths, source, true, outputs)).toThrow("路径、来源或字节不同");
  expect(() => checkCompositeEmit(baseline + "\r\n\r\n//// [DtsFileErrors]\r\nTS5011\r\n", paths, source, false, outputs)).toThrow("组合输出段");
  expect(() => checkCompositeEmit(baseline.replace(`${js}\r\n\r\n`, `${js}\r\n`), paths, source, false, outputs)).toThrow("路径、来源或字节不同");
  outputs.set(paths[1], { text: dts, sourceFileName: "/other/test.ts" });
  expect(() => checkCompositeEmit(baseline, paths, source, false, outputs)).toThrow("路径、来源或字节不同");
});

test("explicit harness settings stay distinct from original config options", () => {
  expect(overlayOptionsFromSettings({ target: "ES2015", module: "Preserve", noimplicitany: "false", types: "*",
    filename: "/a.ts", notypesandsymbols: "true" })).toEqual({ target: "es2015", module: "preserve", noImplicitAny: false, types: ["*"] });
  expect(overlayOptionsFromSettings({})).toEqual({});
  expect(() => overlayOptionsFromSettings({ listfilesonly: "xyz" })).toThrow("不是布尔值");
  expect(() => overlayOptionsFromSettings({ typo: "true" })).toThrow("未支持官方指令");
});

test("virtual overlay retains its drive root rather than rebasing it to the host", () => {
  const drive = "c:/root/tsconfig.json";
  const result = virtualInheritedConfig({ files: [{ path: drive, text: "{}" }, { path: "c:/root/a.ts", text: "" }],
    cwd: ".", invocation: { kind: "project", configPath: drive } }, { noEmit: true });
  expect(result).toMatchObject({ path: "c:/root/tsconfig-cli.json", originalPath: drive });
  expect(JSON.parse(result.text)).toEqual({ extends: "./tsconfig.json", compilerOptions: { noEmit: true } });
});

test("type and symbol assertions are compared within their official file sections", () => {
  expect(bindingBaselineSections("=== first/index.ts ===\r\nconst x = 1;\r\n>x : 1\r\n=== second/index.ts ===\r\n>x : 2\r\n")).toEqual([
    { file: "first/index.ts", rows: [">x : 1"] }, { file: "second/index.ts", rows: [">x : 2"] },
  ]);
  expect(() => bindingBaselineSections(">x : 1\n=== first/index.ts ===\n")).toThrow("缺少文件段");
  expect(() => bindingBaselineSections("=== a.ts ===\n=== a.ts ===\n")).toThrow("文件段重复");
});

const pinnedCheckout = process.env.TSC_TS71_OVERLAY_CHECKOUT;
test.skipIf(!pinnedCheckout)("checks verified assertions, and records all 97 official IDs without promoting probes to full comparisons", async () => {
  const { execFileSync } = await import("node:child_process");
  const { mkdtempSync, readFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const root = mkdtempSync(join(tmpdir(), "tsc-overlay-tests-"));
  const output = join(root, "report.json");
  try {
    const script = fileURLToPath(new URL("../scripts/official-ts71-config-overlay.ts", import.meta.url));
    execFileSync(process.execPath, [script, pinnedCheckout!, output, "--all-embedded"]);
    const report = JSON.parse(readFileSync(output, "utf8"));
    expect(report).toMatchObject({ mode: "virtual-inherited-config", originalInvocation: false, coverageComplete: false,
      officialInstances: 97, verified: 29, selected: 97, diagnosticsExecuted: 84, diagnosticsMatched: 75 });
    expect(report.rows.map(({ id }: { id: string }) => id).sort()).toEqual(embeddedScope.cases.map(({ id }) => id).sort());
    expect(report.rows.filter(({ status }: { status: string }) => status === "verified-with-overlay")).toHaveLength(29);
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
    for (const kind of ["Composite", "Incremental"]) {
      expect(byId.get(`compiler/noEmitAnd${kind}.ts#default`)).toMatchObject({ status: "verified-with-overlay", diagnostics: 0,
        checks: { assertion: "no-emit-types-symbols", emitted: 0, types: [">x : 10", ">10 : 10"], symbols: [">x : Symbol(x, Decl(a.ts, 0, 5))"] } });
      expect(byId.get(`compiler/noEmitAnd${kind}ListFilesOnly.ts#default`)).toMatchObject({ status: "unverified",
        diagnosticsExecuted: false, optionDifferences: [{ name: "listFilesOnly", expected: true }] });
    }
    expect(byId.get("compiler/incrementalConfig.ts#default")).toMatchObject({ status: "verified-with-overlay", diagnostics: 0,
      checks: { assertion: "bindings-types-symbols-emit", resolution: null, types: [{ file: "/a.ts", rows: [">x : 10", ">10 : 10"] }],
        outputs: { entries: [{ path: "/a.js", source: "/a.ts", sha256: "295f2c945f2b243c6238a9610c4bff57bd7a8de541211e913cff2a413d1c7c1d" }] } } });
    for (const [variant, line] of [["SkipLibCheck", 1], ["TsIgnore", 2]] as const) {
      expect(byId.get(`compiler/processingDiagnostic${variant}.ts#default`)).toMatchObject({ status: "verified-with-overlay", diagnostics: 0,
        checks: { resolution: { importer: "/index.ts", specifier: "foo", target: "/node_modules/foo/index.d.ts" }, symbols: [
          { file: "/index.ts", rows: [">foo : Symbol(foo, Decl(index.ts, 0, 8))", ">y : Symbol(y, Decl(index.ts, 1, 5))", ">foo : Symbol(foo, Decl(index.ts, 0, 8))"] },
          { file: "/node_modules/foo/index.d.ts", rows: [`>foo : Symbol(foo, Decl(index.d.ts, ${line}, 12))`] },
        ], outputs: { entries: [{ path: "/index.js", source: "/index.ts", sha256: "120e2c2015b49df32662952b6b029e60438a1f882f83e73a3ae2292b99e6fa68" }] } } });
    }
    expect(byId.get("compiler/pathsEntryReferencesDtsViaTsExtensionNoCrash.ts#default")).toMatchObject({ status: "verified-with-overlay", diagnostics: 0,
      checks: { outputs: null, resolution: { importer: "/.src/named-import.ts", target: "/.src/some-path/index.d.ts" }, types: [
        { file: "named-import.ts", rows: [">blah : 1", ">value : 1", ">blah : 1"] },
        { file: "some-path/index.d.ts", rows: [">blah : 1"] },
      ] } });
    for (const [name, jsPath] of [["declarationEmitWithComposite", "/foo/out/test.js"],
      ["declarationEmitToDeclarationDirWithCompositeOption", "/foo/test.js"]]) {
      const outputs = [{ path: jsPath, source: "/foo/test.ts", sha256: "ef1f170ad28f2d870a474d2f96ae353d770fff5f20e642cd8f9b6f1d7742df13" },
        { path: "/foo/out/test.d.ts", source: "/foo/test.ts", sha256: "0d32ec031e3ce5e72ea1fa4ee49bd8028ee26a2418bce1991fbbbacd575aa328" }];
      expect(byId.get(`compiler/${name}.ts#default`)).toMatchObject({ status: "verified-with-overlay", diagnostics: 0,
        checks: { assertion: "composite-js-declaration-emit", outputs, uncheckedOutputs: outputs,
          types: [{ file: "/foo/test.ts", rows: [">x : number", ">Foo : Foo"] }],
          symbols: [{ file: "/foo/test.ts", rows: [">Foo : Symbol(Foo, Decl(test.ts, 0, 0))", ">x : Symbol(Foo.x, Decl(test.ts, 0, 15))", ">Foo : Symbol(Foo, Decl(test.ts, 0, 0))"] }] } });
    }
    // The similarly named `declaration: true` case checks a second Program
    // whose config diagnostic must not be mistaken for output text.
    expect(byId.get("compiler/declarationEmitToDeclarationDirWithDeclarationOption.ts#default")).toMatchObject({
      status: "unverified", diagnosticsMatch: true });
    expect(byId.get("compiler/pathMappingBasedModuleResolution6_node.ts#default")).toMatchObject({ status: "unverified",
      diagnosticsMatch: true, overlays: { post: { path: "c:/root/src/tsconfig-cli.json" } } });
    for (let n = 1; n <= 6; n++) {
      const row = byId.get(`compiler/deprecatedCompilerOptions${n}.ts#default`);
      const outputs = { entries: [{ path: "/foo/a.js", source: "/foo/a.ts", sha256: "8003471a46f367c46f0f7c3254974a58ffca22ff0bc742d3ef9d0e91d0bd18e4" }] };
      expect(row).toMatchObject({ status: "verified-with-overlay", diagnostics: 8,
        checks: { assertion: "deprecated-config-types-symbols-emit", outputs, uncheckedOutputs: outputs,
          types: [{ file: "/foo/a.ts", rows: [">a : 1", ">1 : 1"] }],
          symbols: [{ file: "/foo/a.ts", rows: [">a : Symbol(a, Decl(a.ts, 0, 5))"] }],
          diagnostics: [{ file: "/foo/tsconfig.json", code: 6046 }, ...Array.from({ length: 7 }, () => ({ file: "/foo/tsconfig.json", code: 5023 }))] } });
    }
    expect(byId.get("conformance/moduleResolution/bundler/bundlerOptionsCompat.ts#default")).toMatchObject({ status: "unverified",
      diagnosticsMatch: false, expectedDiagnostics: [{ file: "/tsconfig.json", code: 5095 }, { file: "/tsconfig.json", code: 5109 }],
      actualDiagnostics: [{ file: "/tsconfig-cli.json", code: 5095 }, { file: "/tsconfig-cli.json", code: 5109 }] });
  } finally { rmSync(root, { recursive: true, force: true }); }
}, 60_000);


test("RC overlay evidence keeps all 100 IDs and distinguishes diagnostics from verified assertions", () => {
  const compressed = readFileSync(new URL("../config/evidence/ts71rc/embedded-config-overlay-darwin-arm64.json.gz", import.meta.url));
  expect(sha256(compressed)).toBe(lock.rc.overlay.compressedSha256);
  expect(sha256(gunzipSync(compressed))).toBe(lock.rc.overlay.rawSha256);
  expect(rcOverlayPublication).toMatchObject({ rawSha256: lock.rc.overlay.rawSha256,
    scriptSha256: lock.rc.overlay.scriptSha256, platform: lock.rc.overlay.platform });
  const { report, summary } = readPublishedRcOverlayLedger();
  expect(report).toMatchObject({ release: { version: "7.1.1-rc", adapter: "typescript-7-1/async" },
    runnerCommit: lock.rc.typescriptCommit, inventorySha256: lock.rc.program.inventorySha256,
    officialInstances: 100, selected: 100, verified: 29, diagnosticsExecuted: 87, diagnosticsMatched: 78,
    originalInvocation: false, coverageComplete: false });
  expect(summary).toEqual({ total: 100, verified: 29, diagnosticsOnly: 49, diagnosticsDifferent: 9, beforeDiagnostics: 13 });
  const rows = report.rows as { id: string }[];
  for (const name of ["patternAmbientModuleResolvedEmptyModule", "patternAmbientModuleResolvedScript",
    "patternAmbientModuleResolvedScriptWithoutPaths"]) {
    expect(rows.find((row) => row.id === `compiler/${name}.ts#default`)).toMatchObject({
      status: "unverified", diagnosticsExecuted: true, diagnosticsMatch: true,
    });
  }
});

const rcOverlayCheckout = process.env.TSC_TS71_RC_OVERLAY_CHECKOUT;
test.skipIf(!rcOverlayCheckout)("reproduces the exact RC overlay ledger from the pinned RC checkout", async () => {
  const { execFileSync } = await import("node:child_process");
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const root = mkdtempSync(join(tmpdir(), "tsc-rc-overlay-tests-"));
  const output = join(root, "report.json");
  try {
    const script = fileURLToPath(new URL("../scripts/official-ts71-config-overlay.ts", import.meta.url));
    execFileSync(process.execPath, [script, rcOverlayCheckout!, output, "--all-embedded", "--release=rc"]);
    const expected = gunzipSync(readFileSync(new URL("../config/evidence/ts71rc/embedded-config-overlay-darwin-arm64.json.gz", import.meta.url)));
    expect(readFileSync(output).equals(expected)).toBeTrue();
  } finally { rmSync(root, { recursive: true, force: true }); }
}, 60_000);
