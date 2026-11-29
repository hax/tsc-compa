import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { Ts7ApiAdapter, type ApiDiagnosticResponse } from "../src/adapters/ts7-api.ts";
import { formatBlock, mapDiagnostic } from "../src/adapters/project-async.ts";
import { collectOfficialProgramDiagnostics, sortApiDiagnostics, type OfficialProgramDiagnosticSource } from "../src/official-program.ts";
import { programPhaseEvidence, verifyProgramPhaseEvidence } from "../src/program-phase-evidence.ts";
import { programReceiptHash } from "../src/program-receipt.ts";
import { sha256 } from "../src/provenance.ts";
import type { ProjectInput } from "../src/project-input.ts";
import type { CaseOutcome } from "../src/types.ts";
import { formatDiagnostics } from "typescript-7-1/async";

const options = { emitDeclarations: true, captureSuggestions: true };
const raw = (patch: Partial<ApiDiagnosticResponse> = {}): ApiDiagnosticResponse => ({
  fileName: "/.src/a.ts", pos: 0, end: 1, startPosition: { line: 0, character: 0 }, endPosition: { line: 0, character: 1 },
  code: 2322, category: 1, text: "Main diagnostic", sourceLines: [{ line: 0, text: "const a = 1;" }], ...patch,
});
const host = { getCurrentDirectory: () => "/", getCanonicalFileName: (file: string) => file, getNewLine: () => "\n" };
const formatter = (ds: readonly ApiDiagnosticResponse[], h: typeof host) => formatDiagnostics(ds as Parameters<typeof formatDiagnostics>[0], h);
function program(groups: Partial<Record<string, readonly ApiDiagnosticResponse[]>>): OfficialProgramDiagnosticSource<ApiDiagnosticResponse> {
  return {
    async getConfigFileParsingDiagnostics() { return groups.config ?? []; },
    async getProgramDiagnostics() { return groups.program ?? []; },
    async getSyntacticDiagnostics() { return groups.syntactic ?? []; },
    async getSemanticDiagnostics() { return groups.semantic ?? []; },
    async getGlobalDiagnostics() { return groups.global ?? []; },
    async getDeclarationDiagnostics() { return groups.declaration ?? []; },
    async getSuggestionDiagnostics() { return groups.suggestion ?? []; },
  };
}
async function fixture() {
  const main = raw();
  const related = raw({ fileName: "/.src/related.ts", code: 6203, category: 3, text: "Related" });
  const withRelated = raw({ relatedInformation: [related] });
  const declaration = raw({ code: 4094, pos: 5, end: 6, text: "Declaration" });
  const suggestion = raw({ code: 80001, category: 2, pos: 9, end: 9, text: "Suggestion", messageChain: [raw({ text: "Nested" })] });
  const emitDiagnostic = raw({ code: 9001, text: "Emit-only evidence; not an appended diagnostic group" });
  const pre = program({ semantic: [main, withRelated, main], declaration: [declaration], suggestion: [suggestion] });
  const post = { ...program({ program: [withRelated], semantic: [main], declaration: [declaration], suggestion: [suggestion] }),
    async emit() { return { emitSkipped: false, diagnostics: [emitDiagnostic], outputFiles: new Map([["a.js", { text: "ignored output" }]]) }; } };
  const evidence = await collectOfficialProgramDiagnostics({ pre, post }, { ...options, sortAndDeduplicate: sortApiDiagnostics });
  const actual = evidence.selected.map((d) => ({ ...mapDiagnostic(d, "/", d, []), fullText: formatBlock(d, "/", formatter, host) }));
  const proof = { ...programPhaseEvidence(evidence, actual), preDistinct: evidence.pre.sortedDeduplicatedCount,
    postDistinct: evidence.post.sortedDeduplicatedCount, selected: evidence.selectedPass, diagnosticsSha256: sha256(JSON.stringify(actual)) };
  return { evidence, actual, actualOutput: actual.map((d) => d.fullText).join("\n"), proof };
}

test("retained groups rebuild canonical related merging, duplicate counts, selection, messages and emit evidence", async () => {
  const { proof, actual, actualOutput, evidence } = await fixture();
  expect(evidence.pre.appendOrderCount).toBe(5);
  expect(proof.preDistinct).toBe(3);
  expect(proof.postDistinct).toBe(3);
  expect(proof.pre.map((group) => group.group)).toEqual(["config-file", "program", "syntactic", "semantic", "global", "suggestion", "declaration"]);
  expect(proof.post.map((group) => group.group)).toEqual(["config-file", "program", "syntactic", "semantic", "global", "declaration", "suggestion"]);
  expect(actual.map((d) => d.code)).toEqual([2322, 4094, 80001]);
  expect(actual[0]!.related).toHaveLength(1);
  expect(proof.postEmit.count).toBe(1);
  verifyProgramPhaseEvidence(proof, actual, actualOutput, options);
  // Per-case table only: neither a second normalized diagnostic array nor
  // emitted source copies are retained. Repeated raw responses use indices.
  expect(proof.rawDiagnostics.filter((entry) => "actualIndex" in entry)).toHaveLength(3);
  const semantic = proof.pre.find((group) => group.group === "semantic")!;
  expect(semantic.diagnosticIndices[0]).toBe(semantic.diagnosticIndices[2]);
  expect(JSON.stringify(proof)).not.toContain("ignored output");
});

test("final-only code, message, related, raw or output substitution is rejected despite a recomputed final hash", async () => {
  const original = await fixture();
  for (const field of ["code", "message", "related", "raw", "fullText", "output"] as const) {
    const actual = structuredClone(original.actual);
    let output = original.actualOutput;
    switch (field) {
      case "code": actual[0]!.code = 1234; break;
      case "message": actual[0]!.message = "Changed"; break;
      case "related": actual[0]!.related = []; break;
      case "raw": (actual[0]!.raw as ApiDiagnosticResponse).code = 1234; break;
      case "fullText": actual[0]!.fullText = "Changed"; break;
      case "output": output = "Changed"; break;
    }
    const proof = { ...original.proof, diagnosticsSha256: sha256(JSON.stringify(actual)) };
    expect(() => verifyProgramPhaseEvidence(proof, actual, output, options)).toThrow(field === "raw" ? "group hash contradicts" : "final Program diagnostics");
  }
});

test("group hash/count/index/order and returned SDK content must all agree", async () => {
  const { proof: original, actual, actualOutput } = await fixture();
  for (const mutate of [
    (p: typeof original) => { p.pre[0]!.sha256 = "0".repeat(64); },
    (p: typeof original) => { p.pre[3]!.count = 0; },
    (p: typeof original) => { p.pre[3]!.diagnosticIndices = [999]; p.pre[3]!.count = 1; },
    (p: typeof original) => { p.pre = [...p.pre].reverse(); },
    (p: typeof original) => { const index = p.rawDiagnostics.findIndex((entry) => "diagnostic" in entry); const entry = p.rawDiagnostics[index]!;
      if ("diagnostic" in entry) entry.diagnostic.code = 1234; },
    (p: typeof original) => { p.postEmit.sha256 = "f".repeat(64); },
    (p: typeof original) => { p.postEmit.completed = false as true; },
    (p: typeof original) => { p.rawDiagnostics = [...p.rawDiagnostics, { diagnostic: raw() }]; },
  ]) {
    const proof = structuredClone(original);
    mutate(proof);
    expect(() => verifyProgramPhaseEvidence(proof, actual, actualOutput, options)).toThrow();
  }
});

test("distinct counts are recomputed rather than trusting the pre/post total or selected label", async () => {
  const { proof: original, actual, actualOutput } = await fixture();
  expect(() => verifyProgramPhaseEvidence({ ...original, preDistinct: 0, postDistinct: 0 }, actual, actualOutput, options)).toThrow("distinct counts");
  expect(() => verifyProgramPhaseEvidence({ ...original, selected: "pre-emit" }, actual, actualOutput, options)).toThrow("selected pass");
  // Coherently shorten only pre. The shorter pass is detected, but official
  // ad-hoc count-mismatch diagnostics are still unavailable: never compare it.
  const proof = structuredClone(original);
  proof.pre = proof.pre.map((group) => group.group === "suggestion" ? { ...group, count: 0, diagnosticIndices: [], sha256: programReceiptHash([]) } : group);
  proof.preDistinct = 2;
  proof.selected = "pre-emit";
  expect(() => verifyProgramPhaseEvidence(proof, actual, actualOutput, options)).toThrow("count mismatch");
});

test("clean result still retains and verifies empty SDK groups and completed emit", async () => {
  const evidence = await collectOfficialProgramDiagnostics({ pre: program({}), post: { ...program({}), async emit() {
    return { emitSkipped: true, diagnostics: [], outputFiles: new Map() };
  } } }, { emitDeclarations: false, captureSuggestions: false, sortAndDeduplicate: sortApiDiagnostics });
  const proof = { ...programPhaseEvidence(evidence, []), preDistinct: 0, postDistinct: 0,
    selected: evidence.selectedPass, diagnosticsSha256: sha256("[]") };
  expect(proof.rawDiagnostics).toEqual([]);
  verifyProgramPhaseEvidence(proof, [], "", { emitDeclarations: false, captureSuggestions: false });
  expect(() => verifyProgramPhaseEvidence({ ...proof, postEmit: undefined }, [], "", { emitDeclarations: false, captureSuggestions: false })).toThrow("Emit response");
});

test("equal distinct counts select post even if the pre messages differ", async () => {
  const preRaw = raw({ text: "Before emit" });
  const postRaw = raw({ text: "After emit" });
  const evidence = await collectOfficialProgramDiagnostics({ pre: program({ semantic: [preRaw] }),
    post: { ...program({ semantic: [postRaw] }), async emit() { return { emitSkipped: false, diagnostics: [] }; } } },
    { emitDeclarations: false, captureSuggestions: false, sortAndDeduplicate: sortApiDiagnostics });
  const actual = [{ ...mapDiagnostic(postRaw, "/", postRaw, []), fullText: formatBlock(postRaw, "/", formatter, host) }];
  const proof = { ...programPhaseEvidence(evidence, actual), preDistinct: 1, postDistinct: 1,
    selected: evidence.selectedPass, diagnosticsSha256: sha256(JSON.stringify(actual)) };
  verifyProgramPhaseEvidence(proof, actual, actual[0]!.fullText, { emitDeclarations: false, captureSuggestions: false });
  expect(proof.rawDiagnostics).toHaveLength(2);
  const before = [{ ...mapDiagnostic(preRaw, "/", preRaw, []), fullText: formatBlock(preRaw, "/", formatter, host) }];
  expect(() => verifyProgramPhaseEvidence({ ...proof, diagnosticsSha256: sha256(JSON.stringify(before)),
    // Keep both phase raw responses; reference cannot silently follow a replaced actual[].raw.
    rawDiagnostics: proof.rawDiagnostics.map((entry) => "actualIndex" in entry ? { diagnostic: postRaw } : entry) },
    before, before[0]!.fullText, { emitDeclarations: false, captureSuggestions: false })).toThrow("final Program diagnostics");
});

test("SDK library related diagnostics retain normalization context without duplicating the entire SDK list", async () => {
  const library = "/sdk/lib.es5.d.ts";
  const diagnostic = raw({ source: "plugin", messageChain: [raw({ text: "Chained" })], relatedInformation: [
    raw({ fileName: library, code: 6203, category: 3, text: "Library declaration" }),
  ] });
  const evidence = await collectOfficialProgramDiagnostics({ pre: program({ semantic: [diagnostic] }),
    post: { ...program({ semantic: [diagnostic] }), async emit() { return { emitSkipped: false, diagnostics: [] }; } } },
    { emitDeclarations: false, captureSuggestions: false, sortAndDeduplicate: sortApiDiagnostics });
  const actual = [{ ...mapDiagnostic(diagnostic, "/", diagnostic, [library]), fullText: formatBlock(diagnostic, "/", formatter, host) }];
  const proof = { ...programPhaseEvidence(evidence, actual, [library, "/sdk/lib.dom.d.ts"]), preDistinct: 1, postDistinct: 1,
    selected: evidence.selectedPass, diagnosticsSha256: sha256(JSON.stringify(actual)) };
  expect(proof.sdkLibraryFiles).toEqual([library]);
  expect(actual[0]!.related![0]!.file).toBe("sdk-lib/lib.es5.d.ts");
  verifyProgramPhaseEvidence(proof, actual, actual[0]!.fullText, { emitDeclarations: false, captureSuggestions: false });
  expect(() => verifyProgramPhaseEvidence({ ...proof, sdkLibraryFiles: [] }, actual, actual[0]!.fullText,
    { emitDeclarations: false, captureSuggestions: false })).toThrow("final Program diagnostics");
  expect(() => verifyProgramPhaseEvidence(proof, actual, actual[0]!.fullText,
    { emitDeclarations: false, captureSuggestions: false, projectFiles: [library] })).toThrow("normalization context");
});

test("real fixed TS7 two-pass response survives JSON artifacts and rejects the reviewer final-code mutation", async () => {
  const text = readFileSync(new URL("./fixtures/official-missingArgument1.txt", import.meta.url), "utf8");
  const input: ProjectInput = { files: [{ path: ".src/a.ts", text }], cwd: ".src",
    invocation: { kind: "files", files: [".src/a.ts"], args: [] }, program: {
      diagnosticPolicy: "official-program", programPasses: "independent-pre-post", emitOn: "post-emit",
      compilerOptions: { newLine: 1, skipDefaultLibCheck: true, noErrorTruncation: true, target: 2 },
      preCompilerOptions: { newLine: 1, skipDefaultLibCheck: true, noErrorTruncation: true, target: 2, traceResolution: false },
    } };
  const adapter = new Ts7ApiAdapter({ programRoot: "/" });
  try {
    const outcome = JSON.parse(JSON.stringify(await adapter.checkProject("missingArgument1", input))) as CaseOutcome;
    expect(outcome.status).toBe("ok");
    expect(outcome.diagnostics.map((d) => d.code)).toEqual([2304, 2304, 1135, 2304]);
    const proof = outcome.programEvidence!;
    expect(proof.rawDiagnostics).toHaveLength(4);
    expect(proof.rawDiagnostics.every((entry) => "actualIndex" in entry)).toBe(true);
    expect(proof.delivery!.pre.snapshotId).not.toBe(proof.delivery!.post.snapshotId);
    verifyProgramPhaseEvidence(proof, outcome.diagnostics, outcome.fullText!, { emitDeclarations: false, captureSuggestions: false });
    const groupHashBefore = programReceiptHash({ pre: proof.pre, post: proof.post });
    outcome.diagnostics[0]!.code = 1234;
    proof.diagnosticsSha256 = sha256(JSON.stringify(outcome.diagnostics));
    expect(programReceiptHash({ pre: proof.pre, post: proof.post })).toBe(groupHashBefore);
    expect(() => verifyProgramPhaseEvidence(proof, outcome.diagnostics, outcome.fullText!, { emitDeclarations: false, captureSuggestions: false }))
      .toThrow("final Program diagnostics");
  } finally { await adapter.close(); }
}, 30_000);
