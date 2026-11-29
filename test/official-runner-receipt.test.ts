import { expect, test } from "bun:test";
import type { OfficialRunnerInput } from "../src/official-inventory.ts";
import { applyOfficialRunnerReceipt } from "../src/official-runner-receipt.ts";
import type { ProjectInput } from "../src/project-input.ts";
import { sha256 } from "../src/provenance.ts";

const input = { cwd: ".src", files: [{ path: ".src/a.ts", text: "export {};" }],
  invocation: { kind: "files", files: [".src/a.ts"], args: ["--target", "ES5"] } } as const satisfies ProjectInput;
const receipt = { cwd: "/.src", baseDirectory: "/.src", rootFiles: ["/.src/a.ts"], caseSensitive: true, captureSuggestions: false,
  compilerOptions: { lib: ["lib.es2020.d.ts"], target: 7, strict: false, traceResolution: true, outDir: "/out", typeRoots: ["/.src/types", "/types"] } } as const satisfies OfficialRunnerInput;

test("the runner receipt supplies effective options, not a reconstruction from CLI args", () => {
  const result = applyOfficialRunnerReceipt(input, receipt);
  expect(result.status).toBe("ok");
  if (result.status !== "ok") return;
  expect(result.input.files).toBe(input.files);
  expect(result.input.invocation).toEqual({ kind: "files", files: [".src/a.ts"], args: [] });
  expect(result.input.program?.compilerOptions).toEqual({ ...receipt.compilerOptions, outDir: "../out", typeRoots: ["types", "../types"] });
  expect(result.input.program?.preCompilerOptions.traceResolution).toBe(false);
});

test("a root/cwd disagreement or an unsupported official environment cannot become a verdict", () => {
  for (const mismatch of [
    { ...receipt, rootFiles: ["/.src/other.ts"] },
    { ...receipt, rootFiles: ["C:/a.ts"] },
    { ...receipt, cwd: "/other", baseDirectory: "/other" },
    { ...receipt, baseDirectory: "/other" },
    { ...receipt, compilerOptions: { runExternalCode: true } },
  ]) expect(applyOfficialRunnerReceipt(input, mismatch).status).toBe("uncovered");
});

test("official unit and symlink receipts are independently reconciled before execution", () => {
  const file = { "/.src/a.ts": "a".repeat(64) };
  const links = { "/.src/alias.ts": "/.src/a.ts" };
  const official = { ...receipt, fixtureFiles: file, fixtureLinks: links };
  expect(applyOfficialRunnerReceipt(input, official, { fixtureFiles: file, fixtureLinks: links }).status).toBe("ok");
  expect(applyOfficialRunnerReceipt(input, official, { fixtureFiles: { "/.src/a.ts": "b".repeat(64) }, fixtureLinks: links })).toMatchObject({
    status: "uncovered", reason: expect.stringContaining("文件路径或内容"),
  });
  expect(applyOfficialRunnerReceipt(input, official, { fixtureFiles: file, fixtureLinks: { "/.src/alias.ts": "/.src/b.ts" } })).toMatchObject({
    status: "uncovered", reason: expect.stringContaining("符号链接"),
  });
});

test("the official suggestion-collection condition is preserved independently of compiler options", () => {
  expect(applyOfficialRunnerReceipt(input, { ...receipt, captureSuggestions: true, caseSensitive: false })).toMatchObject({
    status: "ok", input: { program: { captureSuggestions: true, caseSensitive: false } },
  });
});

test("preserves distinct virtual drive roots, ordered files, and the output drive", () => {
  const project: ProjectInput = { cwd: ".src", files: [{ path: "A:/foo/a.ts", text: "" }, { path: "a:/foo/b.ts", text: "" }],
    invocation: { kind: "files", files: ["A:/foo/a.ts", "a:/foo/b.ts"], args: [] } };
  const fixture = { fixtureFiles: { "A:/foo/a.ts": sha256(""), "a:/foo/b.ts": sha256("") }, fixtureLinks: {} };
  const official = { ...receipt, rootFiles: ["A:/foo/a.ts", "a:/foo/b.ts"], ...fixture,
    compilerOptions: { outDir: "A:/", typeRoots: ["a:/types", "/.src/types", "/.src/A:/posix"] } };
  const restored = applyOfficialRunnerReceipt(project, official, fixture);
  expect(restored).toMatchObject({ status: "ok", input: { invocation: project.invocation,
    program: { compilerOptions: { outDir: "A:/", typeRoots: ["a:/types", "types", "./A:/posix"] } } } });
  for (const roots of [["A:/foo/a.ts", "A:/foo/b.ts"], ["/A:/foo/a.ts", "a:/foo/b.ts"]]) {
    expect(applyOfficialRunnerReceipt(project, { ...official, rootFiles: roots }, fixture)).toMatchObject({
      status: "uncovered", reason: expect.stringContaining("入口文件"),
    });
  }
  const { fixtureFiles: _files, fixtureLinks: _links, ...unbound } = official;
  expect(applyOfficialRunnerReceipt(project, unbound, fixture)).toMatchObject({
    status: "uncovered", reason: expect.stringContaining("缺少运行器"),
  });
  expect(applyOfficialRunnerReceipt({ ...project, files: [{ path: "A:/foo/a.ts", text: "changed" }, project.files[1]!] }, official, fixture)).toMatchObject({
    status: "uncovered", reason: expect.stringContaining("盘符文件"),
  });
});
