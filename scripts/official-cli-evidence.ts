import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { OFFICIAL_CLI_RELEASES } from "../src/official-cli-fixture.ts";
import { sha256 } from "../src/provenance.ts";
import { summarizeCliInventory, verifyCliInventory, type CliInventorySummary } from "./official-cli-inventory.ts";

const LOCK_URL = new URL("../config/official-ts71-cli-rc-reference.json", import.meta.url);
const INVENTORY_URL = new URL("../config/evidence/ts71rc/cli/inventory.json.gz", import.meta.url);
const COLD_PINS_URL = new URL("../config/official-ts71-cli-rc-cold-incremental.json", import.meta.url);
const EVIDENCE_DIRECTORY_URL = new URL("../config/evidence/ts71rc/cli/", import.meta.url);

export interface RcCliReplaySummary {
  records: number;
  restored: number;
  executed: number;
  diagnosticCompared: number;
  diagnosticPass: number;
  diagnosticFail: number;
  typecheckCompared: number;
  typecheckPass: number;
  typecheckFail: number;
  commandOnly: number;
  commandDiagnosticCompared: number;
  runnerOnly: number;
  publicInterfaceGap: number;
}

export interface RcCliReferenceLock {
  schema: "tsc-compa-official-cli-rc-reference";
  version: 1;
  release: "rc";
  runnerCommit: string;
  typescriptVersion: string;
  provenance: { kind: "local-official-go-runner"; goVersion: string; platform: string; actionsRun: null };
  inventory: {
    path: string;
    rawSha256: string;
    compressedSha256: string;
    probeSha256: string;
    probeTemplateSha256: string;
    sources: readonly { path: string; sha256: string }[];
    summary: CliInventorySummary;
  };
  coldIncremental: { path: string; sha256: string; pins: number };
  replay?: {
    dispositions: { path: string; sha256: string };
    coldReceipts: { path: string; sha256: string; count: number };
    notComparable: { path: string; sha256: string; count: number };
    details: { path: string; rawSha256: string; compressedSha256: string };
    summary: RcCliReplaySummary;
    comparison: { compatibility: unknown; strict: unknown };
    observedOutput: { path: string; sha256: string; count: number };
    resolutionTrace: { path: string; sha256: string; count: number; matched: number };
    candidate: { version: string; wrapperSha256: string; nativeSha256: string; fixtureManifestSha256: string };
  };
}

function readJson(path: string | URL): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

function object(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`${field} must be an object`);
  return value as Record<string, unknown>;
}

function hash(value: unknown, field: string): string {
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/.test(value)) throw new Error(`${field} must be a lowercase SHA-256`);
  return value;
}

function string(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length === 0) throw new Error(`${field} must be a non-empty string`);
  return value;
}

function verifyLock(value: unknown): RcCliReferenceLock {
  const root = object(value, "RC CLI reference");
  const pinned = OFFICIAL_CLI_RELEASES.rc;
  if (root.schema !== "tsc-compa-official-cli-rc-reference" || root.version !== 1 || root.release !== "rc" ||
      root.runnerCommit !== pinned.officialCorpusCommit || root.typescriptVersion !== pinned.npmVersion) {
    throw new Error("RC CLI reference identity does not match the pinned release");
  }
  const inventory = object(root.inventory, "inventory");
  const cold = object(root.coldIncremental, "coldIncremental");
  hash(inventory.rawSha256, "inventory.rawSha256");
  hash(inventory.compressedSha256, "inventory.compressedSha256");
  hash(inventory.probeSha256, "inventory.probeSha256");
  hash(inventory.probeTemplateSha256, "inventory.probeTemplateSha256");
  hash(cold.sha256, "coldIncremental.sha256");
  return root as unknown as RcCliReferenceLock;
}

export function loadRcCliReference() {
  const lock = verifyLock(readJson(LOCK_URL));
  const compressed = readFileSync(INVENTORY_URL);
  if (sha256(compressed) !== lock.inventory.compressedSha256) throw new Error("RC CLI compressed inventory hash differs from its lock");
  const raw = gunzipSync(compressed, { maxOutputLength: 64 * 1024 * 1024 });
  if (sha256(raw) !== lock.inventory.rawSha256) throw new Error("RC CLI raw inventory hash differs from its lock");
  const inventory = verifyCliInventory(JSON.parse(raw.toString("utf8")), "rc");
  if (inventory.probeSha256 !== lock.inventory.probeSha256 || inventory.probeTemplateSha256 !== lock.inventory.probeTemplateSha256 ||
      JSON.stringify(inventory.sources) !== JSON.stringify(lock.inventory.sources) ||
      JSON.stringify(summarizeCliInventory(inventory)) !== JSON.stringify(lock.inventory.summary)) {
    throw new Error("RC CLI inventory metadata or summary differs from its lock");
  }
  const coldBytes = readFileSync(COLD_PINS_URL);
  if (sha256(coldBytes) !== lock.coldIncremental.sha256) throw new Error("RC CLI cold-incremental pins differ from their lock");
  const cold = object(readJson(COLD_PINS_URL), "coldIncremental");
  if (Object.keys(cold).length !== lock.coldIncremental.pins) throw new Error("RC CLI cold-incremental pin count differs from its lock");
  if (lock.replay !== undefined) {
    for (const [name, expected] of [["dispositions", lock.replay.dispositions], ["cold receipts", lock.replay.coldReceipts],
      ["not-comparable", lock.replay.notComparable], ["observed output", lock.replay.observedOutput], ["resolution traces", lock.replay.resolutionTrace]] as const) {
      const bytes = readFileSync(new URL(`../${expected.path}`, import.meta.url));
      if (sha256(bytes) !== expected.sha256) throw new Error(`RC CLI ${name} evidence differs from its lock`);
    }
    const detailsCompressed = readFileSync(new URL(`../${lock.replay.details.path}`, import.meta.url));
    if (sha256(detailsCompressed) !== lock.replay.details.compressedSha256 ||
        sha256(gunzipSync(detailsCompressed, { maxOutputLength: 64 * 1024 * 1024 })) !== lock.replay.details.rawSha256) {
      throw new Error("RC CLI replay details differ from their lock");
    }
    const dispositions = object(readJson(new URL(`../${lock.replay.dispositions.path}`, import.meta.url)), "dispositions");
    if (JSON.stringify(dispositions.summary) !== JSON.stringify(lock.replay.summary)) throw new Error("RC CLI replay summary differs from its lock");
  }
  return { lock, inventory, raw, compressed };
}

function replayEvidence(inventoryRaw: Uint8Array, directory: string) {
  const dispositionsBytes = readFileSync(resolve(directory, "dispositions.json"));
  const dispositions = object(JSON.parse(dispositionsBytes.toString("utf8")), "dispositions");
  if (dispositions.runnerCommit !== OFFICIAL_CLI_RELEASES.rc.officialCorpusCommit || dispositions.inventorySha256 !== sha256(inventoryRaw)) {
    throw new Error("RC CLI replay does not belong to this inventory");
  }
  const summary = object(dispositions.summary, "dispositions.summary");
  if (summary.records !== lockSummaryRecords(inventoryRaw)) throw new Error("RC CLI replay denominator differs from the inventory");
  const coldValue = JSON.parse(readFileSync(resolve(directory, "cold-incremental.json"), "utf8")) as unknown;
  if (!Array.isArray(coldValue)) throw new Error("RC CLI cold receipts must be an array");
  const cold = coldValue.map((value, index) => {
    const entry = object(value, `cold[${index}]`);
    const version = string(entry.version, `cold[${index}].version`);
    if (version !== OFFICIAL_CLI_RELEASES.rc.npmVersion) throw new Error(`cold[${index}] has a non-RC build-info version`);
    return { id: string(entry.id, `cold[${index}].id`), path: string(entry.path, `cold[${index}].path`),
      sha256: hash(entry.sha256, `cold[${index}].sha256`), version };
  });
  const coldBytes = Buffer.from(`${JSON.stringify(cold, null, 2)}\n`);
  const notComparableBytes = readFileSync(resolve(directory, "not-comparable.json"));
  const notComparable = object(JSON.parse(notComparableBytes.toString("utf8")), "notComparable");
  const detailsBytes = readFileSync(resolve(directory, "details.json"));
  const observedBytes = readFileSync(resolve(directory, "observed-output.json"));
  const observed = object(JSON.parse(observedBytes.toString("utf8")), "observed-output");
  const resolutionBytes = readFileSync(resolve(directory, "resolution-trace.json"));
  const resolution = JSON.parse(resolutionBytes.toString("utf8")) as { sameResolutions?: unknown }[];
  if (!Array.isArray(resolution)) throw new Error("RC CLI resolution traces must be an array");
  const metrics = object(readJson(resolve(directory, "metrics.json")), "metrics");
  const meta = object(metrics.meta, "metrics.meta");
  const coverage = object(meta.coverage, "metrics.meta.coverage");
  const comparison = object(metrics.comparison, "metrics.comparison");
  const compatibility = object(comparison.compatibility, "metrics.comparison.compatibility");
  if (coverage.restored !== summary.restored || coverage.executed !== summary.executed ||
      coverage.compared !== summary.diagnosticCompared || compatibility.pass !== summary.diagnosticPass || compatibility.fail !== summary.diagnosticFail) {
    throw new Error("RC CLI metrics and dispositions disagree");
  }
  const candidate = object(object(meta.tools, "metrics.meta.tools").candidate, "candidate");
  const native = object(candidate.native, "candidate.native");
  const fixture = object(candidate.fixtureLibs, "candidate.fixtureLibs");
  if (candidate.version !== OFFICIAL_CLI_RELEASES.rc.npmVersion) throw new Error("RC CLI replay used a different candidate version");
  const files = [
    ["dispositions.json", dispositionsBytes],
    ["cold-incremental-receipts.json", coldBytes],
    ["not-comparable.json", notComparableBytes],
    ["observed-output.json", observedBytes],
    ["resolution-trace.json", resolutionBytes],
  ] as const;
  for (const [name, bytes] of files) writeFileSync(new URL(name, EVIDENCE_DIRECTORY_URL), bytes);
  const detailsCompressed = gzipSync(detailsBytes, { level: 9 });
  writeFileSync(new URL("details.json.gz", EVIDENCE_DIRECTORY_URL), detailsCompressed);
  const summaryValues = Object.fromEntries(Object.entries(summary).map(([key, value]) => [key, value])) as unknown as RcCliReplaySummary;
  return {
    dispositions: { path: "config/evidence/ts71rc/cli/dispositions.json", sha256: sha256(dispositionsBytes) },
    coldReceipts: { path: "config/evidence/ts71rc/cli/cold-incremental-receipts.json", sha256: sha256(coldBytes), count: cold.length },
    notComparable: { path: "config/evidence/ts71rc/cli/not-comparable.json", sha256: sha256(notComparableBytes),
      count: typeof notComparable.count === "number" ? notComparable.count : -1 },
    details: { path: "config/evidence/ts71rc/cli/details.json.gz", rawSha256: sha256(detailsBytes), compressedSha256: sha256(detailsCompressed) },
    summary: summaryValues,
    comparison: { compatibility: comparison.compatibility, strict: comparison.strict },
    observedOutput: { path: "config/evidence/ts71rc/cli/observed-output.json", sha256: sha256(observedBytes),
      count: typeof observed.count === "number" ? observed.count : -1 },
    resolutionTrace: { path: "config/evidence/ts71rc/cli/resolution-trace.json", sha256: sha256(resolutionBytes),
      count: resolution.length, matched: resolution.filter((entry) => entry.sameResolutions === true).length },
    candidate: { version: candidate.version, wrapperSha256: hash(candidate.sha256, "candidate.sha256"),
      nativeSha256: hash(native.sha256, "candidate.native.sha256"), fixtureManifestSha256: hash(fixture.manifestSha256, "candidate.fixtureLibs.manifestSha256") },
  };
}

function lockSummaryRecords(raw: Uint8Array): number {
  return verifyCliInventory(JSON.parse(Buffer.from(raw).toString("utf8")), "rc").records.length;
}

function main(args: string[]): void {
  if (args.length < 1 || args.length > 2) throw new Error("Usage: official-cli-evidence.ts <rc-inventory.json> [rc-replay-directory]");
  const raw = readFileSync(resolve(args[0]!));
  const inventory = verifyCliInventory(JSON.parse(raw.toString("utf8")), "rc");
  const coldBytes = readFileSync(COLD_PINS_URL);
  const cold = object(readJson(COLD_PINS_URL), "coldIncremental");
  const go = spawnSync(process.env.GO_BIN ?? "go", ["version"], { encoding: "utf8" });
  if (go.status !== 0) throw new Error("Go 1.27.x is required to attest the RC runner capture");
  const goVersion = go.stdout.trim().replace(/^go version /, "");
  if (!goVersion.startsWith("go1.27.")) throw new Error(`unexpected RC capture toolchain: ${goVersion}`);
  mkdirSync(EVIDENCE_DIRECTORY_URL, { recursive: true });
  const compressed = gzipSync(raw, { level: 9 });
  writeFileSync(INVENTORY_URL, compressed);
  const replay = args[1] === undefined ? undefined : replayEvidence(raw, resolve(args[1]));
  const lock: RcCliReferenceLock = {
    schema: "tsc-compa-official-cli-rc-reference",
    version: 1,
    release: "rc",
    runnerCommit: inventory.runnerCommit,
    typescriptVersion: OFFICIAL_CLI_RELEASES.rc.npmVersion,
    provenance: { kind: "local-official-go-runner", goVersion, platform: `${process.platform}/${process.arch}`, actionsRun: null },
    inventory: {
      path: "config/evidence/ts71rc/cli/inventory.json.gz",
      rawSha256: sha256(raw),
      compressedSha256: sha256(compressed),
      probeSha256: inventory.probeSha256!,
      probeTemplateSha256: inventory.probeTemplateSha256!,
      sources: inventory.sources ?? [],
      summary: summarizeCliInventory(inventory),
    },
    coldIncremental: { path: "config/official-ts71-cli-rc-cold-incremental.json", sha256: sha256(coldBytes), pins: Object.keys(cold).length },
    ...(replay === undefined ? {} : { replay }),
  };
  mkdirSync(dirname(LOCK_URL.pathname), { recursive: true });
  writeFileSync(LOCK_URL, `${JSON.stringify(lock, null, 2)}\n`);
  console.log(JSON.stringify({ inventory: lock.inventory.summary, coldIncremental: lock.coldIncremental, replay: lock.replay?.summary ?? null }, null, 2));
}

if (import.meta.main) main(process.argv.slice(2));
