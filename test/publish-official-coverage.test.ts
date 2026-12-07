import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { gunzipSync, gzipSync } from "node:zlib";
import {
  buildOfficialCoverage, writeOfficialCoverage, type OfficialCoverageBuildOptions,
} from "../scripts/publish-official-coverage.ts";
import { stagePublicOfficialCoverage, verifyProgramExclusions } from "../scripts/stage-public-reports-official.ts";
import { OFFICIAL_TRANSPILE_IDS } from "../scripts/official-transpile-reference.ts";
import { JS_PROJECT_CALIBRATION_PINS } from "../scripts/official-js-project-calibration-pins.ts";

const sha256 = (value: Uint8Array | string) => createHash("sha256").update(value).digest("hex");
const HASH = "a".repeat(64);
const rcPublication = JSON.parse(readFileSync(new URL("../config/evidence/ts71rc/publication/index.json", import.meta.url), "utf8")) as {
  snapshots: { evidence: { records: number } }[];
};
const withRc = (snapshots: number, records: number) => ({ snapshots: snapshots + rcPublication.snapshots.length,
  records: records + rcPublication.snapshots.reduce((total, snapshot) => total + snapshot.evidence.records, 0) });
const pins = {
  "5.9.3": { commit: "c63de15a992d37f0d6cec03ac7631872838602cb", tag: "v5.9.3" },
  "6.0.3": { commit: "050880ce59e30b356b686bd3144efe24f875ebc8", tag: "v6.0.3" },
  "7.1.0-beta": { commit: "3e9236361fa97a9e6c685f4833ac457ae2d8c50a", tag: null },
} as const;

function withRoot(check: (root: string) => void) {
  const root = mkdtempSync(join(tmpdir(), "tsc-official-build-"));
  try { check(root); } finally { rmSync(root, { recursive: true, force: true }); }
}

function jsExecuted(root: string, version: keyof typeof pins) {
  const entries = [
    { id: "compiler/A.ts#default", source: "compiler/A.ts", suite: "compiler", sourceSha256: HASH,
      configuration: { label: "", settings: {}, diagnosticCount: 0,
        execution: { configuredName: "A.ts", diagnosticCount: 0, inputFiles: [{ name: "A.ts", sha256: HASH }], baselinePassed: true, baselineFailure: null } },
      reference: { status: "verified-zero", path: null, sha256: null, observedArtifact: null, reason: "zero" } },
    { id: "conformance/B.ts#default", source: "conformance/B.ts", suite: "conformance", sourceSha256: "b".repeat(64),
      configuration: { label: "", settings: {}, diagnosticCount: 2,
        execution: { configuredName: "B.ts", diagnosticCount: 2, inputFiles: [{ name: "B.ts", sha256: "b".repeat(64) }], baselinePassed: true, baselineFailure: null } },
      reference: { status: "verified-nonzero", path: "B.errors.txt", sha256: "c".repeat(64), observedArtifact: null, reason: "two" } },
  ];
  const dir = join(root, `js-${version}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "executed-inventory.json"), JSON.stringify({
    schema: "tsc-compa-official-js-inventory", version: 1,
    authority: { corpus: { version, commit: pins[version].commit, tag: pins[version].tag }, enumeration: "official-js-runner-registration",
      execution: "complete", config: { light: true, runners: ["compiler"], runUnitTests: false, instrumented: "test fixture" },
      runnerSha256: HASH, suites: ["compiler", "conformance"], unsupportedSuites: [] },
    summary: { files: 2, instances: entries.length, defaultInstances: entries.length, namedInstances: 0, withErrorsFile: 1,
      verifiedZero: 1, verifiedNonzero: 1, withErrorsFileZeroSections: 0, inferredZeroWithArtifact: 0,
      inferredZeroWithoutArtifact: 0, unsupportedReference: 0, entries: entries.length },
    categories: { compiler: { files: 1, instances: 1, defaultInstances: 1, namedInstances: 0, withErrorsFile: 0, verifiedZero: 1,
      verifiedNonzero: 0, withErrorsFileZeroSections: 0, inferredZeroWithArtifact: 0, inferredZeroWithoutArtifact: 0, unsupportedReference: 0 },
      conformance: { files: 1, instances: 1, defaultInstances: 1, namedInstances: 0, withErrorsFile: 1, verifiedZero: 0,
      verifiedNonzero: 1, withErrorsFileZeroSections: 0, inferredZeroWithArtifact: 0, inferredZeroWithoutArtifact: 0, unsupportedReference: 0 } }, entries,
  }));
  return dir;
}

function projects(root: string, version: "5.9.3" | "6.0.3") {
  const file = join(root, `projects-${version}.json`);
  writeFileSync(file, JSON.stringify({
    schema: "tsc-compa-official-js-project-inventory", version: 1,
    authority: { category: "project", typescriptVersion: version, commit: pins[version].commit, runnerSha256: HASH },
    coverage: { sources: 1, official: 2, restored: 0, executed: 0, compared: 0, uncovered: 2 },
    referenceChecks: { passed: 1, failed: 0, "not-verified": 1, otherFailures: [] },
    records: [
      { id: "project/a.json#module=commonjs", referenceCheck: { status: "passed" } },
      { id: "project/a.json#module=amd", referenceCheck: { status: "not-verified" } },
    ],
  }));
  return file;
}

function program(root: string) {
  const file = join(root, "summary.json");
  writeFileSync(file, JSON.stringify({
    evidence: { candidateNative: "a".repeat(64), candidate: {
      adapter: "ts7-api", version: "7.1.0-beta",
      wrapperSha256: "2219f428a7e55aaf1f7ad85b9b0f0cf5078aeb76ccc9a7c6036c92d48f492ffd",
      sdkSha256: "d28f34c05665541d61360752231611263d60097fbc2039d383d85b352b03fc4f",
      nativeSha256: "a183b1956edbe7e7d98f2249858eedf2d8a9790809cc4909db1276e202faaa70" } },
    summary: { enumeratedInstances: 5, executionGatedInstances: 1 },
    coverage: { records: 4, restored: 3, executed: 3, compared: 2, rejected: 0, crashed: 0, timedOut: 1, uncovered: 1,
      byStage: { input: 0, invocation: 0, reference: 1, diagnostics: 0 },
      enumeratedCategories: [{ name: "compiler", instances: 5 }] },
    records: [
      { id: "compiler/A.ts#default", coverage: { result: "compared", restored: true, executed: true }, verdict: "pass" },
      { id: "compiler/B.ts#default", coverage: { result: "compared", restored: true, executed: true }, verdict: "fail" },
      { id: "compiler/C.ts#default", coverage: { result: "uncovered", restored: false, executed: false, stage: "reference", reason: "missing" }, verdict: null },
      { id: "compiler/D.ts#default", coverage: { result: "timeout", restored: true, executed: true }, verdict: "fail" },
    ],
  }));
  return file;
}

function cli(root: string) {
  const dir = join(root, "cli");
  mkdirSync(dir, { recursive: true });
  const inventory = {
    runnerCommit: pins["7.1.0-beta"].commit,
    records: [
      { test: "TestTsc", scenario: "a", baseline: "tsc", id: "TestTsc/tsc/a", baselineId: "tsc/a",
        kind: "check", args: ["--noEmit"], argsPresent: true, cwd: "", edits: 0, envKeys: [], outputIsTTY: false,
        ignoreCase: false, windowsStyleRoot: "", restoration: "one-shot-check-candidate" },
    ],
    captured: [],
  };
  const inventoryBytes = JSON.stringify(inventory);
  const digest = sha256(inventoryBytes);
  writeFileSync(join(dir, "inventory.json"), inventoryBytes);
  writeFileSync(join(dir, "metrics.json"), JSON.stringify({
    meta: {
      generatedAt: "2026-11-29T12:00:00Z", corpus: `microsoft/TypeScript@${pins["7.1.0-beta"].commit}`,
      tscVersion: "7.1.0-beta", mode: "official", adapter: "tsc-cli:node_modules/typescript-7-1/bin/tsc",
      verdictEligible: true,
      manifest: { sha256: digest, selectedIdsSha256: sha256(JSON.stringify(["TestTsc/tsc/a"])), parsedInputsSha256: digest },
      tools: { platform: "linux/x64",
        reference: { path: `official-tsctests:${pins["7.1.0-beta"].commit}`, version: "7.1.0-beta", sha256: digest },
        candidate: { path: "/home/runner/work/tsc-compa/tsc-compa/node_modules/typescript-7-1/bin/tsc",
          version: "Version 7.1.0-beta", sha256: "2219f428a7e55aaf1f7ad85b9b0f0cf5078aeb76ccc9a7c6036c92d48f492ffd",
          native: { path: "/home/runner/work/tsc-compa/tsc-compa/node_modules/@typescript/typescript-linux-x64/lib/tsc",
            sha256: "a183b1956edbe7e7d98f2249858eedf2d8a9790809cc4909db1276e202faaa70" } } },
      coverage: { records: 1, restored: 1, executed: 1, compared: 1, rejected: 0,
        crashed: 0, timedOut: 0, uncovered: 0, byStage: { input: 0, invocation: 0, reference: 0, diagnostics: 0 },
        enumeratedCategories: [{ name: "tsctests/check", instances: 1 }] },
    },
  }));
  writeFileSync(join(dir, "details.json"), JSON.stringify([
    { id: "TestTsc/tsc/a", coverage: { result: "compared", restored: true, executed: true },
      comparison: { compatibility: "pass" }, expected: [], actual: [] },
  ]));
  return dir;
}

const options = (root: string): OfficialCoverageBuildOptions => ({
  generatedAt: "2026-11-29T12:00:00Z",
  jsInventory: [{ version: "5.9.3", directory: jsExecuted(root, "5.9.3") }, { version: "6.0.3", directory: jsExecuted(root, "6.0.3") }],
  jsProjects: [{ version: "5.9.3", file: projects(root, "5.9.3") }, { version: "6.0.3", file: projects(root, "6.0.3") }],
  program: { version: "7.1.0-beta", summary: program(root) },
  cli: { version: "7.1.0-beta", directory: cli(root) },
});

test("builds six fixed-version snapshots from producer evidence without candidate data", () => withRoot((root) => {
  const built = buildOfficialCoverage(options(root));
  expect(built.index.snapshots.map((snapshot) => (snapshot as { id: string }).id))
    .toEqual(["js-5.9.3", "js-6.0.3", "js-projects-5.9.3", "js-projects-6.0.3", "ts7-program", "ts7-cli"]);
  expect(built.index.snapshots.every((snapshot) => !("rows" in snapshot))).toBe(true);
  expect(built.index.snapshots.filter((snapshot) => "candidate" in snapshot && (snapshot as { candidate: unknown }).candidate !== null).length).toBe(2);
  const programSnapshot = built.index.snapshots.find((snapshot) => (snapshot as { id: string }).id === "ts7-program") as unknown as Record<string, unknown>;
  expect(programSnapshot.selfCalibration).toEqual({ status: "verified", pass: 1, fail: 1,
    otherFailures: [{ id: "compiler/D.ts#default", result: "timeout" }], differences: [{ id: "compiler/B.ts#default" }] });
  expect(programSnapshot.candidate).toMatchObject({ adapter: "ts7-api", version: "7.1.0-beta" });
  expect(programSnapshot.referenceChecks).toBeNull();
  const cliSnapshot = built.index.snapshots.find((snapshot) => (snapshot as { id: string }).id === "ts7-cli") as unknown as Record<string, unknown>;
  expect(cliSnapshot.candidate).toEqual({ adapter: "tsc-cli", version: "7.1.0-beta",
    wrapperSha256: "2219f428a7e55aaf1f7ad85b9b0f0cf5078aeb76ccc9a7c6036c92d48f492ffd", sdkSha256: null,
    nativeSha256: "a183b1956edbe7e7d98f2249858eedf2d8a9790809cc4909db1276e202faaa70" });
  expect(cliSnapshot.selfCalibration).toEqual({ status: "verified", pass: 1, fail: 0, otherFailures: [], differences: [] });
  expect(built.evidence.map((item) => item.rowCount)).toEqual([2, 2, 2, 2, 4, 1]);
}));

test("writes a fresh evidence directory and stages it for Pages", () => withRoot((root) => {
  const out = join(root, "data", "official-coverage");
  const built = buildOfficialCoverage(options(root));
  writeOfficialCoverage(out, built);
  mkdirSync(join(root, "data", "reports"), { recursive: true });
  writeFileSync(join(root, "data", "reports", "catalog.json"), "{}");
  writeFileSync(join(root, "data", "reports", "index.json"), JSON.stringify({ schemaVersion: 1, reports: [] }));
  const staged = stagePublicOfficialCoverage(join(root, "data"), join(root, "site"));
  expect(staged).toEqual(withRc(6, 13));
  const html = readFileSync(join(root, "site", "official-coverage", "index.html"), "utf8");
  expect(html).toContain("外部候选比较：无");
  expect(html).toContain("通过一项检查不表示该配置为零诊断");
}));

test("refuses to overwrite non-empty output and rejects candidate or transient provenance", () => withRoot((root) => {
  const out = join(root, "out");
  mkdirSync(out);
  writeFileSync(join(out, "old"), "x");
  expect(() => writeOfficialCoverage(out, buildOfficialCoverage(options(root)))).toThrow("must be empty");

  const base = projects(root, "5.9.3");
  const forged = JSON.parse(readFileSync(base, "utf8"));
  forged.referenceChecks.passed = 2;
  writeFileSync(base, JSON.stringify(forged));
  expect(() => buildOfficialCoverage({ jsProjects: [{ version: "5.9.3", file: base }] })).toThrow("contradicts");

  const runUrl = JSON.parse(readFileSync(base, "utf8"));
  runUrl.referenceChecks = { passed: 1, failed: 0, "not-verified": 1, otherFailures: [] };
  runUrl.runUrl = "https://github.com/hax/tsc-compa/actions/runs/1";
  writeFileSync(base, JSON.stringify(runUrl));
  expect(() => buildOfficialCoverage({ jsProjects: [{ version: "5.9.3", file: base }] })).toThrow("workflow run URL");
}));

test("keeps JS ProjectRunner checks out of the candidate coverage columns", () => withRoot((root) => {
  const built = buildOfficialCoverage({ jsProjects: [{ version: "6.0.3", file: projects(root, "6.0.3") }] });
  const snapshot = built.index.snapshots[0] as unknown as Record<string, unknown>;
  expect(snapshot.counts).toEqual({ enumeratedInstances: 2 });
  expect(snapshot.referenceChecks).toEqual({ executed: 1, passed: 1, failed: 0, notRun: 1 });
  expect(snapshot.selfCalibration).toBeNull();
}));

test("legacy Program artifacts publish coverage with timeout listed and no self-calibration claim", () => withRoot((root) => {
  const file = join(root, "legacy-summary.json");
  writeFileSync(file, JSON.stringify({
    summary: { enumeratedInstances: 4, executionGatedInstances: 1 },
    coverage: { records: 3, restored: 3, executed: 3, compared: 2, rejected: 0, crashed: 0, timedOut: 1, uncovered: 0,
      byStage: { input: 0, invocation: 0, reference: 0, diagnostics: 0 },
      enumeratedCategories: [{ name: "compiler", instances: 4 }] },
    records: [
      { id: "compiler/A.ts#default", coverage: { result: "compared", restored: true, executed: true }, verdict: "pass" },
      { id: "compiler/B.ts#default", coverage: { result: "compared", restored: true, executed: true }, verdict: "fail" },
      { id: "compiler/C.ts#default", coverage: { result: "timeout", restored: true, executed: true }, verdict: "fail" },
    ],
  }));
  const built = buildOfficialCoverage({ program: { version: "7.1.0-beta", summary: file } });
  const snapshot = built.index.snapshots[0] as unknown as Record<string, unknown>;
  expect(snapshot.selfCalibration).toEqual({ status: "unverifiable", pass: 0, fail: 0,
    otherFailures: [{ id: "compiler/C.ts#default", result: "timeout" }], differences: [] });
  expect(snapshot.candidate).toBeNull();
  const rows = built.evidence[0]!.records.trim().split("\n").map((line) => JSON.parse(line));
  expect(rows.every((row) => !Object.hasOwn(row, "verdict"))).toBe(true);
}), 20_000);


test("rejects a foreign CLI corpus/tool identity instead of relabeling it as official TS7", () => withRoot((root) => {
  const dir = cli(root);
  const metricsPath = join(dir, "metrics.json");
  const metrics = JSON.parse(readFileSync(metricsPath, "utf8"));
  metrics.meta.corpus = "microsoft/TypeScript@050880ce59e30b356b686bd3144efe24f875ebc8";
  metrics.meta.tools.candidate.native.sha256 = "f".repeat(64);
  writeFileSync(metricsPath, JSON.stringify(metrics));
  expect(() => buildOfficialCoverage({ cli: { version: "7.1.0-beta", directory: dir } }))
    .toThrow("corpus is not the pinned TypeScript 7.1.0-beta commit");
  metrics.meta.corpus = `microsoft/TypeScript@${pins["7.1.0-beta"].commit}`;
  writeFileSync(metricsPath, JSON.stringify(metrics));
  expect(() => buildOfficialCoverage({ cli: { version: "7.1.0-beta", directory: dir } }))
    .toThrow("candidate is not the pinned TS7 npm Linux/x64 reference");
}));

test("rejects a CLI report whose details are not bound to the official invocation inventory", () => withRoot((root) => {
  const dir = cli(root);
  const detailsPath = join(dir, "details.json");
  const details = JSON.parse(readFileSync(detailsPath, "utf8"));
  details[0].id = "TestTsc/tsc/other";
  writeFileSync(detailsPath, JSON.stringify(details));
  expect(() => buildOfficialCoverage({ cli: { version: "7.1.0-beta", directory: dir } }))
    .toThrow("outside the official inventory");
}));

test("rejects JS execution evidence that contradicts configuration diagnostics or its source receipt", () => withRoot((root) => {
  const dir = jsExecuted(root, "5.9.3");
  const path = join(dir, "executed-inventory.json");
  const inventory = JSON.parse(readFileSync(path, "utf8"));
  inventory.entries[0].configuration.diagnosticCount = 1;
  writeFileSync(path, JSON.stringify(inventory));
  expect(() => buildOfficialCoverage({ jsInventory: [{ version: "5.9.3", directory: dir }] }))
    .toThrow("configuration diagnostic count does not match its execution evidence");

  const dir2 = jsExecuted(root, "5.9.3");
  const path2 = join(dir2, "executed-inventory.json");
  const inventory2 = JSON.parse(readFileSync(path2, "utf8"));
  inventory2.entries[0].configuration.execution.inputFiles = [];
  writeFileSync(path2, JSON.stringify(inventory2));
  expect(() => buildOfficialCoverage({ jsInventory: [{ version: "5.9.3", directory: dir2 }] }))
    .toThrow("inputFiles must be a non-empty array");

  const dir3 = jsExecuted(root, "5.9.3");
  const path3 = join(dir3, "executed-inventory.json");
  const inventory3 = JSON.parse(readFileSync(path3, "utf8"));
  inventory3.entries[0].configuration.execution.configuredName = "Other.ts";
  writeFileSync(path3, JSON.stringify(inventory3));
  expect(() => buildOfficialCoverage({ jsInventory: [{ version: "5.9.3", directory: dir3 }] }))
    .toThrow("does not match A.ts");
}));

test("fixture replay has a separate environment identity and rejects mismatched evidence", () => withRoot((root) => {
  const report = cli(root);
  const [nativeSha256, wrapperSha256] = [
    "a183b1956edbe7e7d98f2249858eedf2d8a9790809cc4909db1276e202faaa70",
    "2219f428a7e55aaf1f7ad85b9b0f0cf5078aeb76ccc9a7c6036c92d48f492ffd",
  ];
  const synthetic = "7dee939514de4bde7a51760a39e2b3bfa068bfc4a2939e1dbad2bfdf2dc4662e";
  const metricsPath = join(report, "metrics.json");
  const metrics = JSON.parse(readFileSync(metricsPath, "utf8"));
  const candidate = metrics.meta.tools.candidate;
  const manifest = {
    schema: "tsc-compa-official-fixture-libs", version: 1,
    source: { syntheticLibSha256: synthetic, syntheticLibBytes: 651,
      sys: { sha256: "b99b42a196eff312d5942ff5f846d5344897aedc6cac15048f022a91577db7a6" },
      libNames: { sha256: "3075c28e2d38744e3da41e4e815c40e41d8eb670dfcbf08c438a8d74b753da30", count: 116 } },
    native: { wrapper: { sha256: wrapperSha256 }, sourceSha256: nativeSha256, copiedSha256: nativeSha256 },
    delivered: Array.from({ length: 116 }, (_, i) => ({ name: `lib.unit${i}.d.ts`, sha256: synthetic, bytes: 651 })),
    manifestSha256: "",
  };
  manifest.manifestSha256 = sha256(JSON.stringify(manifest));
  candidate.version = "7.1.0-beta";
  candidate.native.path = "/runner/work/official-cli/fixture-libs/tsc";
  candidate.fixtureLibs = { manifestSha256: manifest.manifestSha256, syntheticLibSha256: synthetic,
    wrapperSha256, sourceNativeSha256: nativeSha256, delivered: 116 };
  writeFileSync(metricsPath, JSON.stringify(metrics));
  const libs = join(root, "fixture-libs.json");
  writeFileSync(libs, JSON.stringify(manifest));
  const options: OfficialCoverageBuildOptions = { cliFixture: { version: "7.1.0-beta", report, libs } };
  const built = buildOfficialCoverage(options);
  candidate.version = "Version 7.1.0-beta";
  candidate.native.path = "/runner/work/node_modules/@typescript/typescript-linux-x64/lib/tsc";
  writeFileSync(metricsPath, JSON.stringify(metrics));
  expect(() => buildOfficialCoverage({ cli: { version: "7.1.0-beta", directory: report } }))
    .toThrow("A standard CLI report cannot carry fixture-libs evidence");
  candidate.version = "7.1.0-beta";
  candidate.native.path = "/runner/work/official-cli/fixture-libs/tsc";
  writeFileSync(metricsPath, JSON.stringify(metrics));
  expect(built.index.snapshots[0]).toMatchObject({ kind: "ts7-cli-fixture", id: "ts7-cli-fixture",
    fixture: { syntheticLibSha256: synthetic, delivered: 116 }, selfCalibration: { status: "verified", pass: 1 } });
  writeOfficialCoverage(join(root, "data", "official-coverage"), built);
  stagePublicOfficialCoverage(join(root, "data"), join(root, "site"));
  const html = readFileSync(join(root, "site", "official-coverage", "index.html"), "utf8");
  expect(html).toContain("不是原装 npm 编译环境");
  expect(html).toContain("自校准结果");
  manifest.source.syntheticLibSha256 = "f".repeat(64);
  writeFileSync(libs, JSON.stringify(manifest));
  expect(() => buildOfficialCoverage(options)).toThrow("not the fixed official synthetic library environment");
}));


const transpileFixtures = {
  "5.9.3": "/private/tmp/pr47-docs-ca3c6ca.8Jrmtc/evidence/js-5.9.3/transpile-inventory.json",
  "6.0.3": "/private/tmp/pr47-docs-ca3c6ca.8Jrmtc/evidence/js-6.0.3/transpile-inventory.json",
  "7.1.0-beta": "/private/tmp/tsc-46-final-artifacts.rLp7ph/transpile-inventory.json",
} as const;

test.skipIf(!Object.values(transpileFixtures).every(existsSync))(
  "publishes the real pinned 37/37/41 transpile reference set without candidate execution", () => withRoot((root) => {
    const built = buildOfficialCoverage({
      generatedAt: "2026-11-30T03:00:00Z",
      transpile: (Object.entries(transpileFixtures) as [keyof typeof pins, string][])
        .map(([version, inventory]) => ({ version, inventory })),
    });
    expect(built.index.snapshots.map((snapshot) => [snapshot.id, snapshot.counts, snapshot.referenceOutcomes])).toEqual([
      ["transpile-5.9.3", { enumeratedInstances: 37, comparedInstances: 0, uncoveredInstances: 37 },
        { passed: 37, failed: 0, notRun: 0 }],
      ["transpile-6.0.3", { enumeratedInstances: 37, comparedInstances: 0, uncoveredInstances: 37 },
        { passed: 37, failed: 0, notRun: 0 }],
      ["transpile-7.1.0-beta", { enumeratedInstances: 41, comparedInstances: 0, uncoveredInstances: 41 },
        { passed: 41, failed: 0, notRun: 0 }],
    ]);
    for (const snapshot of built.index.snapshots) {
      expect(snapshot.candidate).toBeNull();
      expect(snapshot.selfCalibration).toBeNull();
      expect(snapshot.evidence.records).toBe(Number(snapshot.counts.enumeratedInstances));
    }
    writeOfficialCoverage(join(root, "data", "official-coverage"), built);
    expect(stagePublicOfficialCoverage(join(root, "data"), join(root, "site")))
      .toEqual(withRc(3, 115));
    const html = readFileSync(join(root, "site", "official-coverage", "index.html"), "utf8");
    expect(html).toContain("官方 TranspileRunner 的输出基线核对");
    expect(html).toContain("实际候选已比较 0 条");
    expect(html).toContain("官方 TranspileBaselineRunner 源文件 SHA-256");
    expect(html).toContain("d273f976c9a84a7796d227ba98f75745ce71530a0262dc6885ea442cfafdaae2");
    expect(html).not.toContain("诊断命中：");
  }), 30_000);


function transpileInventory(root: string, overrides: Record<string, unknown> = {}): string {
  const path = join(root, "transpile-inventory.json");
  const records = OFFICIAL_TRANSPILE_IDS["5.9.3"].map((id) => ({ id, source: id.slice(0, id.indexOf("#")),
    configuration: id.slice(id.indexOf("#") + 1, id.lastIndexOf(":")), kind: id.endsWith(":declaration") ? "declaration" : "js",
    officialTest: `transpile test ${id}`,
    coverage: { result: "uncovered", stage: "input", reason: "no candidate replay", restored: false, executed: false },
    referenceCheck: { status: "passed" } }));
  const sources = [...new Set(records.map(({ source }) => source))].map((source) => ({ source, sha256: "d".repeat(64) }));
  writeFileSync(path, JSON.stringify({
    schema: "tsc-compa-official-js-transpile", version: 1,
    authority: { category: "transpile", corpus: { version: "5.9.3", commit: pins["5.9.3"].commit, tag: "v5.9.3" },
      runnerSha256: "a".repeat(64) },
    coverage: { sources: sources.length, official: records.length, restored: 0, executed: 0, compared: 0, uncovered: records.length },
    sources,
    referenceChecks: { passed: records.length, failed: 0, "not-verified": 0, otherFailures: [] },
    records,
    ...overrides,
  }));
  return path;
}

test("rejects a transpile inventory whose coverage summary leaks candidate execution or changes the denominator", () => withRoot((root) => {
  const base = JSON.parse(readFileSync(transpileInventory(root), "utf8"));
  const write = (mutate: (value: Record<string, any>) => void) => {
    const value = JSON.parse(JSON.stringify(base));
    mutate(value);
    const path = join(root, "coverage-variant.json");
    writeFileSync(path, JSON.stringify(value));
    return path;
  };
  expect(() => buildOfficialCoverage({ transpile: [{ version: "5.9.3",
    inventory: write((value) => { value.coverage.compared = 1; value.coverage.uncovered = 1; }) }] }))
    .toThrow("coverage summary contradicts its per-case evidence");
  expect(() => buildOfficialCoverage({ transpile: [{ version: "5.9.3",
    inventory: write((value) => { value.coverage.official = 3; }) }] }))
    .toThrow("coverage summary contradicts its per-case evidence");
  expect(() => buildOfficialCoverage({ transpile: [{ version: "5.9.3",
    inventory: write((value) => { value.authority.category = "compiler"; }) }] }))
    .toThrow("not in the official transpile category");
  const wrongSource = join(root, "wrong-ts71-source.json");
  writeFileSync(wrongSource, JSON.stringify({
    schema: "tsc-compa-official-ts71-transpile", version: 1,
    authority: { category: "transpile", version: "7.1.0-beta", commit: pins["7.1.0-beta"].commit, sourceSha: "f".repeat(64) },
    coverage: { sources: 1, official: 1, restored: 0, executed: 0, compared: 0, uncovered: 1 },
    records: [{ id: "transpile/demo.ts#default:js", source: "transpile/demo.ts", officialTest: "TestTranspile/demo",
      baseline: "transpile/demo.js", kind: "js", referenceCheck: "passed", referenceReason: null,
      coverage: { result: "uncovered", stage: "input", restored: false, executed: false, reason: "no candidate replay" },
      sourceSha256: "d".repeat(64), baselineSha256: "e".repeat(64) }],
  }));
  expect(() => buildOfficialCoverage({ transpile: [{ version: "7.1.0-beta", inventory: wrongSource }] }))
    .toThrow("not the pinned TranspileBaselineRunner source");
}));

test("builds an explicit optional-input gap without synthetic zero-case rows", () => withRoot((root) => {
  const built = buildOfficialCoverage({
    transpile: [{ version: "5.9.3", inventory: transpileInventory(root) }],
    gaps: [{ kind: "transpile-reference", version: "7.1.0-beta", artifact: "official-ts71-transpile",
      reason: "optional official transpile artifact absent from this trusted run" }],
  });
  expect(built.index.snapshots.map((snapshot) => snapshot.id)).toEqual(["transpile-5.9.3"]);
  expect(built.index.gaps).toEqual([{ kind: "transpile-reference", version: "7.1.0-beta",
    artifact: "official-ts71-transpile", reason: "optional official transpile artifact absent from this trusted run" }]);
  expect(built.index.snapshots.some((snapshot) => snapshot.version === "7.1.0-beta" && snapshot.kind === "transpile-reference")).toBe(false);
  const cached = join(root, "cached-ts71-transpile.json");
  writeFileSync(cached, gunzipSync(readFileSync(new URL("../config/evidence/ts71/transpile.json.gz", import.meta.url))));
  expect(() => buildOfficialCoverage({
    transpile: [{ version: "7.1.0-beta", inventory: cached }],
    gaps: [{ kind: "transpile-reference", version: "7.1.0-beta", artifact: "official-ts71-transpile", reason: "absent" }],
  })).toThrow("also has evidence in this build");
  expect(() => buildOfficialCoverage({ transpile: [{ version: "5.9.3", inventory: transpileInventory(root) }],
    gaps: [{ kind: "transpile-reference", version: "7.1.0-beta", artifact: "../artifact", reason: "absent" }] }))
    .toThrow("artifact name is unsafe");
  expect(buildOfficialCoverage({ transpile: [{ version: "5.9.3", inventory: transpileInventory(root) }], gaps: [] }).index.gaps).toEqual([]);
}), 20_000);

test("rejects duplicate, missing and leaked-execution transpile records", () => withRoot((root) => {
  const base = JSON.parse(readFileSync(transpileInventory(root), "utf8"));
  const write = (mutate: (value: Record<string, any>) => void) => {
    const value = JSON.parse(JSON.stringify(base));
    mutate(value);
    const path = join(root, "variant.json");
    writeFileSync(path, JSON.stringify(value));
    return path;
  };
  expect(() => buildOfficialCoverage({ transpile: [{ version: "5.9.3",
    inventory: write((value) => { value.records.push({ ...value.records[0] }); }) }] })).toThrow("duplicate ID");
  expect(() => buildOfficialCoverage({ transpile: [{ version: "5.9.3",
    inventory: write((value) => { value.sources.push({ source: "transpile/missing.ts", sha256: "f".repeat(64) }); }) }] }))
    .toThrow("uncovered source");
  expect(() => buildOfficialCoverage({ transpile: [{ version: "5.9.3",
    inventory: write((value) => { value.records[0].coverage = { result: "compared", stage: "input", reason: "x", restored: true, executed: true }; }) }] }))
    .toThrow("must remain an unattempted input-stage gap");
  expect(() => buildOfficialCoverage({ transpile: [{ version: "5.9.3",
    inventory: write((value) => { value.records[0].source = "transpile/other.ts"; }) }] }))
    .toThrow("does not match its source");
  expect(() => buildOfficialCoverage({ transpile: [{ version: "5.9.3",
    inventory: write((value) => { value.referenceChecks.passed = 1; }) }] }))
    .toThrow("reference summary contradicts");
}));

test("rejects a transpile inventory pinned to another version", () => withRoot((root) => {
  const path = join(root, "wrong.json");
  writeFileSync(path, JSON.stringify({
    schema: "tsc-compa-official-js-transpile", version: 1,
    authority: { category: "transpile", corpus: { version: "6.0.3", commit: pins["6.0.3"].commit, tag: "v6.0.3" }, runnerSha256: "a".repeat(64) },
    sources: [{ source: "transpile/demo.ts", sha256: "d".repeat(64) }],
    records: [],
  }));
  expect(() => buildOfficialCoverage({ transpile: [{ version: "5.9.3", inventory: path }] }))
    .toThrow("pinned corpus");
}));

test("binds JS TranspileRunner to its sibling execution inventory and requires it for both official JS versions", () => withRoot((root) => {
  const five = JSON.parse(readFileSync(transpileInventory(root), "utf8"));
  const forge = (source: string, value: Record<string, any>) => {
    writeFileSync(source, JSON.stringify(value));
    return source;
  };
  const executedDir = jsExecuted(root, "5.9.3");
  const executed = JSON.parse(readFileSync(join(executedDir, "executed-inventory.json"), "utf8"));
  expect(() => buildOfficialCoverage({
    jsInventory: [{ version: "5.9.3", directory: executedDir }],
  })).not.toThrow();
  expect(buildOfficialCoverage({
    jsInventory: [{ version: "5.9.3", directory: executedDir }],
  }).index.snapshots.map(({ kind, version }) => `${kind}:${version}`))
    .toEqual(["js-reference:5.9.3"]);
  const mismatch = JSON.parse(readFileSync(transpileInventory(root), "utf8"));
  mismatch.authority.runnerSha256 = "b".repeat(64);
  writeFileSync(join(root, "runner-mismatch.json"), JSON.stringify(mismatch));
  expect(() => buildOfficialCoverage({
    jsInventory: [{ version: "5.9.3", directory: executedDir }],
    transpile: [{ version: "5.9.3", inventory: join(root, "runner-mismatch.json") }],
  })).toThrow("is not bound to its sibling execution inventory");
  expect(buildOfficialCoverage({
    jsInventory: [{ version: "5.9.3", directory: executedDir }],
    transpile: [{ version: "5.9.3", inventory: transpileInventory(root) }],
  }).index.snapshots.map(({ kind, version }) => `${kind}:${version}`))
    .toEqual(["js-reference:5.9.3", "transpile-reference:5.9.3"]);
  expect(buildOfficialCoverage({ transpile: [{ version: "5.9.3", inventory: forge(join(root, "solo.json"), five) }] })
    .index.snapshots[0]!.source.runnerSha256).toBe(executed.authority.runnerSha256);
}));

test("rejects a self-consistent truncated official denominator at ingestion and staging", () => withRoot((root) => {
  const truncated = JSON.parse(readFileSync(transpileInventory(root), "utf8"));
  truncated.records = truncated.records.slice(1);
  truncated.coverage.official = truncated.records.length;
  truncated.coverage.uncovered = truncated.records.length;
  truncated.referenceChecks.passed = truncated.records.length;
  writeFileSync(join(root, "truncated.json"), JSON.stringify(truncated));
  expect(() => buildOfficialCoverage({ transpile: [{ version: "5.9.3", inventory: join(root, "truncated.json") }] }))
    .toThrow("transpile reference denominator is not the pinned 37 instances");
}));

test("rejects a JS TranspileRunner snapshot without its required runner hash", () => withRoot((root) => {
  const built = buildOfficialCoverage({ transpile: [{ version: "5.9.3", inventory: transpileInventory(root) }] });
  built.index.snapshots[0]!.source.runnerSha256 = null;
  writeOfficialCoverage(join(root, "data", "official-coverage"), built);
  expect(() => stagePublicOfficialCoverage(join(root, "data"), join(root, "site")))
    .toThrow("official-runner snapshots require the built runner SHA-256");
}));

test("replays the cached TS7 worker output through publisher and Pages with release provenance", () => withRoot((root) => {
  const worker = join(root, "artifacts", "transpile-inventory.json");
  const replay = spawnSync(process.execPath, ["scripts/reuse-official-ts71-reference.ts", "transpile", worker], {
    cwd: join(import.meta.dir, ".."), encoding: "utf8", timeout: 20_000,
  });
  expect(replay.stderr).toBe("");
  expect(replay.status).toBe(0);
  const workerInventory = JSON.parse(readFileSync(worker, "utf8"));
  expect(workerInventory).toMatchObject({ coverage: { official: 41, compared: 0 }, configuredTests: 28 });
  const built = buildOfficialCoverage({ transpile: [{ version: "7.1.0-beta", inventory: worker }] });
  expect(built.index.snapshots[0]).toMatchObject({ id: "transpile-7.1.0-beta",
    release: { runId: 46288892782, artifactId: 15321232046 } });
  writeOfficialCoverage(join(root, "data", "official-coverage"), built);
  expect(stagePublicOfficialCoverage(join(root, "data"), join(root, "site"))).toEqual(withRc(1, 41));
  const html = readFileSync(join(root, "site", "official-coverage", "index.html"), "utf8");
  expect(html).toContain("原 Actions run 46288892782");
  expect(html).toContain("b37a3983bedbf75397b56af29ea7cc3ddf7f4f31c53dde7902bb5291a4aede4f");
  expect(html).not.toContain("诊断命中：");
}), 30_000);

test("rejects mutated cached TS7 bytes and same-ID projection tampering at ingestion", () => withRoot((root) => {
  const worker = join(root, "artifacts", "transpile-inventory.json");
  const replay = spawnSync(process.execPath, ["scripts/reuse-official-ts71-reference.ts", "transpile", worker], {
    cwd: join(import.meta.dir, ".."), encoding: "utf8", timeout: 20_000,
  });
  expect(replay.status).toBe(0);
  const exact = readFileSync(worker, "utf8");
  const source = JSON.parse(exact);
  const reserialized = join(root, "reserialized.json");
  writeFileSync(reserialized, JSON.stringify(source));
  expect(() => buildOfficialCoverage({ transpile: [{ version: "7.1.0-beta", inventory: reserialized }] }))
    .toThrow("bytes are not the pinned cached member");
  const changed = { ...source, records: source.records.map((row: Record<string, unknown>, index: number) => index === 0
    ? { ...row, referenceCheck: "failed", baselineSha256: "0".repeat(64) } : row) };
  const tampered = join(root, "tampered.json");
  writeFileSync(tampered, JSON.stringify(changed));
  expect(() => buildOfficialCoverage({ transpile: [{ version: "7.1.0-beta", inventory: tampered }] }))
    .toThrow("bytes are not the pinned cached member");
  expect(buildOfficialCoverage({ transpile: [{ version: "7.1.0-beta", inventory: worker }] }).index.snapshots).toHaveLength(1);
}), 20_000);

const calibrationVersion = "5.9.3";
const calibrationFixture = {
  version: calibrationVersion, scope: "official-js-project-runner-diagnostics",
  authority: { packageVersion: calibrationVersion, commit: pins[calibrationVersion].commit,
    runnerSha256: "92ae18d1f98e800faca8a79e13e257809b02258fe0495237dc33a309b04d61ca" },
  candidate: { version: calibrationVersion, sha256: "3ae902c92cc44dace175c0e69e13a4b0899f6983c6121d76b9ab8dd5795e7675" },
  captureSha256: JS_PROJECT_CALIBRATION_PINS[calibrationVersion].captureSha256,
  rows: [{ id: "project/truncated.json#module=amd", equal: true, expected: [], actual: [],
    coverage: { result: "compared", executed: true, restored: true } }],
};

test("ProjectRunner self-calibration rejects a wrong compiler, forged comparison and truncated official IDs", () => withRoot((root) => {
  const file = join(root, "replay.json");
  const build = () => buildOfficialCoverage({ jsProjectCalibration: [{ version: calibrationVersion, file }] });
  writeFileSync(file, JSON.stringify({ ...calibrationFixture, candidate: { ...calibrationFixture.candidate, sha256: HASH } }));
  expect(build).toThrow("does not use the pinned runner and npm compiler");
  writeFileSync(file, JSON.stringify({ ...calibrationFixture, captureSha256: HASH }));
  expect(build).toThrow("does not identify the pinned official capture");
  writeFileSync(file, JSON.stringify({ ...calibrationFixture, rows: [{ ...calibrationFixture.rows[0], equal: false }] }));
  expect(build).toThrow("verdict contradicts its diagnostics");
  writeFileSync(file, JSON.stringify({ ...calibrationFixture, rows: [{ ...calibrationFixture.rows[0], expected: [null], actual: [null] }] }));
  expect(build).toThrow("must be an object");
  writeFileSync(file, JSON.stringify(calibrationFixture));
  expect(build).toThrow("does not match the fixed official IDs");
}));

const projectProducer = { runId: 1, runAttempt: 1, createdAt: "2026-11-30T00:00:00Z", headSha: "a".repeat(40),
  workflow: ".github/workflows/official-coverage-evidence.yml" };

test("ProjectRunner staging rejects missing verdicts and CI attribution", () => withRoot((root) => {
  const version = calibrationVersion;
  const pin = JS_PROJECT_CALIBRATION_PINS[version];
  const dir = join(root, "official-coverage");
  const id = `js-projects-calibration-${version}`;
  const file = `evidence/${id}.jsonl.gz`;
  const bytes = gzipSync(Buffer.from(JSON.stringify({ id: "project/baseline.json#module=commonjs",
    coverage: { result: "compared", restored: true, executed: true }, verdict: null }) + "\n"));
  const snapshot = { id, kind: "js-projects-calibration", version, label: "Local replay", generatedAt: projectProducer.createdAt,
    source: { repository: "microsoft/TypeScript", ...pins[version], runnerSha256: pin.runnerSha256, workflow: "local-projectrunner-replay" },
    candidate: { adapter: "js-project-runner", version, compilerSha256: pin.compilerSha256 },
    projectCalibrationEvidence: { captureSha256: pin.captureSha256, replaySha256: pin.replaySha256 },
    categories: [{ name: "project", instances: 1 }], referenceChecks: null,
    counts: { enumeratedInstances: 1, executionGatedInstances: 0, plannedInstances: 1, restoredInstances: 1,
      executedInstances: 1, comparedInstances: 1, configurationRejectedInstances: 0, crashedInstances: 0, timedOutInstances: 0,
      uncoveredInstances: 0, uncoveredByStage: { input: 0, invocation: 0, reference: 0, diagnostics: 0 } },
    selfCalibration: { status: "verified", pass: 0, fail: 0, otherFailures: [], differences: [] },
    evidence: { file, format: "jsonl+gzip", bytes: bytes.length, sha256: sha256(bytes), records: 1 } };
  mkdirSync(join(dir, "evidence"), { recursive: true });
  writeFileSync(join(dir, file), bytes);
  const stage = (value: unknown) => {
    writeFileSync(join(dir, "index.json"), JSON.stringify({ schemaVersion: 1, snapshots: [value] }));
    stagePublicOfficialCoverage(root, join(root, "site"));
  };
  expect(() => stage(snapshot)).toThrow("ProjectRunner comparison without a verdict");
  expect(() => stage({ ...snapshot, producer: projectProducer })).toThrow("fixed local evidence, not a CI producer artifact");
  expect(() => stage({ ...snapshot, projectCalibrationEvidence: { ...snapshot.projectCalibrationEvidence, replaySha256: HASH } }))
    .toThrow("does not identify the pinned capture and replay");
  expect(() => buildOfficialCoverage({ producer: projectProducer, jsProjectCalibration: [{ version, file: "unused" }] }))
    .toThrow("fixed local evidence, not a CI producer artifact");
}));

const projectReplays = process.env.TSC_PROJECT_CALIBRATION_EVIDENCE;
const projectCaptures = process.env.TSC_PROJECT_CALIBRATION_CAPTURES;
test.skipIf(!projectReplays || !projectCaptures)("independently derives ProjectRunner locks from official captures and exact replay diagnostics", () => {
  for (const version of ["5.9.3", "6.0.3"] as const) {
    const captureBytes = readFileSync(join(projectCaptures!, `${version}.json`));
    const replayBytes = readFileSync(join(projectReplays!, `${version}.json`));
    const capture = JSON.parse(captureBytes.toString("utf8")) as { selection: unknown; records: { id: string;
      input: { cwd: string; invocation: { roots: string[] }; sources: { file: string }[]; defaultLibrary: string };
      reference: { result: string; items: unknown[] } }[] };
    const replay = JSON.parse(replayBytes.toString("utf8")) as { captureSha256: string; rows: { id: string;
      expected: unknown[]; actual: unknown[]; equal: boolean; coverage: { result: string; restored: boolean; executed: boolean };
      delivery: { roots: { file: string; path: string; loaded: boolean }[]; defaultLibrary: string } }[] };
    const pin = JS_PROJECT_CALIBRATION_PINS[version];
    expect(capture.selection).toBeNull();
    expect(sha256(captureBytes)).toBe(pin.captureSha256);
    expect(replay.captureSha256).toBe(pin.captureSha256);
    expect(sha256(replayBytes)).toBe(pin.replaySha256);
    expect(replay.rows).toHaveLength(pin.instances);
    const reference = new Map(capture.records.map((row) => [row.id, row]));
    const rowsById = new Map(replay.rows.map((row) => [row.id, row]));
    const ids = [...reference.keys()].sort();
    expect(ids).toEqual([...rowsById.keys()].sort());
    expect(sha256(JSON.stringify(ids))).toBe(pin.idsSha256);
    const projection = ids.map((id) => {
      const { reference: expected, input } = reference.get(id)!;
      const row = rowsById.get(id)!;
      const canonicalPath = (file: string) => posix.resolve(input.cwd, file.replaceAll("\\", "/"));
      const loaded = new Set(input.sources.map(({ file }) => canonicalPath(file)));
      const roots = input.invocation.roots.map((file) => ({ file, path: canonicalPath(file), loaded: loaded.has(canonicalPath(file)) }));
      expect(row.delivery).toEqual({ roots, defaultLibrary: input.defaultLibrary });
      const equal = isDeepStrictEqual(expected.items, row.actual);
      if (expected.result !== "passed" || !isDeepStrictEqual(row.expected, expected.items) || row.equal !== equal ||
          row.coverage.result !== "compared" || !row.coverage.restored || !row.coverage.executed) {
        throw new Error(`Replay does not match the official capture for ${id}`);
      }
      return [id, "compared", true, true, null, null, equal ? "pass" : "fail"];
    });
    expect(sha256(JSON.stringify(projection))).toBe(pin.projectionSha256);
  }
});

test.skipIf(!projectReplays)("stages both real fixed ProjectRunner diagnostic replays without external candidate results", () => withRoot((root) => {
  const built = buildOfficialCoverage({ jsProjectCalibration: (["5.9.3", "6.0.3"] as const)
    .map((version) => ({ version, file: join(projectReplays!, `${version}.json`) })) });
  expect(built.index.snapshots.map(({ kind, selfCalibration, counts, evidence }) =>
    [kind, selfCalibration?.pass, counts.uncoveredInstances, evidence.records])).toEqual([
      ["js-projects-calibration", 634, 0, 634], ["js-projects-calibration", 632, 0, 632],
  ]);
  writeOfficialCoverage(join(root, "data", "official-coverage"), built);
  expect(stagePublicOfficialCoverage(join(root, "data"), join(root, "site"))).toEqual(withRc(2, 1266));
  const html = readFileSync(join(root, "site", "official-coverage", "index.html"), "utf8");
  expect(html).toContain("覆盖不完整");
  expect(html).toContain("不包括模块解析、产物或声明断言");
  expect(html).toContain("无第三方候选结果");
  expect(html).toContain("已核验并固定的本地重放；不是 CI 工件");
}));

test.skipIf(!projectReplays)("rejects fabricated comparisons and rehashed Pages verdicts for the real ProjectRunner IDs", () => withRoot((root) => {
  const version = calibrationVersion;
  const file = join(projectReplays!, `${version}.json`);
  const report = JSON.parse(readFileSync(file, "utf8"));
  expect(report.rows.some((row: { expected: unknown[] }) => row.expected.length > 0)).toBeTrue();
  const forged = join(root, "forged.json");
  writeFileSync(forged, JSON.stringify({ ...report, rows: report.rows.map((row: object) => ({ ...row, expected: [], actual: [] })) }));
  expect(() => buildOfficialCoverage({ jsProjectCalibration: [{ version, file: forged }] }))
    .toThrow("replay bytes do not match the pinned verified report");

  const built = buildOfficialCoverage({ jsProjectCalibration: [{ version, file }] });
  const snapshot = built.index.snapshots[0]!;
  const rows = built.evidence[0]!.records.trimEnd().split("\n").map((line) => JSON.parse(line));
  const dir = join(root, "official-coverage");
  writeOfficialCoverage(dir, built);
  const stage = (rows: readonly unknown[], calibration: NonNullable<typeof snapshot.selfCalibration>) => {
    const bytes = gzipSync(Buffer.from(rows.map((row) => JSON.stringify(row)).join("\n") + "\n"));
    writeFileSync(join(dir, snapshot.evidence.file), bytes);
    writeFileSync(join(dir, "index.json"), JSON.stringify({ ...built.index, snapshots: [{ ...snapshot,
      selfCalibration: calibration, evidence: { ...snapshot.evidence, bytes: bytes.length, sha256: sha256(bytes) } }] }));
    return stagePublicOfficialCoverage(root, join(root, "site"));
  };
  const calibration = snapshot.selfCalibration!;
  expect(() => stage(rows.map((row) => ({ ...row, verdict: null })), { ...calibration, pass: 0 }))
    .toThrow("ProjectRunner comparison without a verdict");
  expect(() => stage([{ ...rows[0], verdict: "fail" }, ...rows.slice(1)],
    { ...calibration, pass: calibration.pass - 1, fail: 1, differences: [{ id: rows[0].id }] }))
    .toThrow("does not match the pinned published projection");
  expect(stage(rows.toReversed(), calibration)).toEqual(withRc(1, 634));
}));

test("publishes the fixed official Program exclusions separately from executable coverage", () => withRoot((root) => {
  const sourceBytes = gunzipSync(readFileSync(new URL("../config/evidence/ts71/program.json.gz", import.meta.url)));
  const inventory = JSON.parse(sourceBytes.toString("utf8"));
  const records = [], runnerExclusions = [];
  for (const { id, suite, source, configuration, runnerSkipReason } of inventory.entries) {
    if (configuration === null) runnerExclusions.push({ id, suite, source, kind: "source", reason: runnerSkipReason });
    else if (configuration.executionGate !== "runs") runnerExclusions.push({ id, suite, source, kind: "configuration",
      gate: configuration.executionGate, reason: configuration.executionGateReason });
    else records.push({ id, coverage: { result: "uncovered", stage: "invocation", reason: "Fixture: no replay", restored: false, executed: false } });
  }
  const summary = { records, runnerExclusions, summary: inventory.summary, coverage: { records: records.length,
    restored: 0, executed: 0, compared: 0, rejected: 0, crashed: 0, timedOut: 0, uncovered: records.length,
    byStage: { input: 0, invocation: records.length, reference: 0, diagnostics: 0 },
    enumeratedCategories: inventory.authority.categories.map(({ name, enumeratedInstances }: { name: string; enumeratedInstances: number }) =>
      ({ name, instances: enumeratedInstances })) } };
  const file = join(root, "real-program-inventory.json");
  writeFileSync(file, JSON.stringify(summary));
  const options = { program: { version: "7.1.0-beta" as const, summary: file } };
  const built = buildOfficialCoverage(options);
  const snapshot = built.index.snapshots[0]!;
  expect(snapshot.runnerExclusions).toEqual({ sources: 42, configurations: 1720 });
  expect(snapshot.executableCategories).toEqual([{ name: "compiler", instances: 7074 }, { name: "conformance", instances: 6654 }]);
  expect(snapshot.counts).toMatchObject({ plannedInstances: 13728, executedInstances: 0, comparedInstances: 0, uncoveredInstances: 13728 });
  expect(snapshot.evidence.records).toBe(15490);
  expect(built.evidence[0]!.records.trim().split("\n").slice(-1).map((line) => JSON.parse(line))).toEqual([
    { runnerExclusion: runnerExclusions.at(-1) },
  ]);
  writeOfficialCoverage(join(root, "data", "official-coverage"), built);
  stagePublicOfficialCoverage(join(root, "data"), join(root, "site"));
  const html = readFileSync(join(root, "site", "official-coverage", "index.html"), "utf8");
  expect(html).toContain("官方可执行 Program 配置：13728");
  expect(html).toContain("分项可执行实例</dt><dd>compiler 7074、conformance 6654");
  writeFileSync(file, JSON.stringify({ ...summary, executableCategories: [{ name: "compiler", instances: 13728 }] }));
  expect(() => buildOfficialCoverage(options)).toThrow("executable categories contradict");
  expect(html).toContain("官方另排除 1720 个配置和 42 个源用例");
  expect(html).toContain("测试器未覆盖 13728");
  // Consistent record counts and a well-formed but invented source exclusion aren't sufficient.
  const replacement = { ...runnerExclusions[0], id: "compiler/Invented.ts#runner-skip", source: "compiler/Invented.ts" };
  writeFileSync(file, JSON.stringify({ ...summary, runnerExclusions: [replacement, ...runnerExclusions.slice(1)] }));
  expect(() => buildOfficialCoverage(options)).toThrow("do not match the fixed runner inventory");
  const indexFile = join(root, "data", "official-coverage", "index.json");
  const evidenceFile = join(root, "data", "official-coverage", snapshot.evidence.file);
  const rows = built.evidence[0]!.records.trimEnd().split("\n");
  rows[records.length] = JSON.stringify({ runnerExclusion: replacement });
  const rewritten = gzipSync(Buffer.from(`${rows.join("\n")}\n`));
  writeFileSync(evidenceFile, rewritten);
  snapshot.evidence = { ...snapshot.evidence, bytes: rewritten.byteLength, sha256: sha256(rewritten) };
  writeFileSync(indexFile, JSON.stringify(built.index));
  expect(() => stagePublicOfficialCoverage(join(root, "data"), join(root, "tampered"))).toThrow("do not match the fixed runner inventory");
}));

test("rejects overlap or absent reasons on Program exclusion rows", () => {
  const source = { id: "compiler/A.ts#runner-skip", suite: "compiler", source: "compiler/A.ts", kind: "source", reason: "skippedTests" };
  const records = [{ id: "compiler/A.ts#default" }];
  const categories = [{ name: "compiler", instances: 1 }];
  expect(() => verifyProgramExclusions([source], records, categories)).toThrow("both source-excluded and enumerated");
  expect(() => verifyProgramExclusions([{ ...source, reason: " " }], records, categories)).toThrow("no safe official exclusion reason");
});

test("local TS7 Program rejects CI attribution and non-pinned receipts", () => withRoot((root) => {
  const file = program(root);
  const localProgram = { version: "7.1.0-beta" as const, summary: file };
  expect(() => buildOfficialCoverage({ localProgram, producer: projectProducer })).toThrow("not a CI producer artifact");
  expect(() => buildOfficialCoverage({ localProgram })).toThrow("local Program aggregate does not match the fixed replay");
  expect(() => buildOfficialCoverage({ program: localProgram })).not.toThrow();
}));

const ts71LocalAggregate = process.env.TSC_TS71_LOCAL_PROGRAM_EVIDENCE;
test.skipIf(!ts71LocalAggregate)("publishes the fixed local TS7 Program beside the Linux lane and rejects rehashed verdict changes", () => withRoot((root) => {
  const version = "7.1.0-beta" as const;
  const local = { version, summary: ts71LocalAggregate! };
  const data = join(root, "data");
  const built = buildOfficialCoverage({ program: { version, summary: program(root) }, localProgram: local });
  expect(() => buildOfficialCoverage({ program: local })).toThrow("pinned TS7 npm Linux/x64 reference");
  expect(built.index.snapshots.map(({ kind, producer }) => [kind, producer])).toEqual([["ts7-program", null], ["ts7-program-local", null]]);
  const snap = built.index.snapshots[1]!;
  expect(snap.counts).toMatchObject({ plannedInstances: 13728, restoredInstances: 13728, executedInstances: 13603, comparedInstances: 13603,
    uncoveredInstances: 125, uncoveredByStage: { input: 0, invocation: 125, reference: 0, diagnostics: 0 } });
  expect(snap.selfCalibration).toMatchObject({ pass: 13600, fail: 3 });
  expect(snap.runnerExclusions).toEqual({ sources: 42, configurations: 1720 });
  const coverage = join(data, "official-coverage");
  writeOfficialCoverage(coverage, built);
  const stage = () => stagePublicOfficialCoverage(data, join(root, "site"));
  expect(stage()).toEqual(withRc(2, 15494));
  const html = readFileSync(join(root, "site", "official-coverage", "index.html"), "utf8");
  expect(html).toContain("macOS arm64 本地重放；不是 CI 工件，不替换 Linux/x64 快照");
  expect(html).toContain("覆盖不完整");
  const index = join(coverage, "index.json");
  const writeIndex = (snapshot: typeof snap) => writeFileSync(index, JSON.stringify({ ...built.index, snapshots: [built.index.snapshots[0], snapshot] }));
  writeIndex({ ...snap, producer: projectProducer });
  expect(stage).toThrow("not a CI producer artifact");
  const file = join(coverage, snap.evidence.file);
  const rows = built.evidence[1]!.records.trimEnd().split("\n").map((line) => JSON.parse(line));
  const pass = rows.find((row) => row.verdict === "pass");
  const fail = rows.find((row) => row.verdict === "fail");
  [pass.verdict, fail.verdict] = [fail.verdict, pass.verdict];
  const bytes = gzipSync(rows.map((row) => JSON.stringify(row)).join("\n") + "\n");
  writeFileSync(file, bytes);
  writeIndex({ ...snap, evidence: { ...snap.evidence, bytes: bytes.length, sha256: sha256(bytes) } });
  expect(stage).toThrow("does not match the fixed local Program replay");
}));

test("trusted producer metadata never leaks into additive RC local evidence", () => withRoot((root) => {
  const built = buildOfficialCoverage({
    jsInventory: [{ version: "5.9.3", directory: jsExecuted(root, "5.9.3") }],
    rcLocal: { version: "7.1.1-rc", directory: new URL("../config/evidence/ts71rc/", import.meta.url).pathname },
    producer: projectProducer,
  });
  expect(built.index.snapshots[0]).toMatchObject({ id: "js-5.9.3", producer: projectProducer });
  expect(built.index.snapshots.slice(1).map((snapshot) => snapshot.id)).toEqual([
    "ts7-program-local-rc", "ts7-cli-rc", "ts7-build-rc", "ts7-watch-rc", "transpile-7.1.1-rc",
  ]);
  expect(built.index.snapshots.slice(1).every((snapshot) => snapshot.producer === null)).toBe(true);
}));

test("builds and re-verifies Beta and all five RC evidence lanes additively", () => withRoot((root) => {
  const built = buildOfficialCoverage({ generatedAt: "2026-12-07T00:00:00Z",
    program: { version: "7.1.0-beta", summary: program(root) },
    rcLocal: { version: "7.1.1-rc", directory: new URL("../config/evidence/ts71rc/", import.meta.url).pathname },
  });
  expect(built.index.snapshots.map((snapshot) => snapshot.id)).toEqual([
    "ts7-program", "ts7-program-local-rc", "ts7-cli-rc", "ts7-build-rc", "ts7-watch-rc", "transpile-7.1.1-rc",
  ]);
  const rcProgram = built.index.snapshots.find((snapshot) => snapshot.id === "ts7-program-local-rc")!;
  expect(rcProgram.counts).toMatchObject({ enumeratedInstances: 15839, executionGatedInstances: 1721, plannedInstances: 14118,
    restoredInstances: 13984, executedInstances: 13843, comparedInstances: 13843, crashedInstances: 0, timedOutInstances: 0,
    uncoveredInstances: 275, uncoveredByStage: { input: 134, invocation: 141, reference: 0, diagnostics: 0 } });
  expect(rcProgram.selfCalibration).toMatchObject({ pass: 13838, fail: 5, otherFailures: [] });
  expect(built.index.snapshots.find((snapshot) => snapshot.id === "ts7-cli-rc")?.cliLayers)
    .toMatchObject({ records: 772, diagnosticCompared: 83, typecheckCompared: 76, commandDiagnosticCompared: 7,
      commandOnly: 457, runnerOnly: 13, publicInterfaceGap: 226 });
  expect(built.index.snapshots.find((snapshot) => snapshot.id === "ts7-build-rc"))
    .toMatchObject({ counts: { comparedInstances: 53, uncoveredInstances: 247 }, selfCalibration: { pass: 51, fail: 2 },
      buildLayers: { partial: 15, inputGap: 232 } });
  expect(built.index.snapshots.find((snapshot) => snapshot.id === "ts7-watch-rc"))
    .toMatchObject({ counts: { comparedInstances: 3, uncoveredInstances: 104 }, watchLayers: { referenceMatched: 107, lifecycleCompared: 0 } });
  const data = join(root, "data");
  writeOfficialCoverage(join(data, "official-coverage"), built);
  mkdirSync(join(data, "reports"), { recursive: true });
  writeFileSync(join(data, "reports", "index.json"), JSON.stringify({ schemaVersion: 1, reports: [] }));
  expect(built.index.snapshots.filter((snapshot) => snapshot.version === "7.1.1-rc").every((snapshot) => snapshot.producer === null)).toBe(true);
  expect(stagePublicOfficialCoverage(data, join(root, "site"))).toEqual(withRc(1, 4));
  const html = readFileSync(join(root, "site", "official-coverage", "index.html"), "utf8");
  expect(html).toContain("TypeScript 7.1.0-beta");
  expect(html).toContain("TypeScript 7.1.1-rc");
  expect(html).toContain("RC 三层公开口径");
}));
