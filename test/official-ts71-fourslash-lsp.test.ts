import { expect, test } from "bun:test";
import { compareReleasedLspObservations, runReleasedFourSlashObservations } from "../scripts/official-ts71-fourslash-lsp.ts";

const expected = [{ id: 1, method: "textDocument/diagnostic", result: { kind: "full", items: [] } }];
const response = { id: 1, method: "textDocument/diagnostic", response: { result: expected[0]!.result } };
const result = { responses: [response], status: "returned", exitCode: 0, stderr: "", reason: null };

test("LSP observations keep missing, different, and matching responses distinct from process failures", () => {
  expect(compareReleasedLspObservations(expected, result)).toMatchObject({ observations: "match", candidateExecution: "returned" });
  expect(compareReleasedLspObservations(expected, { ...result, responses: [] })).toMatchObject({ observations: "incomplete", locallyCompared: false });
  expect(compareReleasedLspObservations(expected, { ...result, responses: [{ ...response, id: 19 }] })).toMatchObject({ observations: "incomplete" });
  expect(compareReleasedLspObservations(expected, { ...result, responses: [{ ...response, response: { error: { code: -32601 } } }] }))
    .toMatchObject({ observations: "different", locallyCompared: true });
  expect(compareReleasedLspObservations(expected, { ...result, exitCode: 1 })).toMatchObject({ observations: "match", candidateExecution: "crash" });
  expect(compareReleasedLspObservations(expected, { ...result, status: "timeout", exitCode: -9 })).toMatchObject({ candidateExecution: "timeout" });
});

const checkout = process.env.TSC_TS71_FOURSLASH_CHECKOUT;
test.skipIf(!checkout)("release reproduces both fixed sequences, but does not claim an original host or whole-case coverage", () => {
  const report = runReleasedFourSlashObservations(checkout!);
  expect(report).toMatchObject({ officialInstances: 4638, coverageComplete: false, fullCasesCompared: 0 });
  expect(report.rows).toMatchObject([
    { id: "TestHoverThenDiagnosticsJsxIntrinsic", requestCount: 4, candidateExecution: "returned", exitCode: 0,
      observations: "match", originalSession: false, fullCaseCompared: false },
    { id: "TestErrorConsistency", requestCount: 4, candidateExecution: "returned", exitCode: 0,
      observations: "match", originalSession: false, fullCaseCompared: false },
  ]);
  expect(report.rows[0]).toMatchObject({ checks: [{ method: "textDocument/hover", assertion: "hover-markdown", matched: true },
    ...Array.from({ length: 3 }, () => ({ method: "textDocument/diagnostic", matched: true }))] });
  expect(report.rows[1]).toMatchObject({ actionOrder: ["textDocument/didOpen", "textDocument/diagnostic", "textDocument/diagnostic",
    "textDocument/didChange", "textDocument/diagnostic", "textDocument/diagnostic"], checks: Array.from({ length: 4 }, () => ({ method: "textDocument/diagnostic", matched: true,
    expected: { kind: "full", items: [{ code: 2322 }] } })) });
}, 20_000);

test("retained RC LSP evidence is limited to exact responses and observed lifecycle", async () => {
  const { readPinnedRcFourSlashLspObservations } = await import("../scripts/official-ts71-fourslash-lsp.ts");
  const report = readPinnedRcFourSlashLspObservations();
  expect(report).toMatchObject({ candidateVersion: "7.1.1-rc", officialInstances: 4716,
    coverageComplete: false, fullCasesCompared: 0, nativeSha256: "3d4f852fc740f1895fcd66602190e5ef202c20d38749a09e5b5e70d237fde469" });
  expect(report.rows).toMatchObject([
    { id: "TestHoverThenDiagnosticsJsxIntrinsic", requestCount: 4, originalSession: false, fullCaseCompared: false,
      observations: "match", serverRequests: ["workspace/configuration", "client/registerCapability"] },
    { id: "TestErrorConsistency", requestCount: 4, originalSession: false, fullCaseCompared: false,
      observations: "match", actionOrder: ["textDocument/didOpen", "textDocument/diagnostic", "textDocument/diagnostic",
        "textDocument/didChange", "textDocument/diagnostic", "textDocument/diagnostic"] },
  ]);
});

const rcCheckout = process.env.TSC_TS71RC_FOURSLASH_CHECKOUT;
test.skipIf(!rcCheckout)("RC native LSP exactly reproduces the retained local observations without whole-case coverage", async () => {
  const { readPinnedRcFourSlashLspObservations } = await import("../scripts/official-ts71-fourslash-lsp.ts");
  const report = runReleasedFourSlashObservations(rcCheckout!, "rc");
  const withoutWatcherLog = (value: unknown) => JSON.parse(JSON.stringify(value, (key, item) => key === "stderr" ? undefined : item));
  expect(withoutWatcherLog(report)).toEqual(withoutWatcherLog(readPinnedRcFourSlashLspObservations()));
  expect(report.rows.every((row) => "stderr" in row && typeof row.stderr === "string")).toBe(true);
  expect(report.rows).toMatchObject([
    { observations: "match", candidateExecution: "returned", originalSession: false, fullCaseCompared: false },
    { observations: "match", candidateExecution: "returned", originalSession: false, fullCaseCompared: false },
  ]);
}, 20_000);
