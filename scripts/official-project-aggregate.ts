import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { compareDiagnostics } from "../src/comparison.ts";
import { countCoverage, coverageHeadline, uncoveredStageLabels, type CaseCoverage, type CoverageSummary } from "../src/coverage.ts";
import { executableEntries, type OfficialExecutionGate, type OfficialInventory, type OfficialInventoryEntry, verifyOfficialInventory } from "../src/official-inventory.ts";
import { sha256 } from "../src/provenance.ts";
import type { Diagnostic } from "../src/types.ts";
import { verifyProgramPhaseEvidence } from "../src/program-phase-evidence.ts";
import { projectInputEvidence } from "../src/project-runner.ts";
import { verifyProgramDelivery } from "../src/program-receipt.ts";
import type { CaseOutcome } from "../src/types.ts";
import { officialProjectCase } from "./official-project-suite.ts";

const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const HASH = /^[a-f0-9]{64}$/;

type RunnerExclusion = Pick<OfficialInventoryEntry, "id" | "suite" | "source"> & { reason: string } & (
  | { kind: "source" }
  | { kind: "configuration"; gate: Exclude<OfficialExecutionGate, "runs"> }
);

function rowCoverage(value: unknown): CaseCoverage {
  if (!isObject(value) || typeof value.restored !== "boolean" || typeof value.executed !== "boolean") throw new Error("Invalid instance evidence");
  const { restored, executed, result, stage, reason } = value;
  if (result === "compared" || result === "configuration-rejected" || result === "crash" || result === "timeout") return { restored, executed, result };
  if (result !== "uncovered" || typeof stage !== "string" || !Object.hasOwn(uncoveredStageLabels, stage) || typeof reason !== "string" || !reason) {
    throw new Error("Uncovered case lacks stage or reason");
  }
  return { restored, executed, result, reason, stage: stage as keyof typeof uncoveredStageLabels };
}

function hashOf(value: unknown, what: string): string {
  if (typeof value !== "string" || !HASH.test(value)) throw new Error(`${what} must be a lowercase SHA-256`);
  return value;
}

function optionalHashOf(value: unknown, what: string): string | null {
  if (value === undefined || value === null) return null;
  return hashOf(value, what);
}

function stringArray(value: unknown, what: string): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) throw new Error(`${what} must be a string array`);
  return value as string[];
}

function verifyInputEvidence(value: unknown): void {
  if (!isObject(value)) throw new Error("Restored case lacks inputEvidence");
  const files = value.files;
  if (!Array.isArray(files)) throw new Error("inputEvidence.files must be an array");
  for (const file of files) {
    if (!isObject(file) || typeof file.path !== "string" || file.path.length === 0) throw new Error("Invalid inputEvidence.files entry");
    const hasHash = typeof file.sha256 === "string";
    const hasTarget = typeof file.target === "string";
    if (hasHash === hasTarget) throw new Error("inputEvidence.files entry must be a file hash or a symlink target");
    if (hasHash) hashOf(file.sha256, "inputEvidence file sha256");
  }
  const invocation = value.invocation;
  if (!isObject(invocation) || (invocation.kind !== "cli" && invocation.kind !== "project" && invocation.kind !== "files")) {
    throw new Error("Invalid inputEvidence.invocation");
  }
  if (invocation.kind === "project") {
    if (typeof invocation.configPath !== "string" || invocation.configPath.length === 0) throw new Error("Invalid project invocation in inputEvidence");
    if (invocation.args !== undefined && invocation.args !== null) stringArray(invocation.args, "inputEvidence.invocation.args");
  } else stringArray(invocation.args, "inputEvidence.invocation.args");
  if (invocation.kind === "files") stringArray(invocation.files, "inputEvidence.invocation.files");
  if (value.blockedBoundary !== undefined) {
    const boundary = value.blockedBoundary;
    if (!isObject(boundary) || boundary.kind !== "official-config-program" || value.program !== undefined || invocation.kind !== "project" ||
        invocation.args !== undefined || typeof boundary.baseDirectory !== "string" || !boundary.baseDirectory ||
        typeof boundary.caseSensitive !== "boolean" || typeof boundary.captureSuggestions !== "boolean" || !isObject(boundary.observedCompilerOptions) ||
        !Array.isArray(boundary.directives) || !boundary.directives.every((entry) => isObject(entry) && typeof entry.name === "string" && typeof entry.value === "string")) {
      throw new Error("Invalid official embedded-config boundary in inputEvidence");
    }
    stringArray(boundary.observedRootFiles, "blockedBoundary.observedRootFiles");
  }
  if (value.program !== undefined) {
    const program = value.program;
    if (!isObject(program) || invocation.kind !== "files" || (invocation.args as string[]).length !== 0 ||
        program.diagnosticPolicy !== "official-program" || program.programPasses !== "independent-pre-post" || program.emitOn !== "post-emit" ||
        !isObject(program.compilerOptions) || !isObject(program.preCompilerOptions) || program.preCompilerOptions.traceResolution !== false) {
      throw new Error("Invalid official Program evidence");
    }
  }
  if (typeof value.cwd !== "string") throw new Error("inputEvidence.cwd must be a string");
  hashOf(value.sha256, "inputEvidence.sha256");
}

function isDiagnostic(value: unknown): value is Diagnostic {
  return isObject(value) && typeof value.code === "number" && Number.isSafeInteger(value.code) && value.code > 0 &&
    (value.file === undefined || typeof value.file === "string") &&
    (value.message === undefined || typeof value.message === "string");
}

/** Validate evidence that a compared/restored row actually carries the result it claims. */
function resultEvidenceOf(row: Record<string, unknown>, coverage: CaseCoverage, runnerDiagnosticCount?: number): void {
  if (coverage.restored) {
    if (row.inputEvidence === null || row.inputEvidence === undefined) throw new Error(`${row.id} has no input evidence`);
    verifyInputEvidence(row.inputEvidence);
  }
  if (isObject(row.inputEvidence) && row.inputEvidence.blockedBoundary !== undefined &&
      (coverage.result !== "uncovered" || coverage.stage !== "invocation" || !coverage.restored || coverage.executed)) {
    throw new Error(`${row.id} claims execution of an unsupported official config Program boundary`);
  }
  if (!Array.isArray(row.expected) || !Array.isArray(row.actual)) throw new Error(`${row.id} lacks expected/actual result arrays`);
  if (coverage.result !== "compared") return;
  const comparison = row.comparison;
  if (!isObject(comparison) || (comparison.compatibility !== "pass" && comparison.compatibility !== "fail")) {
    throw new Error(`${row.id} has no comparable verdict`);
  }
  if (comparison.strict !== "pass" && comparison.strict !== "fail" && comparison.strict !== "unknown") {
    throw new Error(`${row.id} has no strict verdict`);
  }
  if (!isObject(comparison.fields)) throw new Error(`${row.id} lacks comparison fields`);
  if (!row.expected.every(isDiagnostic) || !row.actual.every(isDiagnostic) ||
      typeof row.expectedOutput !== "string" || typeof row.actualOutput !== "string") {
    throw new Error(`${row.id} lacks valid diagnostics or explicit diagnostic output`);
  }
  if (runnerDiagnosticCount !== undefined && row.expected.length !== runnerDiagnosticCount) {
    throw new Error(`${row.id} reference diagnostic count contradicts the official runner`);
  }
  // Do not trust a shard's self-reported verdict, including a putative clean
  // result. The aggregate uses the same policy and the supplied evidence.
  const recomputed = compareDiagnostics(row.expected, row.actual, { expectedOutput: row.expectedOutput, actualOutput: row.actualOutput });
  if (!isDeepStrictEqual(comparison, recomputed)) throw new Error(`${row.id} comparison contradicts diagnostic evidence`);
}

function candidateIdentityOf(meta: Record<string, unknown>) {
  const tools = isObject(meta.tools) ? meta.tools : {};
  const identity = isObject(tools.candidate) ? tools.candidate : null;
  if (identity === null) throw new Error("Shard lacks candidate identity");
  const version = typeof identity.version === "string" && identity.version.length > 0 ? identity.version : null;
  const sha = hashOf(identity.sha256, "candidate.sha256");
  const native = optionalHashOf(identity.native === undefined ? undefined : isObject(identity.native) ? identity.native.sha256 : identity.native, "candidate.native.sha256");
  if (identity.native !== undefined && (native === null || typeof identity.native !== "object")) {
    throw new Error("candidate.native must carry a native sha256");
  }
  if (identity.sdk !== undefined && !isObject(identity.sdk)) throw new Error("candidate.sdk must carry SDK identity");
  const sdk = identity.sdk;
  const sdkSha = sdk === undefined ? null : hashOf(sdk.sha256, "candidate.sdk.sha256");
  const adapter = typeof meta.adapter === "string" ? meta.adapter.split(":", 1)[0] : null;
  if (adapter === null || adapter.length === 0) throw new Error("Shard lacks adapter identity");
  if (adapter === "ts7-api" && (sdkSha === null || native === null)) throw new Error("TS7 async shard lacks its SDK or native backend identity");
  if (adapter === "tsrs-async" && sdkSha === null) throw new Error("TSRS async shard lacks its SDK identity");
  if (version === null) throw new Error("Shard lacks candidate.version");
  const runner = typeof tools.runner === "string" ? tools.runner : null;
  const platform = typeof tools.platform === "string" ? tools.platform : null;
  if (runner === null || platform === null) throw new Error("Shard lacks runner/platform identity");
  // Include the actual platform binary, not only the JS wrapper. Native and SDK
  // are distinct delivery shapes; keep them explicit so a missing one cannot
  // silently compare equal to a different wrapper.
  return { key: JSON.stringify([adapter, runner, platform, version, sha, native, sdkSha]), native,
    evidence: { adapter, version, wrapperSha256: sha, sdkSha256: sdkSha, nativeSha256: native } };
}

function manifestOf(meta: Record<string, unknown>): { parsedInputsSha256: string; officialInputsSha256: string | null } {
  const manifest = isObject(meta.manifest) ? meta.manifest : null;
  if (manifest === null) throw new Error("Shard lacks a manifest");
  return {
    parsedInputsSha256: hashOf(manifest.parsedInputsSha256, "manifest.parsedInputsSha256"),
    officialInputsSha256: optionalHashOf(manifest.officialInputsSha256, "manifest.officialInputsSha256"),
  };
}

function verifyAgainstRunner(checkout: string, row: Record<string, unknown>, coverage: CaseCoverage, entry: ReturnType<typeof executableEntries>[number]): void {
  if (!coverage.restored) return;
  const planned = officialProjectCase(checkout, entry, { requireRunnerInput: true });
  const restored = planned.restore();
  if (restored instanceof Promise || restored.status !== "ok" || !isDeepStrictEqual(row.inputEvidence, projectInputEvidence(restored.input, restored.blockedInvocation?.boundary))) {
    throw new Error(`${entry.id} input evidence disagrees with the pinned runner fixture`);
  }
  const blocked = restored.blockedInvocation;
  if (blocked !== undefined && (coverage.result !== "uncovered" || coverage.stage !== "invocation" || coverage.executed || coverage.reason !== blocked.reason)) {
    throw new Error(`${entry.id} disagrees with the pinned runner invocation boundary`);
  }
  if (coverage.result !== "compared" && blocked === undefined) return;
  const reference = planned.reference();
  if (reference instanceof Promise || (coverage.result === "compared" && reference.status !== "ok") ||
      !isDeepStrictEqual(row.expected, reference.status === "ok" ? reference.outcome.diagnostics : []) ||
      row.expectedOutput !== (reference.status === "ok" ? reference.outcome.fullText : null)) {
    throw new Error(`${entry.id} reference disagrees with the pinned runner result`);
  }
  if (coverage.result !== "compared") return;
  const program = restored.input.program;
  const proof = row.programEvidence;
  if (!program || !isObject(proof) || !Array.isArray(row.actual) || typeof row.actualOutput !== "string") {
    throw new Error(`${entry.id} lacks a complete Program diagnostic receipt`);
  }
  const deliveryGap = verifyProgramDelivery(restored.input, proof as CaseOutcome["programEvidence"], true);
  if (deliveryGap !== undefined) throw new Error(`${entry.id}: ${deliveryGap}`);
  try {
    verifyProgramPhaseEvidence(proof, row.actual as Diagnostic[], row.actualOutput, {
      emitDeclarations: program.compilerOptions.declaration === true || program.compilerOptions.composite === true,
      captureSuggestions: program.captureSuggestions === true,
      projectFiles: restored.input.files.map((file) => file.path),
    });
  } catch (error) {
    throw new Error(`${entry.id}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export function aggregateOfficialProjects(inventory: OfficialInventory, inventoryHash: string, root: string, shards: number, checkout?: string) {
  if (!inventory.authority.verified) throw new Error("Official runner inventory was not verified");
  const cases = executableEntries(inventory);
  if (!Number.isInteger(shards) || shards < 1 || shards > Math.min(64, cases.length)) throw new Error("Invalid shard count");
  const rows = new Map<string, { coverage: CaseCoverage; verdict: "pass" | "fail" | null }>();
  const errors: string[] = [];
  let candidate: string | undefined;
  let candidateEvidence: ReturnType<typeof candidateIdentityOf>["evidence"] | undefined;
  let native: string | null | undefined;
  let parsedInputs: string | undefined;
  let officialInputs: string | null | undefined;
  const verdicts = { pass: 0, fail: 0 };
  for (let index = 1; index <= shards; index++) {
    const planned = cases.filter((_, i) => i % shards === index - 1);
    const expected = planned.map(({ id }) => id);
    const dir = join(root, `official-project-${index}`);
    try {
      const details = readJson(join(dir, "details.json"));
      const metrics = readJson(join(dir, "metrics.json"));
      const meta = isObject(metrics) && isObject(metrics.meta) ? metrics.meta : null;
      const manifest = meta === null ? null : isObject(meta.manifest) ? meta.manifest : null;
      if (!manifest || !meta || typeof meta.adapter !== "string" || manifest.sha256 !== inventoryHash ||
          manifest.selectedIdsSha256 !== sha256(JSON.stringify(expected)) || !Array.isArray(details) || details.length !== expected.length) {
        throw new Error("Shard does not match the pinned instance list");
      }
      const candidateIdentity = candidateIdentityOf(meta);
      const inputs = manifestOf(meta);
      if (candidate !== undefined && candidate !== candidateIdentity.key) throw new Error("Shard used a different platform, checker, or native binary");
      if (parsedInputs !== undefined && parsedInputs !== inputs.parsedInputsSha256) throw new Error("Shard used different parsed input evidence");
      if (officialInputs !== undefined && officialInputs !== inputs.officialInputsSha256) throw new Error("Shard used different official input evidence");
      const shardRows = details.map((row, i) => {
        if (!isObject(row) || row.id !== expected[i]) throw new Error("Missing, duplicate or reordered instance ID");
        const coverage = rowCoverage(row.coverage);
        resultEvidenceOf(row, coverage, planned[i]?.reference.runnerDiagnosticCount);
        if (checkout !== undefined) verifyAgainstRunner(checkout, row, coverage, planned[i]!);
        else if (coverage.result === "compared" && isObject(row.inputEvidence) && isObject(row.inputEvidence.program)) {
          // Even library callers without a pinned checkout must not bypass
          // internal phase/result consistency. Official input/reference binding
          // still requires the checkout and is a separate verification.
          const program = row.inputEvidence.program;
          const compilerOptions = program.compilerOptions as Record<string, unknown>;
          verifyProgramPhaseEvidence(row.programEvidence, row.actual as Diagnostic[], row.actualOutput as string, {
            emitDeclarations: compilerOptions.declaration === true || compilerOptions.composite === true,
            captureSuggestions: program.captureSuggestions === true,
          });
        }
        const comparison = isObject(row.comparison) ? row.comparison.compatibility : null;
        if (coverage.result === "compared" && comparison !== "pass" && comparison !== "fail") throw new Error("Compared case lacks a compatibility verdict");
        const verdict = coverage.result === "compared" ? comparison as "pass" | "fail" : coverage.result === "uncovered" ? null : "fail";
        return [expected[i]!, coverage, verdict] as const;
      });
      countCoverage(shardRows.map(([, row]) => row), null);
      candidate = candidateIdentity.key;
      candidateEvidence = candidateIdentity.evidence;
      native = candidateIdentity.native;
      parsedInputs = inputs.parsedInputsSha256;
      officialInputs = inputs.officialInputsSha256;
      for (const [id, coverage, verdict] of shardRows) {
        rows.set(id, { coverage, verdict });
        if (verdict !== null) verdicts[verdict]++;
      }
    } catch (error) {
      errors.push(`分片 ${index}：${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const records = cases.map(({ id }, index) => ({ id, ...(rows.get(id) ?? {
    coverage: { result: "uncovered", stage: "invocation", reason: `分片 ${index % shards + 1} 缺少可核实记录`, restored: false, executed: false },
    verdict: null,
  } as const) }));
  // Even a flawless compiler/conformance run is not the complete TS type-check suite.
  const coverage = countCoverage(records.map((row) => row.coverage), null);
  // Published snapshots retain the raw official enumeration for backwards
  // compatibility. Give the run its own per-category executable denominator.
  coverage.enumeratedCategories = inventory.authority.categories.map(({ name, enumeratedInstances }) => ({ name, instances: enumeratedInstances }));
  const executableCategories = inventory.authority.categories.map(({ name }) =>
    ({ name, instances: cases.filter(({ suite }) => suite === name).length }));
  // Source exclusions are not configuration instances; keep them separate
  // from gated configurations, candidate outcomes, and restoration gaps.
  const runnerExclusions = inventory.entries.flatMap<RunnerExclusion>(({ id, suite, source, configuration, runnerSkipReason }) => {
    if (configuration === null) return [{ id, suite, source, kind: "source" as const, reason: runnerSkipReason! }];
    if (configuration.executionGate === "runs") return [];
    return [{ id, suite, source, kind: "configuration" as const,
      gate: configuration.executionGate, reason: configuration.executionGateReason! }];
  });
  return { inventoryHash, shards, matchedIds: rows.size, summary: inventory.summary, coverage, verdicts, errors, runnerExclusions, executableCategories,
    evidence: { candidateNative: native, parsedInputsSha256: parsedInputs, officialInputsSha256: officialInputs, candidate: candidateEvidence }, records };
}

/** Known lane denominator is not a claim that the wider TypeScript test scope is known. */
export function officialProgramHeadline(coverage: CoverageSummary, executableCategories: CoverageSummary["enumeratedCategories"]): string {
  const prefix = `覆盖不完整｜本类别官方可执行实例 ${coverage.records}｜`;
  const stats = coverageHeadline({ ...coverage, official: null, enumeratedCategories: undefined });
  const suites = executableCategories?.map(({ name, instances }) => `${name} ${instances}`).join("、");
  return prefix + stats.replace(/^覆盖不完整｜官方实例总数 尚未核实｜/, "") + (suites ? `｜分项可执行实例：${suites}` : "");
}

function main(args: string[]) {
  if (args.length !== 5) throw new Error("用法：bun scripts/official-project-aggregate.ts <inventory.json> <artifact-root> <out> <shards> <TypeScript checkout>");
  const [path, root, out, shards, checkout] = args as [string, string, string, string, string];
  const bytes = readFileSync(path);
  const summary = aggregateOfficialProjects(verifyOfficialInventory(JSON.parse(bytes.toString("utf8"))), sha256(bytes), root, Number(shards), checkout);
  const { coverage, errors } = summary;
  const lines = ["# TypeScript 官方项目评测", "", `**${officialProgramHeadline(coverage, summary.executableCategories)}**`, "",
    `按官方清单核对 ${summary.matchedIds}/${coverage.records} 个可执行实例；官方预先排除 ${summary.summary.runnerSkippedSources} 个源用例，另有 ${summary.summary.executionGatedInstances} 个配置由运行器选项限制排除。`, "",
    `兼容通过 ${summary.verdicts.pass}，失败 ${summary.verdicts.fail}（含候选崩溃、超时和配置拒绝）。`, "",
    ...Object.entries(coverage.byStage).map(([stage, n]) => `- ${uncoveredStageLabels[stage as keyof typeof uncoveredStageLabels]}：${n}`),
    "", "逐案覆盖状态和兼容结论见 `summary.json` 的 `records`；官方排除 ID 与原因见 `runnerExclusions`。原始诊断见对应的分片工件。",
    ...(errors.length ? ["", "## 分片问题", ...errors.map((e) => `- ${e.replaceAll("\n", " ")}`)] : []), ""];
  const markdown = lines.join("\n");
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
  writeFileSync(join(out, "summary.md"), markdown);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);
  console.log(markdown);
  if (errors.length > 0) process.exitCode = 1;
}

if (import.meta.main) main(process.argv.slice(2));
