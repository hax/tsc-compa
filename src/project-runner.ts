import { compareCase, skipRecord, type CaseRecord } from "./compare.ts";
import type { CaseCoverage, UncoveredStage } from "./coverage.ts";
import { sha256 } from "./provenance.ts";
import { programRawByteFiles, type ProjectInput } from "./project-input.ts";
import { isConfigurationRejection } from "./configuration-diagnostics.ts";
import { fileExplanationComparison } from "./file-explanation.ts";
import type { CaseOutcome } from "./types.ts";

/** Official in-process config cases cannot use a generic project invocation.
 * The recorded input can nevertheless be verified and kept for a future adapter. */
export interface OfficialConfigProgramBoundary {
  kind: "official-config-program";
  baseDirectory: string;
  observedRootFiles: readonly string[];
  observedCompilerOptions: Readonly<Record<string, unknown>>;
  caseSensitive: boolean;
  captureSuggestions: boolean;
  directives: readonly { name: string; value: string }[];
}
export type ProjectRestoration = { status: "ok"; input: ProjectInput; blockedInvocation?: { reason: string; boundary: OfficialConfigProgramBoundary } }
  | { status: "uncovered"; reason: string };
export type ProjectReference = Pick<CaseOutcome, "diagnostics" | "fullText" | "exitCode" | "rawOutput" | "disposition" | "configurationRejection" | "fileExplanation" | "preparedInvocation">;
export type ReferenceEvidence = { status: "ok"; outcome: ProjectReference } | { status: "uncovered"; reason: string };
export type ProjectChecker = (id: string, input: ProjectInput) => Promise<CaseOutcome>;

export interface ProjectCaseRecord extends CaseRecord {
  coverage: CaseCoverage;
  processFailure?: CaseOutcome["processFailure"];
  configurationRejection?: CaseOutcome["configurationRejection"];
  programEvidence?: CaseOutcome["programEvidence"];
  inputEvidence?: {
    sha256: string;
    cwd: string;
    invocation: ProjectInput["invocation"];
    files: readonly ({ path: string; sha256: string } | { path: string; target: string })[];
    /** Direct-program options, when present; they never become argv. */
    program?: ProjectInput["program"];
    blockedBoundary?: OfficialConfigProgramBoundary;
  };
}

export function projectInputEvidence(input: ProjectInput, blockedBoundary?: OfficialConfigProgramBoundary): NonNullable<ProjectCaseRecord["inputEvidence"]> {
  const rawHashes = new Map(programRawByteFiles(input).map(({ path, sha256 }) => [path, sha256]));
  return { sha256: sha256(JSON.stringify(blockedBoundary === undefined ? input : { input, blockedBoundary })), cwd: input.cwd, invocation: input.invocation,
    files: input.files.map((file) => file.kind === "symlink" ? { path: file.path, target: file.target } : { path: file.path, sha256: rawHashes.get(file.path) ?? sha256(file.text) }),
    ...(input.program === undefined ? {} : { program: input.program }), ...(blockedBoundary === undefined ? {} : { blockedBoundary }) };
}

function uncovered(id: string, stage: UncoveredStage, reason: string, restored = false, executed = false): ProjectCaseRecord {
  return { ...skipRecord(id, reason), coverage: { result: "uncovered", stage, reason, restored, executed } };
}

function assertionsOf(
  diagnostics: "pass" | "fail" | "unknown",
  explanation: "equal" | "different" | "uncovered" | "not-requested",
): import("./types.ts").CaseAssertions {
  const complete = diagnostics !== "unknown" && (explanation === "equal" || explanation === "different");
  // A verified explanation difference is a real failure even when the
  // diagnostic comparison itself lacks a verdict.
  const verdict = explanation === "different" ? "fail"
    : !complete ? "unknown" : diagnostics === "fail" ? "fail" : "pass";
  return { diagnostics, fileExplanation: explanation, verdict, complete };
}

/** Run a restored case even when its reference is missing, and keep both kinds of evidence. */
export async function runProjectCase(
  id: string,
  restoration: ProjectRestoration,
  reference: ReferenceEvidence,
  check: ProjectChecker | undefined,
  equivalentCodes?: readonly (readonly number[])[],
  supportsProgramInput = false,
): Promise<ProjectCaseRecord> {
  if (restoration.status !== "ok") return uncovered(id, "input", restoration.reason);
  const { input } = restoration;
  const inputEvidence = projectInputEvidence(input, restoration.blockedInvocation?.boundary);
  if (restoration.blockedInvocation !== undefined) {
    const expected = reference.status === "ok" ? reference.outcome : undefined;
    return { ...uncovered(id, "invocation", restoration.blockedInvocation.reason, true), inputEvidence,
      expected: expected?.diagnostics ?? [], expectedOutput: expected?.fullText ?? null, expectedExitCode: expected?.exitCode ?? null,
      expectedRawOutput: expected?.rawOutput };
  }
  if (check === undefined) return { ...uncovered(id, "invocation", "该适配器没有能保留此项目调用的入口", true), inputEvidence };
  if (input.program !== undefined && supportsProgramInput !== true) {
    return { ...uncovered(id, "invocation", "该适配器没有 direct-program 入口，不能把 program.compilerOptions 伪装成 CLI argv", true), inputEvidence };
  }
  let outcome: CaseOutcome;
  try {
    outcome = await check(id, restoration.input);
  } catch (error) {
    return { ...uncovered(id, "invocation", `适配器未返回可核实的结果：${error instanceof Error ? error.message : String(error)}`, true), inputEvidence };
  }
  if (outcome.id !== id) return { ...uncovered(id, "diagnostics", `适配器返回了其他用例：${outcome.id}`, true, outcome.executed === true), inputEvidence };
  const expected = reference.status === "ok" ? reference.outcome : undefined;
  const executed = outcome.executed ?? outcome.status !== "skip";
  const fileExplanation = reference.status === "ok" && (reference.outcome.fileExplanation !== undefined || outcome.fileExplanation !== undefined)
    ? fileExplanationComparison(reference.outcome.fileExplanation ?? null, outcome.fileExplanation ?? null) : undefined;
  const evidence = {
    inputEvidence,
    expected: expected?.diagnostics ?? [], actual: outcome.diagnostics,
    expectedOutput: expected?.fullText ?? null, actualOutput: outcome.fullText ?? null,
    expectedExitCode: expected?.exitCode ?? null, actualExitCode: outcome.exitCode ?? null,
    expectedRawOutput: expected?.rawOutput, actualRawOutput: outcome.rawOutput,
    preparedInvocation: outcome.preparedInvocation,
    invocationIssue: outcome.invocationIssue,
    processFailure: outcome.processFailure,
    configurationRejection: outcome.configurationRejection,
    programEvidence: outcome.programEvidence,
    ...(fileExplanation === undefined ? {} : { fileExplanation }),
  };
  const unavailable = (stage: UncoveredStage, reason: string): ProjectCaseRecord =>
    ({ ...uncovered(id, stage, reason, true, executed), ...evidence });
  const candidateResult = (result: "crash" | "timeout" | "configuration-rejected", reason: string): ProjectCaseRecord =>
    ({ ...skipRecord(id, reason), ...evidence, coverage: { result, restored: true, executed: true } });
  const reason = [outcome.skipReason, outcome.message].filter(Boolean).join("：") ||
    (outcome.status === "crash" ? "检查器崩溃" : outcome.status === "timeout" ? "检查器超时" : "检查器未给出可核实的结果");
  if (!executed) return unavailable("invocation", reason);
  if (outcome.invocationIssue !== undefined) return unavailable("invocation", outcome.invocationIssue);
  if (outcome.status === "crash" || outcome.status === "timeout") {
    return candidateResult(outcome.status, reason);
  }
  if (outcome.status !== "ok") return unavailable("diagnostics", reason);
  if (reference.status !== "ok") return unavailable("reference", reference.reason);
  const expectsRejection = reference.outcome.disposition === "configuration-rejected" || reference.outcome.diagnostics.some(isConfigurationRejection);
  const nativeRejection = outcome.configurationRejection;
  if (outcome.disposition === "configuration-rejected" && (outcome.diagnostics.length > 0 || nativeRejection !== undefined) && !expectsRejection) {
    const detail = nativeRejection?.message ?? outcome.message;
    return candidateResult("configuration-rejected", `${outcome.skipReason ?? "检查器拒绝了配置"}${detail ? `：${detail}` : ""}`);
  }
  if (nativeRejection !== undefined) {
    return unavailable("diagnostics", "候选拒绝调用，但未提供可与参考对照的配置诊断");
  }
  const record = compareCase(id, reference.outcome.diagnostics, outcome.diagnostics, [], {
    equivalentCodes, expectedOutput: reference.outcome.fullText, actualOutput: outcome.fullText,
    expectedExitCode: reference.outcome.exitCode, actualExitCode: outcome.exitCode,
  });
  const comparison = record.comparison;
  const diagnosticVerdict = comparison?.compatibility ?? "unknown";
  const explanationStatus = fileExplanation?.status ?? "not-requested";
  const assertions = assertionsOf(diagnosticVerdict, explanationStatus);
  if (fileExplanation?.status === "different") {
    // A verified difference is a real assertion failure. Keep the diagnostic
    // verdict in `assertions.diagnostics`; the overall compatibility verdict
    // becomes fail so the case cannot be counted as a pass, even when the
    // diagnostic comparison is otherwise missing or unknown.
    return { ...record, ...evidence, assertions,
      ...(comparison === null ? {} : { comparison: { ...comparison, compatibility: "fail" as const, strict: "fail" as const } }),
      coverage: { result: "compared", restored: true, executed: true } };
  }
  if (comparison === null || diagnosticVerdict === "unknown") {
    return unavailable("diagnostics", "诊断缺少判定兼容性所需的字段");
  }
  if (fileExplanation?.status === "uncovered") {
    // Missing evidence does not become a pass or a fake mismatch. Preserve the
    // diagnostic comparison, but do not claim the whole case was compared.
    const reason = `--explainFiles 文件解释无法核实：${fileExplanation.reason}`;
    return { ...record, ...evidence, assertions, status: "skip", skipReason: reason,
      coverage: { result: "uncovered", stage: "diagnostics", reason, restored: true, executed: true } };
  }
  return { ...record, ...evidence, assertions,
    coverage: { result: "compared", restored: true, executed: true } };
}
