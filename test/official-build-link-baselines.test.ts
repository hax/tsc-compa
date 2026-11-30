import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import pins from "../config/official-ts71-build-links.json";
import { prepareReference } from "../scripts/reuse-official-ts71-reference.ts";
import { verifyCliInventory } from "../scripts/official-cli-inventory.ts";
import { recoverHistoricalBuildLinks } from "../scripts/official-build-link-baselines.ts";
import { rebaseCapturedVfs } from "../scripts/official-cli-sibling-inputs.ts";

const raw = gunzipSync(readFileSync(new URL("../config/evidence/ts71/build.json.gz", import.meta.url)));
const inventory = verifyCliInventory(JSON.parse(prepareReference("build", raw).output.toString()));
const corpus = process.env.TSC_PINNED_CORPUS;

test("the historical build cannot run with links missing or substituted capture evidence", () => {
  for (const id of Object.keys(pins)) {
    const capture = inventory.captured.find((entry) => entry.id === id)!;
    expect(recoverHistoricalBuildLinks(capture)).toMatchObject({ status: "uncovered", reason: expect.stringContaining("missing pinned") });
    expect(recoverHistoricalBuildLinks({ ...capture, args: [...capture.args!, "--pretty", "false"] }, "/missing"))
      .toMatchObject({ status: "uncovered", reason: expect.stringContaining("locked historical") });
    expect(recoverHistoricalBuildLinks({ ...capture, postFiles: [] }, "/missing"))
      .toMatchObject({ status: "uncovered", reason: expect.stringContaining("locked historical") });
  }
});

test.skipIf(corpus === undefined)("the pinned initial baselines attest all twelve omitted build links, not their final state", () => {
  const all = [];
  for (const [id, pin] of Object.entries(pins)) {
    const capture = inventory.captured.find((entry) => entry.id === id)!;
    const recovered = recoverHistoricalBuildLinks(capture, corpus);
    if (recovered.status !== "ok") throw new Error(`${id}: ${recovered.reason}`);
    expect(recovered.files.filter(({ content }) => content !== undefined)).toEqual([...capture.files]);
    expect(recovered.files.filter(({ symlink }) => symlink !== undefined)).toHaveLength(pin.links);
    expect(recovered.missingPostLinks).toHaveLength(pin.links);
    expect(capture.postFiles?.some(({ symlink }) => symlink !== undefined)).toBe(false);
    const tree = rebaseCapturedVfs(capture.cwd, recovered.files);
    if (tree.status !== "ok") throw new Error(`${id}: ${tree.reason}`);
    if (id === "TestTscExtends/tsbuild/resolves_the_symlink_path") {
      expect(tree).toMatchObject({ root: "/users/user/projects", cwd: "myproject" });
    }
    all.push(...recovered.missingPostLinks);
  }
  expect(all).toHaveLength(12);
}, 20_000);
