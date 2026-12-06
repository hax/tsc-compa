import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { sha256 } from "../src/provenance.ts";
import { coldIncrementalBaselinePath, coldIncrementalCaptureSha256 } from "./official-cli-cold-incremental.ts";
import { verifyCliInventory } from "./official-cli-inventory.ts";

function main(args: string[]): void {
  if (args.length < 3 || args.length > 4) {
    throw new Error("Usage: official-cli-cold-incremental-pins.ts <rc-inventory.json> <rc-checkout> <out.json> [exclusions.json]");
  }
  const [inventoryPath, checkout, out, exclusionsPath] = args as [string, string, string, string?];
  const inventory = verifyCliInventory(JSON.parse(readFileSync(inventoryPath, "utf8")), "rc");
  const captures = new Map(inventory.captured.map((capture) => [capture.id, capture]));
  const pins: Record<string, { baseline: string; sha256: string; buildInfoPath: string; captureSha256: string }> = {};
  const excluded: { id: string; reason: string }[] = [];
  for (const record of inventory.records) {
    const capture = captures.get(record.id);
    const receipts = (inventory.programs ?? []).filter((receipt) => receipt.id === record.id);
    if (capture === undefined || receipts.length !== 1 || receipts[0]?.pass !== "incremental") continue;
    try {
      if (record.kind !== "check" || record.edits !== 0 || record.envKeys.length !== 0 || record.outputIsTTY || record.ignoreCase || record.windowsStyleRoot) {
        throw new Error("not a plain one-shot case-sensitive invocation");
      }
      const baseline = coldIncrementalBaselinePath(record);
      const bytes = readFileSync(join(checkout, "tsc/testdata/baselines/reference/tsc", baseline));
      const text = bytes.toString("utf8");
      const output = text.indexOf("\nOutput::\n");
      if (output < 0) throw new Error("official baseline has no initial Output section");
      const buildInfoPaths = [...text.slice(output).matchAll(/^\/\/\/\/ \[([^\]\r\n]+\.tsbuildinfo)\] \*new\* \n/gm)].map((match) => match[1]!);
      if (buildInfoPaths.length !== 1) throw new Error(`expected one newly written build-info path, found ${buildInfoPaths.length}`);
      if (capture.files.some((file) => file.path === buildInfoPaths[0])) throw new Error("build-info was present before the official run");
      pins[record.id] = { baseline, sha256: sha256(bytes), buildInfoPath: buildInfoPaths[0]!, captureSha256: coldIncrementalCaptureSha256(capture) };
    } catch (error) {
      excluded.push({ id: record.id, reason: error instanceof Error ? error.message : String(error) });
    }
  }
  const ordered = Object.fromEntries(Object.entries(pins).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
  mkdirSync(dirname(resolve(out)), { recursive: true });
  writeFileSync(resolve(out), `${JSON.stringify(ordered, null, 2)}\n`);
  if (exclusionsPath !== undefined) {
    mkdirSync(dirname(resolve(exclusionsPath)), { recursive: true });
    writeFileSync(resolve(exclusionsPath), `${JSON.stringify({ schema: "tsc-compa-official-cli-rc-cold-incremental-exclusions", version: 1,
      runnerCommit: inventory.runnerCommit, count: excluded.length, cases: excluded }, null, 2)}\n`);
  }
  console.log(JSON.stringify({ output: resolve(out), pins: Object.keys(ordered).length, excluded }, null, 2));
}

if (import.meta.main) main(process.argv.slice(2));
