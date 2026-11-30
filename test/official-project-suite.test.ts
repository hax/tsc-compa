import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { officialProjectCase } from "../scripts/official-project-suite.ts";
import type { OfficialInventoryEntry } from "../src/official-inventory.ts";
import { runProjectCase, type ReferenceEvidence } from "../src/project-runner.ts";
import { sha256 } from "../src/provenance.ts";

// The 13 candidate configuration rejections in Actions 46184421584 all came
// from this official runner condition. The source text and settings are small
// fixtures; the IDs are the exact plan IDs, not inferred from a cache.
const SUPPRESS_OUTPUT_PATH_IDS = [
  "conformance/jsdoc/checkJsdocOptionalParamOrder.ts",
  "conformance/jsdoc/checkJsdocParamOnVariableDeclaredFunctionExpression.ts",
  "conformance/jsdoc/checkJsdocParamTag1.ts",
  "conformance/jsdoc/checkJsdocTypeTag1.ts",
  "conformance/jsdoc/checkJsdocTypeTag2.ts",
  "conformance/jsdoc/checkJsdocTypeTagOnObjectProperty1.ts",
  "conformance/jsdoc/checkJsdocTypeTagOnObjectProperty2.ts",
  "conformance/jsdoc/checkJsdocTypedefInParamTag1.ts",
  "conformance/jsdoc/checkJsdocTypedefOnlySourceFile.ts",
  "conformance/jsdoc/jsdocParamTagTypeLiteral.ts",
  "conformance/jsdoc/jsdocTypeTag.ts",
  "conformance/jsdoc/jsdocTypeTagCast.ts",
  "conformance/salsa/malformedTags.ts",
] as const;

const SOURCE = "// @target: es2015\n// @allowJS: true\n// @suppressOutputPathCheck: true\n\n// @filename: 0.js\n// @ts-check\nfoo();\n";
const ordinarySource = "// @target: es2015\n\n// @filename: a.ts\nconst x: string = 1;\n";
const reference: ReferenceEvidence = { status: "ok", outcome: { diagnostics: [], fullText: "" } };

function entry(source: string, settings: Readonly<Record<string, string>>, text = SOURCE): OfficialInventoryEntry {
  return {
    id: `${source}#default`,
    suite: source.startsWith("compiler/") ? "compiler" : "conformance",
    source,
    sourceSha256: sha256(text),
    status: "enumerated",
    runnerSkipReason: null,
    configuration: { settings, name: "", configuredName: "0.js", executionGate: "runs", executionGateReason: null },
    reference: { status: "official-run-zero", path: null, sha256: null, reason: "fixture" },
  };
}

test("all 13 suppressOutputPathCheck cases restore to Program inputs with no argv", async () => {
  const checkout = mkdtempSync(join(tmpdir(), "tsc-official-conditions-"));
  try {
    for (const source of SUPPRESS_OUTPUT_PATH_IDS) {
      const file = join(checkout, "tsc/testdata/tests/cases", source);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, SOURCE);
      const planned = officialProjectCase(checkout, entry(source, {
        target: "es2015", allowjs: "true", filename: "0.js", suppressoutputpathcheck: "true",
      }));
      const restoration = await planned.restore();
      expect(restoration).toMatchObject({ status: "ok" });
      if (restoration.status !== "ok") continue;
      expect(restoration.input.program?.compilerOptions).toMatchObject({
        target: 2, allowJs: true, suppressOutputPathCheck: true,
        newLine: 1, skipDefaultLibCheck: true, noErrorTruncation: true,
      });
      expect(restoration.input.program?.programPasses).toBe("independent-pre-post");
      expect(restoration.input.program?.emitOn).toBe("post-emit");
      expect(restoration.input.program?.preCompilerOptions.traceResolution).toBe(false);
      expect(restoration.input.invocation.kind).toBe("files");
      expect(restoration.input.invocation.kind === "files" ? restoration.input.invocation.args : ["unexpected"]).toEqual([]);
    }
  } finally {
    rmSync(checkout, { recursive: true, force: true });
  }
});

test("ordinary compiler case is Program-backed, not real CLI", async () => {
  const checkout = mkdtempSync(join(tmpdir(), "tsc-official-conditions-"));
  try {
    const source = "compiler/ordinary.ts";
    const file = join(checkout, "tsc/testdata/tests/cases", source);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, ordinarySource);
    const planned = officialProjectCase(checkout, entry(source, { target: "es2015" }, ordinarySource));
    const restoration = await planned.restore();
    expect(restoration).toMatchObject({ status: "ok" });
    if (restoration.status !== "ok") return;
    expect(restoration.input.program?.compilerOptions).toMatchObject({ target: 2, newLine: 1, skipDefaultLibCheck: true, noErrorTruncation: true });
    expect(restoration.input.invocation.kind).toBe("files");
    expect(restoration.input.invocation.kind === "files" ? restoration.input.invocation.args : ["unexpected"]).toEqual([]);
  } finally {
    rmSync(checkout, { recursive: true, force: true });
  }
});

test("CLI-only candidate leaves Program-backed cases invocation-uncovered", async () => {
  const checkout = mkdtempSync(join(tmpdir(), "tsc-official-conditions-"));
  try {
    const source = "compiler/ordinary.ts";
    const file = join(checkout, "tsc/testdata/tests/cases", source);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, ordinarySource);
    const planned = officialProjectCase(checkout, entry(source, { target: "es2015" }, ordinarySource));
    const restoration = await planned.restore();
    expect(restoration.status).toBe("ok");
    let calls = 0;
    const row = await runProjectCase(planned.id, restoration, reference, async () => {
      calls++;
      throw new Error("CLI-only adapter must not run");
    }, undefined, false);
    expect(calls).toBe(0);
    expect(row.coverage).toMatchObject({ result: "uncovered", stage: "invocation", restored: true, executed: false });
    expect(row.skipReason).toContain("direct-program");
    expect(row.skipReason).toContain("伪装成 CLI argv");
    expect(row.coverage.result).not.toBe("configuration-rejected");
  } finally {
    rmSync(checkout, { recursive: true, force: true });
  }
});

test("allowNonTsExtensions is restored through Program options, never CLI", async () => {
  const checkout = mkdtempSync(join(tmpdir(), "tsc-official-conditions-"));
  try {
    const source = "compiler/allowNonTs.ts";
    const file = join(checkout, "tsc/testdata/tests/cases", source);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, ordinarySource);
    const planned = officialProjectCase(checkout, entry(source, { target: "esnext", allownontsextensions: "true" }, ordinarySource));
    const restoration = await planned.restore();
    expect(restoration).toMatchObject({ status: "ok" });
    if (restoration.status !== "ok" || restoration.input.invocation.kind !== "files") return;
    expect(restoration.input.invocation.args).toEqual([]);
    expect(restoration.input.program?.compilerOptions).toMatchObject({ target: 99, allowNonTsExtensions: true });
  } finally {
    rmSync(checkout, { recursive: true, force: true });
  }
});

test("official inventory execution needs an actual runner input receipt and preserves its options", async () => {
  const checkout = mkdtempSync(join(tmpdir(), "tsc-official-receipt-"));
  try {
    const source = "compiler/ordinary.ts";
    const file = join(checkout, "tsc/testdata/tests/cases", source);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, ordinarySource);
    const inventoryEntry = entry(source, { target: "es2015", types: "*" }, ordinarySource);
    expect(await officialProjectCase(checkout, inventoryEntry, { requireRunnerInput: true }).restore()).toMatchObject({
      status: "uncovered", reason: expect.stringContaining("实际 Program 输入"),
    });
    const configuration = { ...inventoryEntry.configuration!, runnerInput: { cwd: "/.src", baseDirectory: "/.src", rootFiles: ["/.src/a.ts"],
      compilerOptions: { target: 2, strict: false, newLine: 1, noErrorTruncation: true, skipDefaultLibCheck: true }, caseSensitive: true, captureSuggestions: false } };
    const restored = await officialProjectCase(checkout, { ...inventoryEntry, configuration }, { requireRunnerInput: true }).restore();
    expect(restored).toMatchObject({ status: "ok", input: { program: { compilerOptions: configuration.runnerInput.compilerOptions } } });
  } finally { rmSync(checkout, { recursive: true, force: true }); }
});

test("an executed official structured reference preserves spans, chains and related information", async () => {
  const checkout = mkdtempSync(join(tmpdir(), "tsc-official-ref-"));
  try {
    const source = "compiler/ordinary.ts";
    const file = join(checkout, "tsc/testdata/tests/cases", source);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, ordinarySource);
    const inventoryEntry = entry(source, { target: "es2015" }, ordinarySource);
    const note = { pos: 0, end: 0, code: 6203, category: 3, text: "The related declaration is here." };
    const diagnostic = { fileName: "/.src/a.ts", pos: 0, end: 1, startPosition: { line: 0, character: 0 },
      endPosition: { line: 0, character: 1 }, code: 2322, category: 1, text: "Type mismatch.", relatedInformation: [note], messageChain: [note] };
    const planned = officialProjectCase(checkout, { ...inventoryEntry, reference: { status: "official-run-diagnostics", path: null,
      sha256: null, reason: "observed in runner", runnerDiagnosticCount: 1, runnerDiagnostics: [diagnostic] } });
    expect(await planned.restore()).toMatchObject({ status: "ok" });
    expect(await planned.reference()).toMatchObject({ status: "ok", outcome: { diagnostics: [{ file: ".src/a.ts", line: 0, col: 0, width: 1,
      code: 2322, messageChain: { children: [{ code: 6203 }] }, related: [{ code: 6203 }] }] } });
    const baselinePath = "compiler/ordinary.errors.txt";
    const baseline = "a.ts(1,1): error TS2322: Type mismatch.\n";
    const baselineFile = join(checkout, "tsc/testdata/baselines/reference", baselinePath);
    mkdirSync(dirname(baselineFile), { recursive: true });
    writeFileSync(baselineFile, baseline);
    const fromBaseline = (code: number) => officialProjectCase(checkout, { ...inventoryEntry, reference: { status: "baseline-file", path: baselinePath,
      sha256: sha256(baseline), reason: null, runnerDiagnosticCount: 1, runnerDiagnostics: [{ ...diagnostic, code }] } });
    const matching = fromBaseline(2322);
    expect((await matching.restore()).status).toBe("ok");
    expect(await matching.reference()).toMatchObject({ status: "ok", outcome: { diagnostics: [{ width: 1, code: 2322, related: [{ code: 6203 }] }] } });
    const contradicted = fromBaseline(2323);
    expect((await contradicted.restore()).status).toBe("ok");
    expect(await contradicted.reference()).toMatchObject({ status: "uncovered", reason: expect.stringContaining("诊断码或类别") });
    writeFileSync(baselineFile, "tampered");
    expect(await matching.reference()).toMatchObject({ status: "uncovered", reason: expect.stringContaining("摘要不符") });
  } finally { rmSync(checkout, { recursive: true, force: true }); }
});

test("uncovered project rows report the actual unsupported operation as well as directives", async () => {
  const checkout = mkdtempSync(join(tmpdir(), "tsc-uncovered-project-reason-"));
  try {
    const source = "compiler/embedded.ts";
    const text = '// @target: es2015\n// @filename: tsconfig.json\n{"files":["a.ts"]}\n// @filename: a.ts\nexport {};';
    const file = join(checkout, "tsc/testdata/tests/cases", source);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
    const result = await officialProjectCase(checkout, entry(source, { target: "es2015" }, text)).restore();
    expect(result).toMatchObject({ status: "uncovered", reason: expect.stringContaining("嵌入 tsconfig 与官方 overlay 并存") });
  } finally { rmSync(checkout, { recursive: true, force: true }); }
});

test("byte-exact invalid UTF-8 is admitted only through the pinned raw-byte Program path", async () => {
  const checkout = mkdtempSync(join(tmpdir(), "tsc-official-invalid-utf8-"));
  try {
    const source = "compiler/invalid-utf8.ts";
    const file = join(checkout, "tsc/testdata/tests/cases", source);
    const bytes = Buffer.concat([Buffer.from("const value = /"), Buffer.from([0x80]), Buffer.from("/u;\n")]);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), bytes]));
    const original = { ...entry(source, {}), sourceSha256: sha256(bytes) };
    expect(await officialProjectCase(checkout, original).restore()).toMatchObject({
      status: "uncovered", reason: expect.stringContaining("raw source bytes require the pinned official Program receipt path"),
    });
    expect(await officialProjectCase(checkout, { ...original, sourceSha256: sha256(bytes.toString("utf8")) }).restore())
      .toMatchObject({ status: "uncovered", reason: expect.stringContaining("摘要不符") });
  } finally { rmSync(checkout, { recursive: true, force: true }); }
});

test("an embedded config input preserves secondary configs and does not run a synthetic or CLI substitute", async () => {
  const checkout = mkdtempSync(join(tmpdir(), "tsc-official-embedded-"));
  try {
    const source = "compiler/embedded.ts";
    const config = '{"extends":"../tsconfig.json"}';
    const parent = '{"compilerOptions":{"strict":false},"files":["child/a.ts"]}';
    const ts = 'const a: string = 1;';
    const text = ["// @currentDirectory: /project", "// @strict: true", "// @runExternalCode: true", "",
      "// @filename: child/tsconfig.json", config, "// @filename: tsconfig.json", parent, "// @filename: child/a.ts", ts].join("\n");
    const file = join(checkout, "tsc/testdata/tests/cases", source);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
    const base = entry(source, {}, text);
    const fixtureFiles = { "/project/child/tsconfig.json": sha256(config), "/project/tsconfig.json": sha256(parent), "/project/child/a.ts": sha256(ts) };
    const recorded = { cwd: "/project", baseDirectory: "/project/child", caseSensitive: true, captureSuggestions: false,
      rootFiles: ["/project/child/a.ts"], compilerOptions: { configFilePath: "/project/child/tsconfig.json", strict: true, runExternalCode: true },
      fixtureFiles, fixtureLinks: {} };
    const plan = (runnerInput = recorded) => officialProjectCase(checkout, { ...base, configuration: { ...base.configuration!, runnerInput } }, { requireRunnerInput: true });
    const restoration = await plan().restore();
    const safeRestoration = structuredClone(restoration);
    expect(safeRestoration).toMatchObject({ status: "ok", input: { cwd: "project", invocation: { kind: "project", configPath: "project/child/tsconfig.json" },
      files: expect.arrayContaining([{ path: "project/tsconfig.json", text: parent, kind: "file" }, { path: "project/child/tsconfig.json", text: config, kind: "file" }]) },
      blockedInvocation: { boundary: { kind: "official-config-program", baseDirectory: "/project/child", observedRootFiles: recorded.rootFiles,
        observedCompilerOptions: recorded.compilerOptions, directives: expect.arrayContaining([{ name: "strict", value: "true" }]) } } });
    const withDiagnostic: ReferenceEvidence = { status: "ok", outcome: { diagnostics: [{ code: 2322 }], fullText: "TS2322" } };
    let called = false;
    const row = await runProjectCase(source, restoration, withDiagnostic, async () => { called = true; throw new Error("not an equivalent entry"); }, undefined, true);
    expect(called).toBe(false);
    expect(row).toMatchObject({ coverage: { result: "uncovered", stage: "invocation", restored: true, executed: false, reason: expect.stringContaining("内容映射") },
      inputEvidence: { blockedBoundary: { kind: "official-config-program" } }, expected: [{ code: 2322 }], expectedOutput: "TS2322" });
    expect(await plan({ ...recorded, baseDirectory: "/project" }).restore()).toMatchObject({ status: "uncovered", reason: expect.stringContaining("基准目录") });
    expect(await plan({ ...recorded, fixtureFiles: { ...fixtureFiles, "/project/tsconfig.json": sha256("{}") } }).restore())
      .toMatchObject({ status: "uncovered", reason: expect.stringContaining("文件和符号链接") });
  } finally { rmSync(checkout, { recursive: true, force: true }); }
});
