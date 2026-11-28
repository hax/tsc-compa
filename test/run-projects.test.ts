import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RunMeta } from "../src/compare.ts";
import { runProjectSuite, type PlannedProjectCase } from "../src/run-projects.ts";

const createCase = (id: string): PlannedProjectCase => ({ id,
  restore: () => ({ status: "ok", input: { files: [{ path: "tsconfig.json", text: "{}" }], cwd: ".", invocation: { kind: "project", configPath: "tsconfig.json" } } }),
  reference: () => ({ status: "ok", outcome: { diagnostics: [], fullText: "" } }),
});
const makeMeta = (): RunMeta => ({ suite: "projects", corpus: "fixture", adapter: "test", mode: "official", verdictEligible: true,
  tscVersion: "7.1.0-beta", tscBin: "tsc", generatedAt: "2026-11-29T00:00:00.000Z", selectedCases: 4 });

test("suite reconciles exact IDs and always reports the per-case outcome", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tsc-compa-project-report-"));
  try {
    const cases = [createCase("crash"), createCase("timeout"), createCase("compared"), createCase("gap")];
    cases[3]!.reference = () => { throw new Error("baseline missing"); };
    const result = await runProjectSuite({ cases, verifiedOfficialIds: ["compared", "gap", "crash", "timeout"] }, async (id) => ({ id,
      diagnostics: [], fullText: "", status: id === "crash" || id === "timeout" ? id : "ok",
    }), makeMeta(), { dir, report: true });
    expect(result.metrics.meta.coverage).toMatchObject({ official: 4, records: 4, restored: 4, executed: 4, compared: 1, uncovered: 1, crashed: 1, timedOut: 1 });
    expect(result.metrics.comparison.compatibility).toEqual({ pass: 1, fail: 2, unknown: 0 });
    expect(result.details.map(({ id }) => id)).toEqual(["crash", "timeout", "compared", "gap"]);
    for (const file of ["report.md", "report.html"]) {
      const content = readFileSync(join(dir, file), "utf8");
      expect(content).toContain("覆盖不完整");
      expect(content).toContain("baseline missing");
    }
    await expect(runProjectSuite({ cases, verifiedOfficialIds: ["other", "gap", "crash", "timeout"] }, undefined, makeMeta(), { dir })).rejects.toThrow("does not reconcile");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
