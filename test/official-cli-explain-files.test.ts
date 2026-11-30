import { expect, test } from "bun:test";
import { separateExplainFiles } from "../scripts/official-cli-explain-files.ts";
import { projectInputEvidence, runProjectCase } from "../src/project-runner.ts";
import { explainFilesReport } from "../scripts/official-cli-suite.ts";
import { tscProjectParse } from "../src/adapters/tsc-cli.ts";
import { summarize } from "../src/compare.ts";

const context = { root: "/fixture", cwd: "/fixture/project", files: ["project/foo.ts", "other/index.d.ts"],
  libraryDirectory: "/sdk", libraries: ["lib.es2026.full.d.ts"] };
const sections = [
  "../../sdk/lib.es2026.full.d.ts", "   Default library for target 'ES2026'",
  "../other/index.d.ts", "   Imported via '../other' from file 'foo.ts'",
  "foo.ts", "   Part of 'files' list in tsconfig.json",
];

test("explainFiles is separated from both diagnostics and the count summary", () => {
  const output = ["foo.ts(1,2): error TS2322: mismatch", ...sections, "", "Found 1 error.", ""].join("\n");
  const result = separateExplainFiles(output, context);
  expect(result).toMatchObject({ status: "ok", evidence: {
    files: [{ file: "@official-lib/lib.es2026.full.d.ts" }, { file: "other/index.d.ts" }, { file: "project/foo.ts" }],
  } });
  if (result.status !== "ok") throw new Error(result.reason);
  expect(result.evidence.diagnosticText).toContain("Found 1 error.");
  expect(tscProjectParse(context.root, context.cwd, result.evidence.diagnosticText, "", 2)).toMatchObject({
    status: "ok", diagnostics: [{ file: "project/foo.ts", code: 2322, line: 0, col: 1 }],
  });
  expect(tscProjectParse(context.root, context.cwd, result.evidence.diagnosticText.replace("Found 1", "Found 2"), "", 2).status).toBe("skip");
});

test("an unknown file, extra output or misplaced diagnostic cannot become clean evidence", () => {
  for (const lines of [
    ["unknown.ts", "   Part of 'files' list in tsconfig.json"],
    [...sections, "foo.ts", "   Part of 'files' list in tsconfig.json"],
    [...sections, "   error TS7017: unexpected"],
    [...sections, "   Matched by custom log"],
  ]) expect(separateExplainFiles(lines.join("\n"), context).status).toBe("uncovered");
  const mixed = separateExplainFiles(["unclassified trace output", ...sections].join("\n"), context);
  if (mixed.status !== "ok") throw new Error(mixed.reason);
  expect(tscProjectParse(context.root, context.cwd, mixed.evidence.diagnosticText, "", 0).status).toBe("skip");
});

const officialFiles = { files: [
  { file: "@official-lib/lib.es2026.full.d.ts", reasons: ["Default library for target 'ES2026'"] },
  { file: "project/foo.ts", reasons: ["Part of 'files' list in tsconfig.json"] },
] };
const reference = { status: "ok" as const, outcome: { diagnostics: [{ file: "project/foo.ts", line: 0, col: 0, code: 2322, severity: "error" as const }],
  fullText: "project/foo.ts(1,1): error TS2322: mismatch", exitCode: 2, fileExplanation: officialFiles } };
const restoration = { status: "ok" as const, input: { files: [{ path: "project/foo.ts", text: "x" }], cwd: ".",
  invocation: { kind: "cli" as const, args: ["project/foo.ts"] } } };

test("explainFiles is its own per-case assertion and a different file list cannot pass", async () => {
  const different = await runProjectCase("explain-different", restoration, reference, async (id) => ({
    id, status: "ok", diagnostics: [{ file: "project/foo.ts", line: 0, col: 0, code: 2322, severity: "error" }],
    fullText: "project/foo.ts(1,1): error TS2322: mismatch", exitCode: 2,
    fileExplanation: { files: [
      { file: "@official-lib/lib.es2026.full.d.ts", reasons: ["Default library for target 'ES2026'"] },
      { file: "project/other.ts", reasons: ["Part of 'files' list in tsconfig.json"] },
    ] },
  }));
  expect(different.coverage).toEqual({ result: "compared", restored: true, executed: true });
  expect(different.comparison?.compatibility).toBe("fail");
  expect(different.assertions).toEqual({ diagnostics: "pass", fileExplanation: "different", verdict: "fail", complete: true });
  expect(different.expected).toHaveLength(1);
  expect(different.actual).toHaveLength(1);
  expect(different.actualOutput).toContain("TS2322");
  expect(different.fileExplanation).toMatchObject({ status: "different" });
});

test("an equal explainFiles assertion keeps the diagnostic comparison result", async () => {
  const same = await runProjectCase("explain-same", restoration, reference, async (id) => ({
    id, status: "ok", diagnostics: [{ file: "project/foo.ts", line: 0, col: 0, code: 2322, severity: "error" }],
    fullText: "project/foo.ts(1,1): error TS2322: mismatch", exitCode: 2, fileExplanation: officialFiles,
  }));
  expect(same.coverage).toMatchObject({ result: "compared" });
  expect(same.comparison?.compatibility).toBe("pass");
  expect(same.fileExplanation).toMatchObject({ status: "equal" });

  const diagnosticsDiffer = await runProjectCase("explain-same-diagnostics-fail", restoration, reference, async (id) => ({
    id, status: "ok", diagnostics: [], fullText: "", exitCode: 2, fileExplanation: officialFiles,
  }));
  expect(diagnosticsDiffer.coverage).toMatchObject({ result: "compared" });
  expect(diagnosticsDiffer.comparison?.compatibility).toBe("fail");
  expect(diagnosticsDiffer.fileExplanation).toMatchObject({ status: "equal" });
});

test("missing explainFiles evidence does not turn a diagnostic agreement into a pass", async () => {
  const missing = await runProjectCase("explain-missing", restoration, reference, async (id) => ({
    id, status: "ok", diagnostics: [{ file: "project/foo.ts", line: 0, col: 0, code: 2322, severity: "error" }],
    fullText: "project/foo.ts(1,1): error TS2322: mismatch", exitCode: 2,
  }));
  expect(missing.coverage).toMatchObject({ result: "uncovered", stage: "diagnostics" });
  expect(missing.fileExplanation).toMatchObject({ status: "uncovered" });
  expect(missing.actual).toHaveLength(1);
});

test("runner evidence keeps official and candidate file lists and runs the diagnostic comparison", async () => {
  const record = await runProjectCase("explain-evidence", restoration, reference, async (id) => ({
    id, status: "ok", diagnostics: [{ file: "project/foo.ts", line: 0, col: 0, code: 2322, severity: "error" }],
    fullText: "project/foo.ts(1,1): error TS2322: mismatch", exitCode: 2, fileExplanation: officialFiles,
  }));
  expect(record.fileExplanation).toEqual({ status: "equal", official: officialFiles, candidate: officialFiles });
  expect(record.inputEvidence).toEqual(projectInputEvidence(restoration.input));
  expect(record.fileExplanation?.status).toBe("equal");
  expect(record.expectedOutput).toBe("project/foo.ts(1,1): error TS2322: mismatch");
  expect(record.actualOutput).toBe("project/foo.ts(1,1): error TS2322: mismatch");
});

test("explain-files artifact carries per-case official and candidate identities", async () => {
  const record = await runProjectCase("explain-artifact", restoration, reference, async (id) => ({
    id, status: "ok", diagnostics: [{ file: "project/foo.ts", line: 0, col: 0, code: 2322, severity: "error" }],
    fullText: "project/foo.ts(1,1): error TS2322: mismatch", exitCode: 2, fileExplanation: officialFiles,
  }));
  const report = explainFilesReport([record] as unknown as Record<string, unknown>[]);
  expect(report).toMatchObject({ schema: "tsc-compa-official-cli-explain-files", version: 1, count: 1 });
  expect(report.cases[0]).toMatchObject({ id: "explain-artifact", status: "equal",
    officialSha256: report.cases[0]!.candidateSha256, candidate: officialFiles });
});

test("a diagnostic failure remains a compared failure even when explainFiles also differs", async () => {
  const record = await runProjectCase("explain-diagnostic-fail", restoration, reference, async (id) => ({
    id, status: "ok", diagnostics: [], fullText: "", exitCode: 2,
    fileExplanation: { files: [{ file: "project/other.ts", reasons: ["Part of 'files' list in tsconfig.json"] }] },
  }));
  expect(record.coverage).toMatchObject({ result: "compared", restored: true, executed: true });
  expect(record.comparison?.compatibility).toBe("fail");
  expect(record.fileExplanation).toMatchObject({ status: "different" });
  expect(record.assertions).toEqual({ diagnostics: "fail", fileExplanation: "different", verdict: "fail", complete: true });
  expect(record.expected).toHaveLength(1);
});

test("a verified explanation difference is an assertion failure even when diagnostics pass", async () => {
  const record = await runProjectCase("explain-different-pass", restoration, reference, async (id) => ({
    id, status: "ok", diagnostics: [{ file: "project/foo.ts", line: 0, col: 0, code: 2322, severity: "error" }],
    fullText: "project/foo.ts(1,1): error TS2322: mismatch", exitCode: 2,
    fileExplanation: { files: [
      { file: "@official-lib/lib.es2026.full.d.ts", reasons: ["Default library for target 'ES2026'"] },
      { file: "project/other.ts", reasons: ["Part of 'files' list in tsconfig.json"] },
    ] },
  }));
  expect(record.coverage).toEqual({ result: "compared", restored: true, executed: true });
  expect(record.comparison?.compatibility).toBe("fail");
  expect(record.assertions).toEqual({ diagnostics: "pass", fileExplanation: "different", verdict: "fail", complete: true });
});

test("a missing explanation preserves diagnostics but is not counted as fully compared", async () => {
  const record = await runProjectCase("explain-missing-pass", restoration, reference, async (id) => ({
    id, status: "ok", diagnostics: [{ file: "project/foo.ts", line: 0, col: 0, code: 2322, severity: "error" }],
    fullText: "project/foo.ts(1,1): error TS2322: mismatch", exitCode: 2,
  }));
  expect(record.coverage).toMatchObject({ result: "uncovered", stage: "diagnostics", restored: true, executed: true });
  expect(record.comparison?.compatibility).toBe("pass");
  expect(record.assertions).toEqual({ diagnostics: "pass", fileExplanation: "uncovered", verdict: "unknown", complete: false });
  const metrics = summarize([record], {
    suite: "test", corpus: "x", adapter: "test", mode: "official", verdictEligible: true,
    tscVersion: "7.1.0-beta", tscBin: "x", generatedAt: "2026-11-30T00:00:00Z", selectedCases: 1,
  });
  expect(metrics.totals.passCases).toBe(0);
  // The case is a runner skip (never a false diagnostic pass); its diagnostic
  // comparison remains in details.json, not in the compatible-case count.
  expect(metrics.comparison.compatibility).toEqual({ pass: 0, fail: 0, unknown: 0 });
});

test("a diagnostic failure is retained even when its file explanation cannot be compared", async () => {
  const record = await runProjectCase("explain-missing-diagnostic-fail", restoration, reference, async (id) => ({
    id, status: "ok", diagnostics: [], fullText: "", exitCode: 0,
  }));
  expect(record.coverage).toMatchObject({ result: "uncovered", stage: "diagnostics", restored: true, executed: true });
  expect(record.comparison?.compatibility).toBe("fail");
  expect(record.assertions).toEqual({ diagnostics: "fail", fileExplanation: "uncovered", verdict: "fail", complete: false });
});

test("a diagnostic-only project does not receive an incomplete optional assertion", async () => {
  const { fileExplanation: _, ...diagnosticsOnly } = reference.outcome;
  const record = await runProjectCase("plain-diagnostic", restoration, { status: "ok", outcome: diagnosticsOnly }, async (id) => ({
    id, status: "ok", ...diagnosticsOnly,
  }));
  expect(record.coverage.result).toBe("compared");
  expect(record.comparison?.compatibility).toBe("pass");
  expect(record.assertions).toBeUndefined();
});

test("complete resolution frames preserve outcome, and cannot hide diagnostic or arbitrary output", () => {
  const opening = "======== Resolving module 'foo' from '/fixture/project/foo.ts'. ========";
  const explanation = "File '/fixture/project/package.json' does not exist according to earlier cached lookups.";
  const closing = "======== Module name 'foo' was successfully resolved to '/fixture/other/index.d.ts' with Package ID 'foo/index.d.ts@1.2.3'. ========";
  const output = [opening, explanation, closing, ...sections, ""].join("\n");
  expect(separateExplainFiles(output, context)).toMatchObject({ status: "ok", evidence: {
    diagnosticText: "",
    traces: [{ module: "foo", from: "project/foo.ts", resolved: "other/index.d.ts", packageId: "foo/index.d.ts@1.2.3",
      lines: [opening, explanation, closing] }],
  } });
  for (const changed of [
    output.replace(closing, ""), output.replace(closing, closing.replace("'foo'", "'bar'")),
    output.replace(closing, closing.replace("/fixture/other/", "/fixture-sibling/")),
    output.replace(explanation, "unclassified output"),
    output.replace(explanation, "   error TS2322: this must not disappear"),
    output.replace(explanation, "File 'error TS2322: this must not disappear' does not exist."),
  ]) expect(separateExplainFiles(changed, context)).toMatchObject({ status: "uncovered", reason: expect.stringContaining("traceResolution") });
});
