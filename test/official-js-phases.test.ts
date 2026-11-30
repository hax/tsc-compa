import { expect, test } from "bun:test";
import ts6 from "typescript-6-0";
import { compareCase } from "../src/compare.ts";
import { executeJsCandidate, jsPhaseDiagnostics, jsReferenceProjectionGap, jsReplayGap, type JsCompiler } from "../src/official-js-candidate.ts";
import { buildOfficialJsProgramInput, verifyOfficialJsProgramInput, type RawOfficialJsProgramInput } from "../src/official-js-program.ts";
import { officialJsPhaseEvidence, validateJsPhaseTrace } from "../src/official-js-phases.ts";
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
