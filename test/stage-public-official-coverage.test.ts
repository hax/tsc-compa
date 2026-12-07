import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { gunzipSync, gzipSync } from "node:zlib";
import { join } from "node:path";
import { buildOfficialCoverageStatus, mergeOfficialCoverage, renderOfficialCoveragePage, stagePublicOfficialCoverage,
  thirdPartyCandidateStatus, verifyStagedOfficialCoverageEvidence, writeMergedOfficialCoverage, type OfficialCoverageIndex,
  type ThirdPartyCandidateReport } from "../scripts/stage-public-reports-official.ts";
import { readFourSlashPublication } from "../scripts/official-fourslash-public.ts";
import { overlayPublication, rcOverlayPublication, verifyOverlayLedger, verifyRcOverlayLedger } from "../scripts/official-ts71-overlay-public.ts";
import { OFFICIAL_TRANSPILE_IDS, projectTranspileRows, transpileProjectionSha256 } from "../scripts/official-transpile-reference.ts";

const sha256 = (value: Uint8Array) => createHash("sha256").update(value).digest("hex");
const rcPublication = JSON.parse(readFileSync(new URL("../config/evidence/ts71rc/publication/index.json", import.meta.url), "utf8")) as {
  snapshots: { id: string; evidence: { records: number } }[];
};
const rcSnapshotCount = rcPublication.snapshots.length;
const rcRecordCount = rcPublication.snapshots.reduce((total, snapshot) => total + snapshot.evidence.records, 0);
const withRc = (snapshots: number, records: number) => ({ snapshots: snapshots + rcSnapshotCount, records: records + rcRecordCount });
const rcStagedIds = ["transpile-7.1.1-rc", "ts7-program-local-rc", "ts7-cli-rc", "ts7-build-rc", "ts7-watch-rc"];
const pin = {
  "5.9.3": { commit: "c63de15a992d37f0d6cec03ac7631872838602cb", tag: "v5.9.3" },
  "6.0.3": { commit: "050880ce59e30b356b686bd3144efe24f875ebc8", tag: "v6.0.3" },
  "7.1.0-beta": { commit: "3e9236361fa97a9e6c685f4833ac457ae2d8c50a", tag: null },
} as const;

type Kind = "js-reference" | "js-projects-reference" | "js-projects-calibration" | "js-program-calibration" | "transpile-reference" | "ts7-program" | "ts7-program-local" | "ts7-cli" | "ts7-cli-fixture";
type Row = Record<string, unknown>;

function withData(check: (root: string) => void) {
  const root = mkdtempSync(join(tmpdir(), "tsc-compa-official-pages-"));
  try { check(root); } finally { rmSync(root, { recursive: true, force: true }); }
}

function writeSnapshot(root: string, snapshot: Record<string, unknown>, rows: Row[]): void {
  const source = join(root, "official-coverage");
  mkdirSync(join(source, "evidence"), { recursive: true });
  const evidenceDir = join(source, "evidence");
  const id = snapshot.id as string;
  const raw = rows.map((row) => JSON.stringify(row)).join("\n") + "\n";
  const bytes = gzipSync(Buffer.from(raw));
  const evidence = snapshot.evidence as Record<string, unknown>;
  snapshot.evidence = { ...evidence, file: `evidence/${id}.jsonl.gz`, format: "jsonl+gzip", bytes: bytes.byteLength,
    records: rows.length, sha256: sha256(bytes) };
  writeFileSync(join(evidenceDir, `${id}.jsonl.gz`), bytes);
  const index = { schemaVersion: 1, snapshots: [snapshot], gaps: [] };
  writeFileSync(join(source, "index.json"), `${JSON.stringify(index, null, 2)}\n`);
}

const sourceFor = (version: keyof typeof pin) => ({ repository: "microsoft/TypeScript", commit: pin[version].commit,
  tag: pin[version].tag, runnerSha256: "a".repeat(64), workflow: "official-project-coverage" });

function snapshot(id: string, kind: Kind, version: keyof typeof pin, counts: Record<string, unknown>,
  options: { categories?: { name: string; instances: number }[]; referenceChecks?: unknown; selfCalibration?: unknown;
    fixture?: { kind: "fixture-libs"; rawManifestSha256: string; manifestSha256: string; syntheticLibSha256: string;
      delivered: number; scope: string };
    referenceOutcomes?: { passed: number; failed: number; notRun: number } } = {}) {
  return {
    id, kind, label: `${id} 官方证据`, version, generatedAt: "2026-11-29T12:00:00Z",
    source: sourceFor(version), producer: null, fixture: options.fixture ?? null,
    categories: options.categories ?? [{ name: "compiler", instances: 2 }, { name: "conformance", instances: 1 }],
    counts, candidate: null, referenceChecks: options.referenceChecks ?? null,
    referenceOutcomes: options.referenceOutcomes ?? null, selfCalibration: options.selfCalibration ?? null,
    evidence: { file: `evidence/${id}.jsonl.gz`, format: "jsonl+gzip", bytes: 0, records: 0, sha256: "0".repeat(64) },
  };
}

const jsRows: Row[] = [
  { id: "compiler/A.ts#default", source: "compiler/A.ts", suite: "compiler", label: "", diagnosticCount: 0, referenceStatus: "verified-zero" },
  { id: "compiler/B.ts#@target: es5", source: "compiler/B.ts", suite: "compiler", label: "@target: es5", diagnosticCount: 2, referenceStatus: "verified-nonzero" },
  { id: "conformance/C.ts#default", source: "conformance/C.ts", suite: "conformance", label: "", diagnosticCount: 0, referenceStatus: "verified-zero" },
];
const jsCounts = { enumeratedInstances: 3, executedInstances: 3, referenceZero: 2, referenceNonzero: 1 };

test("absent data-branch coverage still stages the verified RC publication and all scope downloads", () => withData((root) => {
  expect(stagePublicOfficialCoverage(root, join(root, "site"))).toEqual(withRc(0, 0));
  expect(readdirSync(join(root, "site", "official-coverage")).sort()).toEqual([
    "evidence", "index.html", "index.json", "js-fourslash-local-replay.json.gz", "js-fourslash-registration.json.gz",
    "ts71-cli-typecheck-scope.json", "ts71-fourslash-official-reference.json.gz", "ts71-program-embedded-config-gaps.json",
    "ts71-program-embedded-config-overlay.json", "ts71rc-cli-dispositions.json",
    "ts71rc-fourslash-lsp-observations.json", "ts71rc-fourslash-official-reference.json.gz", "ts71rc-program-check-order-gaps.json",
    "ts71rc-program-content-mapper-gaps.json", "ts71rc-program-embedded-config-gaps.json", "ts71rc-program-embedded-config-overlay.json",
    "ts71rc-watch-reference.json.gz", "ts71rc-watch-startup.json",
  ]);
  expect(readdirSync(join(root, "site", "official-coverage", "evidence")).sort()).toEqual(rcPublication.snapshots.map((snapshot) => `${snapshot.id}.jsonl.gz`).sort());
  const html = readFileSync(join(root, "site", "official-coverage", "index.html"), "utf8");
  expect(html).toContain("RC 三层公开口径");
  expect(html).toContain("实际比较 13,843／14,118 条");
  expect(html).toContain("第三方候选尚未在任何类别形成完整结论");
  expect(html).toContain("整体：部分完成");
  expect(JSON.parse(readFileSync(join(root, "site", "official-coverage", "index.json"), "utf8")).snapshots).toHaveLength(rcSnapshotCount);
}));

test("real RC evidence renders three layers and dynamic Step Summary counts without hiding failures", () => withData((root) => {
  mkdirSync(join(root, "reports"), { recursive: true });
  writeFileSync(join(root, "reports", "index.json"), JSON.stringify({ schemaVersion: 1, reports: [] }));
  expect(stagePublicOfficialCoverage(root, join(root, "site"))).toEqual(withRc(0, 0));
  const html = readFileSync(join(root, "site", "official-coverage", "index.html"), "utf8");
  expect(html).toContain("实际比较 13,843／14,118 条；通过 13838，差异 5，崩溃 0，超时 0");
  expect(html).toContain("诊断比较 83 条，其中类型检查 76 条、命令诊断 7 条");
  expect(html).toContain("command-only 457 条");
  expect(html).toContain("完整诊断与 emit 比较 53 条，通过 51、差异 2");
  expect(html).toContain("15 条已执行但缺少完整 Program／产物证据，232 条输入阶段未还原");
  expect(html).toContain("只有 3 条进入 Watch 前的命令");
  expect(html).toContain("生命周期比较仍为 0");
  expect(html).toContain("候选比较 0 条，未把官方输出基线当作候选结果");
  expect(html).toContain("RC 转译比较 0 条；41 条仅参考记录不缩减");
  const cliRows = JSON.parse(gunzipSync(readFileSync(join(root, "site", "official-coverage", "evidence", "ts7-cli-rc.jsonl.gz"))).toString("utf8")
    .trim().split("\n").find((line) => line.includes("TestTscListFilesOnly/tsc/loose_file"))!);
  expect(cliRows.coverage.reason).toContain("含 2 行无法分类的输出");
  expect(cliRows.coverage.reason).toContain("[local path]");
  expect(cliRows.coverage.reason).not.toMatch(/\/Users\/|\/private\/|\/tmp\/|wt-\d+/);
  const dispositions = JSON.parse(readFileSync(join(root, "site", "official-coverage", "ts71rc-cli-dispositions.json"), "utf8"));
  expect(dispositions.cases).toHaveLength(772);
  expect(JSON.stringify(dispositions)).not.toMatch(/\/Users\/|\/private\/|\/tmp\/|wt-\d+/);
  const step = join(root, "step.md");
  const result = spawnSync(process.execPath, [new URL("../scripts/stage-public-reports-official.ts", import.meta.url).pathname,
    root, join(root, "cli-site")], { encoding: "utf8", env: { ...process.env, GITHUB_STEP_SUMMARY: step } });
  expect(result.status).toBe(0);
  expect(result.stderr).toBe("");
  const summary = readFileSync(step, "utf8");
  expect(summary).toContain("ts7-program-local-rc：计划 14,118，已比较 13,843，未覆盖 275，崩溃 0，超时 0");
  expect(summary).toContain("ts7-cli-rc：计划 772，已比较 83，未覆盖 689，崩溃 0，超时 0");
  expect(summary).toContain("ts7-build-rc：计划 300，已比较 53，未覆盖 247，崩溃 0，超时 0");
  expect(summary).toContain("ts7-watch-rc：计划 107，已比较 3，未覆盖 104，崩溃 0，超时 0");
}));

test("Pages publishes scope annotations separately from official coverage snapshots", () => withData((root) => {
  const output = join(root, "site", "official-coverage");
  expect(stagePublicOfficialCoverage(root, join(root, "site"))).toEqual(withRc(0, 0));
  const html = readFileSync(join(output, "index.html"), "utf8");
  const range = JSON.parse(readFileSync(join(output, "ts71-cli-typecheck-scope.json"), "utf8")) as {
    cases: { id: string; status: string; reason: string; revisit: string }[];
  };
  const blocked = JSON.parse(readFileSync(join(output, "ts71-program-embedded-config-gaps.json"), "utf8")) as {
    cases: { id: string; status: string }[];
  };
  expect(html).toContain("本项目暂缓 48 条非类型检查用例");
  expect(html).toContain("97 个嵌入原始配置的 Program 实例未按官方原调用执行");
  expect(html).toContain("28 个内容映射实例受发布版公开 API 限制");
  expect(html).toContain("仅完成本仓剩余开发也不足以宣布 Program 完成");
  expect(html).toContain("29/97 条官方断言已核对");
  expect(html).toContain("46 条仅诊断相符、9 条诊断不同、13 条在诊断前发现输入不等价");
  expect(html).toContain('href="./ts71-program-embedded-config-overlay.json"');
  const { publication, ...overlay } = JSON.parse(readFileSync(join(output, "ts71-program-embedded-config-overlay.json"), "utf8"));
  expect(publication).toEqual(overlayPublication);
  expect(overlay).toMatchObject({ originalInvocation: false, coverageComplete: false, officialInstances: 97,
    verified: 29, diagnosticsExecuted: 84, diagnosticsMatched: 75 });
  expect(overlay.rows.map(({ id }: { id: string }) => id).sort()).toEqual(blocked.cases.map(({ id }) => id).sort());
  const raw = Buffer.from(JSON.stringify(overlay, null, 2) + "\n");
  expect(verifyOverlayLedger(raw).summary).toEqual({ total: 97, verified: 29, diagnosticsOnly: 46, diagnosticsDifferent: 9, beforeDiagnostics: 13 });
  expect(() => verifyOverlayLedger(Buffer.from(JSON.stringify({ ...overlay, originalInvocation: true })))).toThrow("SHA-256 differs");
  expect(html).toContain("不改变已执行数、比较数或官方排除数");
  expect(html).toContain('href="./ts71-cli-typecheck-scope.json"');
  expect(html).toContain('href="./ts71-program-embedded-config-gaps.json"');
  expect(range.cases.filter(({ status }) => status === "deferred-non-typecheck")).toHaveLength(48);
  expect(range.cases.filter(({ status }) => status === "typecheck")).toHaveLength(16);
  expect(blocked.cases).toHaveLength(97);
  expect(blocked.cases.every(({ status }) => status === "uncovered")).toBe(true);
  expect(html).toContain("TS 7.1.1-rc：独立清单与待补用例");
  expect(html).toContain("嵌入原始配置 100 条、内容映射 41 条、非默认 checkOrder 134 条");
  expect(html).toContain("RC 虚拟继承配置：29/100 条官方断言已核对");
  const { publication: rcPublicationMeta, ...rcOverlay } = JSON.parse(readFileSync(join(output, "ts71rc-program-embedded-config-overlay.json"), "utf8"));
  expect(rcPublicationMeta).toEqual(rcOverlayPublication);
  expect(verifyRcOverlayLedger(Buffer.from(JSON.stringify(rcOverlay, null, 2) + "\n")).summary)
    .toEqual({ total: 100, verified: 29, diagnosticsOnly: 49, diagnosticsDifferent: 9, beforeDiagnostics: 13 });
}));

test("FourSlash registration, replay, and TS 7.1 official-only reference are independent downloads", () => withData((root) => {
  const output = join(root, "site", "official-coverage");
  expect(stagePublicOfficialCoverage(root, join(root, "site"))).toEqual(withRc(0, 0));
  const html = readFileSync(join(output, "index.html"), "utf8");
  expect(html).toContain("登记数不是类型诊断分母");
  expect(html).toContain("候选执行和比较均为 0");
  const read = (name: string) => JSON.parse(gunzipSync(readFileSync(join(output, name))).toString("utf8"));
  const registration = read("js-fourslash-registration.json.gz");
  const matched = read("js-fourslash-local-replay.json.gz");
  const reference = read("ts71-fourslash-official-reference.json.gz");
  expect(registration.inventories.map((i: { version: string; typeDiagnosticDenominatorKnown: boolean; categories: { registered: number }[] }) =>
    [i.version, i.typeDiagnosticDenominatorKnown, i.categories.map(({ registered }) => registered)]))
    .toEqual([["5.9.3", false, [6300, 486, 0]], ["6.0.3", false, [6322, 488, 0]]]);
  expect(matched.rows).toHaveLength(4);
  expect(matched.scope).toBe("two-native-fourslash-cases-per-version");
  expect(reference.coverageComplete).toBe(false);
  expect(reference.totals).toMatchObject({ registered: 4562, subtests: 76, skipped: 413, diagnosticCases: 688, diagnosticRequests: 924,
    candidateExecuted: 0, compared: 0 });
  expect(new Set(reference.records.map(({ id }: { id: string }) => id)).size).toBe(4638);
  const rcReference = read("ts71rc-fourslash-official-reference.json.gz");
  expect(rcReference.totals).toMatchObject({ registered: 4623, subtests: 93, skipped: 408, diagnosticCases: 705, diagnosticRequests: 966,
    candidateExecuted: 0, compared: 0 });
  expect(new Set(rcReference.records.map(({ id }: { id: string }) => id)).size).toBe(4716);
  const rcLsp = JSON.parse(readFileSync(join(output, "ts71rc-fourslash-lsp-observations.json"), "utf8"));
  expect(rcLsp.rows).toHaveLength(2);
  expect(rcLsp.fullCasesCompared).toBe(0);
  expect(html).toContain("2 条发布版 LSP 局部观察，不能抵扣整案覆盖");
  expect(() => readFourSlashPublication(Buffer.from("false"))).toThrow("replay SHA-256 differs");
}));

test("a pinned TS 5.9 reference snapshot validates every row and exposes a gzip download", () => withData((root) => {
  writeSnapshot(root, snapshot("js-5.9.3", "js-reference", "5.9.3", jsCounts), jsRows);
  const result = stagePublicOfficialCoverage(root, join(root, "site"));
  expect(result).toEqual(withRc(1, 3));
  const output = join(root, "site", "official-coverage");
  expect(readFileSync(join(output, "evidence", "js-5.9.3.jsonl.gz"))).toEqual(readFileSync(join(root, "official-coverage", "evidence", "js-5.9.3.jsonl.gz")));
  const index = JSON.parse(readFileSync(join(output, "index.json"), "utf8"));
  expect(index.snapshots[0].counts).toEqual(jsCounts);
  const html = readFileSync(join(output, "index.html"), "utf8");
  expect(html).toContain("下载逐案证据");
  expect(html).toContain("外部候选比较：无");
  expect(html).toContain("verified zero 2");
  expect(html).toContain("不依赖会过期的 Actions artifact");
  expect(html).not.toContain("actions/runs");
}));

test("TS7 self-calibration verdicts are separate from candidate compatibility and list every failed case", () => withData((root) => {
  const coverage = (result: string, stage?: string) => stage === undefined
    ? { result, restored: true, executed: true }
    : { result, restored: result !== "uncovered" ? true : false, executed: false, stage, reason: "缺少可核实参考结果" };
  const rows: Row[] = [
    { id: "compiler/A.ts#default", coverage: coverage("compared"), verdict: "pass" },
    { id: "compiler/B.ts#default", coverage: coverage("compared"), verdict: "fail" },
    { id: "compiler/C.ts#default", coverage: coverage("uncovered", "reference") },
  ];
  const value = snapshot("ts7-program", "ts7-program", "7.1.0-beta", {
    enumeratedInstances: 4, executionGatedInstances: 1, plannedInstances: 3, restoredInstances: 2,
    executedInstances: 2, comparedInstances: 2, configurationRejectedInstances: 0, crashedInstances: 0,
    timedOutInstances: 0, uncoveredInstances: 1,
    uncoveredByStage: { input: 0, invocation: 0, reference: 1, diagnostics: 0 },
  }, { categories: [{ name: "compiler", instances: 4 }],
      selfCalibration: { status: "verified", pass: 1, fail: 1, otherFailures: [],
        differences: [{ id: "compiler/B.ts#default" }] } });
  (value as Record<string, unknown>).candidate = {
    adapter: "ts7-api", version: "7.1.0-beta",
    wrapperSha256: "2219f428a7e55aaf1f7ad85b9b0f0cf5078aeb76ccc9a7c6036c92d48f492ffd",
    sdkSha256: "d28f34c05665541d61360752231611263d60097fbc2039d383d85b352b03fc4f",
    nativeSha256: "a183b1956edbe7e7d98f2249858eedf2d8a9790809cc4909db1276e202faaa70",
  };
  writeSnapshot(root, value, rows);
  stagePublicOfficialCoverage(root, join(root, "site"));
  const html = readFileSync(join(root, "site", "official-coverage", "index.html"), "utf8");
  expect(html).toContain("官方自校准（不是外部候选）");
  expect(html).toContain("compiler/B.ts#default");
  expect(html).toContain("覆盖不完整");
  expect(html).toContain("配置拒绝 0");
  expect(html).not.toContain("兼容通过");
}));

const comparedCounts = (compared: number, total = 3) => ({
  enumeratedInstances: total, executionGatedInstances: 0, plannedInstances: total,
  restoredInstances: compared, executedInstances: compared, comparedInstances: compared,
  configurationRejectedInstances: 0, crashedInstances: 0, timedOutInstances: 0,
  uncoveredInstances: total - compared,
  uncoveredByStage: { input: 0, invocation: total - compared, reference: 0, diagnostics: 0 },
});

const publicCandidateReport = (id: string, ran: number, skipped: number, generatedAt: string,
  candidateId = "tsrs", failures = 0) => ({
  id, candidate: { id: candidateId, name: candidateId, version: "1.0.0" },
  reference: { id: "7.1.0-beta-official", label: "TypeScript 7.1.0-beta 官方基线" },
  suite: { id: "full", label: "大范围评测" }, generatedAt,
  reportPath: `reports/${id}.html`, runUrl: "https://github.com/hax/tsc-compa/actions/runs/1234",
  summary: { complete: true, records: ran + skipped + failures, ran, skipped,
    executionFailures: { crash: failures, timeout: 0 } },
}) as unknown as ThirdPartyCandidateReport;

test("category status separates evidence tracks, accepts differences after full comparison, and never merges platforms", () => {
  const reference = snapshot("js-5.9.3", "js-reference", "5.9.3", jsCounts);
  const calibration = snapshot("js-program-calibration-5.9.3", "js-program-calibration", "5.9.3", comparedCounts(3), {
    selfCalibration: { status: "verified", pass: 2, fail: 1, otherFailures: [], differences: [{ id: "compiler/B.ts#default" }] },
  });
  const ci = snapshot("ts7-program", "ts7-program", "7.1.0-beta", comparedCounts(1), {
    categories: [{ name: "compiler", instances: 3 }],
    selfCalibration: { status: "verified", pass: 1, fail: 0, otherFailures: [], differences: [] },
  });
  const local = snapshot("ts7-program-local", "ts7-program-local", "7.1.0-beta", comparedCounts(2), {
    categories: [{ name: "compiler", instances: 3 }],
    selfCalibration: { status: "verified", pass: 2, fail: 0, otherFailures: [], differences: [] },
  });
  const model = buildOfficialCoverageStatus({ schemaVersion: 1,
    snapshots: [reference, calibration, ci, local] as never, gaps: [] }, readFourSlashPublication());
  expect(model.overall).toBe("partial");
  expect(model.categories).toHaveLength(18);
  expect(model.categories.find((entry) => entry.id === "program-5.9.3")).toMatchObject({
    reference: { status: "complete", completed: 3, total: 3 },
    calibration: { status: "complete", completed: 3, total: 3 },
    candidate: { status: "not-started" },
  });
  expect(model.categories.find((entry) => entry.id === "program-7.1.0-beta")?.calibration)
    .toMatchObject({ status: "partial", completed: 2, total: 3 });
  expect(model.categories.find((entry) => entry.id === "fourslash-7.1.0-beta")?.reference.total).toBeNull();
});

test("registered TS7 Program gaps prevent completion even when snapshot counts look closed", () => {
  const closed = snapshot("ts7-program-local", "ts7-program-local", "7.1.0-beta", comparedCounts(3), {
    categories: [{ name: "compiler", instances: 3 }],
    selfCalibration: { status: "verified", pass: 3, fail: 0, otherFailures: [], differences: [] },
  });
  const model = buildOfficialCoverageStatus({ schemaVersion: 1, snapshots: [closed] as never, gaps: [] }, readFourSlashPublication());
  expect(model.categories.find((entry) => entry.id === "program-7.1.0-beta")?.calibration.status).toBe("partial");
});

test("third-party shard completion is not category completion, and reports are never added together", () => {
  const status = thirdPartyCandidateStatus([
    publicCandidateReport("old", 40, 10, "2026-11-27T09:00:00Z"),
    publicCandidateReport("new", 60, 0, "2026-11-27T09:00:00.500Z"),
    publicCandidateReport("other", 20, 0, "2026-11-27T11:00:00Z", "tsz"),
  ]);
  expect(status).toMatchObject({ status: "partial", completed: 60, total: null });
  expect(status.note).toContain("单份最多比较 60 条计划记录");
  expect(status.note).toContain("计划分母未与官方 Program 清单对齐");
  const malformed = publicCandidateReport("bad", 1, 1, "2026-11-27T12:00:00Z");
  malformed.summary.records++;
  expect(() => thirdPartyCandidateStatus([malformed])).toThrow("compared + skipped + execution failures");
  expect(() => thirdPartyCandidateStatus([publicCandidateReport("self", 1, 0, "2026-11-27T12:00:00Z", "typescript")]))
    .toThrow("identified third-party candidate");
});

test("staging derives the candidate track from the public index without trusting summary.complete", () => withData((root) => {
  mkdirSync(join(root, "reports"), { recursive: true });
  writeFileSync(join(root, "reports", "index.json"), JSON.stringify({ schemaVersion: 1,
    reports: [publicCandidateReport("candidate", 9212, 5134, "2026-11-27T12:00:00Z")] }));
  stagePublicOfficialCoverage(root, join(root, "site"));
  const html = readFileSync(join(root, "site", "official-coverage", "index.html"), "utf8");
  expect(html).toContain("单份最多比较 9,212 条计划记录");
  expect(html).toContain("第三方候选尚未在任何类别形成完整结论");
}));

test("old TS7 evidence without verdicts stays valid and does not claim self-calibration", () => withData((root) => {
  const rows: Row[] = [{ id: "compiler/A.ts#default", coverage: { result: "compared", restored: true, executed: true } }];
  const counts = { enumeratedInstances: 1, executionGatedInstances: 0, plannedInstances: 1, restoredInstances: 1,
    executedInstances: 1, comparedInstances: 1, configurationRejectedInstances: 0, crashedInstances: 0,
    timedOutInstances: 0, uncoveredInstances: 0, uncoveredByStage: { input: 0, invocation: 0, reference: 0, diagnostics: 0 } };
  writeSnapshot(root, snapshot("ts7-program-old", "ts7-program", "7.1.0-beta", counts,
    { categories: [{ name: "compiler", instances: 1 }] }), rows);
  stagePublicOfficialCoverage(root, join(root, "site"));
  const html = readFileSync(join(root, "site", "official-coverage", "index.html"), "utf8");
  expect(html).toContain("本快照未携带逐案自校准 verdict");
  expect(html).toContain("已比较 1");
}));

test("ProjectRunner reference checks are an optional, separate reference-only section", () => withData((root) => {
  const rows: Row[] = [
    { id: "tests/cases/projects/a.ts", referenceCheck: "passed" },
    { id: "tests/cases/projects/b.ts", referenceCheck: "not-run" },
  ];
  writeSnapshot(root, snapshot("js-projects-5.9.3", "js-projects-reference", "5.9.3",
    { enumeratedInstances: 2 }, { categories: [{ name: "project", instances: 2 }],
      referenceChecks: { executed: 1, passed: 1, failed: 0, notRun: 1 } }), rows);
  stagePublicOfficialCoverage(root, join(root, "site"));
  const html = readFileSync(join(root, "site", "official-coverage", "index.html"), "utf8");
  expect(html).toContain("ProjectRunner");
  expect(html).toContain("执行 1，通过 1，失败 0，未运行 1");
  expect(html).toContain("通过一项检查不表示该配置为零诊断");
  expect(html).not.toContain("referenceZero");
}));

test("snapshot ordering is deterministic by kind, version and ID", () => withData((root) => {
  const js = snapshot("js-6.0.3", "js-reference", "6.0.3", jsCounts);
  const projects = snapshot("js-projects-6.0.3", "js-projects-reference", "6.0.3", { enumeratedInstances: 1 },
    { categories: [{ name: "project", instances: 1 }], referenceChecks: { executed: 0, passed: 0, failed: 0, notRun: 1 } });
  const index = { schemaVersion: 1, snapshots: [projects, js], gaps: [] };
  const source = join(root, "official-coverage");
  mkdirSync(join(source, "evidence"), { recursive: true });
  for (const [value, rows] of [[js, jsRows], [projects, [{ id: "p", referenceCheck: "not-run" }]]] as const) {
    const raw = rows.map((row) => JSON.stringify(row)).join("\n") + "\n";
    const bytes = gzipSync(Buffer.from(raw));
    const id = value.id as string;
    value.evidence = { ...(value.evidence as Record<string, unknown>), file: `evidence/${id}.jsonl.gz`, format: "jsonl+gzip",
      bytes: bytes.byteLength, records: rows.length, sha256: sha256(bytes) };
    writeFileSync(join(source, "evidence", `${id}.jsonl.gz`), bytes);
  }
  writeFileSync(join(source, "index.json"), JSON.stringify(index));
  stagePublicOfficialCoverage(root, join(root, "site"));
  const staged = JSON.parse(readFileSync(join(root, "site", "official-coverage", "index.json"), "utf8"));
  expect(staged.snapshots.map((value: { id: string }) => value.id)).toEqual(["js-6.0.3", "js-projects-6.0.3", ...rcStagedIds]);
  const html = renderOfficialCoveragePage(staged);
  expect(html.indexOf("js-6.0.3")).toBeLessThan(html.indexOf("js-projects-6.0.3"));
}));

test("rejects forged counts, a missing failure list, candidate fields and temporary run URLs", () => {
  const cases: [string, (snapshot: Record<string, unknown>, rows: Row[]) => void][] = [
    ["categories.instances must sum", (value) => { value.categories = [{ name: "compiler", instances: 99 }]; }],
    ["selfCalibration.differences must list every failed", (value) => { value.selfCalibration = { status: "verified", pass: 1, fail: 1, otherFailures: [], differences: [] }; }],
    ["unexpected or missing fields", (value) => { value.candidate = { name: "Typescript" }; }],
    ["unexpected or missing fields", (value) => { value.runUrl = "https://github.com/hax/tsc-compa/actions/runs/1"; }],
  ];
  for (const [message, mutate] of cases) {
    withData((root) => {
      const rows: Row[] = [
        { id: "compiler/A.ts#default", coverage: { result: "compared", restored: true, executed: true }, verdict: "pass" },
        { id: "compiler/B.ts#default", coverage: { result: "compared", restored: true, executed: true }, verdict: "fail" },
        { id: "compiler/C.ts#default", coverage: { result: "uncovered", restored: false, executed: false, stage: "reference", reason: "missing reference" } },
      ];
      const value = snapshot("ts7", "ts7-program", "7.1.0-beta", {
        enumeratedInstances: 4, executionGatedInstances: 1, plannedInstances: 3, restoredInstances: 2,
        executedInstances: 2, comparedInstances: 2, configurationRejectedInstances: 0, crashedInstances: 0,
        timedOutInstances: 0, uncoveredInstances: 1, uncoveredByStage: { input: 0, invocation: 0, reference: 1, diagnostics: 0 },
      }, { categories: [{ name: "compiler", instances: 4 }],
        selfCalibration: { status: "verified", pass: 1, fail: 1, otherFailures: [],
          differences: [{ id: "compiler/B.ts#default" }] } });
      (value as Record<string, unknown>).candidate = {
        adapter: "ts7-api", version: "7.1.0-beta",
        wrapperSha256: "2219f428a7e55aaf1f7ad85b9b0f0cf5078aeb76ccc9a7c6036c92d48f492ffd",
        sdkSha256: "d28f34c05665541d61360752231611263d60097fbc2039d383d85b352b03fc4f",
        nativeSha256: "a183b1956edbe7e7d98f2249858eedf2d8a9790809cc4909db1276e202faaa70",
      };
      mutate(value, rows);
      writeSnapshot(root, value, rows);
      expect(() => stagePublicOfficialCoverage(root, join(root, "site"))).toThrow(message);
      expect(readdirSync(root).sort()).toEqual(["official-coverage"]);
    });
  }
});

test("rejects a ProjectRunner reference summary that disagrees with per-case checks", () => withData((root) => {
  const rows: Row[] = [
    { id: "tests/cases/projects/a.ts", referenceCheck: "passed" },
    { id: "tests/cases/projects/b.ts", referenceCheck: "not-run" },
  ];
  writeSnapshot(root, snapshot("js-projects-5.9.3", "js-projects-reference", "5.9.3",
    { enumeratedInstances: 2 }, { categories: [{ name: "project", instances: 2 }],
      referenceChecks: { executed: 1, passed: 0, failed: 1, notRun: 1 } }), rows);
  expect(() => stagePublicOfficialCoverage(root, join(root, "site"))).toThrow("referenceChecks do not match its per-case evidence");
}));

test("rejects missing, duplicate, orphaned or symlinked evidence before staging", () => {
  withData((root) => {
    writeSnapshot(root, snapshot("js-5.9.3", "js-reference", "5.9.3", jsCounts), jsRows);
    rmSync(join(root, "official-coverage", "evidence", "js-5.9.3.jsonl.gz"));
    expect(() => stagePublicOfficialCoverage(root, join(root, "site"))).toThrow("evidence must be a regular file");
  });
  withData((root) => {
    writeSnapshot(root, snapshot("js-5.9.3", "js-reference", "5.9.3", jsCounts), jsRows);
    writeFileSync(join(root, "official-coverage", "evidence", "extra.jsonl.gz"), "x");
    expect(() => stagePublicOfficialCoverage(root, join(root, "site"))).toThrow("unexpected evidence file");
  });
  withData((root) => {
    writeSnapshot(root, snapshot("js-5.9.3", "js-reference", "5.9.3", jsCounts), jsRows);
    rmSync(join(root, "official-coverage", "evidence", "js-5.9.3.jsonl.gz"));
    symlinkSync("index.json", join(root, "official-coverage", "evidence", "js-5.9.3.jsonl.gz"));
    expect(() => stagePublicOfficialCoverage(root, join(root, "site"))).toThrow("evidence must be a regular file");
  });
  withData((root) => {
    writeSnapshot(root, snapshot("js-5.9.3", "js-reference", "5.9.3", jsCounts), jsRows);
    writeFileSync(join(root, "official-coverage", "index.html"), "shadow");
    expect(() => stagePublicOfficialCoverage(root, join(root, "site"))).toThrow("unexpected file");
  });
});

test("the public homepage links the durable official coverage page instead of a workflow run", () => {
  const html = readFileSync(join(import.meta.dir, "..", "site", "index.html"), "utf8");
  expect(html).toContain("./official-coverage/index.html");
  expect(html).toContain("没有任何类别的第三方完整结论");
  expect(html).toContain("13,603／13,728");
  expect(html.indexOf('id="official-coverage"')).toBeLessThan(html.indexOf('aria-labelledby="filters-heading"'));
  expect(html).not.toContain("actions/workflows/official-project-coverage.yml");
});

test("rejects evidence that contradicts its record count, hash or per-case source", () => {
  withData((root) => {
    writeSnapshot(root, snapshot("js-5.9.3", "js-reference", "5.9.3", jsCounts), jsRows);
    const indexPath = join(root, "official-coverage", "index.json");
    const index = JSON.parse(readFileSync(indexPath, "utf8"));
    index.snapshots[0].evidence.records = 4;
    writeFileSync(indexPath, JSON.stringify(index));
    expect(() => stagePublicOfficialCoverage(root, join(root, "site"))).toThrow("record count does not match");
  });
  withData((root) => {
    writeSnapshot(root, snapshot("js-5.9.3", "js-reference", "5.9.3", jsCounts), jsRows.map((row, index) =>
      index === 0 ? { ...row, source: "conformance/A.ts" } : row));
    expect(() => stagePublicOfficialCoverage(root, join(root, "site"))).toThrow("does not belong to its suite");
  });
  withData((root) => {
    const rows = [...jsRows, { ...jsRows[0]! }];
    writeSnapshot(root, snapshot("js-5.9.3", "js-reference", "5.9.3", { ...jsCounts, enumeratedInstances: 4, executedInstances: 4, referenceZero: 3 }), rows);
    expect(() => stagePublicOfficialCoverage(root, join(root, "site"))).toThrow("duplicate ID");
  });
});


const producer = (runId: number, runAttempt = 1, headSha = "b".repeat(40)) => ({
  runId, runAttempt, createdAt: `2026-11-${String(10 + (runId % 18)).padStart(2, "0")}T12:00:00Z`,
  workflow: ".github/workflows/official-coverage-evidence.yml", headSha,
});

test("monotonic producer identity prevents an older run from replacing newer evidence", () => {
  const current = snapshot("js-5.9.3", "js-reference", "5.9.3", jsCounts) as Record<string, unknown>;
  current.producer = producer(200);
  const older = snapshot("js-5.9.3", "js-reference", "5.9.3", { ...jsCounts, referenceZero: 1, referenceNonzero: 2 }) as Record<string, unknown>;
  older.producer = producer(100);
  expect(() => mergeOfficialCoverage({ schemaVersion: 1, snapshots: [current as never], gaps: [] }, { schemaVersion: 1, snapshots: [older as never], gaps: [] }))
    .toThrow("cannot be replaced by an older producer run");
  const sameRunOlderAttempt = { ...older, producer: producer(200, 1) } as Record<string, unknown>;
  const newerAttempt = { ...current, producer: producer(200, 2) } as Record<string, unknown>;
  expect(() => mergeOfficialCoverage({ schemaVersion: 1, snapshots: [newerAttempt as never], gaps: [] }, { schemaVersion: 1, snapshots: [sameRunOlderAttempt as never], gaps: [] }))
    .toThrow("cannot be replaced by an older producer run");
});

test("producer-less evidence cannot overwrite an identified snapshot, but partial new sets preserve old kinds", () => {
  const identified = snapshot("js-5.9.3", "js-reference", "5.9.3", jsCounts) as Record<string, unknown>;
  identified.producer = producer(300);
  const anonymous = snapshot("js-5.9.3", "js-reference", "5.9.3", { ...jsCounts, referenceZero: 0, referenceNonzero: 3 }) as Record<string, unknown>;
  expect(() => mergeOfficialCoverage({ schemaVersion: 1, snapshots: [identified as never], gaps: [] }, { schemaVersion: 1, snapshots: [anonymous as never], gaps: [] }))
    .toThrow("cannot be replaced by producer-less evidence");

  const olderProgram = snapshot("ts7-program", "ts7-program", "7.1.0-beta", {
    enumeratedInstances: 2, executionGatedInstances: 0, plannedInstances: 2, restoredInstances: 1, executedInstances: 1,
    comparedInstances: 1, configurationRejectedInstances: 0, crashedInstances: 0, timedOutInstances: 0, uncoveredInstances: 1,
    uncoveredByStage: { input: 1, invocation: 0, reference: 0, diagnostics: 0 },
  }) as Record<string, unknown>;
  olderProgram.producer = producer(50);
  const merged = mergeOfficialCoverage(
    { schemaVersion: 1, snapshots: [identified as never, olderProgram as never], gaps: [] },
    { schemaVersion: 1, snapshots: [identified as never], gaps: [] },
  );
  expect(merged.snapshots.map((entry) => entry.id).sort()).toEqual(["js-5.9.3", "ts7-program"]);
  expect(merged.snapshots.find((entry) => entry.id === "ts7-program")?.producer?.runId).toBe(50);
});

test("producer identity must name the aggregator, not an independent worker, and fixture evidence is its own kind", () => {
  const base = snapshot("js-5.9.3", "js-reference", "5.9.3", jsCounts) as Record<string, unknown>;
  for (const workflow of ["official-js-reference", "official-ts71-cli", "official-project-coverage",
    ".github/workflows/official-ts71-cli.yml", ".github/workflows/official-evidence.yml"]) {
    expect(() => stagePublicOfficialCoverage(withIndex(root => {
      writeSnapshot(root, { ...base, producer: { ...producer(1), workflow } }, jsRows);
      return root;
    }), join(tmpDir(), "site"))).toThrow("must be exactly .github/workflows/official-coverage-evidence.yml");
  }
  const fixture = snapshot("ts7-cli-fixture", "ts7-cli-fixture", "7.1.0-beta", {
    enumeratedInstances: 1, executionGatedInstances: 0, plannedInstances: 1, restoredInstances: 1, executedInstances: 1,
    comparedInstances: 1, configurationRejectedInstances: 0, crashedInstances: 0, timedOutInstances: 0, uncoveredInstances: 0,
    uncoveredByStage: { input: 0, invocation: 0, reference: 0, diagnostics: 0 },
  }, { categories: [{ name: "official-cli-fixture", instances: 1 }],
    selfCalibration: { status: "verified", pass: 1, fail: 0, otherFailures: [], differences: [] },
    fixture: { kind: "fixture-libs", rawManifestSha256: "c".repeat(64), manifestSha256: "d".repeat(64),
      syntheticLibSha256: "e".repeat(64), delivered: 116,
      scope: "single native under pinned synthetic default libs; not the original npm compiler environment" } });
  (fixture as Record<string, unknown>).candidate = {
    adapter: "tsc-cli", version: "7.1.0-beta",
    wrapperSha256: "2219f428a7e55aaf1f7ad85b9b0f0cf5078aeb76ccc9a7c6036c92d48f492ffd", sdkSha256: null,
    nativeSha256: "a183b1956edbe7e7d98f2249858eedf2d8a9790809cc4909db1276e202faaa70",
  };
  (fixture as Record<string, unknown>).producer = producer(5);
  const root = mkdtempSync(join(tmpdir(), "tsc-fixture-stage-"));
  try {
    writeSnapshot(root, fixture, [{ id: "TestTscComposite/tsc/x", coverage: { result: "compared", restored: true, executed: true }, verdict: "pass" }]);
    stagePublicOfficialCoverage(root, join(root, "site"));
    const html = readFileSync(join(root, "site", "official-coverage", "index.html"), "utf8");
    expect(html).toContain("真实 CLI：官方测试宿主的默认声明库");
    expect(html).toContain("不是原装 npm 编译环境");
    expect(html).toContain("c".repeat(64));
    expect(html).toContain("e".repeat(64));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

function tmpDir(): string {
  return mkdtempSync(join(tmpdir(), "tsc-producer-"));
}

function withIndex(build: (root: string) => string): string {
  const root = build(mkdtempSync(join(tmpdir(), "tsc-producer-")));
  return root;
}


test("cross-source snapshot IDs and evidence paths must stay globally unique", () => {
  withData((root) => {
    writeSnapshot(root, snapshot("ts7-cli-rc", "js-reference", "5.9.3", jsCounts), jsRows);
    expect(() => stagePublicOfficialCoverage(root, join(root, "site"))).toThrow("duplicate snapshot ID ts7-cli-rc");
    expect(existsSync(join(root, "site", "official-coverage", "ts71rc-cli-dispositions.json"))).toBe(false);
  });
  const conflict = snapshot("js-other", "js-reference", "5.9.3", jsCounts);
  (conflict.evidence as Record<string, unknown>).file = "evidence/ts7-cli-rc.jsonl.gz";
  expect(() => mergeOfficialCoverage(rcPublication as never,
    { schemaVersion: 1, snapshots: [conflict] as never, gaps: [] })).toThrow("duplicate evidence file evidence/ts7-cli-rc.jsonl.gz");
});

test("final staged evidence is read back and checked against index length and SHA-256", () => withData((root) => {
  stagePublicOfficialCoverage(root, join(root, "site"));
  const destination = join(root, "site", "official-coverage");
  const index = JSON.parse(readFileSync(join(destination, "index.json"), "utf8")) as OfficialCoverageIndex;
  const file = join(destination, "evidence", "ts7-cli-rc.jsonl.gz");
  const original = readFileSync(file);
  expect(() => verifyStagedOfficialCoverageEvidence(index, destination)).not.toThrow();
  writeFileSync(file, "tampered");
  expect(() => verifyStagedOfficialCoverageEvidence(index, destination)).toThrow("length or SHA-256 does not match the index");
  writeFileSync(file, original);
  expect(() => verifyStagedOfficialCoverageEvidence(index, destination)).not.toThrow();
}));

test("a newer producer wins and a non-empty merged output is refused without deletion", () => {
  const current = snapshot("js-5.9.3", "js-reference", "5.9.3", jsCounts) as unknown as Record<string, unknown>;
  current.producer = producer(200);
  const newer = snapshot("js-5.9.3", "js-reference", "5.9.3", { ...jsCounts, referenceZero: 1, referenceNonzero: 2 }) as unknown as Record<string, unknown>;
  newer.producer = producer(300);
  const merged = mergeOfficialCoverage({ schemaVersion: 1, snapshots: [current as never], gaps: [] }, { schemaVersion: 1, snapshots: [newer as never], gaps: [] });
  expect((merged.snapshots[0]?.counts as { referenceZero: number }).referenceZero).toBe(1);
  const output = tmpDir();
  writeFileSync(join(output, "sentinel"), "keep");
  expect(() => writeMergedOfficialCoverage(output, {
    index: { schemaVersion: 1, snapshots: [newer as never], gaps: [] }, evidence: [],
  }, null)).toThrow("merged output must be empty");
  expect(readFileSync(join(output, "sentinel"), "utf8")).toBe("keep");
});


test("the real data-branch merge output can be read and staged twice", () => {
  const root = mkdtempSync(join(tmpdir(), "official-publish-chain-"));
  try {
    const snapshotInput = snapshot("js-5.9.3", "js-reference", "5.9.3", jsCounts) as Record<string, unknown>;
    const incoming = join(root, "incoming"), latest = join(root, "latest"), merged = join(root, "merged");
    writeSnapshot(incoming, { ...snapshotInput, producer: producer(200) }, jsRows);
    writeSnapshot(latest, { ...snapshotInput, producer: producer(100) }, jsRows);
    const script = new URL("../scripts/stage-public-reports-official.ts", import.meta.url).pathname;
    for (const [previous, target] of [[latest, merged], [merged, join(root, "again")]] as const) {
      const args = [script, "merge", incoming, previous, join(target, "official-coverage")];
      const output = spawnSync(process.execPath, args, { encoding: "utf8", timeout: 10_000 });
      expect(output.stderr).toBe("");
      expect(output.status).toBe(0);
      expect(readdirSync(join(target, "official-coverage")).sort()).toEqual(["evidence", "index.json"]);
      expect(stagePublicOfficialCoverage(target, join(target, "site"))).toEqual(withRc(1, jsRows.length));
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});


const transpileRow = (id: string) => ({
  id, source: id.slice(0, id.indexOf("#")), configuration: id.slice(id.indexOf("#") + 1, id.lastIndexOf(":")),
  kind: id.endsWith(":declaration") ? "declaration" : "js", officialTest: `transpile test ${id}`,
  coverage: { result: "uncovered", stage: "input", restored: false, executed: false, reason: "candidate replay absent" },
  referenceCheck: { status: "passed" }, sourceSha256: "d".repeat(64), baselineSha256: "e".repeat(64),
});

const transpileRows = () => OFFICIAL_TRANSPILE_IDS["5.9.3"].map((id) => transpileRow(id));

function transpileSnapshot(rows: Row[], overrides: Record<string, unknown> = {}) {
  return {
    ...snapshot("transpile-5.9.3", "transpile-reference", "5.9.3", {
      enumeratedInstances: rows.length, comparedInstances: 0, uncoveredInstances: rows.length,
    }, { categories: [{ name: "transpile", instances: rows.length }],
      referenceOutcomes: { passed: rows.length, failed: 0, notRun: 0 } }),
    ...overrides,
  };
}

const ts7Release = {
  sourceBlob: "config/evidence/ts71/transpile.json.gz",
  sourceSha256: "84381544f1ba7532f3f20ff7167beccd3eea3828824cf8fe04015ce00d9a3d8e",
  runId: 46288892782,
  artifactId: 15321232046,
  artifactMember: "transpile-inventory.json",
  artifactZipSha256: "b37a3983bedbf75397b56af29ea7cc3ddf7f4f31c53dde7902bb5291a4aede4f",
};

function ts7TranspileSnapshot(rows: Row[], overrides: Record<string, unknown> = {}) {
  return {
    ...snapshot("transpile-7.1.0-beta", "transpile-reference", "7.1.0-beta", {
      enumeratedInstances: rows.length, comparedInstances: 0, uncoveredInstances: rows.length,
    }, { categories: [{ name: "transpile", instances: rows.length }],
      referenceOutcomes: { passed: rows.length, failed: 0, notRun: 0 } }),
    source: { repository: "microsoft/TypeScript", commit: pin["7.1.0-beta"].commit, tag: null,
      runnerSha256: null, workflow: "official-ts71-transpile" },
    transpileSourceSha256: "d273f976c9a84a7796d227ba98f75745ce71530a0262dc6885ea442cfafdaae2",
    release: ts7Release,
    ...overrides,
  };
}

// Recover the exact locked TS7 projection once, so positive fixtures use the
// genuine cache bytes while adversarial tests only change the field under test.
const lockedTs7Rows: Row[] = (() => {
  const bytes = gunzipSync(readFileSync(new URL("../config/evidence/ts71/transpile.json.gz", import.meta.url)));
  return (JSON.parse(bytes.toString("utf8")) as { records: Row[] }).records;
})();
const ts7Rows = () => projectTranspileRows(lockedTs7Rows).map((row) => ({ ...row }));

function ts7TranspileSnapshotFor(rows: Row[], overrides: Record<string, unknown> = {}) {
  const passed = rows.filter((row) => (row.referenceCheck as Row | undefined)?.status === "passed").length;
  return ts7TranspileSnapshot(rows, {
    referenceOutcomes: { passed, failed: rows.length - passed, notRun: 0 }, ...overrides,
  });
}

test("transpile reference keeps every row unexecuted and never renders a candidate compatibility rate", () => withData((root) => {
  const rows = transpileRows();
  writeSnapshot(root, transpileSnapshot(rows), rows);
  stagePublicOfficialCoverage(root, join(root, "site"));
  const html = readFileSync(join(root, "site", "official-coverage", "index.html"), "utf8");
  expect(html).toContain("官方 TranspileRunner 的输出基线核对");
  expect(html).toContain("不是候选转译或诊断兼容率");
  expect(html).toContain("未比较不等于通过");
  expect(html).toContain("官方输出基线：通过 37，失败 0，未完成核对 0");
  expect(html).not.toContain("诊断命中：");
}));

test("transpile duplicate, missing, wrong-source and candidate-executed rows are rejected", () => {
  const check = (rows: Row[], pattern: RegExp | string, overrides: Record<string, unknown> = {}) => withData((root) => {
    writeSnapshot(root, transpileSnapshot(rows, overrides), rows);
    expect(() => stagePublicOfficialCoverage(root, join(root, "site"))).toThrow(pattern);
  });
  const rows = transpileRows();
  const row = rows[0]!;
  check([...rows, row], "duplicate ID");
  check([{ ...row, source: "transpile/other.ts" }, ...rows.slice(1)], "does not match its source");
  check([{ ...row, coverage: { result: "compared", restored: true, executed: true } }, ...rows.slice(1)], "must remain an unattempted input-stage gap");
  check(rows, "categories.instances must sum", { categories: [{ name: "transpile", instances: 2 }] });
  check(rows, "referenceOutcomes do not match", { referenceOutcomes: { passed: 0, failed: 1, notRun: 0 } });
  check([{ ...row, sourceSha256: null }, ...rows.slice(1)], "sourceSha256 must be a string");
  check([{ ...row, baselineSha256: "not-a-hash" }, ...rows.slice(1)], "baselineSha256 must be a lowercase SHA-256");
  check([...rows.slice(1)], "transpile reference denominator is not the pinned 37 instances");
  check(rows, "official-runner snapshots require the built runner SHA-256", {
    source: { repository: "microsoft/TypeScript", commit: pin["5.9.3"].commit, tag: "v5.9.3",
      runnerSha256: null, workflow: "official-js-reference" },
  });
  check(rows, "candidate identity is only valid", {
    candidate: { adapter: "tsc-cli", version: "7.1.0-beta",
      wrapperSha256: "2219f428a7e55aaf1f7ad85b9b0f0cf5078aeb76ccc9a7c6036c92d48f492ffd", sdkSha256: null,
      nativeSha256: "a183b1956edbe7e7d98f2249858eedf2d8a9790809cc4909db1276e202faaa70" },
  });
});


test("omitted optional transpile evidence is reported as a gap, not a zero-case snapshot", () => withData((root) => {
  mkdirSync(join(root, "official-coverage", "evidence"), { recursive: true });
  const indexPath = join(root, "official-coverage", "index.json");
  const index = { schemaVersion: 1, snapshots: [], gaps: [{ kind: "transpile-reference", version: "7.1.0-beta",
    artifact: "official-ts71-transpile", reason: "可选官方转译工件未随本次可信运行提供" }] };
  writeFileSync(indexPath, JSON.stringify(index));
  const output = join(root, "again");
  expect(stagePublicOfficialCoverage(root, output)).toEqual(withRc(0, 0));
  const html = readFileSync(join(output, "official-coverage", "index.html"), "utf8");
  expect(html).toContain("本次缺失的可选输入");
  expect(html).toContain("不表示 0 条通过");
  const staged = JSON.parse(readFileSync(join(output, "official-coverage", "index.json"), "utf8"));
  expect(staged.snapshots.map((value: { id: string }) => value.id)).toEqual(rcStagedIds);
  expect(staged.gaps).toHaveLength(1);
}));

test("rejects a self-consistent truncated official denominator with pinned total and IDs", () => withData((root) => {
  const rows = transpileRows();
  const truncated = rows.slice(1);
  writeSnapshot(root, transpileSnapshot(truncated), truncated);
  expect(() => stagePublicOfficialCoverage(root, join(root, "site"))).toThrow("transpile reference denominator is not the pinned 37 instances");

  withData((root) => {
    const ids = OFFICIAL_TRANSPILE_IDS["5.9.3"];
    const replacement = "transpile/declarationAsyncAndGeneratorFunctions.ts#replacement:js";
    const substituted = rows.map((row, index) => index === 0 ? {
      ...row, id: replacement, source: "transpile/declarationAsyncAndGeneratorFunctions.ts", configuration: "replacement", kind: "js",
    } : row);
    const snapshot = transpileSnapshot(substituted);
    writeSnapshot(root, snapshot, substituted);
    expect(ids).toHaveLength(37);
    expect(() => stagePublicOfficialCoverage(root, join(root, "site"))).toThrow("transpile reference IDs are not the pinned official ID set");
  });
}));

test("TS7 cached release evidence must carry the exact 0788bb0 artifact provenance", () => withData((root) => {
  const rows = ts7Rows();
  expect(transpileProjectionSha256(rows)).toBe(transpileProjectionSha256(lockedTs7Rows));
  withData((root) => {
    const value = ts7TranspileSnapshotFor(rows);
    delete (value as Record<string, unknown>).release;
    writeSnapshot(root, value, rows);
    expect(() => stagePublicOfficialCoverage(root, join(root, "site"))).toThrow("requires cached release artifact provenance");
  });
  withData((root) => {
    writeSnapshot(root, ts7TranspileSnapshotFor(rows, { release: { ...ts7Release, sourceBlob: "config/evidence/ts71/cli.json.gz" } }), rows);
    expect(() => stagePublicOfficialCoverage(root, join(root, "site"))).toThrow("not the pinned 0788bb0 reference artifact");
  });
  withData((root) => {
    writeSnapshot(root, ts7TranspileSnapshotFor(rows, { release: { ...ts7Release, artifactZipSha256: "f".repeat(64) } }), rows);
    expect(() => stagePublicOfficialCoverage(root, join(root, "site"))).toThrow("not the pinned 0788bb0 reference artifact");
  });
  withData((root) => {
    writeSnapshot(root, ts7TranspileSnapshotFor(rows), rows);
    stagePublicOfficialCoverage(root, join(root, "site"));
    const html = readFileSync(join(root, "site", "official-coverage", "index.html"), "utf8");
    expect(html).toContain("原 Actions run 46288892782");
    expect(html).toContain("不重新构建 Go");
  });
  withData((root) => {
    const mutated = ts7Rows();
    mutated[0] = { ...mutated[0], referenceCheck: { status: "failed" }, baselineSha256: "0".repeat(64) };
    writeSnapshot(root, ts7TranspileSnapshotFor(mutated), mutated);
    expect(() => stagePublicOfficialCoverage(root, join(root, "site"))).toThrow("cached release evidence is not the exact pinned projection");
  });
}));

test("same-producer JS reference and TranspileRunner snapshots must agree on the runner digest", () => withData((root) => {
  const writeBundle = (root: string, runnerSha256: string | null) => {
    const reference = snapshot("js-5.9.3", "js-reference", "5.9.3", jsCounts) as Record<string, unknown>;
    const rows = transpileRows();
    const transpile = transpileSnapshot(rows) as Record<string, unknown>;
    reference.producer = producer(321);
    transpile.producer = producer(321);
    if (runnerSha256 === null) {
      (transpile.source as Record<string, unknown>).runnerSha256 = null;
    } else {
      (transpile.source as Record<string, unknown>).runnerSha256 = runnerSha256;
    }
    const source = join(root, "official-coverage");
    mkdirSync(join(source, "evidence"), { recursive: true });
    const index = { schemaVersion: 1, gaps: [], snapshots: [reference, transpile] };
    for (const [value, valueRows] of [[reference, jsRows], [transpile, rows]] as const) {
      const raw = valueRows.map((row) => JSON.stringify(row)).join("\n") + "\n";
      const bytes = gzipSync(Buffer.from(raw));
      const id = value.id as string;
      value.evidence = { ...(value.evidence as Record<string, unknown>), file: `evidence/${id}.jsonl.gz`,
        format: "jsonl+gzip", bytes: bytes.byteLength, records: valueRows.length, sha256: sha256(bytes) };
      writeFileSync(join(source, "evidence", `${id}.jsonl.gz`), bytes);
    }
    writeFileSync(join(source, "index.json"), JSON.stringify(index));
    return root;
  };
  expect(() => stagePublicOfficialCoverage(withIndex((root) => writeBundle(root, "f".repeat(64))), join(tmpDir(), "site")))
    .toThrow("same producer batch but claim different runner SHA-256");
  const mixedGenerations = withIndex((root) => {
    writeBundle(root, "a".repeat(64));
    const indexPath = join(root, "official-coverage", "index.json");
    const index = JSON.parse(readFileSync(indexPath, "utf8"));
    index.snapshots[1].producer = producer(322);
    writeFileSync(indexPath, JSON.stringify(index));
    return root;
  });
  expect(stagePublicOfficialCoverage(mixedGenerations, join(tmpDir(), "mixed-site"))).toEqual(withRc(2, jsRows.length + OFFICIAL_TRANSPILE_IDS["5.9.3"].length));
}));
