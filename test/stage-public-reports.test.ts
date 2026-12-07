import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { publicCatalog } from "../scripts/public-evaluation.ts";
import { stagePublicReports } from "../scripts/stage-public-reports.ts";

const write = (path: string, value: unknown) => writeFileSync(path, JSON.stringify(value));
const reportId = "a".repeat(64);

function withData(check: (data: string, output: string) => void) {
  const root = mkdtempSync(join(tmpdir(), "tsc-compa-pages-"));
  try {
    const data = join(root, "data");
    const reports = join(data, "reports");
    mkdirSync(reports, { recursive: true });
    write(join(reports, "catalog.json"), publicCatalog());
    write(join(reports, "index.json"), { schemaVersion: 1, reports: [] });
    check(reports, join(root, "staged"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("stages only the validated catalog and an empty index before the first evaluation", () => withData((data, output) => {
  writeFileSync(join(data, "index.json"), '{"reports":[{"secret":"shadowed"}],"schemaVersion":1,"reports":[]}');
  stagePublicReports(dirname(data), output);
  expect(readdirSync(output).sort()).toEqual(["catalog.json", "index.json"]);
  expect(JSON.parse(readFileSync(join(output, "catalog.json"), "utf8"))).toEqual(publicCatalog());
  const index = readFileSync(join(output, "index.json"), "utf8");
  expect(JSON.parse(index)).toEqual({ schemaVersion: 1, reports: [] });
  expect(index).not.toContain("shadowed");
}));

test("uses the Pages command layout: official coverage and candidate reports are siblings", () => withData((data, output) => {
  const workDir = dirname(output);
  const site = join(workDir, "_site");
  mkdirSync(site); // The prepare job creates _site and copies static assets first.
  const workflow = readFileSync(new URL("../.github/workflows/publish-public-reports.yml", import.meta.url), "utf8");
  const command = workflow.match(/^\s+bun source\/scripts\/stage-public-reports\.ts (.+)$/m)?.[1];
  expect(command).toBeDefined();
  const step = join(workDir, "step.md");
  const run = Bun.spawnSync([
    process.execPath, resolve(import.meta.dir, "../scripts/stage-public-reports.ts"), ...command!.split(" "),
  ], { cwd: workDir, env: { ...process.env, GITHUB_STEP_SUMMARY: step } });
  expect(run.stderr.toString()).toBe("");
  expect(run.exitCode).toBe(0);
  expect(existsSync(join(site, "reports/index.json"))).toBe(true);
  expect(existsSync(join(site, "reports/official-coverage"))).toBe(false);
  expect(existsSync(join(site, "official-coverage/index.json"))).toBe(true);
  expect(readFileSync(join(site, "official-coverage/index.html"), "utf8")).toContain("覆盖");
  const summary = readFileSync(step, "utf8");
  expect(summary).toContain("候选报告 0 份");
  expect(summary).toContain("ts7-program-local-rc：计划 14,118，已比较 13,843，未覆盖 275，崩溃 0，超时 0");
}));

test("rejects extra HTML, hidden files, nested trees and orphaned reports before staging anything", () => {
  for (const name of ["payload.html", ".hidden", `${reportId}.html`, "nested"]) {
    withData((data, output) => {
      const path = join(data, name);
      if (name === "nested") mkdirSync(path);
      else writeFileSync(path, "<script>alert(1)</script>");
      expect(() => stagePublicReports(dirname(data), output)).toThrow("Unexpected file in public report data");
      expect(existsSync(output)).toBe(false);
    });
  }
});

test("rejects escaped IDs, duplicate IDs and missing files referenced by the index", () => {
  for (const id of ["../outside", `${reportId}\n`, "A".repeat(64)]) {
    withData((data, output) => {
      write(join(data, "index.json"), { schemaVersion: 1, reports: [{ id }] });
      expect(() => stagePublicReports(dirname(data), output)).toThrow(/Invalid public (?:report entry|index)/);
    });
  }
  withData((data, output) => {
    write(join(data, "index.json"), { schemaVersion: 1, reports: [{ id: reportId }, { id: reportId }] });
    expect(() => stagePublicReports(dirname(data), output)).toThrow(/Invalid public (?:report entry|index)/);
    write(join(data, "index.json"), { schemaVersion: 1, reports: [{ id: reportId }] });
    expect(() => stagePublicReports(dirname(data), output)).toThrow("Invalid public report entry");
  });
});

test("rejects misplaced fields and non-regular catalog or report inputs", () => withData((data, output) => {
  const catalog = join(data, "catalog.json");
  write(catalog, { ...publicCatalog(), secret: "example" });
  expect(() => stagePublicReports(dirname(data), output)).toThrow("Missing or invalid public catalog or index");
  write(catalog, publicCatalog());
  write(join(data, "index.json"), { schemaVersion: 1, reports: [], secret: "example" });
  expect(() => stagePublicReports(dirname(data), output)).toThrow("Invalid public index");
  rmSync(catalog);
  symlinkSync("index.json", catalog);
  expect(() => stagePublicReports(dirname(data), output)).toThrow("Missing or invalid public catalog or index");
  rmSync(catalog);
  write(catalog, publicCatalog());
  write(join(data, "index.json"), { schemaVersion: 1, reports: [{ id: reportId }] });
  symlinkSync("index.json", join(data, `${reportId}.json`));
  writeFileSync(join(data, `${reportId}.html`), "<script>alert(1)</script>");
  expect(() => stagePublicReports(dirname(data), output)).toThrow("Invalid public report entry");
  expect(existsSync(output)).toBe(false);
}));
