import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { recoverPipedColorCase } from "../scripts/official-cli-color.ts";
import { prepareReference } from "../scripts/reuse-official-ts71-reference.ts";
import { verifyCliInventory } from "../scripts/official-cli-inventory.ts";

const bytes = gunzipSync(readFileSync(new URL("../config/evidence/ts71/cli.json.gz", import.meta.url)));
const inventory = verifyCliInventory(JSON.parse(prepareReference("cli", bytes).output.toString("utf8")));
const id = (name: string) => `TestTscCommandline/tsc/${name}`;
const force = inventory.records.find(({ id: testId }) => testId === id("FORCE_COLOR_overrides_NO_COLOR"))!;
const actualTerminal = inventory.records.find(({ id: testId }) => testId === id("does_not_add_color_when_FORCE_COLOR_is_zero"))!;

test("only the pinned pipe cases are eligible; a genuine TTY case and incorrect metadata cannot use a pipe", () => {
  expect(recoverPipedColorCase(actualTerminal, "/unavailable")).toBeUndefined();
  expect(recoverPipedColorCase({ ...force, outputIsTTY: false }, "/unavailable")).toMatchObject({ status: "uncovered", reason: expect.stringContaining("inventory") });
  expect(recoverPipedColorCase({ ...force, envKeys: ["FORCE_COLOR"] }, "/unavailable")).toMatchObject({ status: "uncovered", reason: expect.stringContaining("inventory") });
  expect(recoverPipedColorCase(force, "/unavailable")).toMatchObject({ status: "uncovered" });
});

const checkout = process.env.TSC_PINNED_CORPUS;
test.skipIf(checkout === undefined)("recover all seven pipe invocations, including an explicitly empty environment value", () => {
  const results = inventory.records.flatMap((row) => {
    const recovered = recoverPipedColorCase(row, checkout!);
    return recovered ? [recovered] : [];
  });
  expect(results).toHaveLength(7);
  for (const row of results) {
    expect(row).toMatchObject({ status: "ok", evidence: { library: { bytes: 651 }, capture: {
      args: ["index.ts", "--noEmit"], status: 2, output: expect.stringContaining("\x1b["),
    } } });
  }
  const recoveredForce = recoverPipedColorCase(force, checkout!);
  expect(recoveredForce).toMatchObject({ status: "ok", evidence: { env: { FORCE_COLOR: "true", NO_COLOR: "true" } } });
  const empty = inventory.records.find(({ id: testId }) => testId === id("adds_color_when_FORCE_COLOR_is_empty_and_output_is_not_a_TTY"))!;
  expect(recoverPipedColorCase(empty, checkout!)).toMatchObject({ status: "ok", evidence: { env: { FORCE_COLOR: "" } } });
});
