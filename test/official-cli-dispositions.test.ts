import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildCliDispositionReport, verifyCliDispositionReport } from "../scripts/official-cli-dispositions.ts";
import { verifyCliInventory } from "../scripts/official-cli-inventory.ts";
import { verifyCapturedDiagnosticFixture } from "../src/official-cli-diagnostics.ts";

const CAPTURE = process.env.TSC_OFFICIAL_CLI_CAPTURE;
const cleanFixture = JSON.parse(readFileSync(join(import.meta.dir, "fixtures", "official-cli-batch1", "batch1.json"), "utf8")) as { cases: { id: string }[] };
const diagnosticFixture = verifyCapturedDiagnosticFixture(JSON.parse(readFileSync(join(import.meta.dir, "fixtures", "official-cli-diagnostics.json"), "utf8")));
const report = CAPTURE === undefined ? null : buildCliDispositionReport(
  verifyCliInventory(JSON.parse(readFileSync(CAPTURE, "utf8"))),
  "28b96cdccd981434e4b6ab8b3348ac0facf8109811e0248104682dc231bce08c",
  new Set(cleanFixture.cases.map(({ id }) => id)), new Set(diagnosticFixture.cases.map(({ id }) => id)),
);

test.skipIf(report === null)("all 550 official CLI invocations have a disposition", () => {
  if (report === null) return;
  expect(report.summary).toEqual({ records: 550, "clean-fixture": 17, "diagnostic-fixture": 6, "not-covered": 527 });
  expect(report.cases).toHaveLength(550);
  expect(new Set(report.cases.map(({ id }) => id)).size).toBe(550);
  expect(verifyCliDispositionReport(report)).toEqual(report);
});

test.skipIf(report === null)("help, build and watch are never counted as successful diagnostics or checks", () => {
  if (report === null) return;
  for (const entry of report.cases.filter(({ disposition }) => disposition !== "not-covered")) {
    expect(entry.kind).toBe("check");
    expect(entry.reason).not.toContain("help");
    expect(entry.reason).not.toContain("build runner");
    expect(entry.reason).not.toContain("watch lifecycle");
  }
  expect(report.cases.filter(({ kind }) => kind === "build").every(({ disposition }) => disposition === "not-covered")).toBe(true);
  expect(report.cases.filter(({ kind }) => kind === "watch").every(({ disposition }) => disposition === "not-covered")).toBe(true);
});
