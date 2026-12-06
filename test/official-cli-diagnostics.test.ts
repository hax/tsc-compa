import { expect, test } from "bun:test";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { TscCliAdapter } from "../src/adapters/tsc-cli.ts";
import { runProjectCase } from "../src/project-runner.ts";
import {
  capturedDiagnosticId, capturedDiagnosticProject, capturedDiagnosticReference,
  parseCapturedPlaintextDiagnostics, verifyCapturedDiagnosticFixture,
} from "../src/official-cli-diagnostics.ts";

const fixturePath = join(import.meta.dir, "fixtures", "official-cli-diagnostics.json");
const fixture = verifyCapturedDiagnosticFixture(JSON.parse(readFileSync(fixturePath, "utf8")));
const TSC = join(import.meta.dir, "..", "node_modules/typescript-7-1-beta/bin/tsc");
const hasRealTsc = lstatSync(TSC, { throwIfNoEntry: false }) !== undefined;

test("captured diagnostic fixture keeps only complete plaintext checks", () => {
  expect(fixture.authority.runnerCommit).toBe("3e9236361fa97a9e6c685f4833ac457ae2d8c50a");
  expect(fixture.authority.scope).toContain("not help, build, or watch");
  expect(fixture.cases).toHaveLength(6);
  for (const entry of fixture.cases) {
    expect(entry.cwd).toBe(".");
    expect(entry.expected.status).toBeGreaterThan(0);
    expect(entry.expected.diagnostics.length).toBeGreaterThan(0);
    expect(entry.expected.stdout).not.toContain("\x1b[");
    expect(entry.args.some((arg) => ["--help", "--build", "--watch", "--version", "--init"].includes(arg))).toBe(false);
  }
});

test("plaintext parser rejects ANSI, unpositioned, and noisy diagnostics", () => {
  expect(parseCapturedPlaintextDiagnostics("a.ts(1,1): error TS1: x\n").status).toBe("ok");
  expect(parseCapturedPlaintextDiagnostics("\x1b[91merror\x1b[0m TS1: x\n").status).toBe("unsupported");
  expect(parseCapturedPlaintextDiagnostics("error TS1: x\n").status).toBe("unsupported");
  expect(parseCapturedPlaintextDiagnostics("a.ts(1,1): error TS1: x\nnoise\n").status).toBe("unsupported");
  expect(parseCapturedPlaintextDiagnostics("").status).toBe("unsupported");
});

test.skipIf(!hasRealTsc)("all captured plaintext diagnostics reproduce with the real pinned tsc", async () => {
  const adapter = new TscCliAdapter({ bin: TSC });
  for (const entry of fixture.cases) {
    const outcome = await adapter.checkProject(capturedDiagnosticId(entry), capturedDiagnosticProject(entry));
    expect({ id: entry.id, status: outcome.status, exitCode: outcome.exitCode, stdout: outcome.rawOutput?.stdout ?? "", stderr: outcome.rawOutput?.stderr ?? "" })
      .toEqual({ id: entry.id, status: "ok", exitCode: entry.expected.status, stdout: entry.expected.stdout, stderr: "" });
  }
}, 30_000);

test.skipIf(!hasRealTsc)("captured plaintext diagnostics compare through the project runner", async () => {
  const adapter = new TscCliAdapter({ bin: TSC });
  for (const entry of fixture.cases) {
    const row = await runProjectCase(entry.id, { status: "ok", input: capturedDiagnosticProject(entry) },
      capturedDiagnosticReference(entry), adapter.checkProject.bind(adapter));
    expect(row.coverage).toEqual({ result: "compared", restored: true, executed: true });
    expect(row.actual).toHaveLength(entry.expected.diagnostics.length);
    expect(row.comparison?.compatibility).toBe("pass");
  }
}, 30_000);
