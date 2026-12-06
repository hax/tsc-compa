// Observe real, pinned tsctests Watch/BuildWatch invocations. A phase records
// the before/after VFS, file changes sent to the mock backend, official output and registered
// watches without implementing or replacing the official test. This is
// reference evidence only, not proof that a standalone external CLI replays
// these mock-backend timelines.
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { OFFICIAL_CLI_RUNNER_COMMIT } from "../src/official-cli-fixture.ts";
import { sha256 } from "../src/provenance.ts";
import { verifyCliInventory, type CliInventoryEvidence, type CliInventoryRecord } from "./official-cli-inventory.ts";
import watchLock from "../config/official-ts71-watch-reference.json" with { type: "json" };
import referenceLock from "../config/official-ts71-reference.json" with { type: "json" };

export type WatchRelease = "beta" | "rc";
const packagePath = "tsc/internal/execute/tsctests";
const baselineRoot = "tsc/testdata/baselines/reference";
const probeFile = fileURLToPath(new URL("./fixtures/official-ts71-watch-probe_test.go.txt", import.meta.url));
const evidenceRoot = (release: WatchRelease) => release === "rc" ? "../config/evidence/ts71rc/build-watch/" : "../config/evidence/ts71/";
const manifestFile = (release: WatchRelease) => fileURLToPath(new URL(
  release === "rc" ? `${evidenceRoot(release)}watch-invocations.jsonl` : "./fixtures/official-ts71-watch-invocations.jsonl", import.meta.url));
const watchPin = (release: WatchRelease) => release === "rc" ? watchLock.rc : watchLock.watch;
const runnerCommit = (release: WatchRelease) => release === "rc" ? referenceLock.rc.typescriptCommit : OFFICIAL_CLI_RUNNER_COMMIT;
const pinnedBaselines = (release: WatchRelease) => JSON.parse(readFileSync(new URL(`${evidenceRoot(release)}watch-baselines.json`, import.meta.url), "utf8")) as Record<string, string>;
const byteOrder = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const fail = (reason: string): never => { throw new Error(`Invalid Watch evidence: ${reason}`); };
const object = (value: unknown, field: string): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return fail(`${field} must be an object`);
  return value as Record<string, unknown>;
};
const string = (value: unknown, field: string): string => typeof value === "string" ? value : fail(`${field} must be a string`);
function replaceOnce(source: string, anchor: string, replacement: string): string {
  if (source.indexOf(anchor) < 0 || source.indexOf(anchor) !== source.lastIndexOf(anchor)) return fail(`official anchor changed: ${anchor}`);
  return source.replace(anchor, replacement);
}

export function instrumentWatchRunner(source: string): string {
  let hooked = replaceOnce(source, "sys := newTestSys(test, false)", "sys := newTestSys(test, false)\n\t\twatchEvidence := beginWatchObservation(t, test, sys, scenario)");
  hooked = replaceOnce(hooked, "result := test.executeCommand(ctx, sys, baselineBuilder, test.commandLineArgs)",
    `watchEvidence.phaseStart(-1, "initial", "initial-command", test.commandLineArgs, sys, nil)
\t\tresult := test.executeCommand(ctx, sys, baselineBuilder, test.commandLineArgs)
\t\tif watchEvidence != nil {
\t\t\twatchEvidence.commandCompleted(int(result.Status))
\t\t\twatchEvidence.WatcherCreated = result.Watcher != nil
\t\t}
\t\twatchEvidence.phaseEnd(sys, result.Watcher != nil)`);
  hooked = replaceOnce(hooked, "test.executeCommand(ctx, sys, baselineBuilder, commandLineArgs)",
    `watchEvidence.phaseStart(index, do.caption, "new-command", commandLineArgs, sys, nil)
\t\t\t\t\tcommandResult := test.executeCommand(ctx, sys, baselineBuilder, commandLineArgs)
\t\t\t\t\twatchEvidence.commandCompleted(int(commandResult.Status))`);
  hooked = replaceOnce(hooked, "sys.mockWatchBackend.SendChangedPaths(changedPaths)",
    `watchEvidence.phaseStart(index, do.caption, "watch-cycle", nil, sys, changedPaths)
\t\t\t\t\tsys.mockWatchBackend.SendChangedPaths(changedPaths)`);
  const cycle = hooked.includes("result.Watcher.DoCycle(ctx)\n\t\t\t\t}\n") ? "result.Watcher.DoCycle(ctx)\n\t\t\t\t}\n" : "result.Watcher.DoCycle()\n\t\t\t\t}\n";
  hooked = replaceOnce(hooked, cycle, `${cycle}\t\t\t\twatchEvidence.phaseEnd(sys, result.Watcher != nil)\n`);
  return replaceOnce(hooked, "\t\tbaseline.Run(t,", "\t\twatchEvidence.finish(baselineBuilder.String())\n\t\tbaseline.Run(t,");
}

function assertEvidence(value: unknown): asserts value is WatchObservation[] {
  if (!Array.isArray(value)) fail("expected an array of observations");
  for (const row of value as unknown[]) {
    if (typeof row !== "object" || row === null) fail("observation is not an object");
    const item = row as Record<string, unknown>;
    if (typeof item.id !== "string" || !item.id || typeof item.baselinePath !== "string" ||
        !/^(tscWatch|tsbuildWatch)\/.+\.js$/.test(item.baselinePath) || item.baselinePath.split("/").some((p) => !p || p === "." || p === "..") ||
        typeof item.baselineSha256 !== "string" || !/^[a-f0-9]{64}$/.test(item.baselineSha256) ||
        typeof item.cwd !== "string" || !item.cwd || typeof item.caseSensitive !== "boolean" ||
        typeof item.tty !== "boolean" || typeof item.watcherCreated !== "boolean" ||
        typeof item.windowsRoot !== "string" ||
        !(item.env === null || (typeof item.env === "object" && !Array.isArray(item.env) && Object.values(item.env).every((v) => typeof v === "string"))) ||
        !Array.isArray(item.phases) || item.phases.length === 0) fail(`invalid invocation ${String(item.id)}`);
    for (const [index, p] of (item.phases as WatchPhase[]).entries()) {
      const operation = index === 0 ? "initial-command" : item.watcherCreated ? "watch-cycle" : "new-command";
      if (typeof p !== "object" || p === null || p.operation !== operation || p.index !== index - 1 || typeof p.caption !== "string" || !p.caption ||
          !(p.args === null || (Array.isArray(p.args) && p.args.every((v) => typeof v === "string"))) ||
          (operation === "watch-cycle" ? p.args !== null || p.exitStatus !== null :
            typeof p.exitStatus !== "number" || !Number.isSafeInteger(p.exitStatus) || p.exitStatus < 0) ||
          (operation !== "watch-cycle" && Array.isArray(p.changes) && p.changes.length !== 0) ||
          typeof p.output !== "string" || typeof p.registrations !== "string" || !Array.isArray(p.changes) ||
          p.changes.some((c) => typeof c?.Path !== "string" || !c.Path || typeof c.Deleted !== "boolean")) fail(`invalid phase ${item.id}[${index}]`);
      for (const snapshot of [p.before, p.after]) {
        if (!Array.isArray(snapshot) || snapshot.some((f, i) => typeof f?.path !== "string" || !f.path ||
          (f.kind !== "file" && f.kind !== "symlink") || !/^[a-f0-9]{64}$/.test(f.sha256) ||
          (i > 0 && byteOrder(snapshot[i - 1]!.path, f.path) >= 0))) fail(`invalid snapshot ${item.id}[${index}]`);
      }
    }
  }
}

type WatchFile = { path: string; kind: "file" | "symlink"; sha256: string };
type WatchPhase = { index: number; caption: string; operation: "initial-command" | "new-command" | "watch-cycle";
  args: string[] | null; exitStatus: number | null; changes: { Path: string; Deleted: boolean }[];
  before: WatchFile[]; after: WatchFile[]; output: string; registrations: string };
type WatchObservation = { id: string; baselinePath: string; baselineSha256: string; cwd: string; caseSensitive: boolean; tty: boolean;
  env: Record<string, string> | null; windowsRoot: string; watcherCreated: boolean; phases: WatchPhase[] };

export function readWatchCapture(value: unknown) {
  if (typeof value !== "object" || value === null || !("observations" in value) || !("contents" in value) ||
      typeof value.contents !== "object" || value.contents === null || Array.isArray(value.contents)) return fail("missing observations or content table");
  const observations = value.observations;
  assertEvidence(observations);
  const referenced = new Set(observations.flatMap((row) => row.phases.flatMap((phase) =>
    [...phase.before, ...phase.after].map((file) => file.sha256))));
  const contents = value.contents as Record<string, unknown>;
  for (const [digest, encoded] of Object.entries(contents)) {
    if (!referenced.has(digest) || typeof encoded !== "string") return fail(`unexpected content entry: ${digest}`);
    const bytes = Buffer.from(encoded, "base64");
    if (bytes.toString("base64") !== encoded || sha256(bytes) !== digest) return fail(`content hash mismatch: ${digest}`);
    referenced.delete(digest);
  }
  if (referenced.size > 0) return fail(`missing content: ${[...referenced][0]}`);
  return { observations, contents };
}

type WatchInvocation = Pick<CliInventoryRecord, "id" | "baseline" | "scenario" | "baselineId" | "cwd" |
  "args" | "edits" | "envKeys" | "outputIsTTY" | "ignoreCase" | "windowsStyleRoot">;

function watchManifest(inventory: CliInventoryEvidence, release: WatchRelease = "beta") {
  if (inventory.runnerCommit !== runnerCommit(release)) fail(`inventory commit is not the pinned ${release} runner`);
  const bytes = readFileSync(manifestFile(release), "utf8");
  const pinned = bytes.trimEnd().split("\n").map((line) => JSON.parse(line) as WatchInvocation);
  const rows = inventory.records.filter((entry) => entry.kind === "watch").sort((a, b) => byteOrder(a.id, b.id));
  const expected = watchPin(release).officialInstances;
  if (pinned.length !== expected || rows.length !== pinned.length || new Set(pinned.map(({ id }) => id)).size !== pinned.length) {
    return fail(`expected all ${expected} pinned ${release} Watch invocations, got ${rows.length}`);
  }
  for (const [index, row] of rows.entries()) {
    const wanted = pinned[index]!;
    for (const field of Object.keys(wanted) as (keyof WatchInvocation)[]) {
      if (JSON.stringify(wanted[field]) !== JSON.stringify(row[field])) return fail(`pinned Watch inventory differs at ${wanted.id}: ${field}`);
    }
  }
  return { rows, sha256: sha256(bytes) };
}

export function runWatchReconciliation(inventory: CliInventoryEvidence, observed: unknown,
  reference: (path: string) => string | null, filter: boolean, release: WatchRelease = "beta") {
  const manifest = watchManifest(inventory, release);
  const report = reconcileWatchObservations({ ...inventory, records: manifest.rows }, observed, reference);
  const issues = [...report.issues];
  if (filter && report.referenceObserved === 0) issues.push("filter matched no official Watch invocation");
  return { ...report, issues, manifestSha256: manifest.sha256,
    success: issues.length === 0 && (filter || report.referenceMatched === report.officialInstances) };
}

export function retainedWatchContents(observations: readonly WatchObservation[], contents: Readonly<Record<string, unknown>>) {
  const hashes = new Set(observations.flatMap((row) => row.phases.flatMap((phase) =>
    [...phase.before, ...phase.after].map((file) => file.sha256))));
  return Object.fromEntries([...hashes].map((digest) => [digest, contents[digest]]));
}

export function reconcileWatchObservations(inventory: CliInventoryEvidence, observed: unknown, reference: (path: string) => string | null) {
  assertEvidence(observed);
  const expected = new Map(inventory.records.filter((row) => row.kind === "watch").map((row) => [row.id, row]));
  const seen = new Map<string, WatchObservation>();
  const issues: string[] = [];
  const duplicate = new Set<string>();
  for (const row of observed) {
    if (!expected.has(row.id)) { issues.push(`unexpected Watch invocation: ${row.id}`); continue; }
    if (seen.has(row.id)) { duplicate.add(row.id); issues.push(`duplicate Watch invocation: ${row.id}`); continue; }
    seen.set(row.id, row);
  }
  const candidateGap = { status: "uncovered", reason: "candidate watch lifecycle and mock file events have not been replayed" } as const;
  const records = [...expected.values()].map((entry) => {
    const observation = seen.get(entry.id);
    if (!observation || duplicate.has(entry.id)) return { id: entry.id, reference: "uncovered" as const,
      reason: duplicate.has(entry.id) ? "duplicate reference observation" : "missing reference observation", candidate: candidateGap };
    const reject = (reason: string) => {
      issues.push(`${entry.id}: ${reason}`);
      return { id: entry.id, reference: "uncovered" as const, reason, candidate: candidateGap };
    };
    const refPath = `${entry.baseline}/${entry.scenario}/${entry.baselineId.slice(entry.baseline.length + 1).replaceAll(" ", "-")}.js`;
    if (observation.baselinePath !== refPath || observation.phases.length !== entry.edits + 1 || observation.phases[0]!.changes.length !== 0 ||
        JSON.stringify(observation.phases[0]!.args) !== JSON.stringify(entry.args) ||
        JSON.stringify(Object.keys(observation.env ?? {}).sort(byteOrder)) !== JSON.stringify([...entry.envKeys].sort(byteOrder)) ||
        observation.caseSensitive === entry.ignoreCase || observation.windowsRoot !== entry.windowsStyleRoot ||
        observation.cwd !== (entry.cwd || "/home/src/workspaces/project")) {
      return reject("observation disagrees with independent invocation inventory");
    }
    // The pinned TestSys defaults to TTY=true. The inventory boolean only says
    // whether an explicit override exists, not its value; don't infer that value.
    if (entry.outputIsTTY || !observation.tty) return reject("effective TTY cannot be corroborated by the invocation inventory");
    const trusted = reference(refPath);
    if (trusted === null || trusted !== observation.baselineSha256) return reject(
      trusted === null ? "missing pinned baseline" : "official execution did not match the pinned baseline");
    return { id: entry.id, reference: "baseline-matched" as const, observation, candidate: candidateGap };
  });
  return { scope: "baseline-backed tsctests tscInput.run watch and build-watch invocations", runnerCommit: inventory.runnerCommit, officialInstances: records.length,
    referenceObserved: seen.size,
    referenceMatched: records.filter((row) => row.reference === "baseline-matched").length,
    candidateExecuted: 0, compared: 0, coverageComplete: false,
    candidateGap: "候选尚未重现官方模拟文件事件、构建周期及注册 watcher 行为。", issues, records };
}

type HistoricalInput = {
  compressedBytes: Uint8Array;
  manifestBytes: Uint8Array;
  probeBytes: Uint8Array;
  runnerBytes: Uint8Array;
  testMainBytes: Uint8Array;
};

/** The only parsing entry point. Compressed and decompressed bytes are both
 * checked against the repository lock before the JSON is read. */
export function verifyHistoricalWatchEvidence(input: HistoricalInput, options: { reference?: (path: string) => string | null } = {}, release: WatchRelease = "beta") {
  const pin = watchPin(release);
  const baselines = pinnedBaselines(release);
  const reference = options.reference ?? ((path: string) => baselines[path] ?? null);
  if (sha256(input.compressedBytes) !== pin.compressedSha256) return fail("compressed historical evidence SHA-256 differs from the repository lock");
  const raw = gunzipSync(input.compressedBytes, { maxOutputLength: 64 * 1024 * 1024 });
  if (sha256(raw) !== pin.evidenceSha256) return fail("historical evidence SHA-256 differs from the repository lock");
  const value = object(JSON.parse(Buffer.from(raw).toString("utf8")), "historical evidence");
  if (value.schema !== pin.schema || value.version !== pin.version || value.runnerCommit !== runnerCommit(release) ||
      value.candidateExecuted !== 0 || value.compared !== 0 || value.coverageComplete !== false ||
      value.officialInstances !== pin.officialInstances || !Array.isArray(value.records) || !Array.isArray(value.issues)) {
    return fail("historical evidence has an unexpected schema or official scope");
  }
  if ((value.records as unknown[]).length !== pin.officialInstances || (value.issues as unknown[]).length !== 0) {
    return fail(`historical evidence does not retain all ${pin.officialInstances} official Watch invocations`);
  }
  const authority = object(value.authority, "historical authority");
  if (!exactAuthorityKeys(authority)) return fail("historical authority has unexpected or missing fields");
  const expectedAuthority = { inventorySha256: pin.inventorySha256, runnerSha256: pin.runnerSha256,
    testMainSha256: pin.testMainSha256, probeSha256: pin.probeSha256, filter: null };
  for (const [field, expected] of Object.entries(expectedAuthority)) {
    const actual = field === "filter" ? authority.filter : string(authority[field], `historical authority.${field}`);
    if (actual !== expected) fail(`historical authority.${field} differs from the repository lock`);
  }
  if (release === "rc" && (value.success !== true || value.referenceObserved !== pin.officialInstances || value.manifestSha256 !== pin.manifestSha256)) {
    fail("RC Watch evidence does not establish complete manifest-backed reconciliation");
  }
  const topLevelKeys = "schema version scope runnerCommit officialInstances referenceMatched candidateExecuted compared coverageComplete candidateGap issues records contents authority" +
    (release === "rc" ? " referenceObserved manifestSha256 success" : "");
  if (!exactKeys(value, topLevelKeys)) fail("historical evidence has unexpected or missing top-level fields");
  if (sha256(input.manifestBytes) !== pin.manifestSha256) fail("pinned Watch manifest SHA-256 differs from the repository lock");
  if (sha256(input.runnerBytes) !== pin.runnerSha256) fail("historical runner SHA-256 does not match the pinned git object");
  if (sha256(input.testMainBytes) !== pin.testMainSha256) fail("historical testMain SHA-256 does not match the pinned git object");
  if (sha256(input.probeBytes) !== pin.probeSha256) fail("historical probe SHA-256 does not match the checked-in probe");
  if (sha256(readFileSync(new URL(`${evidenceRoot(release)}watch-baselines.json`, import.meta.url))) !== pin.baselineMapSha256) {
    fail("pinned Watch baseline map SHA-256 differs from the repository lock");
  }
  const manifestRows = Buffer.from(input.manifestBytes).toString("utf8").trimEnd().split("\n")
    .map((line) => object(JSON.parse(line), "pinned Watch invocation") as WatchInvocation);
  if (manifestRows.length !== pin.officialInstances) return fail(`pinned Watch manifest does not contain ${pin.officialInstances} invocations`);
  const manifestIds = manifestRows.map(({ id }) => id).sort(byteOrder);
  if (sha256(JSON.stringify(manifestIds)) !== pin.idsSha256) fail("pinned Watch manifest ID list differs from the repository lock");
  const recordIds = (value.records as unknown[]).map((entry, index) => string(object(entry, `historical records[${index}]`).id, `historical records[${index}].id`));
  if (JSON.stringify([...recordIds].sort(byteOrder)) !== JSON.stringify(manifestIds)) {
    fail("historical evidence record IDs do not exactly match the pinned Watch manifest");
  }
  const manifest: CliInventoryEvidence = { runnerCommit: runnerCommit(release) as typeof OFFICIAL_CLI_RUNNER_COMMIT,
    records: manifestRows.map((row) => ({ kind: "watch", ...row })) as CliInventoryRecord[], captured: [] };
  const contents = object(value.contents, "historical contents");
  const observations = (value.records as unknown[]).map((entry: unknown, index: number) => {
    const row = object(entry, `historical records[${index}]`);
    const id = string(row.id, `historical records[${index}].id`);
    if (row.reference !== "baseline-matched") fail(`${id} is not a matched historical observation`);
    const observation = object(row.observation, `${id}.observation`);
    if (observation.id !== id) fail(`${id} outer record ID differs from observation.id`);
    return observation as WatchObservation;
  });
  const capture = readWatchCapture({ observations, contents });
  const report = reconcileWatchObservations(manifest, capture.observations, reference);
  const phases = report.records.reduce((n, row) => n + (row.observation?.phases.length ?? 0), 0);
  if (report.issues.length !== 0 || report.referenceMatched !== pin.officialInstances ||
      report.referenceObserved !== pin.officialInstances || phases !== pin.phases) {
    return fail(`historical Watch evidence failed reconciliation: ${report.issues.join("; ") || "count mismatch"}`);
  }
  return { ...report, phases, contents: capture.contents, source: release === "rc" ? "local-official-go-runner" as const : "historical-read-only" as const,
    authority: { inventorySha256: pin.inventorySha256, runnerSha256: pin.runnerSha256,
      testMainSha256: pin.testMainSha256, probeSha256: pin.probeSha256, filter: null } };
}

/** Read a checked-in observation, with no Go build or upstream writes. */
export function readPinnedWatchEvidence(release: WatchRelease = "beta") {
  return verifyHistoricalWatchEvidence({
    compressedBytes: readFileSync(new URL(`${evidenceRoot(release)}watch-exact-phases.json.gz`, import.meta.url)),
    manifestBytes: readFileSync(manifestFile(release)),
    probeBytes: readFileSync(probeFile),
    runnerBytes: readFileSync(new URL(`${evidenceRoot(release)}watch-runner.go`, import.meta.url)),
    testMainBytes: readFileSync(new URL(`${evidenceRoot(release)}watch-testmain_test.go`, import.meta.url)),
  }, {}, release);
}

function exactAuthorityKeys(value: Record<string, unknown>): boolean {
  const expected = ["filter", "inventorySha256", "probeSha256", "runnerSha256", "testMainSha256"];
  return Object.keys(value).length === expected.length && Object.keys(value).every((key) => expected.includes(key));
}

function exactKeys(value: Record<string, unknown>, keys: string): boolean {
  const expected = new Set(keys.split(" "));
  return Object.keys(value).length === expected.size && Object.keys(value).every((key) => expected.has(key));
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  let release: WatchRelease = "beta";
  const releaseFlag = args.indexOf("--release");
  if (releaseFlag >= 0) {
    const value = args[releaseFlag + 1];
    if (value !== "beta" && value !== "rc") throw new Error("--release must be beta or rc");
    release = value;
    args.splice(releaseFlag, 2);
  }
  const command = args[0];
  if (command === "verify-history") {
    const [checkoutArg, extra] = args.slice(1);
    if (!checkoutArg || extra !== undefined) throw new Error("Usage: official-ts71-watch.ts verify-history <pinned-checkout> [--release beta|rc]");
    // Local audit mode: use the real pinned git objects and baselines.
    const checkout = realpathSync.native(resolve(checkoutArg));
    const commit = runnerCommit(release);
    const git = (...gitArgs: string[]) => execFileSync("git", ["-C", checkout, ...gitArgs], { maxBuffer: 8 * 1024 * 1024 });
    if (git("rev-parse", "HEAD").toString().trim() !== commit) fail("wrong checkout");
    if (git("status", "--porcelain", "--untracked-files=normal", "--", "tsc").length !== 0) fail("official checkout has tracked changes");
    const gitShow = (rel: string) => git("show", `${commit}:${rel}`);
    const report = verifyHistoricalWatchEvidence({
      compressedBytes: readFileSync(new URL(`${evidenceRoot(release)}watch-exact-phases.json.gz`, import.meta.url)),
      manifestBytes: readFileSync(manifestFile(release)),
      probeBytes: readFileSync(probeFile),
      runnerBytes: gitShow(`${packagePath}/runner.go`),
      testMainBytes: gitShow(`${packagePath}/testmain_test.go`),
    }, { reference: (name: string) => {
      try { return sha256(gitShow(`${baselineRoot}/${name}`)); }
      catch (error) {
        if (typeof error === "object" && error !== null && "stderr" in error &&
            /does not exist in|exists on disk, but not in/.test(String(error.stderr))) return null;
        throw error;
      }
    } }, release);
    console.log(JSON.stringify({ verified: true, release, source: report.source, officialInstances: report.officialInstances,
      referenceMatched: report.referenceMatched, phases: report.phases, candidateExecuted: 0, compared: 0,
      coverageComplete: false, inventorySha256: report.authority.inventorySha256,
      compressedSha256: watchPin(release).compressedSha256 }));
    process.exit(0);
  }
  const [checkoutArg, inventoryPath, outputPath, pattern, extra] = args;
  if (!checkoutArg || !inventoryPath || !outputPath || extra !== undefined) throw new Error("Usage: official-ts71-watch.ts <pinned-checkout> <cli-inventory> <report> [Go -run pattern] [--release beta|rc]");
  const checkout = realpathSync.native(resolve(checkoutArg));
  const commit = runnerCommit(release);
  const git = (...gitArgs: string[]) => execFileSync("git", ["-C", checkout, ...gitArgs], { maxBuffer: 8 * 1024 * 1024 });
  if (git("rev-parse", "HEAD").toString().trim() !== commit) fail("wrong checkout");
  if (git("status", "--porcelain", "--untracked-files=normal", "--", "tsc").length !== 0) fail("official checkout has tracked changes");
  const inventoryBytes = readFileSync(inventoryPath);
  if (release === "rc" && sha256(inventoryBytes) !== watchLock.rc.inventorySha256) fail("RC Watch inventory differs from the repository lock");
  const inventory = release === "rc" ? JSON.parse(inventoryBytes.toString("utf8")) as CliInventoryEvidence : verifyCliInventory(JSON.parse(inventoryBytes.toString("utf8")));
  watchManifest(inventory, release); // Reject incomplete or substituted input before building the probe.
  const tmp = mkdtempSync(join(tmpdir(), "tsc-watch-probe-"));
  try {
    const fromGit = (name: string) => git("show", `${commit}:${name}`);
    const runner = fromGit(`${packagePath}/runner.go`);
    const testMain = fromGit(`${packagePath}/testmain_test.go`);
    const probe = readFileSync(probeFile);
    const sources: Array<[string, string | Buffer]> = [
      ["runner.go", instrumentWatchRunner(runner.toString("utf8"))],
      ["testmain_test.go", replaceOnce(testMain.toString("utf8"), "\tm.Run()", "\tm.Run()\n\twriteWatchEvidence()")],
      ["zz_watch_evidence_test.go", probe],
    ];
    const overlay = { Replace: Object.fromEntries(sources.map(([name, content]) => {
      const path = join(tmp, name);
      writeFileSync(path, content);
      return [join(checkout, packagePath, name), path];
    })) };
    const overlayPath = join(tmp, "overlay.json");
    writeFileSync(overlayPath, JSON.stringify(overlay));
    const rawPath = join(tmp, "watch.json");
    const env: NodeJS.ProcessEnv = { ...process.env, GOPROXY: "off", GOTOOLCHAIN: "local", GOWORK: "off", TSC_WATCH_EVIDENCE: rawPath };
    // Keep inherited flags/test tracking from changing which reference tests run
    // or writing a side report into a caller-provided directory.
    delete env.GOFLAGS;
    delete env.TSGO_BASELINE_TRACKING_DIR;
    const proc = spawn(process.env.GO_BIN ?? "go", ["test", `-overlay=${overlayPath}`, "./internal/execute/tsctests", "-count=1", "-timeout=4m",
      ...(pattern ? ["-run", pattern] : [])], { cwd: join(checkout, "tsc"), env, stdio: "inherit" });
    const exit = await new Promise<number | null>((ok, reject) => { proc.once("error", reject); proc.once("exit", ok); });
    if (exit !== 0) fail(`official runner failed (${exit})`);
    const capture = readWatchCapture(JSON.parse(readFileSync(rawPath, "utf8")));
    const baselineHashes = new Map<string, string>();
    const report = runWatchReconciliation(inventory, capture.observations, (name) => {
      const path = `${baselineRoot}/${name}`;
      try {
        const digest = sha256(fromGit(path));
        baselineHashes.set(name, digest);
        return digest;
      } catch (error) {
        if (typeof error === "object" && error !== null && "stderr" in error && /does not exist in|exists on disk, but not in/.test(String(error.stderr))) return null;
        throw error;
      }
    }, Boolean(pattern), release);
    const observations = report.records.flatMap((row) => row.reference === "baseline-matched" ? [row.observation] : []);
    const outputDirectory = dirname(resolve(outputPath));
    mkdirSync(outputDirectory, { recursive: true });
    writeFileSync(outputPath, JSON.stringify({ schema: "tsc-compa-official-ts71-watch", version: 1, ...report, contents: retainedWatchContents(observations, capture.contents), authority: {
      inventorySha256: sha256(inventoryBytes), runnerSha256: sha256(runner), testMainSha256: sha256(testMain), probeSha256: sha256(probe), filter: pattern ?? null,
    } }, null, 2));
    if (release === "rc" && !pattern) {
      writeFileSync(join(outputDirectory, "watch-baselines.json"), `${JSON.stringify(Object.fromEntries([...baselineHashes].sort(([a], [b]) => byteOrder(a, b))), null, 2)}\n`);
      writeFileSync(join(outputDirectory, "watch-runner.go"), runner);
      writeFileSync(join(outputDirectory, "watch-testmain_test.go"), testMain);
    }
    console.log(JSON.stringify({ release, officialInstances: report.officialInstances, referenceMatched: report.referenceMatched, issues: report.issues }));
    if (!report.success) process.exitCode = 1;
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}
