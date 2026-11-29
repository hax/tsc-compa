import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseCase, restoreOfficialCompilerCase } from "../src/case.ts";
import { decodeCaseText } from "../src/discover.ts";
import { applyOfficialRunnerReceipt } from "../src/official-runner-receipt.ts";
import type { OfficialInventoryEntry, OfficialRunnerInput } from "../src/official-inventory.ts";
import { sha256 } from "../src/provenance.ts";
import { officialProjectCase } from "../scripts/official-project-suite.ts";
import { createAdapter } from "../src/adapters/index.ts";
import { runProjectCase } from "../src/project-runner.ts";
import { verifyProgramDelivery } from "../src/program-receipt.ts";
import { verifyProgramPhaseEvidence } from "../src/program-phase-evidence.ts";

// Exact tiny sources and receipts from the pinned 3e923636 Go runner. Inline
// fixtures deliberately preserve lone CRs; no local corpus or inventory needed.
// In the ES6 fixture the option regex consumes the entire CR-containing line,
// leaving an empty source unit. Turning CR into LF would invent template code.
const fixtures = [
  { name: "templateStringMultiline3", source: "// @target: es2015\n\r\r// newlines are <CR>\r`\r\\\r`",
    text: "\r\r// newlines are <CR>\r`\r\\\r`", target: "es2015",
    sourceHash: "ae46da0e73e433d863af95f24a0c50656ffc556750e5194d9324715107de4705",
    unitHash: "a6f29b5df7df2c3e9195cd69ebda8ed24e70c5cd36b3962a76d3768886552104" },
  { name: "templateStringMultiline3_ES6", source: "//@target: es6\r\r// newlines are <CR>\r`\r\\\r`",
    text: "", target: "es6",
    sourceHash: "eae11d45e7faddda8e6216650b55c76dc5b0b424f51a49e9f08bd5fd1b46143b",
    unitHash: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855" },
] as const;

function receipt(fixture: typeof fixtures[number]): OfficialRunnerInput {
  return { cwd: "/.src", baseDirectory: "/.src", rootFiles: [`/.src/${fixture.name}.ts`],
    compilerOptions: { newLine: 1, noErrorTruncation: true, skipDefaultLibCheck: true, target: 2 },
    caseSensitive: true, captureSuggestions: false,
    fixtureFiles: { [`/.src/${fixture.name}.ts`]: fixture.unitHash }, fixtureLinks: {} };
}

for (const fixture of fixtures) {
  test(`${fixture.name}: preserve pinned source and unit hashes, reject changed CR input`, () => {
    const text = decodeCaseText(Buffer.from(`\uFEFF${fixture.source}`));
    expect(sha256(text)).toBe(fixture.sourceHash);
    expect(sha256(fixture.text)).toBe(fixture.unitHash);
    const restored = restoreOfficialCompilerCase({ sourceId: `conformance/es6/templates/${fixture.name}.ts`, text,
      configurationOptions: { target: fixture.target }, runnerProvidesProgramOptions: true, preserveVirtualRoot: true });
    expect(restored.status).toBe("ok");
    if (restored.status !== "ok") throw new Error(restored.reason);
    expect(restored.project.files).toEqual([{ path: `.src/${fixture.name}.ts`, text: fixture.text, kind: "file" }]);
    expect(restored.runner.fixtureFiles).toEqual(receipt(fixture).fixtureFiles!);
    expect(applyOfficialRunnerReceipt(restored.project, receipt(fixture), restored.runner).status).toBe("ok");

    // Same official receipt, one lone CR changed to LF: never normalize the
    // altered fixture into an apparently identical input.
    const changed = restoreOfficialCompilerCase({ sourceId: `conformance/es6/templates/${fixture.name}.ts`,
      text: text.replace("\r", "\n"), configurationOptions: { target: fixture.target },
      runnerProvidesProgramOptions: true, preserveVirtualRoot: true });
    expect(changed.status).toBe("ok");
    if (changed.status !== "ok") throw new Error(changed.reason);
    expect(applyOfficialRunnerReceipt(changed.project, receipt(fixture), changed.runner)).toMatchObject({
      status: "uncovered", reason: expect.stringContaining("文件路径或内容"),
    });
  });

  test(`${fixture.name}: real candidate independent pre/post passes compare official zero`, async () => {
    const checkout = mkdtempSync(join(tmpdir(), "tsc-lone-cr-"));
    const adapter = await createAdapter("ts7-api", { officialProgram: true });
    try {
      const source = `conformance/es6/templates/${fixture.name}.ts`;
      const file = join(checkout, "tsc/testdata/tests/cases", source);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, `\uFEFF${fixture.source}`);
      const entry: OfficialInventoryEntry = { id: `${source}#default`, suite: "conformance", source,
        sourceSha256: fixture.sourceHash, status: "enumerated", runnerSkipReason: null,
        configuration: { name: "", configuredName: `${fixture.name}.ts`, settings: { target: fixture.target },
          executionGate: "runs", executionGateReason: null, runnerInput: receipt(fixture) },
        reference: { status: "official-run-zero", path: null, sha256: null, runnerDiagnosticCount: 0, reason: "pinned runner executed zero" } };
      const planned = officialProjectCase(checkout, entry, { requireRunnerInput: true });
      const restored = await planned.restore();
      expect(restored.status).toBe("ok");
      const row = await runProjectCase(entry.id, restored, await planned.reference(), async (id, input) => {
        const result = await adapter.checkProject!(id, input);
        expect(result.status).toBe("ok");
        expect(verifyProgramDelivery(input, result.programEvidence, true)).toBeUndefined();
        return result;
      }, undefined, true);
      expect(row.coverage).toEqual({ restored: true, executed: true, result: "compared" });
      expect(row.comparison?.compatibility).toBe("pass");
      expect(row.actual).toEqual([]);
      expect(row.programEvidence?.postEmit?.completed).toBe(true);
      expect(() => verifyProgramPhaseEvidence(row.programEvidence, row.actual, row.actualOutput!, {
        emitDeclarations: false, captureSuggestions: false,
      })).not.toThrow();
      expect(row.programEvidence?.delivery?.pre.snapshotId).not.toBe(row.programEvidence?.delivery?.post.snapshotId);

      // Raw source hash also rejects an altered file before invoking candidate.
      writeFileSync(file, `\uFEFF${fixture.source.replace("\r", "\n")}`);
      expect(officialProjectCase(checkout, entry, { requireRunnerInput: true }).restore()).toMatchObject({
        status: "uncovered", reason: expect.stringContaining("源文件与官方运行器清单摘要不符"),
      });
    } finally {
      await adapter.close?.();
      rmSync(checkout, { recursive: true, force: true });
    }
  });
}

test("official units normalize LF/CRLF only, preserve content CR and leading/empty units", () => {
  for (const separator of ["\n", "\r\n"]) {
    const text = ["", "", "// @filename: empty.ts", "", "", "// @filename: value.ts", "", "",
      "export const value = `a\rb`;", "", "// @symlink: alias.ts", "// @link: value.ts -> link.ts", ""].join(separator);
    const result = restoreOfficialCompilerCase({ sourceId: "compiler/lines.ts", text,
      runnerProvidesProgramOptions: true, preserveVirtualRoot: true });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error(result.reason);
    expect(result.project.files).toContainEqual({ kind: "file", path: ".src/empty.ts", text: "" });
    expect(result.project.files).toContainEqual({ kind: "file", path: ".src/value.ts", text: "export const value = `a\rb`;\n\n" });
    expect(result.runner.rootFiles).toEqual([".src/empty.ts", ".src/value.ts"]);
    expect(result.runner.fixtureLinks).toEqual({ "/.src/alias.ts": "/.src/value.ts", "/.src/link.ts": "/.src/value.ts" });
  }
});

test("official directive matching uses the Go prefix before lone CR without inventing another line", () => {
  const result = restoreOfficialCompilerCase({ sourceId: "compiler/directive-cr.ts", runnerProvidesProgramOptions: true,
    preserveVirtualRoot: true, text: "// @filename: a.ts\rignored\n// @symlink: alias.ts\rignored\n// @link: a.ts -> linked.ts\rignored\nexport {};" });
  expect(result.status).toBe("ok");
  if (result.status !== "ok") throw new Error(result.reason);
  expect(result.project.files).toContainEqual({ kind: "file", path: ".src/a.ts", text: "export {};" });
  expect(result.runner.fixtureLinks).toEqual({ "/.src/alias.ts": "/.src/a.ts", "/.src/linked.ts": "/.src/a.ts" });
});


test("lone CR does not create an official directive boundary or change the legacy parser", () => {
  const raw = "export {};\r// @filename: fake.ts\nexport const x = 1;";
  const official = restoreOfficialCompilerCase({ sourceId: "compiler/not-a-directive.ts", text: raw,
    runnerProvidesProgramOptions: true, preserveVirtualRoot: true });
  expect(official.status).toBe("ok");
  if (official.status !== "ok") throw new Error(official.reason);
  expect(official.project.files).toEqual([{ kind: "file", path: ".src/not-a-directive.ts", text: raw }]);
  // Ordinary/older CLI parsing retains its existing CR-as-separator behavior.
  expect(parseCase("export const x = 1;\rexport const y = 2;", "legacy.ts").files).toEqual([
    { path: "legacy.ts", text: "export const x = 1;\nexport const y = 2;" },
  ]);
});

test("runner-bound drive directives normalize file names but leave Windows references intact", () => {
  const text = ["// @filename: C:\\a\\b\\dep.ts", "const x = 5;", "// @filename: C:\\a\\b\\main.ts",
    '/// <reference path="C:\\a\\b\\dep.ts" />', "const y = x + 3;"].join("\r\n");
  const source = { sourceId: "compiler/windowsRefs.ts", text };
  expect(restoreOfficialCompilerCase(source).status).toBe("unsupported");
  expect(restoreOfficialCompilerCase({ ...source, preserveVirtualRoot: true, runnerProvidesProgramOptions: true })).toMatchObject({
    status: "ok",
    project: { files: [{ path: "C:/a/b/dep.ts", text: "const x = 5;" },
      { path: "C:/a/b/main.ts", text: '/// <reference path="C:\\a\\b\\dep.ts" />\nconst y = x + 3;' }],
      invocation: { kind: "files", files: ["C:/a/b/main.ts"], args: [] } },
  });
});
