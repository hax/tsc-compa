// Validate a pinned local overlay ledger for display, not as a Program run.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { isDeepStrictEqual } from "node:util";
import scope from "../config/evidence/ts71/embedded-config-gaps.json" with { type: "json" };
import { sha256 } from "../src/provenance.ts";
import { TS71_LOCAL_PROGRAM, TS71RC_PROGRAM_CANDIDATE } from "./official-ts71-local-program-pins.ts";

export const overlayPublication = {
  platform: TS71_LOCAL_PROGRAM.platform,
  candidate: TS71_LOCAL_PROGRAM.candidate,
  harnessCommit: "b037fb5031e140e48fe761c5de2cf2fe895d6c1d",
  rawSha256: "412862c191dbe9f21d7792d664b1e9879ebe4f71a1d07f54f92cd309e3461aa3",
} as const;
export const rcOverlayPublication = {
  platform: "darwin/arm64",
  candidate: TS71RC_PROGRAM_CANDIDATE,
  scriptSha256: "2bfc3ec5352ba1d8949fcebcbd3910172aaa15079ac1afee54084cac9ca716b1",
  rawSha256: "e4957ad8eb23afeb19082ed3b33cd24a95da3b64257c938c50794820bbf7ff40",
} as const;
const evidence = new URL("../config/evidence/ts71/embedded-config-overlay-darwin-arm64.json.gz", import.meta.url);
const rcEvidence = new URL("../config/evidence/ts71rc/embedded-config-overlay-darwin-arm64.json.gz", import.meta.url);
const rcScope = new URL("../config/evidence/ts71rc/embedded-config-gaps.json", import.meta.url);
const overlayScript = new URL("./official-ts71-config-overlay.ts", import.meta.url);

function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid overlay evidence object");
  return value as Record<string, unknown>;
}

function verifyLedger(raw: Uint8Array, expectedSha256: string, scopeData: typeof scope, candidate: { version: string }, scriptSha256?: string) {
  if (sha256(raw) !== expectedSha256) throw new Error("Overlay ledger SHA-256 differs from the pinned local run");
  if (scriptSha256 !== undefined && sha256(readFileSync(overlayScript)) !== scriptSha256) {
    throw new Error("Overlay producer script differs from the pinned local run");
  }
  const report = object(JSON.parse(Buffer.from(raw).toString("utf8")));
  const release = object(report.release);
  if (report.mode !== "virtual-inherited-config" || report.originalInvocation !== false || report.coverageComplete !== false ||
      report.runnerCommit !== scopeData.runnerCommit || report.inventorySha256 !== scopeData.inventorySha256 ||
      release.version !== candidate.version || release.adapter !== "typescript-7-1/async" || !Array.isArray(report.rows)) {
    throw new Error("Overlay ledger scope or identity differs");
  }
  const cases = new Map(scopeData.cases.map(({ id, officialBaselineKinds }) => [id, officialBaselineKinds]));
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

export function verifyOverlayLedger(raw: Uint8Array) {
  return verifyLedger(raw, overlayPublication.rawSha256, scope, overlayPublication.candidate);
}

export function verifyRcOverlayLedger(raw: Uint8Array) {
  const scopeData = JSON.parse(readFileSync(rcScope, "utf8")) as typeof scope;
  return verifyLedger(raw, rcOverlayPublication.rawSha256, scopeData, rcOverlayPublication.candidate,
    rcOverlayPublication.scriptSha256);
}

export function readPublishedOverlayLedger() {
  const raw = gunzipSync(readFileSync(evidence), { maxOutputLength: 1024 * 1024 });
  return verifyOverlayLedger(raw);
}

export function readPublishedRcOverlayLedger() {
  const raw = gunzipSync(readFileSync(rcEvidence), { maxOutputLength: 4 * 1024 * 1024 });
  return verifyRcOverlayLedger(raw);
}
