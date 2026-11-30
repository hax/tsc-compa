// Validate a pinned local overlay ledger for display, not as a Program run.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { isDeepStrictEqual } from "node:util";
import scope from "../config/evidence/ts71/embedded-config-gaps.json" with { type: "json" };
import { sha256 } from "../src/provenance.ts";
import { TS71_LOCAL_PROGRAM } from "./official-ts71-local-program-pins.ts";

export const overlayPublication = {
  platform: TS71_LOCAL_PROGRAM.platform,
  candidate: TS71_LOCAL_PROGRAM.candidate,
  harnessCommit: "62f2211c1622e48a93d3f9a26b075778da38831b",
  rawSha256: "812192faa8bd9684616a28d43103b5c212130ce434ae17c429ebf15ca9a172d9",
} as const;
const evidence = new URL("../config/evidence/ts71/embedded-config-overlay-darwin-arm64.json.gz", import.meta.url);

function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid overlay evidence object");
  return value as Record<string, unknown>;
}

export function verifyOverlayLedger(raw: Uint8Array) {
  if (sha256(raw) !== overlayPublication.rawSha256) throw new Error("Overlay ledger SHA-256 differs from the pinned local run");
  const report = object(JSON.parse(Buffer.from(raw).toString("utf8")));
  const release = object(report.release);
  if (report.mode !== "virtual-inherited-config" || report.originalInvocation !== false || report.coverageComplete !== false ||
      report.runnerCommit !== scope.runnerCommit || report.inventorySha256 !== scope.inventorySha256 ||
      release.version !== overlayPublication.candidate.version || release.adapter !== "typescript-7-1/async" || !Array.isArray(report.rows)) {
    throw new Error("Overlay ledger scope or identity differs");
  }
  const cases = new Map(scope.cases.map(({ id, officialBaselineKinds }) => [id, officialBaselineKinds]));
  const summary = { total: cases.size, verified: 0, diagnosticsOnly: 0, diagnosticsDifferent: 0, beforeDiagnostics: 0 };
  for (const value of report.rows) {
    const row = object(value);
    if (typeof row.id !== "string" || !cases.has(row.id) || !isDeepStrictEqual(row.officialBaselineKinds, cases.get(row.id))) {
      throw new Error("Overlay ledger contains a duplicate, unknown, or changed official instance");
    }
    cases.delete(row.id);
    if (row.status === "verified-with-overlay") {
      if (typeof object(row.checks).assertion !== "string") throw new Error("Verified overlay row lacks assertion evidence");
      summary.verified++;
    } else if (row.status === "unverified" && typeof row.reason === "string" && row.reason.length > 0) {
      if (row.diagnosticsExecuted === true && row.diagnosticsMatch === true) summary.diagnosticsOnly++;
      else if (row.diagnosticsExecuted === true && row.diagnosticsMatch === false) summary.diagnosticsDifferent++;
      else if (row.diagnosticsExecuted === false && row.diagnosticsMatch === null) summary.beforeDiagnostics++;
      else throw new Error("Overlay diagnostic status is not attributable");
    } else throw new Error("Overlay row lacks a disposition or gap reason");
  }
  if (cases.size !== 0 || report.selected !== summary.total || report.officialInstances !== summary.total || report.verified !== summary.verified ||
      report.diagnosticsMatched !== summary.verified + summary.diagnosticsOnly ||
      report.diagnosticsExecuted !== summary.verified + summary.diagnosticsOnly + summary.diagnosticsDifferent) {
    throw new Error("Overlay ledger totals disagree with the official IDs or case evidence");
  }
  return { report, summary };
}

export function readPublishedOverlayLedger() {
  const raw = gunzipSync(readFileSync(evidence), { maxOutputLength: 1024 * 1024 });
  return verifyOverlayLedger(raw);
}
