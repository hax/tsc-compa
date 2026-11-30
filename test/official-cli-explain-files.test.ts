import { expect, test } from "bun:test";
import { separateExplainFiles } from "../scripts/official-cli-explain-files.ts";
import { tscProjectParse } from "../src/adapters/tsc-cli.ts";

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
