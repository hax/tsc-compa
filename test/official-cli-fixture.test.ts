import { expect, test } from "bun:test";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { calibrationCaseId, officialCliProject, officialCliReference, verifyOfficialCliCalibration } from "../src/official-cli-fixture.ts";
import { TscCliAdapter } from "../src/adapters/tsc-cli.ts";
import { runProjectCase } from "../src/project-runner.ts";

const fixturePath = join(import.meta.dir, "fixtures", "official-cli-composite.json");
const calibration = verifyOfficialCliCalibration(JSON.parse(readFileSync(fixturePath, "utf8")));
const TSC = join(import.meta.dir, "..", "node_modules/typescript-7-1-beta/bin/tsc");
const hasRealTsc = lstatSync(TSC, { throwIfNoEntry: false }) !== undefined;

test("composite CLI calibration preserves the original cwd, files and argv", () => {
  expect(calibration.authority).toMatchObject({
    runnerCommit: "3e9236361fa97a9e6c685f4833ac457ae2d8c50a",
    test: "TestTscComposite",
    subScenario: "when setting composite false on command line",
    sourceLines: [442, 457],
    scope: "single-case calibration; not the official CLI suite inventory",
  });
  expect(calibration.project).toMatchObject({ sourceRoot: "/home/src/workspaces/project", sourceRootRebasedTo: ".", cwd: "." });
  expect(officialCliProject(calibration)).toEqual({
    files: [
      { path: "src/main.ts", text: "export const x = 10;" },
      { path: "tsconfig.json", text: "{\n  \"compilerOptions\": {\n    \"target\": \"es5\",\n    \"module\": \"commonjs\",\n    \"composite\": true,\n  },\n  \"include\": [\n    \"src/**/*.ts\",\n  ],\n}\n" },
    ],
    cwd: ".",
    invocation: { kind: "cli", args: ["--composite", "false"] },
  });
  expect(calibrationCaseId(calibration)).toBe("TestTscComposite/when setting composite false on command line");
});

test("composite CLI calibration records the runner's observed diagnostic", () => {
  expect(officialCliReference(calibration)).toEqual({
    status: "ok",
    outcome: {
      diagnostics: [{ file: "tsconfig.json", line: 2, col: 14, code: 5108, severity: "error",
        message: "Option 'target=ES5' has been removed. Please remove it from your configuration." }],
      fullText: "tsconfig.json(3,15): error TS5108: Option 'target=ES5' has been removed. Please remove it from your configuration.",
    },
  });
});

test("composite CLI calibration rejects inventory scope and invalid project input", () => {
  const raw = JSON.parse(readFileSync(fixturePath, "utf8"));
  expect(() => verifyOfficialCliCalibration({ ...raw, authority: { ...raw.authority, scope: "official full list" } }))
    .toThrow("not an inventory");
  expect(() => verifyOfficialCliCalibration({ ...raw, project: { ...raw.project, files: { "../escape.ts": "" } } }))
    .toThrow("path-escape");
});

test.skipIf(!hasRealTsc)("composite CLI calibration runs the real pinned tsc without rewriting the case", async () => {
  const adapter = new TscCliAdapter({ bin: TSC });
  const row = await runProjectCase(calibrationCaseId(calibration), { status: "ok", input: officialCliProject(calibration) },
    officialCliReference(calibration), adapter.checkProject.bind(adapter));
  expect(row.coverage).toEqual({ result: "compared", restored: true, executed: true });
  expect(row.inputEvidence?.invocation).toEqual({ kind: "cli", args: ["--composite", "false"] });
  expect(row.inputEvidence?.cwd).toBe(".");
  expect(row.actual).toMatchObject([{ file: "tsconfig.json", line: 2, col: 14, code: 5108, severity: "error",
    message: "Option 'target=ES5' has been removed. Please remove it from your configuration." }]);
  expect(row.comparison?.compatibility).toBe("pass");
  expect(row.comparison?.fields.output).toBe("equal");
});
