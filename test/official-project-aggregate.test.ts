import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { aggregateOfficialProjects } from "../scripts/official-project-aggregate.ts";
import { verifyOfficialInventory, type OfficialInventory, type OfficialInventoryEntry } from "../src/official-inventory.ts";
import { sha256 } from "../src/provenance.ts";
import { compareDiagnostics } from "../src/comparison.ts";

const entries = ["a", "b", "c"].map((id): OfficialInventoryEntry => ({ id, suite: "compiler", source: `compiler/${id}.ts`,
  sourceSha256: "0".repeat(64), status: "enumerated", runnerSkipReason: null,
  configuration: { settings: {}, name: "", configuredName: `${id}.ts`, executionGate: "runs", executionGateReason: null },
  reference: { status: "missing", path: null, sha256: null, reason: null },
}));

const inventory = { authority: { verified: true, categories: [] }, entries, summary: {} } as unknown as OfficialInventory;
const hash = (value: string) => sha256(value);
const INVENTORY_HASH = hash("inventory");
const manifest = {
  sha256: INVENTORY_HASH, selectedIdsSha256: "", parsedInputsSha256: hash("parsed"), officialInputsSha256: hash("official"),
};
const candidate = {
  path: "/work/tsc", version: "Version 7.1.0-beta", sha256: hash("wrapper"),
  native: { path: "/work/native/tsc", sha256: hash("native") },
};
const metaFor = (ids: readonly string[], overrides: { manifest?: Record<string, unknown>; tools?: Record<string, unknown> } = {}) => ({
  meta: {
    adapter: "tsc-cli:/ephemeral/path/tsc", manifest: { ...manifest, selectedIdsSha256: sha256(JSON.stringify(ids)), ...overrides.manifest },
    tools: { runner: "Bun 1.4.5", platform: "linux/x64", candidate, ...overrides.tools },
  },
});
const inputEvidence = {
  sha256: hash("input"), cwd: ".src",
  invocation: { kind: "files", files: ["a.ts"], args: ["--noEmit"] },
  files: [{ path: "a.ts", sha256: hash("source") }],
};
const compared = (id: string, input: unknown = inputEvidence) => ({
  id, coverage: { result: "compared", restored: true, executed: true },
  expected: [], actual: [], inputEvidence: input, expectedOutput: "", actualOutput: "",
  comparison: compareDiagnostics([], [], { expectedOutput: "", actualOutput: "" }),
});
const uncovered = (id: string, stage: string, input: unknown = null) => ({
  id, coverage: { result: "uncovered", stage, reason: "reason", restored: stage !== "input", executed: stage !== "input" },
  expected: [], actual: [], comparison: null, inputEvidence: input,
});

function fixture(run: (root: string, write: (index: number, metrics: unknown, details: unknown) => void) => void): void {
  const root = mkdtempSync(join(tmpdir(), "tsc-official-aggregate-"));
  try {
    const write = (index: number, metrics: unknown, details: unknown) => {
      const dir = join(root, `official-project-${index}`);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "metrics.json"), JSON.stringify(metrics));
      writeFileSync(join(dir, "details.json"), JSON.stringify(details));
    };
    run(root, write);
  } finally { rmSync(root, { recursive: true, force: true }); }
}

test("aggregation accounts for missing and invalid shards instead of shrinking the case list", () => {
  fixture((root, write) => {
    write(1, metaFor(["a", "c"]), [compared("a"), compared("c")]);
    const summary = aggregateOfficialProjects(inventory, INVENTORY_HASH, root, 2);
    expect(summary.matchedIds).toBe(2);
    expect(summary.coverage).toMatchObject({ official: null, records: 3, compared: 2, uncovered: 1 });
    expect(summary.records[1]).toMatchObject({ id: "b", coverage: { result: "uncovered", stage: "invocation" } });
    expect(summary.errors).toHaveLength(1);
    write(1, metaFor(["a", "c"]), [compared("a"), compared("a")]);
    expect(aggregateOfficialProjects(inventory, INVENTORY_HASH, root, 2).coverage.uncovered).toBe(3);
  });
});

test("native binary identity and both input hashes must agree across shards", () => {
  fixture((root, write) => {
    write(1, metaFor(["a", "c"]), [compared("a"), compared("c")]);
    write(2, metaFor(["b"]), [compared("b")]);
    const summary = aggregateOfficialProjects(inventory, INVENTORY_HASH, root, 2);
    expect(summary.errors).toEqual([]);
    expect(summary.evidence).toEqual({ candidateNative: hash("native"), parsedInputsSha256: hash("parsed"), officialInputsSha256: hash("official") });
  });
  for (const [label, mutate] of [
    ["native", (m: ReturnType<typeof metaFor>) => ({ ...m, meta: { ...m.meta, tools: { ...m.meta.tools, candidate: { ...candidate, native: { ...candidate.native, sha256: hash("other") } } } } })],
    ["parsed inputs", (m: ReturnType<typeof metaFor>) => ({ ...m, meta: { ...m.meta, manifest: { ...m.meta.manifest, parsedInputsSha256: hash("other-parsed") } } })],
    ["official inputs", (m: ReturnType<typeof metaFor>) => ({ ...m, meta: { ...m.meta, manifest: { ...m.meta.manifest, officialInputsSha256: hash("other-official") } } })],
  ] as const) {
    fixture((root, write) => {
      write(1, metaFor(["a", "c"]), [compared("a"), compared("c")]);
      write(2, mutate(metaFor(["b"])), [compared("b")]);
      const summary = aggregateOfficialProjects(inventory, INVENTORY_HASH, root, 2);
      expect({ label, errors: summary.errors.length, matched: summary.matchedIds }).toEqual({ label, errors: 1, matched: 2 });
      expect(summary.errors[0]).toContain("分片 2");
    });
  }
});

test("missing or malformed native identity invalidates the shard", () => {
  for (const candidateOverride of [
    { ...candidate, native: { path: "/work/native/tsc" } },
    { ...candidate, native: "/work/native/tsc" },
  ]) {
    fixture((root, write) => {
      write(1, metaFor(["a", "c"], { tools: { runner: "Bun 1.4.5", platform: "linux/x64", candidate: candidateOverride } }), [compared("a"), compared("c")]);
      write(2, metaFor(["b"]), [compared("b")]);
      expect(aggregateOfficialProjects(inventory, INVENTORY_HASH, root, 2).errors[0]).toContain("native");
    });
  }
});

test("native absence stays consistent across shards for wrapper/SDK-only candidates", () => {
  const withoutNative = { ...candidate, native: undefined };
  fixture((root, write) => {
    write(1, metaFor(["a", "c"], { tools: { runner: "Bun 1.4.5", platform: "linux/x64", candidate: withoutNative } }), [compared("a"), compared("c")]);
    write(2, metaFor(["b"], { tools: { runner: "Bun 1.4.5", platform: "linux/x64", candidate: withoutNative } }), [compared("b")]);
    const summary = aggregateOfficialProjects(inventory, INVENTORY_HASH, root, 2);
    expect(summary.errors).toEqual([]);
    expect(summary.evidence).toEqual({ candidateNative: null, parsedInputsSha256: hash("parsed"), officialInputsSha256: hash("official") });
  });
});

test("restored rows need input evidence and compared rows need both result arrays and verdicts", () => {
  fixture((root, write) => {
    write(1, metaFor(["a", "c"]), [compared("a"), compared("c")]);
    write(2, metaFor(["b"]), [compared("b", null)]);
    const summary = aggregateOfficialProjects(inventory, INVENTORY_HASH, root, 2);
    expect(summary.errors).toHaveLength(1);
    expect(summary.errors[0]).toContain("no input evidence");
  });
  fixture((root, write) => {
    write(1, metaFor(["a", "c"]), [compared("a"), compared("c")]);
    write(2, metaFor(["b"]), [{ ...compared("b"), expected: undefined }]);
    expect(aggregateOfficialProjects(inventory, INVENTORY_HASH, root, 2).errors[0]).toContain("expected/actual");
  });
  fixture((root, write) => {
    write(1, metaFor(["a", "c"]), [compared("a"), compared("c")]);
    write(2, metaFor(["b"]), [{ ...compared("b"), comparison: { compatibility: "pass", strict: "unknown" } }]);
    expect(aggregateOfficialProjects(inventory, INVENTORY_HASH, root, 2).errors[0]).toContain("comparison fields");
  });
});

test("aggregation rejects forged compatibility verdicts and missing clean output evidence", () => {
  fixture((root, write) => {
    write(1, metaFor(["a", "c"]), [compared("a"), compared("c")]);
    const b = compared("b");
    write(2, metaFor(["b"]), [{ ...b, actual: [{ code: 2322, severity: "error", location: null }] }]);
    expect(aggregateOfficialProjects(inventory, INVENTORY_HASH, root, 2).errors[0]).toContain("contradicts diagnostic evidence");
    write(2, metaFor(["b"]), [{ ...b, actualOutput: null }]);
    expect(aggregateOfficialProjects(inventory, INVENTORY_HASH, root, 2).errors[0]).toContain("explicit diagnostic output");
  });
});

test("a shard cannot replace an official nonzero reference with a clean verdict", () => {
  fixture((root, write) => {
    const pinned = { ...inventory, entries: entries.map((row) => row.id === "b"
      ? { ...row, reference: { ...row.reference, runnerDiagnosticCount: 1 } } : row) };
    write(1, metaFor(["a", "c"]), [compared("a"), compared("c")]);
    write(2, metaFor(["b"]), [compared("b")]);
    expect(aggregateOfficialProjects(pinned, INVENTORY_HASH, root, 2).errors[0]).toContain("reference diagnostic count contradicts the official runner");
  });
});

test("Program evidence may not be encoded as a CLI invocation or omit the independent pass", () => {
  fixture((root, write) => {
    const program = { diagnosticPolicy: "official-program", programPasses: "independent-pre-post", emitOn: "post-emit",
      compilerOptions: {}, preCompilerOptions: { traceResolution: false } };
    const input = { ...inputEvidence, program, invocation: { ...inputEvidence.invocation, args: [] } };
    write(1, metaFor(["a", "c"]), [compared("a", input), compared("c", input)]);
    write(2, metaFor(["b"]), [compared("b", { ...input, invocation: { kind: "cli", args: [] } })]);
    expect(aggregateOfficialProjects(inventory, INVENTORY_HASH, root, 2).errors[0]).toContain("Invalid official Program evidence");
    write(2, metaFor(["b"]), [compared("b", { ...input, program: { ...program, preCompilerOptions: undefined } })]);
    expect(aggregateOfficialProjects(inventory, INVENTORY_HASH, root, 2).errors[0]).toContain("Invalid official Program evidence");
    write(2, metaFor(["b"]), [compared("b", input)]);
    expect(aggregateOfficialProjects(inventory, INVENTORY_HASH, root, 2).errors).toEqual([]);
  });
});

test("input-stage uncovered rows may have no input evidence; later stages must carry it", () => {
  fixture((root, write) => {
    write(1, metaFor(["a", "c"]), [uncovered("a", "input"), uncovered("c", "input")]);
    write(2, metaFor(["b"]), [compared("b")]);
    expect(aggregateOfficialProjects(inventory, INVENTORY_HASH, root, 2).errors).toEqual([]);
  });
  fixture((root, write) => {
    write(1, metaFor(["a", "c"]), [compared("a"), compared("c")]);
    write(2, metaFor(["b"]), [uncovered("b", "diagnostics", null)]);
    expect(aggregateOfficialProjects(inventory, INVENTORY_HASH, root, 2).errors[0]).toContain("no input evidence");
  });
});

test("the real 8-way shard metadata satisfies the tightened aggregate without changing totals", () => {
  const root = process.env.TSC_OFFICIAL_SHARDS;
  if (root === undefined) return;
  const inventoryPath = join(root, "official-inventory.json");
  const bytes = readFileSync(inventoryPath);
  const summary = aggregateOfficialProjects(verifyOfficialInventory(JSON.parse(bytes.toString("utf8"))), sha256(bytes), root, 8);
  expect(summary.errors).toEqual([]);
  expect(summary.coverage.records).toBe(13728);
  expect(summary.matchedIds).toBe(13728);
  expect(summary.evidence).toEqual({
    candidateNative: "a183b1956edbe7e7d98f2249858eedf2d8a9790809cc4909db1276e202faaa70",
    parsedInputsSha256: "38be166e2ce814ec36af7a7cc94ebf44129a42bdeb17a609a317edd36a98cd1a",
    officialInputsSha256: null,
  });
});
