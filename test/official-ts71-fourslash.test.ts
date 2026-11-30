import { expect, test } from "bun:test";
import { sha256 } from "../src/provenance.ts";
import { reconcileFourSlash } from "../scripts/official-ts71-fourslash.ts";

const lines = (...items: unknown[]) => items.map((x) => JSON.stringify(x)).join("\n");
const pkg = "github.com/microsoft/TypeScript/tsc/internal/fourslash/tests";
const registered = `TestExample\nTestSkipped\nok\t${pkg}\t0.01s\n`;
const pinned = { count: 2, sha256: sha256("TestExample\nTestSkipped") };
const reconcile = (execution: string, captured: string, exit: number) => reconcileFourSlash(registered, execution, captured, exit, pinned);
const event = (test: string | undefined, action: string, output?: string) => ({ Package: pkg, Test: test, Action: action, Output: output });
const events = [event(undefined, "start"), event("TestExample", "run"), event("TestExample/change", "run"), event("TestExample/change", "pass"),
  event("TestExample", "pass"), event("TestSkipped", "run"), event("TestSkipped", "output", "    a_test.go:9: upstream skip\n"), event("TestSkipped", "skip"), event(undefined, "pass")];
const method = "textDocument/diagnostic";
const call = { test: "TestExample/change", session: 1, method,
  request: { jsonrpc: "2.0", id: 2, method, params: { textDocument: { uri: "file:///case.ts" } } },
  response: { jsonrpc: "2.0", id: 2, result: { kind: "full", items: [{ code: 2322, message: "not assignable",
    range: { start: { line: 0, character: 1 }, end: { line: 0, character: 2 } } }] } }, answered: true };

test("joins top-level declarations and runtime subtests, retaining raw calls and explicit gaps", () => {
  const report = reconcile(lines(...events), lines(call), 0);
  expect(report).toMatchObject({ coverageComplete: false, success: true,
    totals: { registered: 2, subtests: 1, passed: 2, skipped: 1, failed: 0, notObserved: 0,
      diagnosticCases: 1, diagnosticRequests: 1, candidateExecuted: 0, compared: 0 },
  });
  expect(report.records[0]).toMatchObject({ id: "TestExample", checks: [] });
  expect(report.records[1]).toMatchObject({ id: "TestExample/change", registration: "runtime-subtest", checks: [call] });
  expect(report.records[2]).toMatchObject({ id: "TestSkipped", reason: "a_test.go:9: upstream skip", disposition: "officially-skipped", candidateGap: null });
});

test("fails closed on missing registrations, terminal events and uncorrelated calls", () => {
  expect(reconcile(lines(...events.slice(0, 5)), lines(call), 0)).toMatchObject({
    success: false, totals: { notObserved: 1, registered: 2 },
  });
  expect(reconcile(lines(...events), "", 1).success).toBeFalse();
  expect(reconcile(lines(...events.slice(0, -1)), lines(call), 0).success).toBeFalse();
  expect(() => reconcile(lines(...events), lines({ ...call, response: { jsonrpc: "2.0", id: 2, result: {} } }), 0)).toThrow("unrecognized diagnostic response");
  expect(() => reconcile(lines(...events.slice(0, -1), events[3], events.at(-1)), lines(call), 0)).toThrow("duplicate terminal");
  expect(() => reconcile(lines(...events), lines({ ...call, test: "TestGhost" }), 0)).toThrow("unexpected diagnostic call");
  expect(() => reconcile(lines(...events), lines({ ...call, response: { id: 23 } }), 0)).toThrow("response ID mismatch");
  expect(() => reconcile(lines(events[0], events.at(-1), ...events.slice(1, -1)), lines(call), 0)).toThrow("event after package result");
  expect(() => reconcile(lines(...events.slice(0, -1), event("TestExample/late", "run")), lines(call), 0)).toThrow("without a live top-level test");
  expect(() => reconcile(lines(...events.slice(0, 3), events[4], events[3], ...events.slice(5)), lines(call), 0)).toThrow("ended with live subtests");
  expect(() => reconcile(lines(...events), lines(call, call), 0)).toThrow("duplicate diagnostic request");
  expect(() => reconcile(lines(...events), lines({ ...call, answered: false }), 0)).toThrow("unanswered request");
  expect(() => reconcile(lines(...events), lines({ ...call, response: { jsonrpc: "2.0", id: 2, error: null } }), 0)).toThrow();
  expect(() => reconcile(lines(...events), lines({ ...call, response: { ...call.response, result: { kind: "full", items: [null] } } }), 0)).toThrow();
  expect(() => reconcile(lines(...events), lines({ ...call, response: { ...call.response, result: { kind: "full",
    items: [{ ...call.response.result.items[0], relatedInformation: [null] }] } } }), 0)).toThrow();
  expect(() => reconcileFourSlash(registered.replace("TestSkipped\n", ""), lines(...events), lines(call), 0, pinned)).toThrow("pinned registration differs");
});

test("imports the retained official events and request evidence with no candidate result", async () => {
  const { readPinnedFourSlashReference, verifyHistoricalFourSlash } = await import("../scripts/official-ts71-fourslash.ts");
  const { readFileSync } = await import("node:fs");
  const { gunzipSync, gzipSync } = await import("node:zlib");
  const lock = (await import("../config/official-ts71-fourslash-reference.json")).default;
  const report = readPinnedFourSlashReference();
  expect(report).toMatchObject({ coverageComplete: false, success: true, totals: {
    registered: 4562, subtests: 76, diagnosticCases: 688, diagnosticRequests: 924, candidateExecuted: 0, compared: 0,
  } });
  expect(report.headline).toStartWith("覆盖不完整");
  expect(report.records).toHaveLength(4638);
  expect(report.records.filter(({ disposition }) => disposition === "officially-skipped")).toHaveLength(413);
  expect(report.records.filter(({ disposition }) => disposition === "uncovered-diagnostic-replay")).toHaveLength(688);
  expect(report.records.every(({ status, candidateGap }) => status === "skip" ? candidateGap === null : candidateGap !== null && candidateGap.length > 0)).toBeTrue();
  for (const tampered of ["registration", "execution", "requests"] as const) {
    expect(() => verifyHistoricalFourSlash((key) => {
      const bytes = readFileSync(new URL(`../config/evidence/ts71/${lock.sidecars[key].member}`, import.meta.url));
      if (key !== tampered) return bytes;
      const original = gunzipSync(bytes);
      original[0] = original[0]! ^ 1;
      return gzipSync(original);
    })).toThrow(`${tampered}: historical sidecar bytes differ`);
  }
});
