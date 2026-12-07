import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { aggregate, buildPlan, rcBaseline } from "../scripts/full-compatibility.ts";
import { sha256 } from "../src/provenance.ts";
import { formatFullCoverageNotice } from "../site/candidate-overview.js";

const corpusRef = "microsoft/TypeScript@fixed";
function fixture(run: (root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), "tsc-full-test-"));
  try {
    for (const suite of ["compiler", "conformance", "transpile"]) mkdirSync(join(root, suite));
    writeFileSync(join(root, "compiler/a.ts"), "// @target: es2015, es2020\nconst x: number = 1;\n");
    writeFileSync(join(root, "compiler/fixture.js"), "");
    writeFileSync(join(root, "conformance/b.mts"), "export {};");
    writeFileSync(join(root, "conformance/c.tsx"), "<div />;");
    writeFileSync(join(root, "conformance/d.cts"), "export {};");
    writeFileSync(join(root, "transpile/not-typecheck.ts"), "");
    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function writeShard(root: string, plan: ReturnType<typeof buildPlan>, index: number, tweak?: "duplicate" | "crash" | "mixed" | "failures" | "unclassified") {
  const shard = plan.shards[index]!;
  const dir = join(root, `full-${plan.candidates[0]}-${shard.id}`);
  mkdirSync(dir, { recursive: true });
  const ids = shard.units.map(({ id }) => id);
  const records = shard.units.flatMap(({ records }) => records.map((id) => ({ id, status: id.endsWith(".tsx") ? "skip" : "ran" })));
  if (tweak === "duplicate") records[0]!.id = "compiler/a.ts";
  if (tweak === "failures") for (const [index, record] of records.entries()) record.status = index < 2 ? "ran" : "skip";
  const ran = records.filter(({ status }) => status === "ran").length;
  const skipped = records.length - ran;
  const expectTotal = index === 0 ? 10 : 1;
  const hitTotal = index === 0 ? 5 : 1;
  const tool = { path: "/tool", version: "7.1.0-beta", sha256: "unchanged" };
  const write = (name: string, data: unknown) => writeFileSync(join(dir, name), JSON.stringify(data));
  const executionFailures = tweak === "crash" ? [{ id: "sample" }] : tweak === "failures" ? [
    { id: records[2]!.id, side: "candidate", status: "crash", reason: "crash" },
    { id: records[3]!.id, side: "candidate", status: "timeout", reason: "timeout" },
  ] : tweak === "unclassified" ? [{ id: records[0]!.id, side: "candidate", status: "other", reason: "other" }] : [];
  write("cases.json", ids);
  write("details.json", records);
  write("metrics.json", {
    meta: { manifest: { selectedIdsSha256: sha256(JSON.stringify(ids)) }, selectedCases: ids.length,
      baseline: plan.reference ?? "7.1.0-beta-official", corpusRef, expectationSource: "official-baseline", options: { strategy: "aligned" },
      adapter: "tsc-cli:/tool", verdictEligible: true, executionFailures,
      tools: { runner: "Bun", platform: "linux/x64", reference: tool, candidate: tweak === "mixed" ? { ...tool, sha256: "different" } : tool },
    },
    totals: { cases: records.length, ran, skipped, hitTotal, expectTotal, fpTotal: 0, missTotal: expectTotal - hitTotal, misanchorTotal: 0 },
    skips: skipped > 0 ? [["unsupported", skipped]] : [],
    comparison: { compatibility: { pass: 0, fail: ran, unknown: 0 }, strict: { pass: 0, fail: 0, unknown: ran } },
  });
}

test("CLI plan defaults to RC and requires an explicit historical Beta reference", () => {
  fixture((root) => {
    const run = (name: string, reference?: string) => {
      const output = join(root, `${name}-output`);
      const dir = join(root, name);
      const args = [join(import.meta.dir, "../scripts/full-compatibility.ts"), "plan", root, dir, "2", "official-baseline",
        ...(reference === undefined ? [] : [`--reference=${reference}`])];
      const result = spawnSync(process.execPath, args, { encoding: "utf8", env: { ...process.env, GITHUB_OUTPUT: output } });
      expect(result.status).toBe(0);
      const plan = JSON.parse(readFileSync(join(dir, "plan.json"), "utf8"));
      const matrix = JSON.parse(readFileSync(output, "utf8").split("matrix=")[1]!);
      return { plan, matrix };
    };
    const rc = run("rc");
    expect(rc.plan.reference).toBe(rcBaseline);
    expect(rc.plan.candidates).toEqual(["typescript-rc", "bun-1.4.4", "bun-1.4.5", "tsrs"]);
    expect(rc.plan.corpusRef).toBe("microsoft/TypeScript@75280642094620aaa7fa01077be1f456d0178655");
    expect(rc.matrix.include).toHaveLength(8);
    expect(rc.matrix.include.filter((entry: { candidate: string }) => entry.candidate === "typescript-rc")).toHaveLength(2);
    const beta = run("beta", "7.1.0-beta-official");
    expect(beta.plan.reference).toBeUndefined();
    expect(beta.plan.candidates).toEqual(["typescript", "bun-1.4.4", "bun-1.4.5", "tsrs"]);
    expect(beta.plan.corpusRef).toBe("microsoft/TypeScript@3e9236361fa97a9e6c685f4833ac457ae2d8c50a");
  });
});

test("planner inventories four TS extensions, keeps configurations together and balances deterministically", () => {
  fixture((root) => {
    const plan = buildPlan(root, corpusRef, 2, "official-baseline", ["typescript"]);
    expect(buildPlan(root, corpusRef, 2, "official-baseline", ["typescript"])).toEqual(plan);
    const units = plan.shards.flatMap((s) => s.units);
    expect(units.map((u) => u.id).sort()).toEqual(["compiler/a.ts", "conformance/b.mts", "conformance/c.tsx", "conformance/d.cts"]);
    expect(units.find((unit) => unit.id === "compiler/a.ts")?.records).toEqual(["compiler/a(target=es2015).ts", "compiler/a(target=es2020).ts"]);
    expect(units.find((unit) => unit.id === "conformance/c.tsx")?.records).toEqual(["conformance/c.tsx"]);
    expect(() => buildPlan(root, corpusRef, 33, "tsc")).toThrow("Shard count");
  });
});

test("merge uses diagnostic counts (not shard-average percentages); known incompatibility and explicit skips do not invalidate coverage", () => {
  fixture((root) => {
    const plan = buildPlan(root, corpusRef, 2, "official-baseline", ["typescript"]);
    writeShard(root, plan, 0);
    writeShard(root, plan, 1);
    const report = aggregate(plan, root);
    expect(report.complete).toBe(true);
    expect(report.candidates[0]).toMatchObject({ sourceFiles: 4, records: 5, ran: 4, skipped: 1, coverage: 6 / 11,
      compatibility: { pass: 0, fail: 4, unknown: 0 }, skipReasons: { unsupported: 1 } });
  });
});

test("merge rejects missing or duplicate records, crashed executions and mixed checker binaries", () => {
  fixture((root) => {
    const plan = buildPlan(root, corpusRef, 2, "official-baseline", ["typescript"]);
    writeShard(root, plan, 0);
    expect(aggregate(plan, root)).toMatchObject({ complete: false });
    writeShard(root, plan, 1, "duplicate");
    expect(aggregate(plan, root).issues.join()).toContain("does not match its case plan");
    writeShard(root, plan, 1, "crash");
    expect(aggregate(plan, root).issues.join()).toContain("execution failures");
    writeShard(root, plan, 1, "mixed");
    expect(aggregate(plan, root).issues.join()).toContain("Inconsistent executable identity");
  });
});


function mergeSummary(root: string, plan: ReturnType<typeof buildPlan>, name: string) {
  const planPath = join(root, "plan.json");
  writeFileSync(planPath, JSON.stringify(plan));
  const stepPath = join(root, `${name}-step.md`);
  const result = spawnSync(process.execPath, [join(import.meta.dir, "../scripts/full-compatibility.ts"),
    "merge", planPath, root, join(root, name)], { encoding: "utf8", env: { ...process.env, GITHUB_STEP_SUMMARY: stepPath } });
  return { ...result, markdown: readFileSync(join(root, name, "summary.md"), "utf8"), step: readFileSync(stepPath, "utf8") };
}

test("Actions Markdown and Step Summary keep the legacy no-failure coverage contract", () => {
  fixture((root) => {
    const plan = buildPlan(root, corpusRef, 1, "official-baseline", ["typescript"]);
    writeShard(root, plan, 0);
    const result = mergeSummary(root, plan, "legacy");
    expect(result.status).toBe(0);
    expect(result.stderr).toBe("");
    expect(result.step).toBe(result.markdown);
    expect(result.markdown).toContain(`覆盖不完整｜${formatFullCoverageNotice({ records: 5, ran: 4, skipped: 1,
      executionFailures: { crash: 0, timeout: 0 } })}`);
    expect(result.markdown).toContain("| typescript | 1/1 | 4 / 1 / 0 / 0 |");
    expect(result.markdown).not.toContain("官方实例总数");
  });
});

test("Actions Markdown and Step Summary count skipped, crash and timeout through the shared helper", () => {
  fixture((root) => {
    const plan = buildPlan(root, corpusRef, 1, "official-baseline", ["typescript"]);
    writeShard(root, plan, 0, "failures");
    const result = mergeSummary(root, plan, "mixed");
    expect(result.status).toBe(1);
    expect(result.stderr).toBe("");
    expect(result.step).toBe(result.markdown);
    expect(result.markdown).toContain(`覆盖不完整｜${formatFullCoverageNotice({ records: 5, ran: 2, skipped: 1,
      executionFailures: { crash: 1, timeout: 1 } })}`);
    expect(result.markdown).toContain("跳过 1 条、崩溃 1 条、超时 1 条，合计未比较 3 条");
    expect(result.markdown).toContain("| typescript | 1/1 | 2 / 1 / 1 / 1 |");
    expect(result.markdown).not.toContain("官方实例总数");
    expect(result.markdown).not.toContain("本次计划内未覆盖");
    const summary = JSON.parse(readFileSync(join(root, "mixed", "summary.json"), "utf8"));
    expect(summary.candidates[0]).toMatchObject({ records: 5, ran: 2, skipped: 3, executionFailures: 2,
      executionFailureCounts: { crash: 1, timeout: 1 } });
  });
});


test("Actions Markdown and Step Summary dispatch RC coverage by Plan.reference", () => {
  fixture((root) => {
    const plan = buildPlan(root, corpusRef, 1, "official-baseline", ["typescript-rc"], "7.1.1-rc-official");
    writeShard(root, plan, 0, "failures");
    const result = mergeSummary(root, plan, "rc");
    expect(result.status).toBe(1);
    expect(result.step).toBe(result.markdown);
    expect(result.markdown).toContain("TypeScript 7.1.1-rc 官方 Program 可执行清单已核实为 14,118 个配置");
    expect(result.markdown).toContain("跳过 1 条、崩溃 1 条、超时 1 条，合计未比较 3 条");
    expect(result.markdown).not.toContain("13,728");
  });
});

test("Actions Markdown keeps unclosed failure counts unavailable instead of inventing a total", () => {
  fixture((root) => {
    const plan = buildPlan(root, corpusRef, 1, "official-baseline", ["typescript"]);
    writeShard(root, plan, 0, "unclassified");
    const result = mergeSummary(root, plan, "unclassified");
    expect(result.status).toBe(1);
    expect(result.stderr).toBe("");
    expect(result.step).toBe(result.markdown);
    expect(result.markdown).toContain("摘要计数暂不可用");
    expect(result.markdown).not.toContain("官方实例总数");
  });
});
