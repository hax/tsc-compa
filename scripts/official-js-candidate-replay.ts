// Local, bounded old-JS Program replay. No TS7 compiler/phase collector is used.
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { mkdirSync, readFileSync, realpathSync, writeFileSync, writeSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { processFailure } from "../src/adapters/process-failure.ts";
import { compareCase, skipRecord, summarize, type CaseRecord } from "../src/compare.ts";
import { countCoverage, type CaseCoverage, type UncoveredStage } from "../src/coverage.ts";
import { executeJsCandidate, jsCandidateInputGap, jsCandidates, jsInputFiles, jsPhaseDiagnostics, jsReferenceProjectionGap, jsReplayGap, lazyJsMounts, OfficialJsMountError, verifyJsMounts,
  type JsCandidateRun, type JsCompiler, type JsMountFile } from "../src/official-js-candidate.ts";
import { verifyOfficialJsInventory, type OfficialJsVersion } from "../src/official-js-inventory.ts";
import { canonicalJson, verifyOfficialJsProgramInput, type OfficialJsProgramInput } from "../src/official-js-program.ts";
import { officialJsProgramShard } from "../src/official-js-program-shard.ts";
import { officialJsVfs } from "../src/official-js-vfs.ts";
import { combinedJsPhaseVerdict, officialJsPhaseEvidence } from "../src/official-js-phases.ts";
import { sha256 } from "../src/provenance.ts";
import { writeReport } from "../src/report.ts";
import { reconcileProgramReference } from "./official-js-program.ts";
import { reconcileOfficialJsProgram } from "./reconcile-official-js-program.ts";

const CANDIDATE_STARTED = "tsc-compa: candidate input ready\n";
const CANDIDATE_RETURNED = "tsc-compa: candidate returned\n";

export function jsWorkerFailure(run: SpawnSyncReturns<string>) {
  const markers = run.stderr?.split("\n") ?? [];
  const start = markers.indexOf(CANDIDATE_STARTED.trimEnd());
  const candidateStarted = start !== -1;
  const candidateReturned = candidateStarted && markers.indexOf(CANDIDATE_RETURNED.trimEnd(), start + 1) !== -1;
  const failure = candidateStarted && !candidateReturned ? processFailure(run, 1) : undefined;
  return { candidateStarted, candidateReturned, failure };
}
const read = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
function optional(path: string): unknown {
  try { return read(path); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

// Digests of lib/typescript.js extracted from the npm archives after
// checking the archives against their SHA-512 entries in bun.lock.
const candidateDigests: Record<OfficialJsVersion, string> = {
  "5.9.3": "3ae902c92cc44dace175c0e69e13a4b0899f6983c6121d76b9ab8dd5795e7675",
  "6.0.3": "569177652966bd528c319171c7dd22860dbf72bde116cbc4f644f1d02bb12e39",
};

function identity(version: OfficialJsVersion) {
  const module = jsCandidates[version];
  if (module === undefined) throw new Error(`unsupported JS candidate ${version}`);
  const path = realpathSync(Bun.resolveSync(module, import.meta.dir));
  const digest = sha256(readFileSync(path));
  if (digest !== candidateDigests[version]) throw new Error(`installed TypeScript ${version} does not match the locked release`);
  return { module, version, path, sha256: digest };
}

// Each synchronous compiler call runs in its own bounded local process. A
// crash/deadline cannot erase prior or later rows. The child loads a pinned JS
// compiler package, not the reference runner bundle.
async function worker() {
  const payload = await Bun.stdin.json() as { input: OfficialJsProgramInput; mountFiles: JsMountFile[]; version: OfficialJsVersion; sha256: string; compareReference: boolean };
  const candidate = identity(payload.version);
  if (candidate.sha256 !== payload.sha256) throw new Error("candidate package changed before replay");
  const ts: JsCompiler = (await import(candidate.path)).default;
  if (ts.version !== candidate.version) throw new Error(`candidate returned version ${ts.version}, wanted ${candidate.version}`);
  const input = verifyOfficialJsProgramInput(payload.input);
  const referenceParser: JsCompiler = candidate.version === input.corpus ? ts : (await import(identity(input.corpus).path)).default;
  if (referenceParser.version !== input.corpus) throw new Error("wrong reference-version parser");
  const projection = jsReferenceProjectionGap(referenceParser, input);
  if (projection !== undefined) { console.log(JSON.stringify({ status: "uncovered", stage: "input", reason: projection })); return; }
  const mounts = lazyJsMounts(payload.mountFiles);
  const files = jsInputFiles(input, new Map());
  let result: JsCandidateRun;
  try { result = executeJsCandidate(ts, input, files, () => writeSync(2, CANDIDATE_STARTED), mounts,
    () => writeSync(2, CANDIDATE_RETURNED)); }
  catch (error) {
    if (error instanceof OfficialJsMountError) {
      console.log(JSON.stringify({ status: "uncovered", stage: "input", reason: error.message }));
      return;
    }
    console.error(error);
    process.exitCode = 2; // execution failure, distinct from worker setup
    return;
  }
  if (result.status !== "executed" || !("phases" in result) || !payload.compareReference) {
    console.log(JSON.stringify(result));
    return;
  }
  const reference = officialJsPhaseEvidence(input.phases, input);
  if (reference.status !== "observed") throw new Error("unverified reference phase passed replay boundary");
  let reason = jsReplayGap(input, reference, result.phases, files, mounts);
  let expected;
  let additionalPhaseComparison;
  if (!reason) try {
    const config = input.options.configFile && input.options.configDocument
      ? { path: input.options.configFile.fileName, text: input.options.configDocument.text } : undefined;
    const readVirtual = officialJsVfs(input, files, mounts).read;
    const diagnostics = (phase: Parameters<typeof jsPhaseDiagnostics>[0]) => jsPhaseDiagnostics(phase, input.vfsCwd, files, config, readVirtual);
    expected = diagnostics(reference.selection === "pre-plus-note" ? reference.pre! : reference.post);
    if (reference.selection !== "post" || result.phases.selection !== "post") {
      const comparePass = (before: Parameters<typeof jsPhaseDiagnostics>[0], after: Parameters<typeof jsPhaseDiagnostics>[0]) =>
        compareCase(input.id, diagnostics(before), diagnostics(after)).comparison;
      additionalPhaseComparison = {
        pre: reference.pre !== null && result.phases.pre !== null ? comparePass(reference.pre, result.phases.pre) : null,
        post: comparePass(reference.post, result.phases.post),
      };
    }
  } catch (error) { reason = `official diagnostic position unverified: ${String(error)}`; }
  console.log(JSON.stringify({ ...result, expected, reason, additionalPhaseComparison }));
}

function main() {
  const { values } = parseArgs({ args: process.argv.slice(2), options: {
    checkout: { type: "string" }, inventory: { type: "string" }, captures: { type: "string" }, out: { type: "string" },
    candidate: { type: "string" }, shard: { type: "string" }, limit: { type: "string" }, grep: { type: "string" }, id: { type: "string", multiple: true },
  } });
  const { checkout, inventory: inventoryPath, captures, out } = values;
  const limit = Number(values.limit ?? (values.shard === undefined ? 10 : 50));
  if (!checkout || !inventoryPath || !captures || !out || !Number.isSafeInteger(limit) || limit < 1 || limit > 50) {
    throw new Error("usage: official-js-candidate-replay.ts --checkout ROOT --inventory JSON --captures JSON --out DIR [--candidate 5.9.3|6.0.3] [--limit 1..50] [--grep REGEX] [--id ID]... | --shard INDEX/TOTAL");
  }
  const inventoryBytes = readFileSync(inventoryPath);
  const inventory = verifyOfficialJsInventory(JSON.parse(inventoryBytes.toString("utf8")));
  const version = inventory.authority.corpus.version as OfficialJsVersion;
  const candidate = identity((values.candidate ?? version) as OfficialJsVersion);
  const raw = read(captures);
  if (!Array.isArray(raw)) throw new Error("expected Program capture array");
  const byId = new Map(raw.filter((row) => row !== null && typeof row === "object").map((row) => [row.id, row]));
  const grep = values.grep === undefined ? undefined : new RegExp(values.grep);
  const ids = values.id === undefined ? undefined : new Set(values.id);
  if (values.shard !== undefined && (values.id !== undefined || values.grep !== undefined || values.limit !== undefined)) {
    throw new Error("--shard cannot be combined with --grep, --id or --limit");
  }
  const planned = values.shard === undefined ? inventory.entries : officialJsProgramShard(inventory.entries, values.shard);
  const plannedIds = new Set(planned.map(({ id }) => id));
  const reconciliation = reconcileOfficialJsProgram(inventory, raw, optional(`${captures}.gaps.json`), optional(`${captures}.errors.json`),
    values.shard === undefined ? undefined : plannedIds);
  const selected = reconciliation.records.filter((row) => row.inputCapture === "recorded" &&
    (grep === undefined || grep.test(row.id)) && (ids === undefined || ids.has(row.id))).slice(0, limit);
  const inputs = selected.map(({ id }) => verifyOfficialJsProgramInput(byId.get(id)));
  const reference = reconcileProgramReference(inputs, resolve(checkout), inventory);
  const referenceGaps = new Map(reference.stageGaps.map((gap) => [gap.id, gap]));
  const cases = new Map<string, CaseRecord & { coverage: CaseCoverage }>();
  const evidence: ({ id: string } & Record<string, unknown>)[] = [];
  const uncovered = (stage: UncoveredStage, reason: string, restored = false, executed = false): CaseCoverage =>
    ({ result: "uncovered", stage, reason, restored, executed });
  function skipped(id: string, coverage: CaseCoverage, evidenceRow?: object) {
    cases.set(id, { ...skipRecord(id, coverage.result === "uncovered" ? coverage.reason : coverage.result), coverage });
    if (evidenceRow !== undefined) evidence.push({ id, ...evidenceRow });
  }
  const checkedMounts = new Map<string, JsMountFile[] | string>();
  const runnerCheckout = realpathSync(checkout);
  for (const input of inputs) {
    const { id } = input;
    const phases = officialJsPhaseEvidence(input.phases, input);
    const gap = referenceGaps.get(id);
    const inputReason = gap?.stage === "input" ? gap.reason : jsCandidateInputGap(input);
    if (inputReason !== undefined) {
      skipped(id, uncovered("input", inputReason), { reference: input.reference, referencePhases: phases });
      continue;
    }
    const referenceReason = gap?.reason ?? (phases.status === "uncovered" ? phases.reason : undefined);
    const mountKey = canonicalJson(input.hostMounts);
    let mountFiles = checkedMounts.get(mountKey);
    if (mountFiles === undefined) {
      try { mountFiles = verifyJsMounts(input.hostMounts, runnerCheckout); }
      catch (error) { mountFiles = error instanceof Error ? error.message : String(error); }
      checkedMounts.set(mountKey, mountFiles);
    }
    if (typeof mountFiles === "string") {
      skipped(id, uncovered("input", mountFiles), { reference: input.reference, referencePhases: phases });
      continue;
    }
    const run = spawnSync(process.execPath, [import.meta.path, "--worker"], {
      input: JSON.stringify({ input, mountFiles, version: candidate.version, sha256: candidate.sha256,
        compareReference: referenceReason === undefined }),
      encoding: "utf8", timeout: 30_000, killSignal: "SIGKILL", maxBuffer: 32 * 1024 * 1024,
    });
    const { candidateStarted, candidateReturned, failure } = jsWorkerFailure(run);
    if (run.status !== 0 || run.error !== undefined) {
      const coverage: CaseCoverage = failure === undefined
        ? uncovered(candidateReturned ? "diagnostics" : "invocation", candidateReturned ? "worker stopped after the candidate returned, before reporting evidence"
          : candidateStarted ? "candidate worker did not return usable evidence" : "worker stopped before verifying input and invoking the candidate", candidateStarted, candidateStarted)
        : { result: failure.kind === "deadline" ? "timeout" : "crash", restored: true, executed: true };
      skipped(id, coverage, { reference: input.reference, referencePhases: phases,
        failure: { process: failure, signal: run.signal, exit: run.status, error: run.error?.message, stderr: run.stderr } });
      continue;
    }
    let row: JsCandidateRun & { expected?: Parameters<typeof compareCase>[1]; reason?: string;
      additionalPhaseComparison?: { pre: CaseRecord["comparison"]; post: CaseRecord["comparison"] } };
    try { row = JSON.parse(run.stdout); } catch (error) {
      skipped(id, uncovered(candidateStarted ? "diagnostics" : "invocation", `candidate worker returned no usable evidence: ${String(error)}`, candidateStarted, candidateStarted),
        { reference: input.reference, referencePhases: phases, stderr: run.stderr, stdout: run.stdout.slice(0, 4096) });
      continue;
    }
    evidence.push({ id, reference: input.reference, referencePhases: phases, candidate: row });
    if (row.status === "uncovered") { skipped(id, uncovered(row.stage, row.reason, row.stage !== "input")); continue; }
    if (row.reason === undefined && "actual" in row && referenceReason !== undefined) {
      const coverage = uncovered("reference", referenceReason, true, true);
      cases.set(id, { ...skipRecord(id, referenceReason), actual: row.actual, coverage });
      continue;
    }
    if (row.reason !== undefined || !("actual" in row) || row.expected === undefined) {
      skipped(id, uncovered("diagnostics", row.reason ?? "candidate diagnostics missing", true, true));
      continue;
    }
    const compared = compareCase(id, row.expected, row.actual, ["old-js-program"]);
    const extra = row.additionalPhaseComparison;
    if (extra?.post && compared.comparison) for (const profile of ["compatibility", "strict"] as const) {
      compared.comparison[profile] = combinedJsPhaseVerdict(compared.comparison[profile], extra.pre?.[profile], extra.post[profile]);
    }
    if (compared.comparison?.compatibility === "unknown") {
      const reason = "candidate diagnostics lack evidence needed for a compatibility verdict";
      cases.set(id, { ...skipRecord(id, reason), expected: row.expected, actual: row.actual, coverage: uncovered("diagnostics", reason, true, true) });
      continue;
    }
    cases.set(id, { ...compared, coverage: { restored: true, executed: true, result: "compared" } });
  }
  const details = reconciliation.records.map((row) => {
    const reason = row.inputCapture === "uncovered" ? row.reason : "not selected";
    return cases.get(row.id) ?? { ...skipRecord(row.id, reason),
      coverage: row.inputCapture === "uncovered" ? uncovered("input", reason) : uncovered("invocation", reason) };
  });
  const coverage = countCoverage(details.map((row) => row.coverage), values.shard === undefined ? reconciliation.officialInstances : null);
  if (values.shard !== undefined) coverage.officialShard = { id: values.shard, totalInstances: reconciliation.officialInstances };
  coverage.enumeratedCategories = inventory.authority.suites.map((name) => ({ name, instances: inventory.categories[name].instances }));
  const executionFailures = evidence.flatMap(({ id, failure }) => {
    const outcome = cases.get(id)?.coverage;
    if (outcome?.result !== "crash" && outcome?.result !== "timeout") return [];
    return [{ id, side: "candidate" as const, status: outcome.result, reason: JSON.stringify(failure) }];
  });
  const metrics = summarize([...cases.values()], { executionFailures, suite: "official-js-program", corpus: version, mode: "official", verdictEligible: false,
    adapter: "js-program-replay", expectationSource: "official-baseline", tscVersion: version,
    tscBin: join(resolve(checkout), "built/local/run.js"), selectedCases: inputs.length, generatedAt: new Date().toISOString(), coverage,
    tools: { runner: process.execPath, platform: `${process.platform}/${process.arch}`, candidate,
      reference: { version, path: join(resolve(checkout), "built/local/run.js"), sha256: reconciliation.runnerSha256 } },
  });
  for (const profile of ["compatibility", "strict"] as const) metrics.comparison[profile].fail += coverage.crashed + coverage.timedOut;
  const summary = { officialInventoryInstances: inventory.entries.length, inventorySha256: sha256(inventoryBytes),
    referenceRunnerSha256: reconciliation.runnerSha256, candidate: { version: candidate.version, sha256: candidate.sha256 },
    ...(values.shard === undefined ? {} : { shard: values.shard, planned: planned.length, plannedIdsSha256: sha256(JSON.stringify([...plannedIds])) }),
    selected: inputs.length, captured: reconciliation.inputCaptures, missingInput: reconciliation.inputGaps,
    notSelected: reconciliation.inputCaptures - inputs.length, coverage };
  mkdirSync(out, { recursive: true });
  const write = (name: string, value: unknown) => writeFileSync(join(out, name), `${JSON.stringify(value, null, 2)}\n`);
  write("metrics.json", metrics);
  write("details.json", [...cases.values()]);
  write("phases.json", { candidate, referenceRunnerSha256: reconciliation.runnerSha256,
    evidence: evidence.map((row) => ({ ...row, coverage: cases.get(row.id)?.coverage })) });
  const references = new Map(inventory.entries.map(({ id, reference, configuration }) => [id,
    { ...reference, diagnosticCount: configuration.execution?.diagnosticCount ?? null }]));
  write("scope.json", { ...summary, issues: reconciliation.issues, records: details.map(({ id, coverage }) =>
    ({ id, coverage, reference: references.get(id) })) });
  // Keep the human report bounded; the JSON scope/details account for every ID.
  writeReport({ md: join(out, "report.md") }, { metrics, details: [...cases.values()] }, {
    notes: [`官方范围 ${summary.officialInventoryInstances}；${values.shard === undefined ? "" : `本次分片 ${values.shard} 预定 ${planned.length}；`}未获输入 ${summary.missingInput}；已对账但未选中 ${summary.notSelected}。逐案见 scope.json。`,
      "同版本候选用于校准；保留阶段和 emit 记录，只对正式诊断评分，不比较输出流或产物字节。"],
  });
  console.log(JSON.stringify(summary, null, 2));
}

if (import.meta.main) {
  if (process.argv[2] === "--worker") await worker();
  else main();
}
