import { expect, test } from "bun:test";
import { runProjectCase, type ProjectRestoration, type ReferenceEvidence } from "../src/project-runner.ts";

const restoration = { status: "ok", input: {
  files: [{ path: "tsconfig.json", text: "{}" }], cwd: ".", invocation: { kind: "project", configPath: "tsconfig.json" },
} } as const satisfies ProjectRestoration;
const reference = { status: "ok", outcome: { diagnostics: [], fullText: "" } } as const satisfies ReferenceEvidence;
const diagnostic = { code: 5023, location: null, category: 1, severity: "error" } as const;
const syntax = { file: "source.ts", line: 1, col: 1, code: 1005, severity: "error" } as const;

test("a missing reference does not suppress the candidate run or erase its diagnostics", async () => {
  const row = await runProjectCase("case", restoration, { status: "uncovered", reason: "no evidence" }, async (id) =>
    ({ id, status: "ok", diagnostics: [syntax], fullText: "has a syntax error" }));
  expect(row.coverage).toEqual({ restored: true, executed: true, result: "uncovered", stage: "reference", reason: "no evidence" });
  expect(row.actual).toEqual([syntax]);
  expect(row.comparison).toBeNull();
});

test("a candidate configuration rejection keeps source diagnostics; expected rejection is compared", async () => {
  const check = async (id: string) => ({ id, status: "ok", diagnostics: [diagnostic, syntax], disposition: "configuration-rejected" } as const);
  const rejected = await runProjectCase("case", restoration, reference, async (id) => ({ ...await check(id), diagnostics: [diagnostic, syntax] }));
  expect(rejected.coverage.result).toBe("configuration-rejected");
  expect(rejected.actual).toEqual([diagnostic, syntax]);
  const expected = await runProjectCase("case", restoration, {
    status: "ok", outcome: { disposition: "configuration-rejected", diagnostics: [diagnostic, syntax] },
  }, async (id) => ({ ...await check(id), diagnostics: [diagnostic, syntax] }));
  expect(expected.coverage.result).toBe("compared");
  expect(expected.comparison?.compatibility).toBe("pass");
});

test("program input is an invocation gap unless the adapter explicitly supports direct programs", async () => {
  const input = { ...restoration.input, program: { diagnosticPolicy: "official-program" as const, programPasses: "independent-pre-post" as const, emitOn: "post-emit" as const, compilerOptions: { target: 2 }, preCompilerOptions: { target: 2, traceResolution: false } } };
  let calls = 0;
  const check = async (id: string) => {
    calls++;
    return { id, status: "ok" as const, diagnostics: [], fullText: "" };
  };
  const unsupported = await runProjectCase("program", { status: "ok", input }, reference, check);
  expect(unsupported.coverage).toMatchObject({ result: "uncovered", stage: "invocation", restored: true, executed: false });
  expect(calls).toBe(0);
  const supported = await runProjectCase("program", { status: "ok", input }, reference, check, undefined, true);
  expect(supported.coverage.result).toBe("compared");
  expect(supported.inputEvidence?.program?.compilerOptions).toEqual({ target: 2 });
  expect(calls).toBe(1);
});

test("per-case failures and unavailable invocations do not abort later checks", async () => {
  const crash = await runProjectCase("crash", restoration, reference, async (id) => ({ id, status: "crash", diagnostics: [] }));
  const timeout = await runProjectCase("timeout", restoration, reference, async (id) => ({ id, status: "timeout", diagnostics: [] }));
  const unavailable = await runProjectCase("cli-only", restoration, reference, async (id) => ({ id, status: "skip", executed: false, diagnostics: [] }));
  const good = await runProjectCase("passes", restoration, reference, async (id) => ({ id, status: "ok", diagnostics: [], fullText: "" }));
  expect([crash.coverage.result, timeout.coverage.result, unavailable.coverage.result, good.coverage.result]).toEqual(["crash", "timeout", "uncovered", "compared"]);
  expect(unavailable.coverage.executed).toBe(false);
  expect(good.comparison?.compatibility).toBe("pass");
});
