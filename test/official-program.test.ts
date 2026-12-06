import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { officialProjectCase } from "../scripts/official-project-suite.ts";
import type { OfficialInventoryEntry } from "../src/official-inventory.ts";
import {
  collectOfficialProgramDiagnostics,
  officialProgramProject,
  officialProgramRequired,
  sortApiDiagnostics,
  sortAndDeduplicateObservableDiagnostics,
  type OfficialProgramDiagnosticSource,
  type OfficialPostProgramDiagnosticSource,
} from "../src/official-program.ts";
import { OFFICIAL_PROGRAM_INVOCATION_GAP, officialCliInput, officialCompilerProgramInput, officialRunnerBoundary, effectiveProgramSettings, officialSettingsCrossCheck } from "../src/official-runner-boundary.ts";
import { sha256 } from "../src/provenance.ts";

const SOURCE = [
  "// @target: es2015", "// @allowJS: true", "// @suppressOutputPathCheck: true", "",
  "// @filename: 0.js", "// @ts-check", "/**", " * @param {number} a", " * @param {number} [b]",
  " * @param {number} c", " */", "function foo(a, b, c) {}", "",
].join("\n");
const ORDINARY = "// @target: es2015\n\n// @filename: a.ts\nconst x: string = 1;\n";
const settings = { target: "es2015", allowjs: "true", filename: "0.js", suppressoutputpathcheck: "true" };

function entry(source: string, text = SOURCE, suite: OfficialInventoryEntry["suite"] = "conformance"): OfficialInventoryEntry {
  return {
    id: `${source}#default`, suite, source, sourceSha256: sha256(text),
    status: "enumerated", runnerSkipReason: null,
    configuration: { settings, name: "", configuredName: "0.js", executionGate: "runs", executionGateReason: null },
    reference: { status: "official-run-zero", path: null, sha256: null, reason: "fixture" },
  };
}
function checkoutWith(source: string, text = SOURCE): { checkout: string; cleanup: () => void } {
  const checkout = mkdtempSync(join(tmpdir(), "tsc-official-program-"));
  const file = join(checkout, "tsc/testdata/tests/cases", source);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  return { checkout, cleanup: () => rmSync(checkout, { recursive: true, force: true }) };
}
function fakeProgram(codes: number[], log: string[], name: string): OfficialProgramDiagnosticSource<{ code: number }> {
  return {
    async getConfigFileParsingDiagnostics() { log.push(`${name}:config`); return []; },
    async getProgramDiagnostics() { log.push(`${name}:program`); return []; },
    async getSyntacticDiagnostics() { log.push(`${name}:syntactic`); return []; },
    async getSemanticDiagnostics() { log.push(`${name}:semantic`); return codes.map((code) => ({ code })); },
    async getGlobalDiagnostics() { log.push(`${name}:global`); return []; },
    async getDeclarationDiagnostics() { log.push(`${name}:declaration`); return [{ code: 4094 }]; },
    async getSuggestionDiagnostics() { log.push(`${name}:suggestion`); return [{ code: 80001 }]; },
  };
}

test("compiler/conformance are Program suites; only tsctests keeps real CLI", () => {
  expect(officialRunnerBoundary("compiler")).toBe("compiler-program");
  expect(officialRunnerBoundary("conformance")).toBe("compiler-program");
  expect(officialRunnerBoundary("tsctests")).toBe("real-cli");
  expect(() => officialCliInput({
    files: [{ path: "a.ts", text: "" }], cwd: ".", invocation: { kind: "files", files: ["a.ts"], args: [] },
  })).toThrow("必须保留 cli 调用");
});

test("Program deduplication merges related diagnostics before counting either pass", () => {
  const main = { fileName: "/.src/main.ts", pos: 1, end: 2, code: 2322, category: 1, text: "Main" };
  const related = (fileName: string) => ({ fileName, pos: 1, end: 2, code: 6203, category: 3, text: "Related" });
  const a = related("/.src/a.ts"), b = related("/.src/b.ts");
  const other = { ...main, text: "Distinct main" };
  expect(sortApiDiagnostics([{ ...main, relatedInformation: [b, a] }, { ...main, relatedInformation: [a] }, other])).toEqual([
    other, { ...main, relatedInformation: [a, b] },
  ]);
});

test("ordinary compiler cases are Program inputs with independent pre/post options", async () => {
  const { checkout, cleanup } = checkoutWith("compiler/ordinary.ts", ORDINARY);
  try {
    const restored = {
      files: [{ path: ".src/a.ts", text: "const x: string = 1;\n" }], cwd: ".src",
      invocation: { kind: "files" as const, files: [".src/a.ts"], args: ["--target", "es2015"] },
    };
    const direct = officialCompilerProgramInput(restored, { target: "es2015" });
    expect(direct.status).toBe("ok");
    expect(direct.input?.program).toEqual({
      diagnosticPolicy: "official-program", programPasses: "independent-pre-post", emitOn: "post-emit",
      compilerOptions: { newLine: 1, skipDefaultLibCheck: true, noErrorTruncation: true, target: 2 },
      preCompilerOptions: { newLine: 1, skipDefaultLibCheck: true, noErrorTruncation: true, target: 2, traceResolution: false },
    });
    expect(direct.input?.invocation).toEqual({ kind: "files", files: [".src/a.ts"], args: [] });

    const planned = officialProjectCase(checkout, entry("compiler/ordinary.ts", ORDINARY, "compiler"));
    const suite = await planned.restore();
    expect(suite.status).toBe("ok");
    if (suite.status !== "ok") return;
    expect(suite.input.program?.programPasses).toBe("independent-pre-post");
    expect(suite.input.program?.preCompilerOptions.traceResolution).toBe(false);
    expect(suite.input.invocation.kind === "files" ? suite.input.invocation.args : ["unexpected"]).toEqual([]);
  } finally { cleanup(); }
});

test("official suite fails closed for every non-default checkOrder before reading or executing a Program", async () => {
  for (const order of ["reverse", "isolated", "typesfirst", "editorfirst"]) {
    const item = entry(`compiler/checkOrder-${order}.ts`, ORDINARY, "compiler");
    item.configuration = { ...item.configuration!, settings: { ...settings, checkorder: order } };
    const restored = await officialProjectCase("/checkout/does/not/exist", item).restore();
    expect(restored).toMatchObject({ status: "uncovered" });
    if (restored.status !== "uncovered") return;
    expect(restored.reason).toContain(`@checkOrder=${order}`);
    expect(restored.reason).toContain("emit");
    expect(restored.reason).toContain("不按默认 Program 运行");
  }
});

test("official suppression-only configurations recover through direct-program", async () => {
  const { checkout, cleanup } = checkoutWith("conformance/jsdoc/checkJsdocOptionalParamOrder.ts");
  try {
    const planned = officialProjectCase(checkout, entry("conformance/jsdoc/checkJsdocOptionalParamOrder.ts"));
    const restored = await planned.restore();
    expect(restored.status).toBe("ok");
    if (restored.status !== "ok") return;
    expect(restored.input.program?.compilerOptions).toMatchObject({ target: 2, allowJs: true, suppressOutputPathCheck: true });
    expect(restored.input.program?.preCompilerOptions).toMatchObject({ target: 2, allowJs: true, suppressOutputPathCheck: true, traceResolution: false });
    expect(restored.input.program?.emitOn).toBe("post-emit");
  } finally { cleanup(); }
});

test("inventory settings win; source directives only cross-check", () => {
  const overlay = [
    { rawName: "strict", name: "strict", value: "true" },
    { rawName: "target", name: "target", value: "es2015" },
  ];
  const effective = effectiveProgramSettings({ target: "es2020" }, overlay);
  expect([...effective.entries()]).toEqual([["target", "es2020"]]);
  expect(officialSettingsCrossCheck({ target: "es2020" }, overlay)).toEqual([
    "strict: inventory missing source=true",
    "target: inventory=es2020 source=es2015",
  ]);
  const empty = effectiveProgramSettings({}, overlay);
  expect([...empty.entries()]).toEqual([]);
});

test("direct-program refuses project invocation and argv instead of pretending equivalence", () => {
  const base = { files: [{ path: "0.js", text: "export {};" }], cwd: "." };
  expect(officialProgramProject({ ...base, invocation: { kind: "project", configPath: "tsconfig.json" } }, settings))
    .toMatchObject({ status: "unsupported" });
  expect(officialProgramProject({ ...base, invocation: { kind: "files", files: ["0.js"], args: ["--target", "es2015"] } }, settings))
    .toMatchObject({ status: "unsupported" });
  expect(officialProgramRequired({ target: "es2015" })).toBe(false);
  expect(officialProgramRequired(settings)).toBe(true);
  expect(OFFICIAL_PROGRAM_INVOCATION_GAP).toContain("不能用真实 CLI 诊断代替");
});

test("empty inventory settings stay empty instead of promoting source directives", async () => {
  const text = "// @target: es2015\n\n// @filename: a.ts\nconst x: number = \"\";\n";
  const { checkout, cleanup } = checkoutWith("compiler/simpleTestSingleFile.ts", text);
  try {
    const sourceEntry = entry("compiler/simpleTestSingleFile.ts", text, "compiler");
    sourceEntry.configuration = { ...sourceEntry.configuration!, settings: {} };
    const planned = officialProjectCase(checkout, sourceEntry);
    const restored = await planned.restore();
    expect(restored.status).toBe("ok");
    if (restored.status !== "ok") return;
    expect(restored.input.program?.compilerOptions).toEqual({
      newLine: 1, skipDefaultLibCheck: true, noErrorTruncation: true,
    });
  } finally { cleanup(); }
});

test("pre and post are separate programs; emit precedes post; equal counts choose post", async () => {
  const log: string[] = [];
  const pre = fakeProgram([2322, 9999], log, "pre");
  const postBase = fakeProgram([2304, 2322], log, "post");
  const post: OfficialPostProgramDiagnosticSource<{ code: number }> = {
    ...postBase,
    async emit() { log.push("post:emit"); },
  };
  const result = await collectOfficialProgramDiagnostics({ pre, post }, {
    emitDeclarations: true, captureSuggestions: true,
    sortAndDeduplicate: (diagnostics) => [...new Set(diagnostics.map(({ code }) => code))].map((code) => ({ code })),
  });
  expect(log).toEqual([
    "pre:config", "pre:program", "pre:syntactic", "pre:semantic", "pre:global", "pre:suggestion", "pre:declaration",
    "post:emit",
    "post:config", "post:program", "post:syntactic", "post:semantic", "post:global", "post:declaration", "post:suggestion",
  ]);
  expect(result.pre.groups.map(({ group }) => group)).toEqual([
    "config-file", "program", "syntactic", "semantic", "global", "suggestion", "declaration",
  ]);
  expect(result.post.groups.map(({ group }) => group)).toEqual([
    "config-file", "program", "syntactic", "semantic", "global", "declaration", "suggestion",
  ]);
  expect(result.selectedPass).toBe("post-emit");
  expect(result.selected.map(({ code }) => code)).toEqual([2304, 2322, 4094, 80001]);
  expect(result.countMismatch).toBeNull();
  expect(result.pre.sortedDeduplicatedCount).toBe(4);
  expect(result.post.sortedDeduplicatedCount).toBe(4);
});

test("equal post/pre counts still select post even when contents differ", async () => {
  const log: string[] = [];
  const pre = fakeProgram([2322], log, "pre");
  const post: OfficialPostProgramDiagnosticSource<{ code: number }> = {
    ...fakeProgram([9999], log, "post"),
    async emit() { log.push("post:emit"); },
  };
  const result = await collectOfficialProgramDiagnostics({ pre, post }, {
    emitDeclarations: false, captureSuggestions: false, sortAndDeduplicate: (diagnostics) => diagnostics,
  });
  expect(result.pre.sortedDeduplicatedCount).toBe(1);
  expect(result.post.sortedDeduplicatedCount).toBe(1);
  expect(result.countMismatch).toBeNull();
  expect(result.selectedPass).toBe("post-emit");
  expect(result.selected).toEqual([{ code: 9999 }]);
});

test("different sorted counts expose shorter side plus unresolved ad-hoc diagnostic", async () => {
  const log: string[] = [];
  const pre = fakeProgram([2322, 2345], log, "pre");
  const post: OfficialPostProgramDiagnosticSource<{ code: number }> = {
    ...fakeProgram([2322], log, "post"),
    async emit() {},
  };
  const result = await collectOfficialProgramDiagnostics({ pre, post }, {
    emitDeclarations: false, captureSuggestions: false, sortAndDeduplicate: (diagnostics) => [...new Set(diagnostics.map(({ code }) => code))].map((code) => ({ code })),
  });
  expect(result.pre.sortedDeduplicatedCount).toBe(2);
  expect(result.post.sortedDeduplicatedCount).toBe(1);
  expect(result.countMismatch).toEqual({ pre: 2, post: 1, selectedPass: "post-emit", officialBehavior: "shorter-plus-ad-hoc-diagnostic", unresolved: true });
  expect(result.selectedPass).toBe("post-emit");
  expect(result.selected).toEqual([{ code: 2322 }]);
});

test("observable diagnostic deduplication is labeled as an approximation", () => {
  const diagnostics = [
    { code: 2322, file: "a.ts", line: 0, col: 1, message: "x" },
    { code: 2322, file: "a.ts", line: 0, col: 1, message: "x" },
    { code: 2322, file: "a.ts", line: 0, col: 2, message: "x" },
  ];
  expect(sortAndDeduplicateObservableDiagnostics(diagnostics)).toHaveLength(2);
});
