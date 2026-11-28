import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { aggregateOfficialProjects } from "../scripts/official-project-aggregate.ts";
import type { OfficialInventory, OfficialInventoryEntry } from "../src/official-inventory.ts";
import { sha256 } from "../src/provenance.ts";

const entries = ["a", "b", "c"].map((id): OfficialInventoryEntry => ({ id, suite: "compiler", source: `compiler/${id}.ts`,
  sourceSha256: "0".repeat(64), status: "enumerated", runnerSkipReason: null,
  configuration: { settings: {}, name: "", configuredName: `${id}.ts`, executionGate: "runs", executionGateReason: null },
  reference: { status: "missing", path: null, sha256: null, reason: null },
}));

const inventory = { authority: { verified: true, categories: [] }, entries, summary: {} } as unknown as OfficialInventory;

test("aggregation accounts for missing and invalid shards instead of shrinking the case list", () => {
  const root = mkdtempSync(join(tmpdir(), "tsc-official-aggregate-"));
  try {
    const shard = join(root, "official-project-1");
    mkdirSync(shard);
    const write = (name: string, value: unknown) => writeFileSync(join(shard, name), JSON.stringify(value));
    write("metrics.json", { meta: { adapter: "tsc-cli", manifest: { sha256: "inventory", selectedIdsSha256: sha256(JSON.stringify(["a", "c"])) } } });
    const comparison = { compatibility: "pass" };
    const coverage = { result: "compared", restored: true, executed: true };
    write("details.json", [{ id: "a", coverage, comparison }, { id: "c", coverage, comparison }]);
    const summary = aggregateOfficialProjects(inventory, "inventory", root, 2);
    expect(summary.matchedIds).toBe(2);
    expect(summary.coverage).toMatchObject({ official: null, records: 3, compared: 2, uncovered: 1 });
    expect(summary.records[1]).toMatchObject({ id: "b", coverage: { result: "uncovered", stage: "invocation" } });
    expect(summary.errors).toHaveLength(1);
    write("details.json", [{ id: "a", coverage, comparison }, { id: "a", coverage, comparison }]);
    expect(aggregateOfficialProjects(inventory, "inventory", root, 2).coverage.uncovered).toBe(3);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
