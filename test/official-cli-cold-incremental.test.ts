import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import pins from "../config/official-ts71-cli-cold-incremental.json";
import { prepareReference } from "../scripts/reuse-official-ts71-reference.ts";
import { verifyCliInventory } from "../scripts/official-cli-inventory.ts";
import { coldIncrementalBuildInfo } from "../scripts/official-cli-cold-incremental.ts";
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
