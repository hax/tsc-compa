import { expect, test } from "bun:test";
import ts6 from "typescript-6-0";
import ts5 from "typescript-5-9";
import type { CreateProgramOptions } from "typescript-6-0";
import { compareCase } from "../src/compare.ts";
import { executeJsCandidate, jsPhaseDiagnostics, jsReferenceProjectionGap, jsReplayGap, type JsCompiler } from "../src/official-js-candidate.ts";
import { buildOfficialJsProgramInput, verifyOfficialJsProgramInput, type RawOfficialJsProgramInput } from "../src/official-js-program.ts";
import { combinedJsPhaseVerdict, officialJsPhaseEvidence, validateJsPhaseTrace } from "../src/official-js-phases.ts";
import { sha256 } from "../src/provenance.ts";

const compiler = ts6 as JsCompiler;
const defaults = { noResolve: false, newLine: 0, skipDefaultLibCheck: true, noErrorTruncation: true, noLib: true };
function fixture(harnessSettings: Record<string, string> = {}, effectiveOptions = {}) {
  const source = "\r\nconst x: string = 1;\n";
  const raw: RawOfficialJsProgramInput = {
    corpus: "6.0.3", commit: "1".repeat(40), runnerSha256: "2".repeat(64), id: "compiler/a.ts#default", source: "compiler/a.ts",
    label: "", suiteTitle: "compiler tests for tests/cases/compiler/a.ts", currentDirectory: "/.src", vfsCwd: "/.src",
    rootFiles: ["a.ts"], programRoots: ["a.ts"], rootTransform: [{ path: "a.ts", kind: "verbatim" }], configNormalized: false,
    otherFiles: [], documents: [{ unitName: "a.ts", content: source }], observedTree: [{ path: "/.src/a.ts", sha256: sha256(source) }],
    runnerSymlinks: [], documentSymlinks: [], rawCompilerOptions: null, harnessSettings: { noLib: "true", ...harnessSettings },
    effectiveOptions: { ...defaults, ...effectiveOptions }, officialDiagnostics: [],
    reference: { path: null, sha256: null, baselineText: null, passed: true, failure: null },
  };
  return { raw, input: buildOfficialJsProgramInput(raw), files: new Map([["/.src/a.ts", source]]) };
}

const groupOrder = ["config", "options", "syntactic", "global", "semantic"];
test("published JS compiler actually runs the legacy groups and emit, not the TS7 order", () => {
  const { input, files } = fixture();
  expect(jsReferenceProjectionGap(compiler, input)).toBeUndefined();
  const result = executeJsCandidate(compiler, input, new Map(files));
  if (result.status !== "executed" || !("phases" in result)) throw new Error(JSON.stringify(result));
  const { phases } = result;
  expect(phases.events).toEqual(["pre", "pre-diagnostics", "post", "emit", "post-diagnostics"]);
  expect(phases.pre?.groups.map((g) => g.name)).toEqual(groupOrder);
  expect(phases.post.groups.map((g) => g.name)).toEqual(groupOrder);
  expect(phases.post.emit?.files.map((f) => f.file)).toEqual(["a.js"]);
  expect(phases.selection).toBe("post");
  expect(result.actual.find((d) => d.code === 2322)).toMatchObject({ file: "a.ts", line: 1, col: 6 });
  // A diagnostic difference is allowed through the boundary and scored by the
  // shared comparator. Same delivery/phase sequence is not an equality check.
  const different = structuredClone(phases);
  for (const pass of [different.pre!, different.post]) {
    pass.groups.find((g) => g.name === "semantic")!.diagnostics = [];
    pass.sorted = pass.sorted.filter((d) => d.code !== 2322);
    pass.diagnostics = pass.sorted;
  }
  different.diagnostics = different.post.diagnostics;
  validateJsPhaseTrace(different);
  expect(jsReplayGap(input, phases, different, files)).toBeUndefined();
  expect(compareCase(input.id, result.actual, jsPhaseDiagnostics(different, input.vfsCwd, files)).comparison?.compatibility).toBe("fail");
});

test("declaration plus skipLibCheck omits pre, but still asks for declaration diagnostics after emit", () => {
  const { input, files } = fixture({ declaration: "true", skipLibCheck: "true" }, { declaration: true, skipLibCheck: true });
  const result = executeJsCandidate(compiler, input, files);
  if (result.status !== "executed" || !("phases" in result)) throw new Error(JSON.stringify(result));
  expect(result.phases.pre).toBeNull();
  expect(result.phases.events).toEqual(["post", "emit", "post-diagnostics"]);
  expect(result.phases.post.groups.map((g) => g.name)).toEqual([...groupOrder, "declaration"]);
});

test("invalid parser input stops before Program; config captures never use parsed reference options", () => {
  const { input, files } = fixture({ target: "wrong-target" });
  const unusedProgram = { ...compiler, createProgram() { throw new Error("must not create Program"); } } as JsCompiler;
  expect(executeJsCandidate(unusedProgram, input, files)).toMatchObject({ status: "uncovered", stage: "invocation",
    parseErrors: [expect.objectContaining({ code: 6046, message: expect.stringContaining("--target") })] });
  expect(executeJsCandidate(unusedProgram, { ...input, options: { ...input.options, configDocument: { unitName: "tsconfig.json", text: "{}" } } }, files))
    .toMatchObject({ status: "uncovered", stage: "input", reason: expect.stringContaining("config-project") });
  expect(jsReferenceProjectionGap(compiler, { ...input, options: { ...input.options, harness: { noLib: "true" }, effective: { ...defaults, newLine: 1 } } }))
    .toContain("changed");
});

test("JS harness settings preserve config-only options and the runner's boolean conversion without CLI argv", () => {
  const { input, files } = fixture({ composite: "true", strict: "esnext", useDefineForClassFields: "TRUE" },
    { composite: true, strict: false, useDefineForClassFields: true });
  expect(jsReferenceProjectionGap(compiler, input)).toBeUndefined();
  const result = executeJsCandidate(compiler, input, files);
  expect(result).toMatchObject({ status: "executed", options: { composite: true, strict: false, useDefineForClassFields: true },
    settings: expect.arrayContaining([["composite", "true"], ["strict", "esnext"]]) });
  expect(result).not.toHaveProperty("argv");
});

test("typeScriptVersion is passed to both Programs, not as a config option or a binary switch", () => {
  const { input, files } = fixture({ typeScriptVersion: "6.0" });
  const versions: (string | undefined)[] = [];
  const observed = { ...compiler, createProgram(request: CreateProgramOptions & { typeScriptVersion?: string }) {
    versions.push(request.typeScriptVersion);
    return compiler.createProgram(request);
  } } as JsCompiler;
  expect(jsReferenceProjectionGap(compiler, input)).toBeUndefined();
  const candidate = executeJsCandidate(observed, input, files);
  expect(candidate).toMatchObject({ status: "executed", typeScriptVersion: "6.0" });
  expect(versions).toEqual(["6.0", "6.0"]);
  if (candidate.status === "executed" && "options" in candidate) expect(candidate.options).not.toHaveProperty("typeScriptVersion");
});

test("5.9 restores ordered explicit test-lib roots from the original directive and verified mount", () => {
  const { raw, files } = fixture();
  const input = buildOfficialJsProgramInput({ ...raw, corpus: "5.9.3", harnessSettings: { ...raw.harnessSettings, libFiles: "b.d.ts,a.d.ts" },
    effectiveOptions: { ...raw.effectiveOptions, libFiles: "b.d.ts,a.d.ts" }, programRoots: ["a.ts", "/.lib/b.d.ts", "/.lib/a.d.ts"],
    rootTransform: [{ path: "a.ts", kind: "verbatim" }, { path: "/.lib/b.d.ts", kind: "test-lib" }, { path: "/.lib/a.d.ts", kind: "test-lib" }],
    hostMounts: [{ path: "/.lib", source: "tests/lib", files: ["a.d.ts", "b.d.ts"], treeSha256: sha256("fixture") }],
  });
  const old = ts5 as unknown as JsCompiler;
  expect(jsReferenceProjectionGap(old, input)).toBeUndefined();
  expect(executeJsCandidate(old, input, files)).toMatchObject({ status: "uncovered", stage: "input", reason: expect.stringContaining("not delivered") });
  const result = executeJsCandidate(old, input, files, undefined, { paths: ["/.lib/a.d.ts", "/.lib/b.d.ts"], read: () => "export {};" });
  expect(result).toMatchObject({ status: "executed", phases: { post: { roots: input.programRoots } } });
  const reordered = { ...input, options: { ...input.options, harness: { ...input.options.harness, libFiles: "a.d.ts,b.d.ts" } } };
  expect(jsReferenceProjectionGap(old, reordered)).toContain("changed");
  expect(executeJsCandidate(compiler, { ...input, corpus: "6.0.3" }, files)).toMatchObject({ status: "uncovered", stage: "input" });
});

test("the published JS checker parses the original config and its dependencies, and chooses the roots", () => {
  const config = { unitName: "/tsconfig.json", text: `{
    "extends": "./base.json",
    "include": ["src/**/*.ts"],
    "compilerOptions": { "paths": { "*": "*" } }
  }` };
  const base = { unitName: "/base.json", content: '{"compilerOptions":{"noLib":true,"noImplicitAny":true}}' };
  const selected = { unitName: "/src/selected.ts", content: "function f(arg) { return arg; }" };
  const excluded = { unitName: "/other.ts", content: "const n: string = 123;" };
  const configIdentity = { fileName: config.unitName, sha256: sha256(config.text), length: config.text.length };
  const { raw } = fixture();
  const configCapture: RawOfficialJsProgramInput = {
    ...raw, rootFiles: [selected.unitName], programRoots: [selected.unitName], configNormalized: true,
    rootTransform: [{ path: selected.unitName, kind: "verbatim" }],
    otherFiles: [base.unitName, excluded.unitName],
    documents: [{ ...selected, partition: "root" }, { ...base, partition: "other" }, { ...excluded, partition: "other" }],
    observedTree: [base, selected, excluded].map(({ unitName, content }) => ({ path: unitName, sha256: sha256(content) })),
    rawCompilerOptions: { ...defaults }, rawConfigFile: configIdentity, effectiveConfigFile: configIdentity, configDocument: config,
    configInput: { configName: config.unitName, sourceSha256: "1".repeat(64), fileNames: [selected.unitName], units: [
      { name: config.unitName, sha256: configIdentity.sha256 }, ...[base, selected, excluded].map(({ unitName, content }) => ({ name: unitName, sha256: sha256(content) })),
    ] },
    harnessSettings: { target: "es2015" },
    effectiveOptions: { configFilePath: "/tsconfig.json", pathsBasePath: "/", paths: { "*": "*" }, noLib: true,
      noImplicitAny: true, newLine: 0, skipDefaultLibCheck: true, noErrorTruncation: true, target: 2 },
  };
  const input = verifyOfficialJsProgramInput(buildOfficialJsProgramInput(configCapture));
  const files = new Map(input.tree.map(({ unitName, content }) => [unitName, content]));
  expect(jsReferenceProjectionGap(compiler, input)).toBeUndefined();
  const result = executeJsCandidate(compiler, input, files);
  if (result.status !== "executed" || !("phases" in result)) throw new Error(JSON.stringify(result));
  expect(result.config).toMatchObject({ path: config.unitName, sha256: configIdentity.sha256, fileNames: [selected.unitName] });
  expect(result.phases.post.roots).toEqual([selected.unitName]);
  for (const pass of [result.phases.pre, result.phases.post]) {
    expect(pass?.configSource).toEqual({ file: config.unitName, sha256: configIdentity.sha256 });
  }
  const detached = structuredClone(result.phases);
  delete detached.pre!.configSource;
  expect(jsReplayGap(input, result.phases, detached, files)).toContain("original configuration source");
  expect(result.actual.find(({ code }) => code === 5063)).toMatchObject({ file: "../tsconfig.json", line: 3, col: 41 });
  expect(result.actual.find(({ code }) => code === 7006)).toMatchObject({ file: "../src/selected.ts" });
  expect(result.actual.some(({ code }) => code === 2322)).toBe(false);
  expect(result.phases.post.sources.some(({ file }) => file === config.unitName)).toBe(false);
  const damaged = structuredClone(input);
  (damaged.options.configInput!.fileNames as string[]).splice(0, 1, excluded.unitName);
  expect(() => verifyOfficialJsProgramInput(damaged)).toThrow("config parser selection");
  const oldCapture = { ...input, options: { ...input.options, configInput: undefined } };
  expect(executeJsCandidate(compiler, oldCapture, files)).toMatchObject({ status: "uncovered", stage: "input" });
});

test("candidate invocation starts only after the virtual input is ready", () => {
  const { input, files } = fixture();
  let observed = 0;
  const start = () => observed++;
  expect(executeJsCandidate(compiler, input, new Map(), start)).toMatchObject({ status: "uncovered", stage: "input" });
  expect(observed).toBe(0);
  expect(executeJsCandidate(compiler, input, files, start)).toMatchObject({ status: "executed" });
  expect(observed).toBe(1);
});

test("missing, partial and inconsistent phase evidence never erase an official reference", () => {
  const { input, raw } = fixture();
  expect(officialJsPhaseEvidence(undefined, input)).toMatchObject({ status: "uncovered" });
  const normalized = verifyOfficialJsProgramInput({ ...input, phases: { status: "observed", version: 1, events: [] } });
  expect(normalized.phases).toMatchObject({ status: "uncovered" });
  expect(normalized.reference).toEqual(input.reference);
  const note = { code: -1, category: 1, file: null, start: null, length: null,
    message: "Pre-emit (1) and post-emit (2) diagnostic counts do not match!", related: [] };
  const legacy = buildOfficialJsProgramInput({ ...raw, officialDiagnostics: [note], phases: { status: "uncovered", reason: "not observed" },
    reference: { ...raw.reference, path: "a.errors.txt", sha256: "3".repeat(64) } });
  expect(verifyOfficialJsProgramInput(legacy).reference.diagnostics).toEqual([note]);
});

test("contradictory stage data cannot be used for a verdict", () => {
  const { input, files } = fixture();
  const result = executeJsCandidate(compiler, input, new Map(files));
  if (result.status !== "executed" || !("phases" in result)) throw new Error(JSON.stringify(result));
  const trace = structuredClone(result.phases);
  const [global, semantic] = [trace.post.groups[3]!, trace.post.groups[4]!];
  trace.post.groups.splice(3, 2, semantic, global);
  expect(() => validateJsPhaseTrace(trace)).toThrow("group order");
  expect(officialJsPhaseEvidence(result.phases, input)).toMatchObject({ status: "uncovered", reason: expect.stringContaining("baseline input") });
  const changed = structuredClone(result.phases);
  changed.post.sources.at(-1)!.sha256 = "0".repeat(64);
  expect(jsReplayGap(input, result.phases, changed, files)).toContain("unverified source bytes");
});


test("legacy phase note does not hide either pass or become a compiler diagnostic", () => {
  const { input, files } = fixture();
  const result = executeJsCandidate(compiler, input, files);
  if (result.status !== "executed" || !("phases" in result)) throw new Error(JSON.stringify(result));
  const trace = structuredClone(result.phases);
  const pre = trace.pre!;
  const postError = trace.post.diagnostics.find((d) => d.code === 2322)!;
  pre.groups.find(({ name }) => name === "semantic")!.diagnostics = [];
  pre.sorted = pre.sorted.filter(({ code }) => code !== 2322);
  pre.diagnostics = pre.sorted;
  const note = { ...postError, file: null, start: null, length: null, code: -1,
    message: `Pre-emit (${pre.diagnostics.length}) and post-emit (${trace.post.diagnostics.length}) diagnostic counts do not match!`, messageChain: null,
    related: [{ ...postError, file: null, start: null, length: null, code: -1, message: "The excess diagnostics are:", messageChain: null, related: [] }, postError] };
  trace.selection = "pre-plus-note";
  trace.diagnostics = [...pre.diagnostics, note];
  expect(validateJsPhaseTrace(trace)).toBe(trace);
  expect(jsReplayGap(input, trace, result.phases, files)).toBeUndefined();
  expect(jsPhaseDiagnostics(trace, input.vfsCwd, files).some(({ code }) => code === -1 || code === 2322)).toBe(false);
  expect(jsPhaseDiagnostics(trace.post, input.vfsCwd, files).some(({ code }) => code === 2322)).toBe(true);
  const bad = structuredClone(trace);
  bad.diagnostics.at(-1)!.related[1] = { ...postError, code: 1234 };
  expect(() => validateJsPhaseTrace(bad)).toThrow("not a member of the longer pass");
});


test("post-phase discrepancies cannot be masked by an identical shorter list", () => {
  expect(combinedJsPhaseVerdict("pass", "pass", "fail")).toBe("fail");
  expect(combinedJsPhaseVerdict("pass", undefined, "unknown")).toBe("unknown");
  expect(combinedJsPhaseVerdict("pass", "pass", "pass")).toBe("pass");
});

test("native duplicate-package redirection proves the alias bytes and the parsed target independently", () => {
  const { raw } = fixture();
  const documents = [
    { unitName: "/.src/a.ts", content: 'import { a } from "a"; import { b } from "b"; a(b);' },
    ...["a", "b"].flatMap((pkg) => [
      { unitName: `/.src/node_modules/${pkg}/index.d.ts`, content: pkg === "a" ? 'import X from "x"; export function a(x: X): void;' : 'import X from "x"; export const b: X;' },
      { unitName: `/.src/node_modules/${pkg}/node_modules/x/index.d.ts`, content: pkg === "a" ? 'export default class X {\n  private x: number;\n}' : 'not parsed' },
      { unitName: `/.src/node_modules/${pkg}/node_modules/x/package.json`, content: '{"name":"x","version":"1.2.3"}' },
    ]),
  ];
  const parsed = buildOfficialJsProgramInput({ ...raw, documents,
    otherFiles: documents.slice(1).map(({ unitName }) => unitName),
    observedTree: documents.map(({ unitName, content }) => ({ path: unitName, sha256: sha256(content) })) });
  const files = new Map(documents.map(({ unitName, content }) => [unitName, content]));
  const result = executeJsCandidate(ts5 as unknown as JsCompiler, parsed, files);
  if (result.status !== "executed" || !("phases" in result)) throw new Error(JSON.stringify(result));
  const entry = result.phases.post.sources.find(({ redirect }) => redirect !== undefined)!;
  expect(entry.redirect?.target).toContain("/a/node_modules/x/");
  expect(entry.sha256).not.toBe(entry.redirect!.ownSha256);
  expect(jsReplayGap(parsed, result.phases, result.phases, files)).toBeUndefined();
  const absentReceipt = structuredClone(result.phases);
  delete absentReceipt.post.sources.find(({ redirect }) => redirect !== undefined)!.redirect;
  expect(jsReplayGap(parsed, result.phases, absentReceipt, files)).toContain("unverified source bytes");
  const corrupt = structuredClone(result.phases);
  corrupt.post.sources.find(({ redirect }) => redirect !== undefined)!.redirect!.ownSha256 = sha256("not the original bytes");
  expect(jsReplayGap(parsed, result.phases, corrupt, files)).toContain("unverified source bytes");
  const diagnostic = { file: entry.file, start: 25, length: 1, code: 1234, category: 1,
    message: "offset in parsed data", messageChain: null, attributes: {}, related: [] };
  expect(jsPhaseDiagnostics({ diagnostics: [diagnostic], sources: result.phases.post.sources }, parsed.vfsCwd, files)[0])
    .toMatchObject({ line: 1 });
});


test("related diagnostic offset without a native file remains unanchored", () => {
  const { input, files } = fixture();
  const hint = { code: 1369, category: 3, file: null, start: 26, length: 3, message: "Did you mean 'foo'?", messageChain: null, attributes: {}, related: [] };
  const parent = { ...hint, code: 1532, category: 1, file: "/.src/a.ts", start: 8, length: 1, related: [hint] };
  const [result] = jsPhaseDiagnostics({ diagnostics: [parent] }, input.vfsCwd, files);
  expect(result!.related).toMatchObject([{ code: 1369, location: null, raw: hint }]);
  expect(result!.related![0]).not.toHaveProperty("file");
  expect(result!.related![0]).not.toHaveProperty("line");
  expect(result!.related![0]).not.toHaveProperty("width");
});
