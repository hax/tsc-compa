import { expect, test } from "bun:test";
import { linkSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import pins from "../config/official-ts71-cli-cold-incremental.json";
import { prepareReference } from "../scripts/reuse-official-ts71-reference.ts";
import { verifyCliInventory } from "../scripts/official-cli-inventory.ts";
import { coldIncrementalBuildInfo, verifyColdIncrementalInitiallyAbsent, verifyColdIncrementalReceipt } from "../scripts/official-cli-cold-incremental.ts";
import { runProjectCli } from "../src/adapters/project-cli.ts";
import { recoverHistoricalCliLinks } from "../scripts/official-cli-link-baselines.ts";
import { rebaseCapturedVfs } from "../scripts/official-cli-sibling-inputs.ts";

const raw = gunzipSync(readFileSync(new URL("../config/evidence/ts71/cli.json.gz", import.meta.url)));
const inventory = verifyCliInventory(JSON.parse(prepareReference("cli", raw).output.toString()));
const id = "TestTscIncremental/tsc/serializing_composite_project";
const record = inventory.records.find((row) => row.id === id)!;
const capture = inventory.captured.find((row) => row.id === id)!;
const checkout = process.env.TSC_PINNED_CORPUS;

test("cold incremental evidence is bound to the one-shot invocation and captured output", () => {
  expect(coldIncrementalBuildInfo(record, capture, capture.files, capture.cwd)).toMatchObject({ reason: expect.stringContaining("no pinned") });
  expect(coldIncrementalBuildInfo({ ...record, edits: 1 }, capture, capture.files, capture.cwd, "/unused"))
    .toMatchObject({ reason: expect.stringContaining("not the pinned one-shot") });
  expect(coldIncrementalBuildInfo(record, { ...capture, output: "invented diagnostics" }, capture.files, capture.cwd, "/unused"))
    .toMatchObject({ reason: expect.stringContaining("differ from the pinned capture") });
  expect(coldIncrementalBuildInfo(record, capture, capture.files.slice(1), capture.cwd, "/missing"))
    .toMatchObject({ reason: expect.stringContaining("ENOENT") });
  expect(coldIncrementalBuildInfo(record, { ...capture, files: [{ path: "/invalid" }] }, capture.files, capture.cwd, "/unused"))
    .toMatchObject({ reason: expect.stringContaining("invalid captured regular file") });
});

test.skipIf(checkout === undefined)("pinned upstream baselines attest every captured cold incremental entry", () => {
  for (const id of Object.keys(pins)) {
    const record = inventory.records.find((r) => r.id === id)!;
    const capture = inventory.captured.find((r) => r.id === id)!;
    expect(inventory.programs?.some((r) => r.id === id && r.pass === "incremental")).toBe(true);
    const links = recoverHistoricalCliLinks(record, capture, checkout);
    if (links.status !== "ok") throw new Error(links.reason);
    const input = rebaseCapturedVfs(capture.cwd, links.files);
    if (input.status !== "ok") {
      // The state evidence does not license us to change the official VFS.
      expect(id).toMatch(/^TestTscLibraryResolution\//);
      expect(input.reason).toContain("runner-provided library path");
      continue;
    }
    const result = coldIncrementalBuildInfo(record, capture, links.files, input.root, checkout);
    if ("reason" in result) throw new Error(`${id}: ${result.reason}`);
    expect(result.path.endsWith(".tsbuildinfo")).toBe(true);
  }
}, 20_000);

test("empty output with a missing or unversioned state file is a gap, not a clean comparison", async () => {
  const input = { files: [{ path: "a.ts", text: "export {};" }], cwd: ".", invocation: { kind: "cli" as const, args: [] } };
  const missing = await runProjectCli("cold-missing", input, {
    invocation: () => ({ args: [process.execPath, "-e", ""], timeoutMs: 5_000, lastNormalExit: 2 }),
    parse: () => ({ status: "ok", diagnostics: [], fullText: "" }),
    verifyCompletion: ({ root }) => { verifyColdIncrementalReceipt(root, "tsconfig.tsbuildinfo", "7.1.0-beta"); },
  });
  expect(missing).toMatchObject({ status: "skip", executed: true, diagnostics: [],
    skipReason: expect.stringContaining("候选执行证据不足") });
  const root = mkdtempSync(join(tmpdir(), "tsc-cold-state-"));
  writeFileSync(join(root, "tsconfig.tsbuildinfo"), JSON.stringify({ version: "6.0.3" }));
  expect(() => verifyColdIncrementalReceipt(root, "tsconfig.tsbuildinfo", "7.1.0-beta")).toThrow("released compiler");
  expect(() => verifyColdIncrementalReceipt(root, "missing.tsbuildinfo", "7.1.0-beta")).toThrow();
  rmSync(root, { recursive: true, force: true });
});

test("empty output with a newly written state file keeps the comparison eligible", async () => {
  const input = { files: [{ path: "a.ts", text: "export {};" }], cwd: ".", invocation: { kind: "cli" as const, args: [] } };
  let receipt: ReturnType<typeof verifyColdIncrementalReceipt> | undefined;
  const outcome = await runProjectCli("cold-present", input, {
    invocation: () => ({ args: [process.execPath, "-e",
      "require('fs').writeFileSync('tsconfig.tsbuildinfo', JSON.stringify({ version: '7.1.0-beta' }))"], timeoutMs: 5_000, lastNormalExit: 2 }),
    parse: () => ({ status: "ok", diagnostics: [], fullText: "" }),
    verifyCompletion: ({ root }) => { receipt = verifyColdIncrementalReceipt(root, "tsconfig.tsbuildinfo", "7.1.0-beta"); },
  });
  expect(outcome).toMatchObject({ status: "ok", diagnostics: [], fullText: "",
    preparedInvocation: { executable: process.execPath } });
  expect(receipt).toMatchObject({ path: "tsconfig.tsbuildinfo", version: "7.1.0-beta" });
});

test("a failed parse keeps its own reason and cannot become a cold-state pass", async () => {
  const input = { files: [{ path: "a.ts", text: "export {};" }], cwd: ".", invocation: { kind: "cli" as const, args: [] } };
  const outcome = await runProjectCli("cold-parse-gap", input, {
    invocation: () => ({ args: [process.execPath, "-e", ""], timeoutMs: 5_000, lastNormalExit: 2 }),
    parse: () => ({ status: "skip", reason: "unclassified trace output", diagnostics: [{ code: 2322 }] }),
    verifyCompletion: () => { throw new Error("receipt check must not erase the parser reason"); },
  });
  expect(outcome).toMatchObject({ status: "skip", executed: true, diagnostics: [{ code: 2322 }],
    skipReason: "unclassified trace output" });
});

test("atomic rename is valid compiler I/O and stays accepted", () => {
  const root = mkdtempSync(join(tmpdir(), "tsc-cold-rename-"));
  try {
    writeFileSync(join(root, "incoming"), JSON.stringify({ version: "7.1.0-beta" }));
    renameSync(join(root, "incoming"), join(root, "tsconfig.tsbuildinfo"));
    expect(verifyColdIncrementalReceipt(root, "tsconfig.tsbuildinfo", "7.1.0-beta"))
      .toMatchObject({ path: "tsconfig.tsbuildinfo", version: "7.1.0-beta" });
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a realized state file may not use a symlink, hard link, or escape the root", () => {
  const root = mkdtempSync(join(tmpdir(), "tsc-cold-realized-"));
  const outside = mkdtempSync(join(tmpdir(), "tsc-cold-outside-"));
  try {
    writeFileSync(join(root, "state"), JSON.stringify({ version: "7.1.0-beta" }));
    symlinkSync("state", join(root, "linked"));
    expect(() => verifyColdIncrementalReceipt(root, "linked", "7.1.0-beta"))
      .toThrow("symbolic link");

    mkdirSync(join(root, "nested"));
    symlinkSync("..", join(root, "nested/parent"));
    expect(() => verifyColdIncrementalReceipt(root, "nested/parent/state", "7.1.0-beta"))
      .toThrow("symbolic link");

    writeFileSync(join(outside, "external"), JSON.stringify({ version: "7.1.0-beta" }));
    linkSync(join(outside, "external"), join(root, "external"));
    expect(() => verifyColdIncrementalReceipt(root, "external", "7.1.0-beta"))
      .toThrow("hard links");

    expect(() => verifyColdIncrementalReceipt(root, "../state", "7.1.0-beta"))
      .toThrow("project-relative");
    expect(() => verifyColdIncrementalReceipt(root, "/tmp/state", "7.1.0-beta"))
      .toThrow("project-relative");
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

test("the expected state path is absent before execution and rejects symlink parents", () => {
  const root = mkdtempSync(join(tmpdir(), "tsc-cold-absent-"));
  try {
    expect(verifyColdIncrementalInitiallyAbsent(root, "tsconfig.tsbuildinfo"))
      .toEqual({ path: "tsconfig.tsbuildinfo" });
    writeFileSync(join(root, "tsconfig.tsbuildinfo"), JSON.stringify({ version: "7.1.0-beta" }));
    expect(() => verifyColdIncrementalInitiallyAbsent(root, "tsconfig.tsbuildinfo"))
      .toThrow("already exists");

    const other = mkdtempSync(join(tmpdir(), "tsc-cold-absent-link-"));
    try {
      mkdirSync(join(other, "real"));
      symlinkSync("real", join(other, "linked"));
      expect(() => verifyColdIncrementalInitiallyAbsent(other, "linked/tsconfig.tsbuildinfo"))
        .toThrow("symbolic link");
    } finally { rmSync(other, { recursive: true, force: true }); }
  } finally { rmSync(root, { recursive: true, force: true }); }
});
