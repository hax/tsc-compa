// Faithful plaintext diagnostics from captured real-CLI invocations.
//
// This module only accepts the TypeScript CLI's non-pretty, positioned
// diagnostic summary. It does not infer missing input or synthesize stdout;
// callers must supply a fixture captured from the official runner. Detailed
// pretty/ANSI output and unpositioned diagnostics are explicit skips until a
// faithful parser exists for them.
import { parsePlainDiagnostics } from "./adapters/plain-diagnostics.ts";
import { validateProjectInput, type ProjectFile, type ProjectInput } from "./project-input.ts";
import type { ReferenceEvidence } from "./project-runner.ts";
import { sha256 } from "./provenance.ts";
import type { Diagnostic } from "./types.ts";

export const OFFICIAL_CLI_DIAGNOSTIC_RUNNER_COMMIT = "3e9236361fa97a9e6c685f4833ac457ae2d8c50a";
export const OFFICIAL_CLI_DIAGNOSTIC_SCOPE = "captured plaintext diagnostics; not help, build, or watch; not the full CLI suite";

export interface CapturedDiagnosticCase {
  id: string;
  baselineId: string;
  test: string;
  cwd: ".";
  sourceCwd: string;
  args: readonly string[];
  files: readonly { path: string; text: string }[];
  expected: { status: number; stdout: string; diagnostics: readonly Diagnostic[] };
}

export interface CapturedDiagnosticFixture {
  schema: "tsc-compa-official-cli-diagnostic-calibration";
  version: 1;
  authority: { runnerCommit: typeof OFFICIAL_CLI_DIAGNOSTIC_RUNNER_COMMIT; captureSha256: string; scope: typeof OFFICIAL_CLI_DIAGNOSTIC_SCOPE };
  cases: readonly CapturedDiagnosticCase[];
}

const fail = (message: string): never => { throw new Error(`Invalid official CLI diagnostic fixture: ${message}`); };
const object = (value: unknown, field: string): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return fail(`${field} must be an object`);
  return value as Record<string, unknown>;
};
const string = (value: unknown, field: string): string => typeof value === "string" ? value : fail(`${field} must be a string`);
const count = (value: unknown, field: string): number =>
  Number.isSafeInteger(value) && (value as number) >= 0 ? value as number : fail(`${field} must be a non-negative integer`);
const hash = (value: unknown, field: string): string => {
  const text = string(value, field);
  return /^[a-f0-9]{64}$/.test(text) ? text : fail(`${field} must be a lowercase SHA-256`);
};

export type CapturedDiagnosticParse =
  | { status: "ok"; diagnostics: Diagnostic[]; rendered: string }
  | { status: "unsupported"; reason: string };

/**
 * Parse only complete, positioned plaintext diagnostics from captured stdout.
 * ANSI/prettified output is rejected rather than stripped and guessed back.
 */
export function parseCapturedPlaintextDiagnostics(stdout: string): CapturedDiagnosticParse {
  if (stdout.length === 0) return { status: "unsupported", reason: "empty stdout is clean evidence, not diagnostics" };
  if (stdout.includes("\x1b[")) return { status: "unsupported", reason: "ANSI/pretty output is not plaintext" };
  const parsed = parsePlainDiagnostics(".", ".", stdout, { preserveProject: true });
  if (parsed.outsideHeaders > 0) return { status: "unsupported", reason: "diagnostic path is outside the project root" };
  if (parsed.unknownLines.length > 0) return { status: "unsupported", reason: "stdout contains unclassified lines" };
  if (parsed.unpositioned.length > 0) return { status: "unsupported", reason: "unpositioned diagnostics are not accepted" };
  if (parsed.headerLines === 0) return { status: "unsupported", reason: "no positioned diagnostics were found" };
  const diagnostics = (parsed.projectDiagnostics ?? []).map((d) => ({ ...d, raw: undefined }));
  if (diagnostics.length !== parsed.headerLines) return { status: "unsupported", reason: "parser did not preserve every diagnostic header" };
  return { status: "ok", diagnostics, rendered: parsed.rendered };
}

function minimalDiagnostic(d: Diagnostic): Diagnostic {
  return {
    ...(d.file === undefined ? {} : { file: d.file }),
    ...(d.line === undefined ? {} : { line: d.line }),
    ...(d.col === undefined ? {} : { col: d.col }),
    code: d.code,
    severity: d.severity,
    message: d.message,
    ...(d.fullText === undefined ? {} : { fullText: d.fullText }),
  };
}

function caseOf(value: unknown, index: number): CapturedDiagnosticCase {
  const item = object(value, `cases[${index}]`);
  const cwd = string(item.cwd, `cases[${index}].cwd`);
  if (cwd !== ".") fail(`cases[${index}].cwd must be "." after rebasing`);
  const sourceCwd = string(item.sourceCwd, `cases[${index}].sourceCwd`);
  if (!sourceCwd.startsWith("/")) fail(`cases[${index}].sourceCwd must be an absolute virtual path`);
  const argValues = item.args;
  if (!Array.isArray(argValues) || argValues.some((arg) => typeof arg !== "string")) fail(`cases[${index}].args must be a string array`);
  const args = argValues as string[];
  if (args.some((arg) => arg.startsWith("/"))) fail(`cases[${index}].args contains an absolute path`);
  const lowered = args.map((arg) => arg.toLowerCase());
  if (lowered.some((arg) => ["--help", "--all", "-h", "--version", "--init", "--showconfig", "--build", "--watch", "-b", "-w"].includes(arg))) {
    fail(`cases[${index}] is help/version/build/watch, not a single type-check invocation`);
  }
  const rawFiles = item.files;
  if (!Array.isArray(rawFiles) || rawFiles.length === 0) fail(`cases[${index}].files must be non-empty`);
  const files: { path: string; text: string }[] = (rawFiles as unknown[]).map((value, fileIndex) => {
    const file = object(value, `cases[${index}].files[${fileIndex}]`);
    const path = string(file.path, `cases[${index}].files[${fileIndex}].path`);
    if (path.startsWith("/") || path.startsWith("..")) fail(`cases[${index}].files[${fileIndex}].path must be project-relative`);
    return { path, text: string(file.text, `cases[${index}].files[${fileIndex}].text`) };
  });
  const expected = object(item.expected, `cases[${index}].expected`);
  const status = count(expected.status, `cases[${index}].expected.status`);
  if (status !== 1 && status !== 2) fail(`cases[${index}].expected.status must be a diagnostic exit status`);
  const stdout = string(expected.stdout, `cases[${index}].expected.stdout`);
  const parsed = parseCapturedPlaintextDiagnostics(stdout);
  if (parsed.status !== "ok") throw new Error(`Invalid official CLI diagnostic fixture: cases[${index}] is not faithfully parseable: ${parsed.reason}`);
  const rawDiagnostics = expected.diagnostics;
  if (!Array.isArray(rawDiagnostics)) fail(`cases[${index}].expected.diagnostics must be an array`);
  const expectedDiagnostics = (rawDiagnostics as unknown[]).map((value, diagnosticIndex) => {
    const d = object(value, `cases[${index}].expected.diagnostics[${diagnosticIndex}]`);
    return {
      ...(d.file === undefined ? {} : { file: string(d.file, `cases[${index}].expected.diagnostics[${diagnosticIndex}].file`) }),
      ...(d.line === undefined ? {} : { line: count(d.line, `cases[${index}].expected.diagnostics[${diagnosticIndex}].line`) }),
      ...(d.col === undefined ? {} : { col: count(d.col, `cases[${index}].expected.diagnostics[${diagnosticIndex}].col`) }),
      code: count(d.code, `cases[${index}].expected.diagnostics[${diagnosticIndex}].code`),
      severity: string(d.severity, `cases[${index}].expected.diagnostics[${diagnosticIndex}].severity`) as "error" | "warning",
      message: string(d.message, `cases[${index}].expected.diagnostics[${diagnosticIndex}].message`),
      fullText: string(d.fullText, `cases[${index}].expected.diagnostics[${diagnosticIndex}].fullText`),
    } satisfies Diagnostic;
  });
  const actual = parsed.diagnostics.map(minimalDiagnostic);
  if (JSON.stringify(actual) !== JSON.stringify(expectedDiagnostics)) {
    fail(`cases[${index}] expected diagnostics do not match the captured stdout`);
  }
  const input: ProjectInput = { files, cwd, invocation: { kind: "cli", args: [...args] } };
  const validation = validateProjectInput(input);
  if (!validation.ok) fail(validation.issues.map((issue) => `${issue.code}: ${issue.message}`).join("; "));
  return {
    id: string(item.id, `cases[${index}].id`),
    baselineId: string(item.baselineId, `cases[${index}].baselineId`),
    test: string(item.test, `cases[${index}].test`),
    cwd: ".",
    sourceCwd,
    args,
    files,
    expected: { status, stdout, diagnostics: expectedDiagnostics },
  };
}

export function verifyCapturedDiagnosticFixture(value: unknown): CapturedDiagnosticFixture {
  const root = object(value, "fixture");
  if (root.schema !== "tsc-compa-official-cli-diagnostic-calibration" || root.version !== 1) fail("schema or version");
  const authority = object(root.authority, "authority");
  if (authority.runnerCommit !== OFFICIAL_CLI_DIAGNOSTIC_RUNNER_COMMIT) fail("authority.runnerCommit is not the pinned commit");
  if (authority.scope !== OFFICIAL_CLI_DIAGNOSTIC_SCOPE) fail("authority.scope must state the diagnostic fixture limits");
  const casesRaw = root.cases;
  if (!Array.isArray(casesRaw)) fail("cases must be an array");
  const cases = (casesRaw as unknown[]).map(caseOf);
  const ids = new Set<string>();
  for (const entry of cases) {
    if (ids.has(entry.id)) fail(`duplicate case ID ${entry.id}`);
    ids.add(entry.id);
  }
  return { schema: "tsc-compa-official-cli-diagnostic-calibration", version: 1,
    authority: { runnerCommit: OFFICIAL_CLI_DIAGNOSTIC_RUNNER_COMMIT, captureSha256: hash(authority.captureSha256, "authority.captureSha256"), scope: OFFICIAL_CLI_DIAGNOSTIC_SCOPE },
    cases };
}

export function capturedDiagnosticProject(entry: CapturedDiagnosticCase): ProjectInput {
  return { files: entry.files.map((file) => ({ path: file.path, text: file.text })), cwd: entry.cwd, invocation: { kind: "cli", args: [...entry.args] } };
}

export function capturedDiagnosticReference(entry: CapturedDiagnosticCase): ReferenceEvidence {
  const parsed = parseCapturedPlaintextDiagnostics(entry.expected.stdout);
  if (parsed.status !== "ok") return { status: "uncovered", reason: parsed.reason };
  return { status: "ok", outcome: { diagnostics: parsed.diagnostics, fullText: parsed.rendered, exitCode: entry.expected.status } };
}

export function capturedDiagnosticId(entry: CapturedDiagnosticCase): string {
  return entry.id;
}
