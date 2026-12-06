import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { sha256 } from "../src/provenance.ts";
import referenceLock from "../config/official-ts71-reference.json" with { type: "json" };
import buildLock from "../config/official-ts71-build-inventory.json" with { type: "json" };
import { PROBE_SOURCE, type CliCaptureCase, type CliInventoryEvidence, type CliInventoryRecord } from "./official-cli-inventory.ts";

type RcInventory = CliInventoryEvidence & { release?: string; typescriptVersion?: string; probeSha256?: string; probeTemplateSha256?: string };
const watchFields = ["id", "baseline", "scenario", "baselineId", "cwd", "args", "edits", "envKeys", "outputIsTTY", "ignoreCase", "windowsStyleRoot"] as const;
const probeKey = "scripts/fixtures/official-cli-inventory-probe_test.go.txt";
const sourceHashes: Readonly<Record<string, readonly [string, string]>> = {
  "tsc/internal/execute/tsctests/runner.go": ["6ca6f7936e73ea5f22151416ceb9ce9105605387fac05770d53b3b456d3e1eef", "c1e42441d9acab02e9ce5dad8ac7cbeac9003c4fe903ba07202b3f0fe0975ff1"],
  "tsc/internal/execute/tsctests/testmain_test.go": ["694444dc408d736fc316a6a182b44b1c2b37c51582e6dd6088d7e72f12c78800", "694444dc408d736fc316a6a182b44b1c2b37c51582e6dd6088d7e72f12c78800"],
  "tsc/internal/execute/tsc.go": ["469b444a68281d594a0e4fba256ceb9778dec2be90ff76d6574a7030f4804120", "8ab3abd5e48c600df143b7aba2ed1ea5e6fb7f9f7584a0559bad9bc33ff668a4"],
  "tsc/internal/execute/build/buildtask.go": ["f1b669797478cf6b2b1da1493c4049534701eb3a6e2652956d6c01b2bd1dd18c", "784e4d8f1844a43cabc43809f3aa0f65a2f1c3cdc3c96af856f12fe7d0786b01"],
};
const order = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

function effectiveRcProbe(inventory: RcInventory): Buffer {
  let text = readFileSync(PROBE_SOURCE, "utf8");
  text = text.replace(`cliInventoryRunnerCommit = "${referenceLock.typescriptCommit}"`, `cliInventoryRunnerCommit = "${referenceLock.rc.typescriptCommit}"`);
  for (const [beta, rc] of Object.values(sourceHashes)) text = text.replace(beta, rc);
  const bytes = Buffer.from(text);
  if (sha256(bytes) !== inventory.probeSha256 || inventory.probeTemplateSha256 !== sha256(readFileSync(PROBE_SOURCE)) ||
      inventory.sources?.find(({ path }) => path === probeKey)?.sha256 !== inventory.probeTemplateSha256) {
    throw new Error("RC effective probe cannot be reproduced from the checked-in template");
  }
  return bytes;
}

function verifyCapturedLinks(capture: CliCaptureCase, record: CliInventoryRecord, corpus: string) {
  if (record.baseline !== "tsbuild" || capture.files.length === 0) return;
  const relative = `${record.scenario}/${record.baselineId.slice(record.baseline.length + 1).replaceAll(" ", "-")}.js`;
  const bytes = readFileSync(join(corpus, "tsc/testdata/baselines/reference/tsbuild", relative));
  const text = bytes.toString("utf8");
  const prefix = `currentDirectory::${capture.cwd}\nuseCaseSensitiveFileNames::true\nInput::\n`;
  const end = text.indexOf(`\n\ntsc ${capture.args!.join(" ")}\n`, prefix.length);
  if (!text.startsWith(prefix) || end < 0) throw new Error(`RC initial Build baseline differs: ${capture.id}`);
  const links: { path: string; symlink: string }[] = [];
  const regular = text.slice(prefix.length, end + 1).replace(/^\/\/\/\/ \[([^\]\r\n]+)\] -> ([^\r\n]+) \*new\*\n/gm,
    (_line: string, path: string, symlink: string) => { links.push({ path, symlink }); return ""; });
  const capturedLinks = capture.files.flatMap(({ path, symlink }) => symlink === undefined ? [] : [{ path, symlink }]);
  const capturedRegular = capture.files.filter(({ content }) => content !== undefined);
  const expectedRegular = [...capturedRegular].sort((a, b) => order(a.path, b.path))
    .map(({ path, content }) => `//// [${path}] *new* \n${content}\n`).join("");
  if (regular !== expectedRegular) throw new Error(`RC initial Build files differ from the pinned baseline: ${capture.id}`);
  const linkTape = (entries: readonly { path: string; symlink: string }[]) => [...entries].sort((a, b) => order(a.path, b.path));
  if (capturedLinks.length > 0) {
    if (JSON.stringify(linkTape(links)) !== JSON.stringify(linkTape(capturedLinks))) {
      throw new Error(`RC captured Build links differ from the pinned baseline: ${capture.id}`);
    }
    return;
  }
  if (links.length > 0) throw new Error(`RC capture omitted initial Build links; explicit recovery is required: ${capture.id}`);
}

export function generateRcBuildWatchEvidence(value: RcInventory, corpus: string, outputDirectory: string) {
  if (value.runnerCommit !== referenceLock.rc.typescriptCommit || value.release !== "rc" || value.typescriptVersion !== referenceLock.rc.typescriptVersion) {
    throw new Error("Inventory is not the pinned RC release");
  }
  const records = value.records.filter(({ kind }) => kind === "build" || kind === "watch");
  const ids = new Set(records.map(({ id }) => id));
  const captured = value.captured.filter(({ build }) => build === true).map((capture): CliCaptureCase => ({
    test: capture.test,
    id: capture.id,
    baselineId: capture.baselineId,
    build: true,
    ...(capture.postFiles === undefined ? {} : { postFiles: [...capture.postFiles].sort((a, b) => order(a.path, b.path)) }),
    files: [...capture.files].sort((a, b) => order(a.path, b.path)),
    cwd: capture.cwd,
    args: capture.args,
    output: capture.output,
    status: capture.status,
    ...(capture.diagnostics === undefined ? {} : { diagnostics: capture.diagnostics }),
  }));
  const projected: RcInventory = { ...value, records, captured,
    programs: value.programs?.filter(({ id }) => ids.has(id)) };
  const raw = Buffer.from(`${JSON.stringify(projected, null, 2)}\n`);
  const compressed = gzipSync(raw, { level: 9 });
  mkdirSync(outputDirectory, { recursive: true });
  writeFileSync(join(outputDirectory, "build-inventory.json"), raw);
  writeFileSync(join(outputDirectory, "build-inventory.json.gz"), compressed);
  writeFileSync(join(outputDirectory, "build-inventory-probe_test.go"), effectiveRcProbe(value));
  const watch = records.filter(({ kind }) => kind === "watch").sort((a, b) => order(a.id, b.id));
  const manifest = Buffer.from(watch.map((row) => JSON.stringify(Object.fromEntries(watchFields.map((field) => [field, row[field]])))).join("\n") + "\n");
  writeFileSync(join(outputDirectory, "watch-invocations.jsonl"), manifest);
  const byId = new Map(records.map((row) => [row.id, row]));
  for (const capture of projected.captured) verifyCapturedLinks(capture, byId.get(capture.id)!, corpus);
  const summary = {
    runnerCommit: value.runnerCommit,
    records: records.length,
    build: records.filter(({ kind }) => kind === "build").length,
    watch: watch.length,
    buildCaptures: projected.captured.length,
    programs: projected.programs?.length ?? 0,
    inventorySha256: sha256(raw),
    compressedSha256: sha256(compressed),
    manifestSha256: sha256(manifest),
    idsSha256: sha256(JSON.stringify(watch.map(({ id }) => id))),
    probeSha256: value.probeSha256,
    recoveredLinkCases: 0,
  };
  writeFileSync(join(outputDirectory, "inventory-summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
  return summary;
}

if (import.meta.main) {
  const [inventoryPath, corpus, out, extra] = process.argv.slice(2);
  if (!inventoryPath || !corpus || !out || extra !== undefined) throw new Error("Usage: official-build-inventory.ts <RC CLI inventory> <pinned checkout> <output directory>");
  const bytes = readFileSync(inventoryPath);
  if (sha256(bytes) !== buildLock.rc.sourceInventorySha256) throw new Error("RC source CLI inventory differs from the repository lock");
  const inventory = JSON.parse(bytes.toString("utf8")) as RcInventory;
  console.log(JSON.stringify(generateRcBuildWatchEvidence(inventory, resolve(corpus), resolve(out)), null, 2));
}
