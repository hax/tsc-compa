import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

interface Job {
  if?: string;
  needs?: string[] | string;
  ["timeout-minutes"]?: number | string;
  steps?: Array<{ name?: string; run?: string; uses?: string }>;
}
interface Workflow {
  on: Record<string, unknown>;
  jobs: Record<string, Job>;
}
const directory = new URL("../.github/workflows/", import.meta.url);
const workflows = Object.fromEntries(readdirSync(directory).filter((name) => name.endsWith(".yml")).map((name) => [
  name, Bun.YAML.parse(readFileSync(new URL(name, directory), "utf8")) as Workflow,
]));

describe("CI trigger budget", () => {
  test("only one workflow starts on ordinary PRs; pushes and cron cannot rerun a matrix", () => {
    for (const event of ["pull_request", "pull_request_target", "push", "schedule"]) {
      const matches = Object.entries(workflows).filter(([, { on }]) => Object.hasOwn(on, event)).map(([name]) => name);
      expect(matches).toEqual(event === "pull_request" ? ["smoke.yml"] : []);
    }
    expect(workflows["native-suite.yml"]!.on).toHaveProperty("repository_dispatch");
    expect(workflows["publish-official-coverage.yml"]!.on).toHaveProperty("workflow_run");
    expect(workflows["official-project-coverage.yml"]!.on).toHaveProperty("workflow_call");
    expect(workflows["official-project-coverage.yml"]!.on).toHaveProperty("workflow_dispatch");
  });

  test("official Program dispatch allows up to eight shards with a bounded total timeout", () => {
    const { jobs } = workflows["official-project-coverage.yml"]!;
    expect(jobs.inventory!["timeout-minutes"]).toBe(15);
    expect(jobs.evaluate!["timeout-minutes"]).toBe("${{ matrix.shard.timeout }}");
    expect(jobs.aggregate!["timeout-minutes"]).toBe(5);
    const step = jobs.inventory!.steps?.[0];
    if (step?.name !== "Plan shards" || !step.run) throw new Error("Invalid shard count must be rejected before checkout");
    const tmp = mkdtempSync(join(tmpdir(), "ci-budget-"));
    const out = join(tmp, "step-output");
    try {
      const run = (shards: string, output: string) => spawnSync("bash", ["-c", step.run!], {
        env: { ...process.env, REQUESTED_SHARDS: shards, GITHUB_OUTPUT: output }, encoding: "utf8",
      }).status;
      for (let n = 1; n <= 8; n++) {
        const output = `${out}-${n}`;
        expect(run(String(n), output)).toBe(0);
        const matrix = JSON.parse(readFileSync(output, "utf8").split("matrix=")[1]!);
        expect(matrix).toEqual(Array.from({ length: n }, (_, index) => ({ index: index + 1, timeout: Math.floor(80 / n) })));
      }
      expect(run("0", out)).toBe(1);
      expect(run("9", out)).toBe(1);
      expect(run("99999999999999999999", out)).toBe(1);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("current manual entry points default to RC and pin historical Beta inputs explicitly", () => {
    const smoke = readFileSync(new URL("smoke.yml", directory), "utf8");
    expect(smoke).toContain("slug: 7.1.1-rc-self");
    expect(smoke).toContain("slug: 7.1.1-rc-api-self");
    expect(smoke).toContain("slug: 7.1.1-rc-official");
    expect(smoke).not.toContain("slug: 7.1.0-beta");
    expect(smoke).toContain("bun scripts/version-probes.ts --ts7 rc");

    const publicEvaluation = readFileSync(new URL("public-evaluation.yml", directory), "utf8");
    expect(publicEvaluation).toContain("default: typescript-rc");
    expect(publicEvaluation).toContain("default: full");
    expect(publicEvaluation).toContain("default: 7.1.1-rc-official");
    expect(publicEvaluation).toContain("inputs.suite == 'full' && inputs.reference || '7.1.0-beta-official'");
    expect(publicEvaluation).toContain('"--reference=$EVAL_REFERENCE"');

    const native = readFileSync(new URL("native-suite.yml", directory), "utf8");
    expect(native).toContain('default: "7.1.1-rc"');
    expect(native).toContain('"7.1.0-beta"');
    const thirdParty = readFileSync(new URL("third-party.yml", directory), "utf8");
    expect(thirdParty).toContain('default: "7.1.1-rc-official"');
    expect(thirdParty).toContain('process.env.IN_BASELINE.endsWith("-official")');
    const full = readFileSync(new URL("full-compatibility.yml", directory), "utf8");
    expect(full).toContain("default: 7.1.1-rc-official");
    expect(full).toContain('"--reference=$REFERENCE_BASELINE"');
  });

  test("the stable gate distinguishes PR validation, a successful manual matrix, and failures", () => {
    const { jobs } = workflows["smoke.yml"]!;
    expect(jobs.detect!.if).toBe("github.event_name == 'workflow_dispatch'");
    expect(jobs.unit!.if).toContain("!cancelled()");
    expect(jobs.unit!.steps?.some(({ uses }) => uses?.startsWith("actions/upload-artifact"))).toBe(false);
    for (const job of [jobs.smoke, jobs.report, jobs.record]) expect(job!.if).toContain("needs.detect.outputs.run == 'true'");
    const script = jobs["compat-gate"]!.steps?.[0]?.run;
    if (!script) throw new Error("Missing workflow gate shell script");
    const run = (args: Record<string, string>) => spawnSync("bash", ["-c", script], {
      env: { ...process.env, ...args }, encoding: "utf8",
    }).status;
    const pr = { EVENT: "pull_request", DETECT: "skipped", PLAN_RUN: "", UNIT: "success", SMOKE: "skipped", REPORT: "skipped" };
    expect(run(pr)).toBe(0);
    expect(run({ ...pr, UNIT: "failure" })).toBe(1);
    expect(run({ ...pr, SMOKE: "success" })).toBe(1);
    const manual = { EVENT: "workflow_dispatch", DETECT: "success", PLAN_RUN: "true", UNIT: "success", SMOKE: "success", REPORT: "success" };
    expect(run(manual)).toBe(0);
    expect(run({ ...manual, REPORT: "failure" })).toBe(1);
    expect(run({ ...manual, DETECT: "failure" })).toBe(1);
    expect(run({ ...manual, PLAN_RUN: "false", UNIT: "skipped", SMOKE: "skipped", REPORT: "skipped" })).toBe(0);
  });
});
