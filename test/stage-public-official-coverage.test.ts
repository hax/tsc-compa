import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { gzipSync } from "node:zlib";
import { join } from "node:path";
import { renderOfficialCoveragePage, stagePublicOfficialCoverage } from "../scripts/stage-public-reports-official.ts";

const sha256 = (value: Uint8Array) => createHash("sha256").update(value).digest("hex");
const pin = {
  "5.9.3": { commit: "c63de15a992d37f0d6cec03ac7631872838602cb", tag: "v5.9.3" },
  "6.0.3": { commit: "050880ce59e30b356b686bd3144efe24f875ebc8", tag: "v6.0.3" },
  "7.1.0-beta": { commit: "3e9236361fa97a9e6c685f4833ac457ae2d8c50a", tag: null },
} as const;

type Kind = "js-reference" | "js-projects-reference" | "ts7-program" | "ts7-cli";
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
  const index = { schemaVersion: 1, snapshots: [snapshot] };
  writeFileSync(join(source, "index.json"), `${JSON.stringify(index, null, 2)}\n`);
}

const sourceFor = (version: keyof typeof pin) => ({ repository: "microsoft/TypeScript", commit: pin[version].commit,
  tag: pin[version].tag, runnerSha256: "a".repeat(64), workflow: "official-project-coverage" });

function snapshot(id: string, kind: Kind, version: keyof typeof pin, counts: Record<string, unknown>,
  options: { categories?: { name: string; instances: number }[]; referenceChecks?: unknown; selfCalibration?: unknown } = {}) {
  return {
    id, kind, label: `${id} 官方证据`, version, generatedAt: "2026-11-29T12:00:00Z",
    source: sourceFor(version),
    categories: options.categories ?? [{ name: "compiler", instances: 2 }, { name: "conformance", instances: 1 }],
    counts, candidate: null, referenceChecks: options.referenceChecks ?? null, selfCalibration: options.selfCalibration ?? null,
    evidence: { file: `evidence/${id}.jsonl.gz`, format: "jsonl+gzip", bytes: 0, records: 0, sha256: "0".repeat(64) },
  };
}

const jsRows: Row[] = [
  { id: "compiler/A.ts#default", source: "compiler/A.ts", suite: "compiler", label: "", diagnosticCount: 0, referenceStatus: "verified-zero" },
  { id: "compiler/B.ts#@target: es5", source: "compiler/B.ts", suite: "compiler", label: "@target: es5", diagnosticCount: 2, referenceStatus: "verified-nonzero" },
  { id: "conformance/C.ts#default", source: "conformance/C.ts", suite: "conformance", label: "", diagnosticCount: 0, referenceStatus: "verified-zero" },
];
const jsCounts = { enumeratedInstances: 3, executedInstances: 3, referenceZero: 2, referenceNonzero: 1 };

test("empty or absent official-coverage data stages a real, explainable empty page", () => withData((root) => {
  stagePublicOfficialCoverage(root, join(root, "site"));
  expect(readdirSync(join(root, "site", "official-coverage")).sort()).toEqual(["evidence", "index.html", "index.json"]);
  expect(readdirSync(join(root, "site", "official-coverage", "evidence"))).toEqual([]);
  const html = readFileSync(join(root, "site", "official-coverage", "index.html"), "utf8");
  expect(html).toContain("尚未发布固定版本官方覆盖快照");
  expect(html).toContain("不包含外部候选");
  expect(JSON.parse(readFileSync(join(root, "site", "official-coverage", "index.json"), "utf8"))).toEqual({ schemaVersion: 1, snapshots: [] });
}));

test("a pinned TS 5.9 reference snapshot validates every row and exposes a gzip download", () => withData((root) => {
  writeSnapshot(root, snapshot("js-5.9.3", "js-reference", "5.9.3", jsCounts), jsRows);
  const result = stagePublicOfficialCoverage(root, join(root, "site"));
  expect(result).toEqual({ snapshots: 1, records: 3 });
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
  const index = { schemaVersion: 1, snapshots: [projects, js] };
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
  expect(staged.snapshots.map((value: { id: string }) => value.id)).toEqual(["js-6.0.3", "js-projects-6.0.3"]);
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
