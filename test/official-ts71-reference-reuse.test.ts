import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { prepareReference } from "../scripts/reuse-official-ts71-reference.ts";
import watchLock from "../config/official-ts71-watch-reference.json" with { type: "json" };

const data = (lane: string) => gunzipSync(readFileSync(new URL(`../config/evidence/ts71/${lane}.json.gz`, import.meta.url)));
const rcProgram = () => gunzipSync(readFileSync(new URL("../config/evidence/ts71rc/program.json.gz", import.meta.url)), { maxOutputLength: 64 * 1024 * 1024 });
const workflow = (name: string) => readFileSync(new URL(`../.github/workflows/${name}.yml`, import.meta.url), "utf8");

test("exact historical compiler inventory and transpile reference are imported without changing bytes", () => {
  for (const lane of ["program", "transpile"] as const) {
    const bytes = data(lane);
    const { output, droppedProgramReceiptIds } = prepareReference(lane, bytes);
    expect(output.equals(bytes)).toBeTrue();
    expect(droppedProgramReceiptIds).toEqual([]);
  }
});

test("RC Program reuse is byte-exact local evidence with no Actions or Beta attribution", () => {
  const bytes = rcProgram();
  const { output, droppedProgramReceiptIds } = prepareReference("program-rc", bytes);
  expect(output.equals(bytes)).toBeTrue();
  expect(droppedProgramReceiptIds).toEqual([]);
  expect(() => prepareReference("program-rc", data("program"))).toThrow("SHA-256 differs");
  expect(() => prepareReference("program", bytes)).toThrow("SHA-256 differs");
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

test("historical Watch reuse is locked without inventing an Actions origin", () => {
  const bytes = readFileSync(new URL("../config/evidence/ts71/watch-exact-phases.json.gz", import.meta.url));
  const { output } = prepareReference("watch", bytes);
  expect(output.equals(gunzipSync(bytes))).toBeTrue();
  expect(watchLock.watch).toMatchObject({ officialInstances: 107, phases: 399,
    inventorySha256: "0aa207ee57b1e5709efe35d71a3017aea029e359edcdb98452aadb207bb0dea6" });
  expect(watchLock.watch).not.toHaveProperty("run");
  expect(watchLock.watch).not.toHaveProperty("artifact");
});

test("historical Watch reuse delegates to the same frozen verifier and rejects mismatched outer IDs", () => {
  const bytes = readFileSync(new URL("../config/evidence/ts71/watch-exact-phases.json.gz", import.meta.url));
  expect(() => prepareReference("watch", Buffer.concat([bytes, Buffer.from("\n")]))).toThrow("SHA-256 differs");
  const report = JSON.parse(gunzipSync(bytes).toString("utf8"));
  report.records[0].observation.id = "different";
  const forged = gzipSync(Buffer.from(JSON.stringify(report)));
  // The byte lock rejects any substituted bundle before its JSON is trusted.
  expect(() => prepareReference("watch", forged)).toThrow("SHA-256 differs");
});

test("official TS7 workflows reuse RC evidence without Go builds, automatic triggers or new upstream probes", () => {
  const bodies = Object.fromEntries(["official-project-coverage", "official-ts71-cli", "official-ts71-build", "official-ts71-transpile"]
    .map((name) => [name, workflow(name)]));
  expect(bodies["official-project-coverage"]).toContain("reuse-official-ts71-reference.ts program-rc ");
  expect(bodies["official-ts71-cli"]).toContain("loadRcCliReference");
  expect(bodies["official-ts71-cli"]).toContain("--release rc");
  expect(bodies["official-ts71-build"]).toContain("official-ts71-build-inventory.json");
  expect(bodies["official-ts71-build"]).toContain("--release rc");
  expect(bodies["official-ts71-transpile"]).toContain("--transpile=7.1.1-rc config/evidence/ts71rc/transpile/inventory.json.gz");
  for (const [lane, body] of Object.entries(bodies)) {
    expect(body).not.toContain(`reuse-official-ts71-reference.ts ${lane} `);
    expect(body).not.toMatch(/setup-go|go test|official-(?:cli-)?inventory\.ts generate/);
    expect(body).not.toMatch(/^  (?:pull_request|push|schedule):/m);
  }
});
