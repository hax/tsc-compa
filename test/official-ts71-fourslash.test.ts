import { expect, test } from "bun:test";
import { reconcileFourSlash } from "../scripts/official-ts71-fourslash.ts";

const registered = "TestExample\nTestSkipped\n";
const lines = (...items: unknown[]) => items.map((x) => JSON.stringify(x)).join("\n");
const pkg = "github.com/microsoft/TypeScript/tsc/internal/fourslash/tests";
const event = (test: string | undefined, action: string, output?: string) => ({ Package: pkg, Test: test, Action: action, Output: output });
const events = [event("TestExample", "run"), event("TestExample/change", "run"), event("TestExample/change", "pass"),
  event("TestExample", "pass"), event("TestSkipped", "run"), event("TestSkipped", "output", "    a_test.go:9: upstream skip\n"), event("TestSkipped", "skip"), event(undefined, "pass")];
const method = "textDocument/diagnostic";
const call = { test: "TestExample/change", method, request: { id: 2, method, params: { textDocument: { uri: "file:///case.ts" } } },
  response: { id: 2, result: { kind: "full", items: [{ code: 2322 }] } }, answered: true };

test("joins top-level declarations and runtime subtests, retaining raw calls and explicit gaps", () => {
  const report = reconcileFourSlash(registered, lines(...events), lines(call), 0);
  expect(report).toMatchObject({ coverageComplete: false, success: true,
    totals: { registered: 2, subtests: 1, passed: 2, skipped: 1, failed: 0, notObserved: 0,
      diagnosticCases: 1, diagnosticRequests: 1, candidateExecuted: 0, compared: 0 },
  });
  expect(report.records[0]).toMatchObject({ id: "TestExample", checks: [] });
  expect(report.records[1]).toMatchObject({ id: "TestExample/change", registration: "runtime-subtest", checks: [call] });
  expect(report.records[2]).toMatchObject({ id: "TestSkipped", reason: "a_test.go:9: upstream skip" });
});

test("fails closed on missing registrations, terminal events and uncorrelated calls", () => {
  expect(reconcileFourSlash(registered, lines(...events.slice(0, 4)), lines(call), 0)).toMatchObject({
    success: false, totals: { notObserved: 1, registered: 2 },
  });
  expect(reconcileFourSlash(registered, lines(...events), "", 1).success).toBeFalse();
  expect(reconcileFourSlash(registered, lines(...events.slice(0, -1)), lines(call), 0).success).toBeFalse();
  expect(() => reconcileFourSlash(registered, lines(...events), lines({ ...call, response: { id: 2, result: {} } }), 0)).toThrow("unrecognized diagnostic response");
  expect(() => reconcileFourSlash(registered, lines(...events, events[2]), lines(call), 0)).toThrow("duplicate terminal");
  expect(() => reconcileFourSlash(registered, lines(...events), lines({ ...call, test: "TestGhost" }), 0)).toThrow("unexpected diagnostic call");
  expect(() => reconcileFourSlash(registered, lines(...events), lines({ ...call, response: { id: 23 } }), 0)).toThrow("response ID mismatch");
});
