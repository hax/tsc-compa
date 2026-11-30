// Explicit local batch runner. Keep bounded working data and a resume receipt
// per shard; never infer that missing work was run. No workflow is dispatched.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statfsSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { gzipSync, gunzipSync } from "node:zlib";
import { jsCandidates } from "../src/official-js-candidate.ts";
import { verifyOfficialJsInventory } from "../src/official-js-inventory.ts";
import { officialJsProgramShard } from "../src/official-js-program-shard.ts";
import { sha256 } from "../src/provenance.ts";
import { aggregateOfficialJsProgramShards } from "./aggregate-official-js-program.ts";
import { checkoutCommit } from "./official-js-program.ts";

const root = resolve(import.meta.dir, "..");
const floor = 5 * 1024 ** 3;
const outcomes = ["scope.json", "metrics.json", "report.md", "details.json.gz", "phases.json.gz", "capture.json.gz"] as const;
const optional = ["capture.json.gaps.json.gz", "capture.json.errors.json.gz"] as const;
const receiptName = "batch-receipt.json";
const json = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
const digest = (path: string): string => sha256(readFileSync(path));
const writeJson = (path: string, value: unknown) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, { flag: "wx" });

export function packShardFile(source: string, destination: string): void {
  const bytes = readFileSync(source);
  const packed = gzipSync(bytes);
  writeFileSync(destination, packed, { flag: "wx" });
  if (!gunzipSync(readFileSync(destination), { maxOutputLength: bytes.length || 1 }).equals(bytes)) throw new Error(`Compression round-trip failed: ${source}`);
}

export function shardReceipt(dir: string, batch: string, shard: string): unknown {
  const files = readdirSync(dir).filter((name) => name !== receiptName);
  if (!outcomes.every((name) => files.includes(name)) || files.some((name) => ![...outcomes, ...optional].some((expected) => expected === name))) {
    throw new Error(`${shard}: shard output set is incomplete or unknown`);
  }
  return { schema: "tsc-compa-js-program-shard-receipt", version: 1, batch, shard,
    files: Object.fromEntries(files.sort().map((name) => [name, digest(join(dir, name))])) };
}

export function readSealedShard(dir: string, batch: string, shard: string): unknown {
  if (JSON.stringify(json(join(dir, receiptName))) !== JSON.stringify(shardReceipt(dir, batch, shard))) {
    throw new Error(`${shard}: saved evidence did not match its receipt or the current batch`);
  }
  return json(join(dir, "scope.json"));
}

function git(args: string[]): string {
  const run = spawnSync("git", ["-C", root, ...args], { encoding: "utf8", timeout: 10_000 });
  if (run.status !== 0) throw new Error(`Cannot verify local harness: ${run.stderr || run.error}`);
  return run.stdout.trim();
}

function run(script: string, args: string[], timeout: number): void {
  const result = spawnSync(process.execPath, [join(import.meta.dir, script), ...args], { cwd: root, encoding: "utf8", timeout, maxBuffer: 4 << 20, killSignal: "SIGKILL" });
  if (result.status !== 0) throw new Error(`${script}: ${result.error?.message ?? result.signal ?? result.status}\n${result.stderr || result.stdout}`);
}

function positive(value: string | undefined, name: string): number {
  const number = Number(value);
  if (!value || !/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(number)) throw new Error(`${name} must be a positive integer`);
  return number;
}

function main(): void {
  const { values } = parseArgs({ options: { checkout: { type: "string" }, inventory: { type: "string" }, out: { type: "string" },
    shards: { type: "string" }, count: { type: "string" }, candidate: { type: "string" } } });
  const n = positive(values.shards, "--shards");
  const count = positive(values.count, "--count");
  if (count > n || !values.checkout || !values.inventory || !values.out) throw new Error("usage: run-official-js-program-shards.ts --checkout ROOT --inventory JSON --out DIR --shards TOTAL --count NEW_SHARDS [--candidate 5.9.3|6.0.3]");
  if (git(["status", "--porcelain", "--untracked-files=no"]) !== "") throw new Error("Commit tracked harness changes before running a resumable batch");
  const checkout = realpathSync(values.checkout), inventoryPath = realpathSync(values.inventory), out = resolve(values.out);
  const inventoryBytes = readFileSync(inventoryPath);
  const inventory = verifyOfficialJsInventory(JSON.parse(inventoryBytes.toString("utf8")));
  officialJsProgramShard(inventory.entries, `1/${n}`);
  const { corpus, runnerSha256, execution } = inventory.authority;
  if (execution !== "complete" || runnerSha256 === null || checkoutCommit(checkout) !== corpus.commit ||
      digest(join(checkout, "built/local/run.js")) !== runnerSha256) throw new Error("Use the checkout and runner from the executed inventory");
  const candidate = values.candidate ?? corpus.version;
  if (candidate !== "5.9.3" && candidate !== "6.0.3") throw new Error(`Invalid candidate: ${candidate}`);
  const npm = realpathSync(Bun.resolveSync(jsCandidates[candidate], import.meta.dir));
  const compilerSha256 = digest(npm);
  const harness = git(["rev-parse", "HEAD"]);
  const node = spawnSync("node", ["--version"], { encoding: "utf8", timeout: 5_000 });
  if (node.status !== 0 || !/^v\d+\./.test(node.stdout)) throw new Error("Node is required for the pinned official capture");
  const inventorySha256 = sha256(inventoryBytes);
  const batch = sha256(JSON.stringify({ inventorySha256, runnerSha256, candidate, binary: compilerSha256, shards: n,
    harness, runtime: Bun.version, node: node.stdout.trim(), platform: process.platform, arch: process.arch }));
  mkdirSync(out, { recursive: true });
  // Serialize writers for one batch. A dead process may leave a lock after
  // interruption; never remove another process's lock automatically.
  const lock = join(out, ".batch-lock");
  writeFileSync(lock, `${process.pid}\n`, { flag: "wx" });
  const scopes: unknown[] = [];
  function aggregate() {
    const result = aggregateOfficialJsProgramShards(inventory, inventorySha256, n, scopes);
    const pending = join(out, `.coverage-${process.pid}.json`);
    writeJson(pending, result);
    renameSync(pending, join(out, "coverage.json"));
    console.log(result.headline);
  }
  try {
    const name = (i: number) => join(out, `shard-${i}`);
    const missing: number[] = [];
    for (let i = 1; i <= n; i++) {
      const shard = `${i}/${n}`;
      if (existsSync(name(i))) scopes.push(readSealedShard(name(i), batch, shard));
      else missing.push(i);
    }
    aggregate();
    for (const i of missing.slice(0, count)) {
      const shard = `${i}/${n}`;
      if (git(["rev-parse", "HEAD"]) !== harness || git(["status", "--porcelain", "--untracked-files=no"]) !== "") throw new Error("Harness changed during batch");
      const disk = statfsSync(out);
      if (disk.bavail * disk.bsize < floor) throw new Error("At least 5 GiB of free disk is required before starting another shard");
      const work = mkdtempSync(join(out, ".working-"));
      try {
        const capture = join(work, "capture.json"), replay = join(work, "replay");
        run("official-js-program.ts", ["capture", corpus.version, checkout, capture, "--phases", `--inventory=${inventoryPath}`, `--shard=${shard}`], 150_000);
        const planned = officialJsProgramShard(inventory.entries, shard).length;
        run("official-js-candidate-replay.ts", ["--checkout", checkout, "--inventory", inventoryPath, "--captures", capture,
          "--out", replay, "--shard", shard, "--candidate", candidate], (planned * 30 + 90) * 1000);
        const scope = json(join(replay, "scope.json"));
        for (const file of ["capture.json", "capture.json.gaps.json", "capture.json.errors.json"]) {
          if (existsSync(join(work, file))) packShardFile(join(work, file), join(replay, `${file}.gz`));
        }
        for (const file of ["details.json", "phases.json"]) {
          packShardFile(join(replay, file), join(replay, `${file}.gz`));
          rmSync(join(replay, file));
        }
        // A bad sidecar or different candidate must never be committed as a valid shard.
        aggregateOfficialJsProgramShards(inventory, inventorySha256, n, [...scopes, scope]);
        writeJson(join(replay, receiptName), shardReceipt(replay, batch, shard));
        if (digest(inventoryPath) !== inventorySha256 || git(["rev-parse", "HEAD"]) !== harness || git(["status", "--porcelain", "--untracked-files=no"]) !== "") {
          throw new Error("Inventory or harness changed during replay");
        }
        renameSync(replay, name(i));
        scopes.push(scope);
        console.log(`Saved ${shard}: ${name(i)}`);
        aggregate();
      } finally { rmSync(work, { recursive: true, force: true }); }
    }
  } finally { rmSync(lock); }
}

if (import.meta.main) main();
