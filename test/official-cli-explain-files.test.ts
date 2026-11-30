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
