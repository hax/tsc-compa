import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { prepareReference } from "../scripts/reuse-official-ts71-reference.ts";

const data = (lane: string) => gunzipSync(readFileSync(new URL(`../config/evidence/ts71/${lane}.json.gz`, import.meta.url)));
const workflow = (name: string) => readFileSync(new URL(`../.github/workflows/${name}.yml`, import.meta.url), "utf8");

test("exact historical compiler inventory and transpile reference are imported without changing bytes", () => {
  for (const lane of ["program", "transpile"] as const) {
    const bytes = data(lane);
    const { output, droppedProgramReceiptIds } = prepareReference(lane, bytes);
    expect(output.equals(bytes)).toBeTrue();
    expect(droppedProgramReceiptIds).toEqual([]);
  }
});

test("preserves the full CLI and build ID list but withdraws unsupported historical receipts", () => {
  for (const lane of ["cli", "build"] as const) {
    const bytes = data(lane);
    const source = JSON.parse(bytes.toString());
    const { output, droppedProgramReceiptIds } = prepareReference(lane, bytes);
    const after = JSON.parse(output.toString());
    expect(after.records.map((r: { id: string }) => r.id)).toEqual(source.records.map((r: { id: string }) => r.id));
    expect(after.captured).toHaveLength(source.captured.length);
    expect(droppedProgramReceiptIds).toHaveLength(lane === "cli" ? 6 : 1);
    const dropped = new Set(droppedProgramReceiptIds);
    expect(after.programs).toEqual(source.programs.filter(({ id }: { id: string }) => !dropped.has(id)));
  }
});

test("rejects substituted inventory bytes, even with an otherwise valid reference schema", () => {
  expect(() => prepareReference("build", data("cli"))).toThrow("SHA-256 differs");
  const bytes = data("transpile");
  expect(() => prepareReference("transpile", Buffer.concat([bytes, Buffer.from("\n")]))).toThrow("SHA-256 differs");
});

test("official TS7 workflows do not compile Go, start automatically, or run new upstream probes", () => {
  for (const [lane, name] of Object.entries({ program: "official-project-coverage", cli: "official-ts71-cli", build: "official-ts71-build", transpile: "official-ts71-transpile" })) {
    const body = workflow(name);
    expect(body).toContain(`reuse-official-ts71-reference.ts ${lane} `);
    expect(body).not.toMatch(/setup-go|go test|official-(?:cli-)?inventory\.ts generate/);
    expect(body).not.toMatch(/^  (?:pull_request|push|schedule):/m);
  }
});
