// One explicitly transcribed real-CLI calibration from the pinned TypeScript
// Go test runner.
//
// The official tsctests CLI matrix is Go source (`tscInput` slices), not a
// runtime inventory. This module therefore accepts only a named calibration
// case with recorded source evidence and observed baseline output. It does not
// infer other cases from arbitrary Go tests.
import type { ProjectFile, ProjectInput, ProjectInvocation } from "./project-input.ts";
import { validateProjectInput } from "./project-input.ts";
import type { ReferenceEvidence } from "./project-runner.ts";
import { TS71_RELEASES } from "./ts71-release.ts";
import type { Diagnostic } from "./types.ts";

export const OFFICIAL_CLI_RELEASES = TS71_RELEASES;
export type OfficialCliRelease = keyof typeof OFFICIAL_CLI_RELEASES;
export const OFFICIAL_CLI_TS_VERSION = OFFICIAL_CLI_RELEASES.beta.npmVersion;
export const OFFICIAL_CLI_RUNNER_COMMIT = OFFICIAL_CLI_RELEASES.beta.officialCorpusCommit;

export function officialCliRelease(value: string): OfficialCliRelease {
  if (value !== "beta" && value !== "rc") throw new Error(`Unknown official CLI release: ${value}`);
  return value;
}

export function officialCliReleaseForCommit(commit: string): OfficialCliRelease {
  const release = (Object.keys(OFFICIAL_CLI_RELEASES) as OfficialCliRelease[])
    .find((key) => OFFICIAL_CLI_RELEASES[key].officialCorpusCommit === commit);
  if (release === undefined) throw new Error(`Unknown official CLI runner commit: ${commit}`);
  return release;
}
export const OFFICIAL_CLI_CALIBRATION_SCOPE = "single-case calibration; not the official CLI suite inventory";

export interface OfficialCliCalibration {
  schema: "tsc-compa-official-cli-calibration";
  version: 1;
  authority: {
    runnerCommit: typeof OFFICIAL_CLI_RUNNER_COMMIT;
    test: string;
    subScenario: string;
    source: string;
    sourceLines: readonly [number, number];
    sourceKind: "case-fields";
    sourceSha256: string;
    baseline: string;
    baselineSha256: string;
    scope: typeof OFFICIAL_CLI_CALIBRATION_SCOPE;
  };
  project: {
    /** Official virtual root rebased to the materialized project root. */
    sourceRoot: string;
    sourceRootRebasedTo: ".";
    cwd: string;
    files: Readonly<Record<string, string>>;
    invocation: ProjectInvocation;
  };
  reference: {
    /** The baseline section the recorded diagnostic came from. */
    observedAt: "Output::";
    sourceLine: number;
    runnerCommand: string;
    baselineDiagnosticLine: string;
    diagnostics: readonly Diagnostic[];
  };
}

const fail = (message: string): never => { throw new Error(`Invalid official CLI calibration: ${message}`); };
const object = (value: unknown, field: string): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return fail(`${field} must be an object`);
  return value as Record<string, unknown>;
};
const string = (value: unknown, field: string): string => typeof value === "string" ? value : fail(`${field} must be a string`);
const hash = (value: unknown, field: string): string => {
  const text = string(value, field);
  return /^[a-f0-9]{64}$/.test(text) ? text : fail(`${field} must be a lowercase SHA-256`);
};
const count = (value: unknown, field: string): number =>
  Number.isSafeInteger(value) && (value as number) >= 0 ? value as number : fail(`${field} must be a non-negative integer`);

function invocationOf(value: unknown): ProjectInvocation {
  const invocation = object(value, "project.invocation");
  const args = invocation.args;
  if (!Array.isArray(args) || args.some((arg) => typeof arg !== "string")) fail("project.invocation.args must be a string array");
  const argv = args as string[];
  if (invocation.kind === "cli") return { kind: "cli", args: [...argv] };
  if (invocation.kind === "project") return { kind: "project", configPath: string(invocation.configPath, "project.invocation.configPath") };
  if (invocation.kind === "files") {
    const files = invocation.files;
    if (!Array.isArray(files) || files.some((file) => typeof file !== "string")) fail("project.invocation.files must be a string array");
    return { kind: "files", files: [...files as string[]], args: [...argv] };
  }
  return fail("project.invocation.kind is unknown");
}

function diagnosticOf(value: unknown, index: number): Diagnostic {
  const item = object(value, `reference.diagnostics[${index}]`);
  const severity = item.severity === "error" || item.severity === "warning" ? item.severity : fail(`reference.diagnostics[${index}].severity`);
  return {
    ...(item.file === undefined ? {} : { file: string(item.file, `reference.diagnostics[${index}].file`) }),
    ...(item.line === undefined ? {} : { line: count(item.line, `reference.diagnostics[${index}].line`) }),
    ...(item.col === undefined ? {} : { col: count(item.col, `reference.diagnostics[${index}].col`) }),
    code: count(item.code, `reference.diagnostics[${index}].code`),
    severity,
    message: string(item.message, `reference.diagnostics[${index}].message`),
  };
}

/** Validate the recorded transcription and its ProjectInput contract. */
export function verifyOfficialCliCalibration(value: unknown): OfficialCliCalibration {
  const root = object(value, "calibration");
  if (root.schema !== "tsc-compa-official-cli-calibration" || root.version !== 1) fail("schema or version");
  const authority = object(root.authority, "authority");
  if (authority.runnerCommit !== OFFICIAL_CLI_RUNNER_COMMIT) fail("authority.runnerCommit is not the pinned commit");
  if (authority.scope !== OFFICIAL_CLI_CALIBRATION_SCOPE) fail("authority.scope must state this is not an inventory");
  if (authority.sourceKind !== "case-fields") fail("authority.sourceKind must name the transcribed case fields");
  const sourceLinesValue = authority.sourceLines;
  if (!Array.isArray(sourceLinesValue) || sourceLinesValue.length !== 2) fail("authority.sourceLines must have two lines");
  const sourceLines = (sourceLinesValue as unknown[]).map((line, index) => count(line, `authority.sourceLines[${index}]`)) as [number, number];
  if (sourceLines[0] > sourceLines[1]) fail("authority.sourceLines is reversed");
  const project = object(root.project, "project");
  const fileRecord = object(project.files, "project.files");
  const files: ProjectFile[] = Object.entries(fileRecord).map(([path, text]) => ({ path, text: string(text, `project.files.${path}`) }));
  const invocation = invocationOf(project.invocation);
  const input: ProjectInput = { files, cwd: string(project.cwd, "project.cwd"), invocation };
  if (project.sourceRootRebasedTo !== ".") fail("project.sourceRootRebasedTo must be the project root");
  const validation = validateProjectInput(input);
  if (!validation.ok) fail(validation.issues.map((issue) => `${issue.code}: ${issue.message}`).join("; "));
  const reference = object(root.reference, "reference");
  if (reference.observedAt !== "Output::") fail("reference.observedAt must name the baseline Output section");
  const rawDiagnostics = reference.diagnostics;
  if (!Array.isArray(rawDiagnostics) || rawDiagnostics.length === 0) fail("reference.diagnostics must be non-empty");
  const diagnostics = rawDiagnostics as unknown[];
  return {
    schema: "tsc-compa-official-cli-calibration", version: 1,
    authority: {
      runnerCommit: OFFICIAL_CLI_RUNNER_COMMIT,
      test: string(authority.test, "authority.test"),
      subScenario: string(authority.subScenario, "authority.subScenario"),
      source: string(authority.source, "authority.source"),
      sourceLines,
      sourceKind: "case-fields",
      sourceSha256: hash(authority.sourceSha256, "authority.sourceSha256"),
      baseline: string(authority.baseline, "authority.baseline"),
      baselineSha256: hash(authority.baselineSha256, "authority.baselineSha256"),
      scope: OFFICIAL_CLI_CALIBRATION_SCOPE,
    },
    project: {
      sourceRoot: string(project.sourceRoot, "project.sourceRoot"),
      sourceRootRebasedTo: ".",
      cwd: input.cwd,
      files: Object.fromEntries(files.map((file): [string, string] => [file.path, "text" in file ? file.text : fail("calibration files must be regular")])),
      invocation,
    },
    reference: {
      observedAt: "Output::",
      sourceLine: count(reference.sourceLine, "reference.sourceLine"),
      runnerCommand: string(reference.runnerCommand, "reference.runnerCommand"),
      baselineDiagnosticLine: string(reference.baselineDiagnosticLine, "reference.baselineDiagnosticLine"),
      diagnostics: diagnostics.map(diagnosticOf),
    },
  };
}

/** The saved project is already runner-relative; preserve cwd and argv. */
export function officialCliProject(calibration: OfficialCliCalibration): ProjectInput {
  return {
    files: Object.entries(calibration.project.files).map(([path, text]) => ({ path, text })),
    cwd: calibration.project.cwd,
    invocation: calibration.project.invocation,
  };
}

export function officialCliReference(calibration: OfficialCliCalibration): ReferenceEvidence {
  return { status: "ok", outcome: { diagnostics: [...calibration.reference.diagnostics],
    fullText: calibration.reference.diagnostics.map((d) => `${d.file}(${(d.line ?? 0) + 1},${(d.col ?? 0) + 1}): ${d.severity} TS${d.code}: ${d.message}`).join("\n") } };
}

export function calibrationCaseId(calibration: OfficialCliCalibration): string {
  return `${calibration.authority.test}/${calibration.authority.subScenario}`;
}
