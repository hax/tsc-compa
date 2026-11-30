import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { packShardFile, readSealedShard, shardReceipt } from "../scripts/run-official-js-program-shards.ts";

test("compressed shard output preserves the original bytes and refuses overwrite", () => {
  const dir = mkdtempSync(join(tmpdir(), "tsc-js-batch-compress-"));
  try {
    const input = join(dir, "in"), output = join(dir, "out.gz");
    const bytes = Buffer.from([0, 0xFE, 0x0D, 0x0A, 0xFF]);
    writeFileSync(input, bytes);
    packShardFile(input, output);
    expect(gunzipSync(readFileSync(output))).toEqual(bytes);
    expect(() => packShardFile(input, output)).toThrow("EEXIST");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("resume refuses damaged, incomplete, wrong-batch, and wrong-shard files", () => {
  const dir = mkdtempSync(join(tmpdir(), "tsc-js-batch-resume-"));
  try {
    expect(() => shardReceipt(dir, "batch", "2/8")).toThrow("incomplete");
    writeFileSync(join(dir, "scope.json"), '{"planned":50}\n');
    for (const name of ["report.md", "metrics.json", "details.json.gz", "phases.json.gz", "capture.json.gz"]) writeFileSync(join(dir, name), name);
    const receipt = join(dir, "batch-receipt.json");
    writeFileSync(receipt, JSON.stringify(shardReceipt(dir, "batch", "2/8")));
    expect(readSealedShard(dir, "batch", "2/8")).toEqual({ planned: 50 });
    expect(() => readSealedShard(dir, "other", "2/8")).toThrow("receipt");
    expect(() => readSealedShard(dir, "batch", "3/8")).toThrow("receipt");
    writeFileSync(join(dir, "report.md"), "corrupted");
    expect(() => readSealedShard(dir, "batch", "2/8")).toThrow("receipt");
    writeFileSync(join(dir, "unaccounted.json"), "{}");
    expect(() => readSealedShard(dir, "batch", "2/8")).toThrow("unknown");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
