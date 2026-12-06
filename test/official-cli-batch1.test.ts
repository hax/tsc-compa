import { expect, test } from "bun:test";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { TscCliAdapter } from "../src/adapters/tsc-cli.ts";
import { capturePolicy, verifyCliInventory, summarizeCliInventory } from "../scripts/official-cli-inventory.ts";

interface BatchFile { path: string; text?: string; symlink?: string }
interface BatchCase { id: string; baselineId: string; test: string; cwd: "."; sourceCwd: string; args: readonly string[] | null; files: readonly BatchFile[]; expected: { status: number; stdout: string; diagnostics: number } }
interface BatchFixture { schema: string; version: 1; authority: { runnerCommit: string; inventorySha256: string; inventoryScope: string }; cases: readonly BatchCase[] }

const batch = JSON.parse(readFileSync(join(import.meta.dir, "fixtures", "official-cli-batch1", "batch1.json"), "utf8")) as BatchFixture;
const TSC = join(import.meta.dir, "..", "node_modules/typescript-7-1-beta/bin/tsc");
const hasRealTsc = lstatSync(TSC, { throwIfNoEntry: false }) !== undefined;

test("batch one contains only captured clean one-shot checks, not build/watch or inferred cases", () => {
  expect(batch.schema).toBe("tsc-compa-official-cli-calibration");
  expect(batch.authority.runnerCommit).toBe("3e9236361fa97a9e6c685f4833ac457ae2d8c50a");
  expect(batch.authority.inventoryScope).toContain("not the full CLI suite");
  expect(batch.cases).toHaveLength(17);
  for (const entry of batch.cases) {
    expect(entry.cwd).toBe(".");
    expect(entry.sourceCwd.startsWith("/")).toBe(true);
    expect(entry.args === null || entry.args.every((arg) => !arg.startsWith("/"))).toBe(true);
    expect(entry.files.length).toBeGreaterThan(0);
    expect(entry.files.every((file) => !file.path.startsWith("/") && !file.path.startsWith(".."))).toBe(true);
    expect(entry.expected).toEqual({ status: 0, stdout: "", diagnostics: 0 });
  }
  expect(batch.cases.some(({ id }) => id.includes("watch"))).toBe(false);
  expect(batch.cases.some(({ id }) => id.includes("build"))).toBe(false);
});

test.skipIf(!hasRealTsc)("first batch reproduces all 17 captured official CLI outcomes with the real tsc", async () => {
  // Each case starts a real CLI process; keep the timeout above this batch's
  // observed wall time instead of treating slow process startup as failure.
  // Bun test timeout is per test, not per case.
  const adapter = new TscCliAdapter({ bin: TSC });
  let compared = 0;
  for (const entry of batch.cases) {
    const input = {
      files: entry.files.map((file) => file.symlink !== undefined
        ? { kind: "symlink" as const, path: file.path, target: file.symlink }
        : { kind: "file" as const, path: file.path, text: file.text ?? "" }),
      cwd: entry.cwd,
      invocation: { kind: "cli" as const, args: entry.args ?? [] },
    };
    const outcome = await adapter.checkProject(entry.id, input);
    expect({ id: entry.id, status: outcome.status, exitCode: outcome.exitCode,
      stdout: outcome.rawOutput?.stdout ?? "", stderr: outcome.rawOutput?.stderr ?? "" })
      .toEqual({ id: entry.id, status: "ok", exitCode: entry.expected.status, stdout: entry.expected.stdout, stderr: "" });
    compared++;
  }
  expect(compared).toBe(17);
}, 30_000);

test("capture policy keeps only clean in-cwd one-shot checks", () => {
  const clean = {
    test: "captured-official-cli", id: "TestTsc/tsc/clean", baselineId: "tsc/clean",
    files: [{ path: "/p/a.ts", content: "export {}" }], cwd: "/p", args: ["--noEmit"],
    output: "", status: 0, diagnostics: 0,
  };
  expect(capturePolicy(clean).policy).toBe("restorable-now");
  expect(capturePolicy({ ...clean, output: "error TS1", status: 2 }).policy).toBe("failed-promise-check");
  expect(capturePolicy({ ...clean, args: ["--watch"] }).policy).toBe("help-or-version-output");
  expect(capturePolicy({ ...clean, args: ["--build"] }).policy).toBe("help-or-version-output");
  expect(capturePolicy({ ...clean, files: [] }).policy).toBe("no-pre-execution-vfs");
  expect(capturePolicy({ ...clean, args: ["/p/a.ts"] }).policy).toBe("needs-project-root-rebase");
  expect(capturePolicy({ ...clean, files: [{ path: "/other/a.ts", content: "export {}" }] }).policy).toBe("needs-project-root-rebase");
});

test("batch fixture itself is a valid capture-shaped case set", () => {
  const evidence = verifyCliInventory({
    runnerCommit: batch.authority.runnerCommit,
    records: batch.cases.map((entry) => ({ test: entry.test, scenario: "commandLine", baseline: "tsc", baselineId: entry.baselineId, id: entry.id,
      kind: "check", args: entry.args, argsPresent: true, cwd: entry.sourceCwd, edits: 0, envKeys: [], outputIsTTY: false,
      ignoreCase: false, windowsStyleRoot: "", restoration: "one-shot-check-candidate" })),
    captured: batch.cases.map((entry) => ({ test: "captured-official-cli", id: entry.id, baselineId: entry.baselineId, files: entry.files.map((file) => ({ path: entry.sourceCwd + "/" + file.path, ...(file.symlink ? { symlink: file.symlink } : { content: file.text }) })), cwd: entry.sourceCwd, args: entry.args, output: entry.expected.stdout, status: entry.expected.status, diagnostics: entry.expected.diagnostics })),
  });
  expect(summarizeCliInventory(evidence)).toMatchObject({ records: 17, captured: 17 });
});
