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

test("RC method observations are correlated with diagnostic requests, not inferred from registrations", () => {
  const methodObservation = { test: "TestExample/change", session: 1, method, requestId: 2, answered: true };
  const report = reconcileFourSlash(registered, lines(...events), lines(call), 0, pinned, { methods: lines(methodObservation) });
  expect(report).toMatchObject({ runnerCommit: "75280642094620aaa7fa01077be1f456d0178655", success: true,
    totals: { registered: 2, subtests: 1, diagnosticCases: 1, diagnosticRequests: 1 },
    requestMethods: [{ method, cases: 1, requests: 1, unanswered: 0 }] });
  expect(report.records[1]).toMatchObject({ id: "TestExample/change", requestMethods: { [method]: 1 } });
  expect(() => reconcileFourSlash(registered, lines(...events), lines(call), 0, pinned, { methods: "" }))
    .toThrow("missing from the LSP method observations");
  expect(() => reconcileFourSlash(registered, lines(...events), "", 0, pinned, { methods: lines(methodObservation) }))
    .toThrow("uncaptured diagnostic request");
  expect(() => reconcileFourSlash(registered, lines(...events), lines(call), 0, pinned,
    { methods: lines(methodObservation, methodObservation) })).toThrow("duplicate LSP method observation");
  expect(() => reconcileFourSlash(registered, lines(...events), lines(call), 0, pinned,
    { methods: lines({ ...methodObservation, answered: false }) })).toThrow("missing from the LSP method observations");
});

test("imports independent RC registration, execution, diagnostic and assertion-kind evidence", async () => {
  const { readPinnedFourSlashReference, verifyHistoricalRcFourSlash } = await import("../scripts/official-ts71-fourslash.ts");
  const { readFileSync } = await import("node:fs");
  const { gunzipSync, gzipSync } = await import("node:zlib");
  const lock = (await import("../config/official-ts71-fourslash-reference.json")).default;
  const report = readPinnedFourSlashReference("rc");
  expect(report).toMatchObject({ runnerCommit: "75280642094620aaa7fa01077be1f456d0178655", coverageComplete: false, success: true,
    totals: { registered: 4623, subtests: 93, passed: 4308, skipped: 408, failed: 0, notObserved: 0,
      diagnosticCases: 705, diagnosticRequests: 966, candidateExecuted: 0, compared: 0 },
    authority: { release: "rc" } });
  expect(report.records).toHaveLength(4716);
  expect(report.requestMethods).toHaveLength(34);
  expect(report.requestMethods.reduce((count, row) => count + row.requests, 0)).toBe(20692);
  expect(report.requestMethods.every((row) => row.unanswered === 0)).toBeTrue();
  expect(report.requestMethods.find((row) => row.method === "textDocument/diagnostic"))
    .toEqual({ method: "textDocument/diagnostic", cases: 705, requests: 966, unanswered: 0 });
  expect(report.requestMethods.find((row) => row.method === "textDocument/completion")?.cases).toBe(1096);
  expect(report.records.filter((row) => row.checks.length > 0).every((row) => row.status === "pass")).toBeTrue();
  expect(report.records.filter((row) => row.checks.length > 0 && row.registration === "runtime-subtest")).toHaveLength(20);
  expect(report.records.find((row) => row.id === "TestErrorConsistency")?.requestMethods)
    .toEqual({ initialize: 1, "textDocument/diagnostic": 4 });
  expect(report.records.find((row) => row.id === "TestHoverThenDiagnosticsJsxIntrinsic")?.requestMethods)
    .toEqual({ initialize: 1, "textDocument/diagnostic": 3, "textDocument/hover": 1 });
  for (const tampered of ["registration", "execution", "requests", "methods"] as const) {
    expect(() => verifyHistoricalRcFourSlash((key) => {
      const bytes = readFileSync(new URL(`../config/evidence/ts71rc/fourslash/${lock.rc.sidecars[key].member}`, import.meta.url));
      if (key !== tampered) return bytes;
      const original = gunzipSync(bytes);
      original[0] = original[0]! ^ 1;
      return gzipSync(original);
    })).toThrow(`${tampered}: historical RC sidecar bytes differ`);
  }
});

test("checked-in RC capture source reproduces the locked probe and client instrumentation", async () => {
  const { fourslashCaptureProbe, instrumentFourslashClient } = await import("../scripts/official-ts71-fourslash-capture.ts");
  const lock = (await import("../config/official-ts71-fourslash-reference.json")).default;
  expect(sha256(fourslashCaptureProbe)).toBe(lock.rc.probeSha256);
  expect(() => instrumentFourslashClient("package lsptestutil\n")).toThrow("instrumentation point differs");
  const checkout = process.env.TSC_TS71RC_FOURSLASH_CHECKOUT;
  if (checkout) {
    const { readFileSync } = await import("node:fs");
    const original = readFileSync(`${checkout}/tsc/internal/testutil/lsptestutil/lspclient.go`);
    expect(sha256(original)).toBe(lock.rc.clientSha256);
    expect(sha256(instrumentFourslashClient(original.toString("utf8")))).toBe(lock.rc.instrumentedClientSha256);
  }
});
