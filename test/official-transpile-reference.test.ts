import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { sha256 } from "../src/provenance.ts";
import { reconcileTs71Transpile } from "../scripts/official-ts71-transpile.ts";
import { lockedTranspileProjectionSha256, OFFICIAL_TRANSPILE_IDS, OFFICIAL_TRANSPILE_REFERENCE,
  transpileIdsSha256, transpileProjectionSha256, verifyOfficialTranspileDenominator } from "../scripts/official-transpile-reference.ts";
import lock from "../config/official-ts71-transpile-reference.json" with { type: "json" };

type TranspileInventoryRow = {
  id: string;
  source: string;
  officialTest: string;
  baseline: string;
  kind: "js" | "declaration";
  referenceCheck: string;
  referenceReason: string | null;
  coverage: { result: string; stage: string; restored: boolean; executed: boolean; reason: string };
  sourceSha256: string;
  baselineSha256: string;
};

type TranspileInventory = {
  schema: string;
  version: number;
  authority: { category: string; version: string; commit: string; sourceSha: string };
  coverage: { sources: number; official: number; restored: number; executed: number; compared: number; uncovered: number };
  officialResult: string;
  configuredTests: number;
  records: TranspileInventoryRow[];
};

const compressed = (member: string) => readFileSync(new URL(`../config/evidence/ts71rc/transpile/${member}`, import.meta.url));
const raw = (member: string) => gunzipSync(compressed(member));
const inventoryBytes = () => raw(lock.inventory.compressedMember);
const inventory = () => JSON.parse(inventoryBytes().toString("utf8")) as TranspileInventory;

test("RC evidence is byte-locked to the local producer with no Actions artifact identity", () => {
  for (const [member, rawSha256, compressedSha256, rawBytes, compressedBytes] of [
    [lock.inventory.compressedMember, lock.inventory.rawSha256, lock.inventory.compressedSha256,
      lock.inventory.rawBytes, lock.inventory.compressedBytes],
    [lock.sidecars.plan.member, lock.sidecars.plan.rawSha256, lock.sidecars.plan.compressedSha256,
      lock.sidecars.plan.rawBytes, lock.sidecars.plan.compressedBytes],
    [lock.sidecars.execution.member, lock.sidecars.execution.rawSha256, lock.sidecars.execution.compressedSha256,
      lock.sidecars.execution.rawBytes, lock.sidecars.execution.compressedBytes],
  ] as const) {
    const gz = compressed(member), bytes = gunzipSync(gz);
    expect(sha256(gz)).toBe(compressedSha256);
    expect(sha256(bytes)).toBe(rawSha256);
    expect(gz.length).toBe(compressedBytes);
    expect(bytes.length).toBe(rawBytes);
  }
  expect(sha256(readFileSync(new URL(`../${lock.producer.script}`, import.meta.url)))).toBe(lock.producer.scriptSha256);
  expect(lock.runner.sourceSha256).toBe(lock.runner.betaSourceSha256);
  expect(lock.provenance).toMatchObject({ kind: "local-official-go-runner", goVersion: "1.27.4",
    platform: "darwin/arm64", actionsRun: null, artifact: null });
  expect(OFFICIAL_TRANSPILE_REFERENCE["7.1.1-rc"].release).toBeNull();
  expect(lock).not.toHaveProperty("run");
  expect(lock).not.toHaveProperty("artifactId");
});

test("RC inventory independently locks every official ID and output baseline without candidate coverage", () => {
  const report = inventory(), pin = OFFICIAL_TRANSPILE_REFERENCE["7.1.1-rc"];
  expect(report).toMatchObject({ schema: "tsc-compa-official-ts71-transpile", version: 1,
    authority: { category: "transpile", version: lock.typescriptVersion, commit: lock.typescriptCommit,
      sourceSha: lock.runner.sourceSha256 },
    officialResult: "pass", configuredTests: lock.totals.configuredTests,
    coverage: { sources: lock.totals.sources, official: lock.totals.official, restored: 0, executed: 0,
      compared: 0, uncovered: lock.totals.official } });
  expect(report).not.toHaveProperty("candidate");
  expect(sha256(inventoryBytes())).toBe(pin.inventorySha256);
  const ids = report.records.map(({ id }) => id), sources = report.records.map(({ source }) => source);
  expect([...ids].sort()).toEqual([...OFFICIAL_TRANSPILE_IDS["7.1.1-rc"]]);
  expect(new Set(ids).size).toBe(lock.totals.official);
  expect(new Set(sources).size).toBe(lock.totals.sources);
  expect(transpileIdsSha256(ids)).toBe(lock.inventory.idsSha256);
  expect(transpileProjectionSha256(report.records)).toBe(lock.inventory.projectionSha256);
  expect(lockedTranspileProjectionSha256("7.1.1-rc")).toBe(lock.inventory.projectionSha256);
  expect(() => verifyOfficialTranspileDenominator("7.1.1-rc", ids, sources)).not.toThrow();
  expect(() => verifyOfficialTranspileDenominator("7.1.1-rc", ids.slice(1), sources)).toThrow("pinned 41 instances");
  for (const row of report.records) {
    expect(row.referenceCheck).toBe("passed");
    expect(row.referenceReason).toBeNull();
    expect(row.sourceSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(row.baselineSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(row.baseline).toStartWith("transpile/");
    expect(row.coverage).toEqual({ result: "uncovered", stage: "input", restored: false, executed: false,
      reason: "候选侧尚未还原官方逐文件转译调用，未比较输出或诊断。" });
  }
});

test("retained RC plan and execution receipts reproduce every inventory row", () => {
  const plan = raw(lock.sidecars.plan.member).toString("utf8");
  const execution = raw(lock.sidecars.execution.member).toString("utf8");
  let sourcePath: string | undefined;
  for (const line of plan.split("\n")) {
    const event = JSON.parse(line) as { Output?: string };
    const source = /TSC_COMPA_TRANSPILE source ("[^"\\]+")/.exec(event.Output ?? "");
    if (source !== null) { sourcePath = String(JSON.parse(source[1]!)); break; }
  }
  if (sourcePath === undefined) throw new Error("RC plan has no source receipt");
  const corpusSuffix = "/tsc/testdata/tests/cases/";
  expect(sourcePath).toContain(corpusSuffix);
  const corpusRoot = sourcePath.slice(0, sourcePath.indexOf(corpusSuffix));
  const reconciled = reconcileTs71Transpile(plan, execution, corpusRoot);
  expect(reconciled.officialResult).toBe("pass");
  expect(reconciled.configuredTests).toBe(lock.totals.configuredTests);
  const rows = inventory().records.map(({ sourceSha256: _sourceSha256, baselineSha256: _baselineSha256, ...row }) => row);
  expect(JSON.stringify(rows)).toBe(JSON.stringify(reconciled.records));
});

test("Beta evidence remains separately locked and byte-identical", () => {
  const pin = OFFICIAL_TRANSPILE_REFERENCE["7.1.0-beta"];
  const gz = readFileSync(new URL("../config/evidence/ts71/transpile.json.gz", import.meta.url));
  expect(sha256(gz)).toBe("84381544f1ba7532f3f20ff7167beccd3eea3828824cf8fe04015ce00d9a3d8e");
  expect(sha256(gz)).toBe(pin.release.sourceSha256);
  const records = (JSON.parse(gunzipSync(gz).toString("utf8")) as { records: Record<string, unknown>[] }).records;
  expect(lockedTranspileProjectionSha256()).toBe(transpileProjectionSha256(records));
  expect(pin.release.runId).toBe(46288892782);
  expect(pin.release.artifactId).toBe(15321232046);
  expect(OFFICIAL_TRANSPILE_REFERENCE["7.1.1-rc"].local.sourceBlob).not.toBe(pin.release.sourceBlob);
});
