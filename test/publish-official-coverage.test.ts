import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import {
  buildOfficialCoverage, writeOfficialCoverage, type OfficialCoverageBuildOptions,
} from "../scripts/publish-official-coverage.ts";
import { stagePublicOfficialCoverage } from "../scripts/stage-public-reports-official.ts";

const sha256 = (value: Uint8Array | string) => createHash("sha256").update(value).digest("hex");
const HASH = "a".repeat(64);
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
  expect(staged).toEqual({ snapshots: 6, records: 13 });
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

test.skipIf(!existsSync("/private/tmp/tsc-pr43-fixture-linux.MR4giT/fixture-libs/fixture-libs.json"))(
  "accepts the real #43 full 550-row fixture-libs replay and labels it separately", () => withRoot((root) => {
    const built = buildOfficialCoverage({ cliFixture: { version: "7.1.0-beta",
      report: "/private/tmp/tsc-pr43-fixture-linux.MR4giT/report",
      libs: "/private/tmp/tsc-pr43-fixture-linux.MR4giT/fixture-libs/fixture-libs.json" } });
    const snapshot = built.index.snapshots[0] as unknown as Record<string, unknown>;
    expect(snapshot.kind).toBe("ts7-cli-fixture");
    expect(snapshot.evidence).toMatchObject({ records: 550 });
    expect(snapshot.counts).toMatchObject({ comparedInstances: 56, uncoveredInstances: 494 });
    expect(snapshot.candidate).toMatchObject({ adapter: "tsc-cli", sdkSha256: null,
      wrapperSha256: "2219f428a7e55aaf1f7ad85b9b0f0cf5078aeb76ccc9a7c6036c92d48f492ffd",
      nativeSha256: "a183b1956edbe7e7d98f2249858eedf2d8a9790809cc4909db1276e202faaa70" });
    expect(snapshot.fixture).toEqual({ kind: "fixture-libs",
      rawManifestSha256: "a425c3263acf587c518c805c17e0988d911416390332cdb9129f51c86a6647ab",
      manifestSha256: "d1dfeb4d41e5535cc7253eaf779a272aa9b62464792b4ed41ebd4e06cf9404c6",
      syntheticLibSha256: "7dee939514de4bde7a51760a39e2b3bfa068bfc4a2939e1dbad2bfdf2dc4662e",
      delivered: 116, scope: "single native under pinned synthetic default libs; not the original npm compiler environment" });
    expect(snapshot.selfCalibration).toMatchObject({ status: "verified", pass: 56, fail: 0 });
    writeOfficialCoverage(join(root, "data", "official-coverage"), built);
    const staged = stagePublicOfficialCoverage(join(root, "data"), join(root, "site"));
    expect(staged).toEqual({ snapshots: 1, records: 550 });
    const html = readFileSync(join(root, "site", "official-coverage", "index.html"), "utf8");
    expect(html).toContain("不是原装 npm 编译环境");
    expect(html).toContain("fixture-libs.json 原始 SHA-256");
    expect(html).toContain("7dee939514de4bde7a51760a39e2b3bfa068bfc4a2939e1dbad2bfdf2dc4662e");
    expect(html).toContain("交付 116");
  }), 30_000);

test("rejects a fixture report whose delivered libs or manifest bytes do not match", () => withRoot((root) => {
  const report = "/private/tmp/tsc-pr43-fixture-linux.MR4giT/report";
  const libs = "/private/tmp/tsc-pr43-fixture-linux.MR4giT/fixture-libs/fixture-libs.json";
  if (!existsSync(libs)) return;
  const forged = join(root, "fixture-libs.json");
  const value = JSON.parse(readFileSync(libs, "utf8"));
  value.source.syntheticLibSha256 = "f".repeat(64);
  writeFileSync(forged, JSON.stringify(value));
  expect(() => buildOfficialCoverage({ cliFixture: { version: "7.1.0-beta", report, libs: forged } }))
    .toThrow("does not match the report tool evidence");
}));

test.skipIf(!existsSync("/private/tmp/tsc-goal-d412-ci.DCVSYC/official-real-cli-ts71/report"))(
  "accepts the real pinned TS7 CLI report from local captured artifacts", () => {
    const built = buildOfficialCoverage({ cli: { version: "7.1.0-beta",
      directory: "/private/tmp/tsc-goal-d412-ci.DCVSYC/official-real-cli-ts71/report" } });
    const snapshot = built.index.snapshots[0] as unknown as Record<string, unknown>;
    expect(snapshot.candidate).toMatchObject({ adapter: "tsc-cli", sdkSha256: null });
    expect(snapshot.selfCalibration).toMatchObject({ status: "verified", pass: 35, fail: 0 });
    expect((snapshot.counts as { comparedInstances: number }).comparedInstances).toBe(35);
  });


const d412 = "/private/tmp/tsc-goal-d412-ci.DCVSYC";
const programs = "/private/tmp/tsc-goal-program-reaggregate.mAbYSb/summary.json";
const projectsRoot = "/private/tmp/tsc-js-project-registration.FypEWc";
test.skipIf(!existsSync(`${d412}/official-real-cli-ts71/report`) || !existsSync(programs) ||
  !existsSync(`${projectsRoot}/5.9.3-with-reference.json`))(
  "builds and stages the real six-snapshot local evidence set", () => {
    const built = buildOfficialCoverage({
      generatedAt: "2026-11-29T12:00:00Z",
      jsInventory: [
        { version: "5.9.3", directory: `${d412}/official-js-inventory-5.9.3` },
        { version: "6.0.3", directory: `${d412}/official-js-inventory-6.0.3` },
      ],
      jsProjects: [
        { version: "5.9.3", file: `${projectsRoot}/5.9.3-with-reference.json` },
        { version: "6.0.3", file: `${projectsRoot}/6.0.3-with-reference.json` },
      ],
      program: { version: "7.1.0-beta", summary: programs },
      cli: { version: "7.1.0-beta", directory: `${d412}/official-real-cli-ts71/report` },
    });
    expect(built.index.snapshots.map((snapshot) => [ (snapshot as { id: string }).id, (snapshot as { evidence: { records: number } }).evidence.records ])).toEqual([
      ["js-5.9.3", 13737], ["js-6.0.3", 14973], ["js-projects-5.9.3", 634],
      ["js-projects-6.0.3", 632], ["ts7-program", 13728], ["ts7-cli", 550],
    ]);
    const cli = built.index.snapshots.find((snapshot) => (snapshot as { id: string }).id === "ts7-cli") as unknown as Record<string, unknown>;
    expect(cli.candidate).toMatchObject({ adapter: "tsc-cli", sdkSha256: null });
    expect(cli.selfCalibration).toMatchObject({ status: "verified", pass: 35, fail: 0 });
    const program = built.index.snapshots.find((snapshot) => (snapshot as { id: string }).id === "ts7-program") as unknown as Record<string, unknown>;
    expect(program.selfCalibration).toMatchObject({ status: "verified", pass: 13590, fail: 3 });
  });
