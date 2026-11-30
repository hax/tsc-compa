// Reconcile compact local shard dispositions against the verified official inventory.
// Individual diagnostic receipts stay with their shard. This does not publish.
import { readFileSync, writeFileSync } from "node:fs";
import { countCoverage, coverageHeadline, uncoveredStages, type CaseCoverage } from "../src/coverage.ts";
import { verifyOfficialJsInventory, type OfficialJsInventory } from "../src/official-js-inventory.ts";
import { officialJsProgramShard } from "../src/official-js-program-shard.ts";
import { sha256 } from "../src/provenance.ts";

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const isHash = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
const candidateResults = ["compared", "configuration-rejected", "crash", "timeout"] as const;
function disposition(value: unknown): CaseCoverage {
  if (!isObject(value) || typeof value.restored !== "boolean" || typeof value.executed !== "boolean") throw new Error("Invalid Program shard outcome");
  const { restored, executed, result, stage, reason } = value;
  for (const expected of candidateResults) if (result === expected) return { result: expected, restored, executed };
  if (result === "uncovered" && typeof reason === "string" && reason.trim()) {
    for (const expected of uncoveredStages) if (stage === expected) return { result, stage: expected, reason, restored, executed };
  }
  throw new Error("Unrecognized Program shard outcome");
}

export function aggregateOfficialJsProgramShards(inventory: OfficialJsInventory, inventorySha256: string, total: number, scopes: readonly unknown[]) {
  if (inventory.authority.execution !== "complete" || !isHash(inventory.authority.runnerSha256)) throw new Error("Expected executed official JS inventory");
  if (!isHash(inventorySha256)) throw new Error("Invalid inventory SHA-256");
  officialJsProgramShard(inventory.entries, `1/${total}`);
  const shards = new Set<string>();
  const outcomes = new Map<string, CaseCoverage>();
  let candidate: { version: string; sha256: string } | undefined;
  for (const scope of scopes) {
    if (!isObject(scope) || typeof scope.shard !== "string" || scope.shard.split("/")[1] !== String(total) ||
        scope.officialInventoryInstances !== inventory.entries.length || scope.inventorySha256 !== inventorySha256 ||
        scope.referenceRunnerSha256 !== inventory.authority.runnerSha256 || !Array.isArray(scope.records) ||
        !Array.isArray(scope.issues) || scope.issues.length !== 0 ||
        !isObject(scope.candidate) || typeof scope.candidate.version !== "string" || !isHash(scope.candidate.sha256)) {
      throw new Error("Program shard manifest does not match the official inventory or runner");
    }
    const shard = scope.shard;
    if (shards.has(shard)) throw new Error(`Duplicate Program shard ${shard}`);
    shards.add(shard);
    if (candidate === undefined) candidate = { version: scope.candidate.version, sha256: scope.candidate.sha256 };
    else if (scope.candidate.version !== candidate.version || scope.candidate.sha256 !== candidate.sha256) throw new Error(`Different candidate in Program shard ${shard}`);
    const expected = officialJsProgramShard(inventory.entries, shard).map(({ id }) => id);
    if (scope.records.length !== expected.length || scope.planned !== expected.length || scope.plannedIdsSha256 !== sha256(JSON.stringify(expected))) {
      throw new Error(`Program shard ${shard} does not account for every planned ID`);
    }
    for (const [index, record] of scope.records.entries()) {
      const id = expected[index]!;
      if (!isObject(record) || record.id !== id) throw new Error(`Program shard ${shard} expected ${id} at ${index}`);
      outcomes.set(id, disposition(record.coverage));
    }
  }
  const records = inventory.entries.map(({ id }, index) => {
    const shard = `${index % total + 1}/${total}`;
    const coverage: CaseCoverage = outcomes.get(id) ?? { result: "uncovered", stage: "invocation",
      reason: `未提供官方 Program 分片 ${shard} 的结果`, executed: false, restored: false };
    return { id, shard, coverage };
  });
  const coverage = countCoverage(records.map((record) => record.coverage), inventory.entries.length);
  coverage.enumeratedCategories = inventory.authority.suites.map((name) => ({ name, instances: inventory.categories[name].instances }));
  return { inventorySha256, referenceRunnerSha256: inventory.authority.runnerSha256, corpus: inventory.authority.corpus,
    candidate: candidate ?? null, coverage, missingShards: Array.from({ length: total }, (_, index) => `${index + 1}/${total}`).filter((name) => !shards.has(name)),
    headline: coverageHeadline(coverage), records };
}

if (import.meta.main) {
  const [inventoryPath, total, output, ...scopes] = process.argv.slice(2);
  if (!inventoryPath || !total || !output) throw new Error("usage: aggregate-official-js-program.ts INVENTORY SHARDS OUTPUT [SCOPE.json ...]");
  const bytes = readFileSync(inventoryPath);
  const inventory = verifyOfficialJsInventory(JSON.parse(bytes.toString("utf8")));
  const result = aggregateOfficialJsProgramShards(inventory, sha256(bytes), Number(total), scopes.map((path) => JSON.parse(readFileSync(path, "utf8"))));
  writeFileSync(output, `${JSON.stringify(result, null, 2)}\n`);
  console.log(result.headline);
}
