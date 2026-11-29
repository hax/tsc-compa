import { expect, test } from "bun:test";
import type { OfficialRunnerInput } from "../src/official-inventory.ts";
import { applyOfficialRunnerReceipt } from "../src/official-runner-receipt.ts";
import type { ProjectInput } from "../src/project-input.ts";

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
    { ...receipt, caseSensitive: false },
    { ...receipt, compilerOptions: { runExternalCode: true } },
  ]) expect(applyOfficialRunnerReceipt(input, mismatch).status).toBe("uncovered");
});
