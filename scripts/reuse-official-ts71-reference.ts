// Use existing byte-pinned reference evidence; never build the Go runner.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { gunzipSync } from "node:zlib";
import lock from "../config/official-ts71-reference.json" with { type: "json" };
import watchLock from "../config/official-ts71-watch-reference.json" with { type: "json" };
import { executableEntries, verifyOfficialInventory } from "../src/official-inventory.ts";
import { sha256 } from "../src/provenance.ts";
import { verifyCliInventory, type CliInventoryEvidence } from "./official-cli-inventory.ts";

type Lane = "program" | "cli" | "build" | "transpile" | "watch";
const isLane = (value: string | undefined): value is Lane => value === "program" || value === "cli" || value === "build" || value === "transpile" || value === "watch";

/** Only used after the original bytes match the lock. Drop evidence the
 * historic producer could not establish to current standards, not cases. */
function projectCliReference(raw: CliInventoryEvidence, lane: "cli" | "build") {
  const known = new Map(raw.records.map(({ id, kind }) => [id, kind]));
  const dropped = new Set<string>();
  for (const row of raw.programs ?? []) {
    if (lane === "cli" && known.get(row.id) === "build") dropped.add(row.id);
    // The old build observation does not explain empty Programs. Withhold
    // all Program proof for that ID, even if it also has valid observations.
    if (lane === "build" && row.pass === "build" && row.sourceFileCount === 0 &&
        row.testLibs.length === 0 && row.defaultLibs.length === 0 && !row.reason) dropped.add(row.id);
  }
  const inventory = verifyCliInventory({ ...raw, programs: raw.programs?.filter(({ id }) => !dropped.has(id)) });
  const counts = ["check", "build", "watch"].map((kind) => inventory.records.filter((row) => row.kind === kind).length);
  if (counts.join() !== "250,193,107") throw new Error("Pinned CLI invocation counts differ");
  return { inventory, droppedProgramReceiptIds: [...dropped].sort() };
}

export function prepareReference(lane: Lane, bytes: Uint8Array) {
  const spec = lane === "watch" ? watchLock.watch : lock[lane];
  const expected = lane === "watch" ? watchLock.watch.evidenceSha256 : spec.inventorySha256;
  if (sha256(bytes) !== expected) throw new Error(`${lane} reference inventory SHA-256 differs from the lock`);
  const raw = JSON.parse(Buffer.from(bytes).toString("utf8"));
  if (lane === "program") {
    const data = verifyOfficialInventory(raw);
    if (data.authority.runnerCommit !== lock.typescriptCommit || !data.authority.verified || executableEntries(data).length !== 13728) {
      throw new Error("Program reference does not match the pinned official scope");
    }
    return { output: Buffer.from(bytes), droppedProgramReceiptIds: [] as string[] };
  }
  if (lane === "watch") {
    const evidence = JSON.parse(Buffer.from(bytes).toString("utf8"));
    if (evidence.schema !== watchLock.watch.schema || evidence.version !== watchLock.watch.version ||
        evidence.runnerCommit !== watchLock.typescriptCommit || evidence.officialInstances !== watchLock.watch.officialInstances ||
        evidence.records?.length !== watchLock.watch.officialInstances) {
      throw new Error("Watch reference does not match the pinned official scope");
    }
    return { output: Buffer.from(bytes), droppedProgramReceiptIds: [] as string[] };
  }
  if (lane === "transpile") {
    if (raw.authority?.commit !== lock.typescriptCommit || raw.records?.length !== 41 || raw.coverage?.compared !== 0) {
      throw new Error("Transpile reference does not match the pinned official scope");
    }
    return { output: Buffer.from(bytes), droppedProgramReceiptIds: [] as string[] };
  }
  const projected = projectCliReference(raw, lane);
  const output = Buffer.from(JSON.stringify(projected.inventory));
  if (lane === "build" && sha256(output) !== lock.build.projectedSha256) throw new Error("Build projection differs from the lock");
  return { output, droppedProgramReceiptIds: projected.droppedProgramReceiptIds };
}

function main([lane, output, archive, extra]: string[]) {
  if (!isLane(lane) || !output || extra !== undefined) throw new Error("Usage: reuse-official-ts71-reference.ts <program|cli|build|transpile|watch> <out> [existing-artifact.zip]");
  const spec = lane === "watch" ? watchLock.watch : lock[lane];
  const bytes = archive === undefined
    ? gunzipSync(readFileSync(new URL(`../config/evidence/ts71/${lane === "watch" ? "watch-exact-phases" : lane}.json.gz`, import.meta.url)), { maxOutputLength: 64 * 1024 * 1024 })
    : (() => {
      if (!("zipSha256" in spec) || sha256(readFileSync(archive)) !== spec.zipSha256) throw new Error(`${lane} reference archive SHA-256 differs from the lock`);
      return execFileSync("unzip", ["-p", archive, spec.member], { maxBuffer: 64 * 1024 * 1024 });
    })();
  const prepared = prepareReference(lane, bytes);
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, prepared.output);
  writeFileSync(`${output}.provenance.json`, JSON.stringify({ lane, ...spec,
    ...(lane === "watch" ? { historicalRun: null, historicalArtifact: null } : {}), outputSha256: sha256(prepared.output),
    droppedProgramReceiptIds: prepared.droppedProgramReceiptIds }, null, 2) + "\n");
  if (lane === "watch") {
    console.log(`Reused historical Watch evidence; retained ${watchLock.watch.officialInstances} official invocations and ${watchLock.watch.phases} phases. No candidate replay.`);
  } else {
    console.log(`Reused ${lane} inventory from Actions run ${(spec as { run: number }).run}; dropped incompatible Program receipts for ${prepared.droppedProgramReceiptIds.length} ID(s).`);
  }
}

if (import.meta.main) main(process.argv.slice(2));
