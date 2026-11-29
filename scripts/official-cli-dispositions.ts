// Build a per-invocation disposition ledger from captured official CLI
// evidence. This preserves all 550 Go subtest invocations: fixture-covered
// cases and every explicit skip reason remain visible. It never expands the
// fixture set from stdout or guesses a missing input.
import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { mkdirSync } from "node:fs";
import {
  capturePolicy, verifyCliInventory, type CliCaptureCase, type CliInventoryEvidence, type CliInventoryRecord,
} from "./official-cli-inventory.ts";
import { parseCapturedPlaintextDiagnostics, verifyCapturedDiagnosticFixture } from "../src/official-cli-diagnostics.ts";

export const CLI_DISPOSITIONS_SCHEMA = "tsc-compa-official-cli-dispositions";
export const CLI_DISPOSITIONS_VERSION = 1;
export const CLI_DISPOSITION_KINDS = ["clean-fixture", "diagnostic-fixture", "not-covered"] as const;
export type CliDispositionKind = typeof CLI_DISPOSITION_KINDS[number];

export interface CliDisposition {
  id: string;
  baselineId: string;
  test: string;
  kind: "check" | "build" | "watch";
  disposition: CliDispositionKind;
  reason: string;
}

export interface CliDispositionReport {
  schema: typeof CLI_DISPOSITIONS_SCHEMA;
  version: typeof CLI_DISPOSITIONS_VERSION;
  runnerCommit: string;
  captureSha256: string;
  summary: Record<CliDispositionKind, number> & { records: number };
  cases: readonly CliDisposition[];
}

const fail = (message: string): never => { throw new Error(`Invalid official CLI disposition report: ${message}`); };
const object = (value: unknown, field: string): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return fail(`${field} must be an object`);
  return value as Record<string, unknown>;
};
const string = (value: unknown, field: string): string => typeof value === "string" ? value : fail(`${field} must be a string`);
const count = (value: unknown, field: string): number =>
  Number.isSafeInteger(value) && (value as number) >= 0 ? value as number : fail(`${field} must be a non-negative integer`);

export function verifyCliDispositionReport(value: unknown): CliDispositionReport {
  const root = object(value, "report");
  if (root.schema !== CLI_DISPOSITIONS_SCHEMA || root.version !== CLI_DISPOSITIONS_VERSION) fail("schema or version");
  if (!Array.isArray(root.cases)) fail("cases must be an array");
  const cases = (root.cases as unknown[]).map((value, index) => {
    const item = object(value, `cases[${index}]`);
    const kind = string(item.kind, `cases[${index}].kind`);
    if (kind !== "check" && kind !== "build" && kind !== "watch") fail(`cases[${index}].kind is unknown`);
    const disposition = string(item.disposition, `cases[${index}].disposition`);
    if (!(CLI_DISPOSITION_KINDS as readonly string[]).includes(disposition)) fail(`cases[${index}].disposition is unknown`);
    return {
      id: string(item.id, `cases[${index}].id`), baselineId: string(item.baselineId, `cases[${index}].baselineId`),
      test: string(item.test, `cases[${index}].test`), kind: kind as CliDisposition["kind"],
      disposition: disposition as CliDispositionKind,
      reason: string(item.reason, `cases[${index}].reason`),
    };
  });
  const ids = new Set<string>();
  for (const entry of cases) {
    if (ids.has(entry.id)) fail(`duplicate invocation ID ${entry.id}`);
    ids.add(entry.id);
    if (entry.reason.length === 0) fail(`${entry.id} has no reason`);
    if (entry.kind !== "check" && entry.disposition !== "not-covered") fail(`${entry.kind} ${entry.id} cannot be a type-check fixture`);
    if (entry.disposition === "diagnostic-fixture" && !/diagnostic/i.test(entry.reason)) fail(`${entry.id} diagnostic fixture reason is unclear`);
    if (entry.disposition === "clean-fixture" && entry.kind !== "check") fail(`${entry.id} clean fixture must be a check`);
  }
  const summary = object(root.summary, "summary");
  const parsedSummary = {
    records: count(summary.records, "summary.records"),
    "clean-fixture": count(summary["clean-fixture"], "summary.clean-fixture"),
    "diagnostic-fixture": count(summary["diagnostic-fixture"], "summary.diagnostic-fixture"),
    "not-covered": count(summary["not-covered"], "summary.not-covered"),
  };
  if (parsedSummary.records !== cases.length) fail("summary.records does not match cases");
  for (const disposition of CLI_DISPOSITION_KINDS) {
    if (parsedSummary[disposition] !== cases.filter((entry) => entry.disposition === disposition).length) fail(`summary.${disposition} does not match cases`);
  }
  return {
    schema: CLI_DISPOSITIONS_SCHEMA, version: CLI_DISPOSITIONS_VERSION,
    runnerCommit: string(root.runnerCommit, "runnerCommit"), captureSha256: string(root.captureSha256, "captureSha256"),
    summary: parsedSummary, cases,
  };
}

function fixtureReason(record: CliInventoryRecord, capture: CliCaptureCase | undefined): { disposition: CliDispositionKind; reason: string } {
  if (record.kind === "build") return { disposition: "not-covered", reason: "build runner has no faithful one-shot type-check invocation" };
  if (record.kind === "watch") return { disposition: "not-covered", reason: "watch lifecycle is not a one-shot type-check invocation" };
  if (record.edits > 0) return { disposition: "not-covered", reason: "case edits require incremental replay outside the one-shot fixture" };
  if (record.envKeys.length > 0) return { disposition: "not-covered", reason: "case requires runner environment variables" };
  if (record.outputIsTTY) return { disposition: "not-covered", reason: "case controls TTY output" };
  if (record.ignoreCase) return { disposition: "not-covered", reason: "case requires a case-insensitive host" };
  if (record.windowsStyleRoot !== "") return { disposition: "not-covered", reason: "case uses a Windows-style virtual root" };
  if (record.restoration !== "one-shot-check-candidate") return { disposition: "not-covered", reason: record.reason ?? "record is not a one-shot check candidate" };
  if (capture === undefined) return { disposition: "not-covered", reason: "captured official input/output is missing" };
  const policy = capturePolicy(capture);
  if (policy.policy !== "restorable-now" && policy.policy !== "failed-promise-check" && policy.policy !== "needs-project-root-rebase") {
    return { disposition: "not-covered", reason: `${policy.policy}: ${policy.reason ?? "unsupported"}` };
  }
  if (policy.policy === "restorable-now") return { disposition: "clean-fixture", reason: "captured clean one-shot check with direct zero-diagnostic evidence" };
  // Capture-policy currently buckets any non-clean success as a failed promise;
  // diagnostic fixtures are a separate, strictly parsed subset.
  const parsedFirst = parseCapturedPlaintextDiagnostics(capture.output);
  if (parsedFirst.status === "ok" && capture.status !== 0 && capture.output !== "") {
    return { disposition: "diagnostic-fixture", reason: "captured plaintext diagnostics reproduced by the pinned real CLI" };
  }
  if (capture.output.includes("\x1b[")) {
    return { disposition: "not-covered", reason: "diagnostic output is ANSI/pretty; faithful plaintext parsing is not implemented" };
  }
  const parsed = parseCapturedPlaintextDiagnostics(capture.output);
  if (parsed.status !== "ok") return { disposition: "not-covered", reason: `plaintext diagnostics unsupported: ${parsed.reason}` };
  return { disposition: "diagnostic-fixture", reason: "captured plaintext diagnostics reproduced by the pinned real CLI" };
}

export function buildCliDispositionReport(
  evidence: CliInventoryEvidence,
  captureSha256: string,
  cleanIds: ReadonlySet<string>,
  diagnosticIds: ReadonlySet<string>,
): CliDispositionReport {
  const captures = new Map(evidence.captured.map((capture) => [capture.id, capture]));
  const cases: CliDisposition[] = evidence.records.map((record) => {
    const base = fixtureReason(record, captures.get(record.id));
    if (base.disposition === "clean-fixture" && !cleanIds.has(record.id)) {
      return { id: record.id, baselineId: record.baselineId, test: record.test, kind: record.kind, disposition: "not-covered" as const,
        reason: "captured clean input is available but not included in the first clean fixture batch" };
    }
    if (base.disposition === "diagnostic-fixture" && !diagnosticIds.has(record.id)) {
      return { id: record.id, baselineId: record.baselineId, test: record.test, kind: record.kind, disposition: "not-covered" as const,
        reason: "captured plaintext diagnostics are available but not included in the first diagnostic fixture batch" };
    }
    if (base.disposition === "not-covered" && cleanIds.has(record.id)) throw new Error(`clean fixture ID is not eligible: ${record.id}`);
    if (base.disposition === "not-covered" && diagnosticIds.has(record.id)) throw new Error(`diagnostic fixture ID is not eligible: ${record.id}`);
    return { id: record.id, baselineId: record.baselineId, test: record.test, kind: record.kind, ...base };
  }).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const summary = {
    records: cases.length,
    "clean-fixture": cases.filter((entry) => entry.disposition === "clean-fixture").length,
    "diagnostic-fixture": cases.filter((entry) => entry.disposition === "diagnostic-fixture").length,
    "not-covered": cases.filter((entry) => entry.disposition === "not-covered").length,
  };
  return verifyCliDispositionReport({ schema: CLI_DISPOSITIONS_SCHEMA, version: CLI_DISPOSITIONS_VERSION,
    runnerCommit: evidence.runnerCommit, captureSha256, summary, cases });
}

function cleanIdsOf(path: string): Set<string> {
  const value = JSON.parse(readFileSync(path, "utf8")) as { cases?: { id?: unknown }[] };
  if (!Array.isArray(value.cases)) throw new Error("clean fixture has no cases");
  return new Set(value.cases.map((entry) => string(entry.id, "clean fixture case id")));
}

function diagnosticIdsOf(path: string): Set<string> {
  const fixture = verifyCapturedDiagnosticFixture(JSON.parse(readFileSync(path, "utf8")));
  return new Set(fixture.cases.map((entry) => entry.id));
}

function main(args: string[]): void {
  if (args.length !== 5) throw new Error("用法：bun scripts/official-cli-dispositions.ts <capture.json> <capture-sha256> <clean-fixture.json> <diagnostic-fixture.json> <out.json>");
  const [capturePath, captureSha256, cleanPath, diagnosticPath, out] = args as [string, string, string, string, string];
  const evidence = verifyCliInventory(JSON.parse(readFileSync(capturePath, "utf8")));
  const report = buildCliDispositionReport(evidence, captureSha256, cleanIdsOf(cleanPath), diagnosticIdsOf(diagnosticPath));
  mkdirSync(dirname(resolve(out)), { recursive: true });
  writeFileSync(resolve(out), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify({ output: resolve(out), file: basename(resolve(out)), summary: report.summary }, null, 2)}\n`);
}

if (import.meta.main) main(process.argv.slice(2));
