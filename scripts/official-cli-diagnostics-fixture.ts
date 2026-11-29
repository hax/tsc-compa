// Export the strictly parsed plaintext diagnostic subset from a captured
// official CLI inventory. No input, stdout, or diagnostic is synthesized.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { verifyCliInventory } from "./official-cli-inventory.ts";
import { parseCapturedPlaintextDiagnostics, verifyCapturedDiagnosticFixture, type CapturedDiagnosticCase } from "../src/official-cli-diagnostics.ts";

function minimal(diagnostic: import("../src/types.ts").Diagnostic) {
  return {
    ...(diagnostic.file === undefined ? {} : { file: diagnostic.file }),
    ...(diagnostic.line === undefined ? {} : { line: diagnostic.line }),
    ...(diagnostic.col === undefined ? {} : { col: diagnostic.col }),
    code: diagnostic.code,
    severity: diagnostic.severity,
    message: diagnostic.message,
    ...(diagnostic.fullText === undefined ? {} : { fullText: diagnostic.fullText }),
  };
}

function main(args: string[]): void {
  if (args.length !== 3) throw new Error("用法：bun scripts/official-cli-diagnostics-fixture.ts <capture.json> <capture-sha256> <out.json>");
  const [capturePath, captureSha256, out] = args as [string, string, string];
  const evidence = verifyCliInventory(JSON.parse(readFileSync(capturePath, "utf8")));
  const cases: CapturedDiagnosticCase[] = [];
  const referencesWithCwd = new Set<string>(process.env.TSC_CLI_DIAGNOSTIC_IDS?.split(",").filter(Boolean) ?? []);
  for (const capture of evidence.captured) {
    if (referencesWithCwd.size > 0 && !referencesWithCwd.has(capture.id)) continue;
    if (capture.status !== 1 && capture.status !== 2) continue;
    if (capture.output.length === 0 || capture.output.includes("\x1b[")) continue;
    const parsed = parseCapturedPlaintextDiagnostics(capture.output);
    if (parsed.status !== "ok") continue;
    const root = capture.cwd.replace(/\/$/, "");
    if (capture.files.some((file) => file.path !== root && !file.path.startsWith(`${root}/`))) continue;
    if (capture.files.some((file) => file.symlink !== undefined)) continue;
    if (capture.args === null || capture.args.some((arg) => arg.startsWith("/"))) continue;
    const lowered = capture.args.map((arg) => arg.toLowerCase());
    if (lowered.some((arg) => ["--help", "--all", "-h", "--version", "--init", "--showconfig", "--build", "--watch", "-b", "-w"].includes(arg))) continue;
    const record = evidence.records.find(({ id }) => id === capture.id);
    if (record === undefined || record.kind !== "check") continue;
    cases.push({
      id: capture.id,
      baselineId: capture.baselineId,
      test: capture.test,
      cwd: ".",
      sourceCwd: capture.cwd,
      args: capture.args,
      files: capture.files.map((file) => ({ path: file.path.slice(root.length + 1), text: file.content ?? "" })),
      expected: { status: capture.status, stdout: capture.output, diagnostics: parsed.diagnostics.map(minimal) },
    });
  }
  const fixture = verifyCapturedDiagnosticFixture({
    schema: "tsc-compa-official-cli-diagnostic-calibration", version: 1,
    authority: { runnerCommit: evidence.runnerCommit, captureSha256, scope: "captured plaintext diagnostics; not help, build, or watch; not the full CLI suite" },
    cases,
  });
  mkdirSync(dirname(resolve(out)), { recursive: true });
  writeFileSync(resolve(out), `${JSON.stringify(fixture, null, 2)}\n`);
  console.log(JSON.stringify({ output: resolve(out), cases: fixture.cases.length }, null, 2));
}

if (import.meta.main) main(process.argv.slice(2));
