import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { aggregateOfficialProjects, officialProgramHeadline } from "../scripts/official-project-aggregate.ts";
import { verifyOfficialInventory, type OfficialInventory, type OfficialInventoryEntry } from "../src/official-inventory.ts";
import { sha256 } from "../src/provenance.ts";
import { compareDiagnostics } from "../src/comparison.ts";
import { TS71RC_LOCAL_PROGRAM, ts71LocalProgramProjectionSha256 } from "../scripts/official-ts71-local-program-pins.ts";
import lock from "../config/official-ts71-reference.json" with { type: "json" };
import rcEmbedded from "../config/evidence/ts71rc/embedded-config-gaps.json" with { type: "json" };
import rcMapper from "../config/evidence/ts71rc/content-mapper-gaps.json" with { type: "json" };
import rcCheckOrder from "../config/evidence/ts71rc/check-order-gaps.json" with { type: "json" };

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
    expect(summary.records[1]).toMatchObject({ id: "b", coverage: { result: "uncovered", stage: "invocation" }, verdict: null });
    expect(summary.errors).toHaveLength(1);
    write(1, metaFor(["a", "c"]), [compared("a"), compared("a")]);
    expect(aggregateOfficialProjects(inventory, INVENTORY_HASH, root, 2).coverage.uncovered).toBe(3);
  });
});

test("verified Program denominator is visible without claiming full TypeScript scope", () => {
  fixture((root, write) => {
    write(1, metaFor(["a", "b", "c"]), [compared("a"), compared("b"), compared("c")]);
    const result = aggregateOfficialProjects(inventory, INVENTORY_HASH, root, 1);
    expect(officialProgramHeadline(result.coverage, result.executableCategories)).toStartWith("覆盖不完整｜本类别官方可执行实例 3｜已还原 3｜已执行 3｜已比较 3");
    expect(officialProgramHeadline(result.coverage, result.executableCategories)).not.toContain("尚未核实");
  });
});

test("instance verdicts distinguish comparison differences, candidate failures and harness gaps", () => {
  fixture((root, write) => {
    const actual = [{ code: 2322, severity: "error" as const }];
    const actualOutput = "error TS2322: mismatch";
    const difference = { ...compared("a"), actual, actualOutput,
      comparison: compareDiagnostics([], actual, { expectedOutput: "", actualOutput }) };
    const crash = { ...compared("b"), coverage: { result: "crash", restored: true, executed: true }, comparison: null };
    write(1, metaFor(["a", "b", "c"]), [difference, crash, uncovered("c", "input")]);
    const summary = aggregateOfficialProjects(inventory, INVENTORY_HASH, root, 1);
    expect(summary.errors).toEqual([]);
    expect(summary.verdicts).toEqual({ pass: 0, fail: 2 });
    expect(summary.records.map(({ id, coverage, verdict }) => [id, coverage.result, verdict])).toEqual([
      ["a", "compared", "fail"], ["b", "crash", "fail"], ["c", "uncovered", null],
    ]);
  });
});

test("reconciliation preserves a blocked official config and refuses to count it as executed", () => {
  const evidence = { ...inputEvidence, invocation: { kind: "project", configPath: ".src/tsconfig.json" },
    blockedBoundary: { kind: "official-config-program", baseDirectory: "/.src", observedRootFiles: ["/.src/a.ts"],
      observedCompilerOptions: {}, caseSensitive: true, captureSuggestions: false, directives: [] } };
  const caseRow = { ...uncovered("a", "invocation", evidence), coverage: {
    result: "uncovered", stage: "invocation", reason: "missing original config Program entry", restored: true, executed: false } };
  fixture((root, write) => {
    const rows = (a: unknown) => [a, uncovered("b", "input"), uncovered("c", "input")];
    write(1, metaFor(["a", "b", "c"]), rows(caseRow));
    expect(aggregateOfficialProjects(inventory, INVENTORY_HASH, root, 1)).toMatchObject({ errors: [], matchedIds: 3,
      coverage: { restored: 1, executed: 0, compared: 0, uncovered: 3, byStage: { invocation: 1 } } });
    for (const invalid of [compared("a", evidence), { ...caseRow, coverage: { ...caseRow.coverage, executed: true } },
      { ...caseRow, inputEvidence: { ...evidence, blockedBoundary: { ...evidence.blockedBoundary, observedRootFiles: [42] } } }]) {
      write(1, metaFor(["a", "b", "c"]), rows(invalid));
      expect(aggregateOfficialProjects(inventory, INVENTORY_HASH, root, 1).errors).toHaveLength(1);
    }
  });
});

test("native binary identity and both input hashes must agree across shards", () => {
  fixture((root, write) => {
    write(1, metaFor(["a", "c"]), [compared("a"), compared("c")]);
    write(2, metaFor(["b"]), [compared("b")]);
    const summary = aggregateOfficialProjects(inventory, INVENTORY_HASH, root, 2);
    expect(summary.errors).toEqual([]);
    expect(summary.evidence).toEqual({ candidateNative: hash("native"), parsedInputsSha256: hash("parsed"), officialInputsSha256: hash("official"),
      candidate: { adapter: "tsc-cli", version: candidate.version, wrapperSha256: hash("wrapper"), nativeSha256: hash("native"), sdkSha256: null } });
    expect(JSON.stringify(summary.evidence)).not.toContain("/work/");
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
    expect(summary.evidence).toMatchObject({ candidateNative: null, parsedInputsSha256: hash("parsed"), officialInputsSha256: hash("official"),
      candidate: { nativeSha256: null, sdkSha256: null } });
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
    write(1, metaFor(["a", "c"]), [compared("a"), compared("c")]);
    write(2, metaFor(["b"]), [compared("b", { ...input, invocation: { kind: "cli", args: [] } })]);
    expect(aggregateOfficialProjects(inventory, INVENTORY_HASH, root, 2).errors[0]).toContain("Invalid official Program evidence");
    write(2, metaFor(["b"]), [compared("b", { ...input, program: { ...program, preCompilerOptions: undefined } })]);
    expect(aggregateOfficialProjects(inventory, INVENTORY_HASH, root, 2).errors[0]).toContain("Invalid official Program evidence");
    write(2, metaFor(["b"]), [compared("b", input)]);
    expect(aggregateOfficialProjects(inventory, INVENTORY_HASH, root, 2).errors[0]).toContain("complete Program diagnostic receipt");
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
  expect(summary.evidence).toMatchObject({
    candidateNative: "a183b1956edbe7e7d98f2249858eedf2d8a9790809cc4909db1276e202faaa70",
    parsedInputsSha256: "38be166e2ce814ec36af7a7cc94ebf44129a42bdeb17a609a317edd36a98cd1a",
    officialInputsSha256: null,
  });
});

test("pinned checkout binds input, reference diagnostics, and two-pass execution evidence", async () => {
  const { officialProjectCase } = await import("../scripts/official-project-suite.ts");
  const { projectInputEvidence } = await import("../src/project-runner.ts");
  const { programPhaseEvidence } = await import("../src/program-phase-evidence.ts");
  const { collectOfficialProgramDiagnostics, sortApiDiagnostics } = await import("../src/official-program.ts");
  const { mapDiagnostic, formatBlock } = await import("../src/adapters/project-async.ts");
  const { formatDiagnostics } = await import("typescript-7-1/async");
  const { expectedProgramDelivery, programReceiptHash } = await import("../src/program-receipt.ts");
  const checkout = mkdtempSync(join(tmpdir(), "tsc-pinned-aggregate-"));
  try {
    const source = 'const n: string = 3;';
    const baseline = "a.ts(1,7): error TS2322: Type 'number' is not assignable to type 'string'.\n";
    const sourceDir = join(checkout, "tsc/testdata/tests/cases/compiler");
    const baselineDir = join(checkout, "tsc/testdata/baselines/reference/compiler");
    mkdirSync(sourceDir, { recursive: true });
    mkdirSync(baselineDir, { recursive: true });
    writeFileSync(join(sourceDir, "a.ts"), source);
    writeFileSync(join(baselineDir, "a.errors.txt"), baseline);
    const entry = { ...entries[0]!, sourceSha256: hash(source),
      configuration: { ...entries[0]!.configuration!, runnerInput: { cwd: "/.src", baseDirectory: "/.src", rootFiles: ["/.src/a.ts"],
        compilerOptions: {}, caseSensitive: true, captureSuggestions: false, fixtureFiles: { "/.src/a.ts": hash(source) }, fixtureLinks: {} } },
      reference: { status: "baseline-file", path: "compiler/a.errors.txt", sha256: hash(baseline), reason: null, runnerDiagnosticCount: 1 },
    } satisfies OfficialInventoryEntry;
    const local = { ...inventory, entries: [entry] };
    const plan = officialProjectCase(checkout, entry, { requireRunnerInput: true });
    const restored = await plan.restore();
    const official = await plan.reference();
    if (restored.status !== "ok" || official.status !== "ok") throw new Error("fixture did not restore");
    const input = projectInputEvidence(restored.input);
    const expected = official.outcome.diagnostics;
    const { fullText } = official.outcome;
    const raw = { fileName: "/.src/a.ts", pos: 6, end: 7, startPosition: { line: 0, character: 6 },
      endPosition: { line: 0, character: 7 }, code: 2322, category: 1, text: "Type 'number' is not assignable to type 'string'." };
    const host = { getCurrentDirectory: () => "/", getCanonicalFileName: (file: string) => file, getNewLine: () => "\n" };
    const actual = [{ ...mapDiagnostic(raw, "/", raw, []), fullText: formatBlock(raw, "/", (ds, h) => formatDiagnostics(ds as Parameters<typeof formatDiagnostics>[0], h), host) }];
    const actualOutput = actual[0]!.fullText;
    const sourceGroups = () => ({
      async getConfigFileParsingDiagnostics() { return []; }, async getProgramDiagnostics() { return []; },
      async getSyntacticDiagnostics() { return []; }, async getSemanticDiagnostics() { return [raw]; }, async getGlobalDiagnostics() { return []; },
    });
    const evidence = await collectOfficialProgramDiagnostics({ pre: sourceGroups(), post: { ...sourceGroups(),
      async emit() { return { emitSkipped: false, diagnostics: [], outputFiles: new Map() }; } } },
      { emitDeclarations: false, captureSuggestions: false, sortAndDeduplicate: sortApiDiagnostics });
    const phases = programPhaseEvidence(evidence, actual);
    const delivery = expectedProgramDelivery(restored.input);
    const wireVfsSha256 = programReceiptHash({ files: delivery.files, symlinks: delivery.symlinks });
    const pass = (snapshotId: number, options: Record<string, unknown>) => ({ id: "/dev/null/synthetic/1", snapshotId,
      wireVfsSha256,
      cwd: delivery.cwd, roots: delivery.roots, requestedOptionsSha256: programReceiptHash(options), observedOptionsSha256: programReceiptHash(options),
      observedRootHashes: { "/.src/a.ts": hash(source) },
      loadedOwnedFiles: ["/.src/a.ts"], observedOwnedFileHashes: { "/.src/a.ts": hash(source) },
    });
    const actualDelivery = { vfsSha256: programReceiptHash({ files: delivery.files, symlinks: delivery.symlinks }),
      pre: pass(1, delivery.preOptions), post: pass(2, delivery.postOptions) };
    const record = { ...compared(entry.id, input), expected, actual, expectedOutput: fullText, actualOutput,
      comparison: compareDiagnostics(expected, actual, { expectedOutput: fullText, actualOutput }),
      programEvidence: { ...phases, preDistinct: 1, postDistinct: 1, selected: "post-emit", diagnosticsSha256: hash(JSON.stringify(actual)), delivery: actualDelivery } };
    fixture((root, write) => {
      const result = (row: unknown) => {
        write(1, metaFor([entry.id]), [row]);
        return aggregateOfficialProjects(local, INVENTORY_HASH, root, 1, checkout);
      };
      expect(result(record).errors).toEqual([]);
      // Reviewer reproduction: change only final code and recompute the row's
      // comparison/final hash; leave both groups and SDK responses unchanged.
      const tamperedActual = actual.map((d) => ({ ...d, code: 1234 }));
      const changedRow = { ...record, actual: tamperedActual,
        comparison: compareDiagnostics(expected, tamperedActual, { expectedOutput: fullText, actualOutput }),
        programEvidence: { ...record.programEvidence, diagnosticsSha256: hash(JSON.stringify(tamperedActual)) } };
      expect(result(changedRow).errors[0]).toContain("final Program diagnostics");
      // No-checkout library calls still enforce internal phase consistency.
      expect(aggregateOfficialProjects(local, INVENTORY_HASH, root, 1).errors[0]).toContain("final Program diagnostics");
      const wrongHash = { ...record, programEvidence: { ...record.programEvidence,
        pre: record.programEvidence.pre.map((group, index) => index === 0 ? { ...group, sha256: "0".repeat(64) } : group) } };
      expect(result(wrongHash).errors[0]).toContain("group hash contradicts");
      const emptyResult = { ...record, actual: [], actualOutput: "",
        comparison: compareDiagnostics(expected, [], { expectedOutput: fullText, actualOutput: "" }),
        programEvidence: { ...record.programEvidence, rawDiagnostics: [{ diagnostic: raw }], preDistinct: 0, postDistinct: 0,
          diagnosticsSha256: hash("[]"), pre: phases.pre.map((g) => ({ ...g, count: 0 })), post: phases.post.map((g) => ({ ...g, count: 0 })) } };
      expect(result(emptyResult).errors[0]).toContain("Program diagnostic groups");
      expect(result({ ...record, inputEvidence: { ...input, files: [{ path: ".src/a.ts", sha256: hash("tampered") }] } }).errors[0]).toContain("input evidence disagrees");
      const wrong = [{ ...expected[0]!, code: 1234 }];
      expect(result({ ...record, expected: wrong, comparison: compareDiagnostics(wrong, actual, { expectedOutput: fullText, actualOutput }) }).errors[0]).toContain("reference disagrees");
      expect(result({ ...record, programEvidence: undefined }).errors[0]).toContain("complete Program diagnostic receipt");
      const afterMutation = { ...actualDelivery, post: { ...actualDelivery.post, observedRootHashes: { "/.src/a.ts": hash("export {};") } } };
      expect(result({ ...record, programEvidence: { ...record.programEvidence, delivery: afterMutation } }).errors[0]).toContain("文件内容或选项");
      expect(result({ ...record, programEvidence: { ...record.programEvidence, post: [] } }).errors[0]).toContain("incomplete post Program diagnostic groups");
    });
  } finally { rmSync(checkout, { recursive: true, force: true }); }
});

test("a restored, blocked config row cannot invent a reference or substitute its invocation reason", async () => {
  const { officialProjectCase } = await import("../scripts/official-project-suite.ts");
  const { projectInputEvidence } = await import("../src/project-runner.ts");
  const checkout = mkdtempSync(join(tmpdir(), "tsc-blocked-reference-"));
  try {
    const config = '{}';
    const code = 'export {};';
    const text = `// @filename: tsconfig.json\n${config}\n// @filename: a.ts\n${code}`;
    const sourceDir = join(checkout, "tsc/testdata/tests/cases/compiler");
    mkdirSync(sourceDir, { recursive: true });
    writeFileSync(join(sourceDir, "a.ts"), text);
    const entry = { ...entries[0]!, sourceSha256: hash(text),
      configuration: { ...entries[0]!.configuration!, runnerInput: { cwd: "/.src", baseDirectory: "/.src", rootFiles: ["/.src/a.ts"],
        compilerOptions: { configFilePath: "/.src/tsconfig.json" }, caseSensitive: true, captureSuggestions: false,
        fixtureFiles: { "/.src/tsconfig.json": hash(config), "/.src/a.ts": hash(code) }, fixtureLinks: {} } },
      reference: { status: "official-run-zero", path: null, sha256: null, reason: null, runnerDiagnosticCount: 0 },
    } satisfies OfficialInventoryEntry;
    const plan = officialProjectCase(checkout, entry, { requireRunnerInput: true });
    const restored = await plan.restore();
    if (restored.status !== "ok" || !restored.blockedInvocation) throw new Error(`fixture did not restore: ${JSON.stringify(restored)}`);
    const evidence = projectInputEvidence(restored.input, restored.blockedInvocation.boundary);
    const caseRow = { ...uncovered("a", "invocation", evidence), expectedOutput: "", coverage: {
      result: "uncovered", stage: "invocation", reason: restored.blockedInvocation.reason, restored: true, executed: false } };
    fixture((root, write) => {
      const result = (row: unknown) => {
        write(1, metaFor(["a"]), [row]);
        return aggregateOfficialProjects({ ...inventory, entries: [entry] }, INVENTORY_HASH, root, 1, checkout);
      };
      expect(result(caseRow).errors).toEqual([]);
      expect(result({ ...caseRow, expected: [{ code: 2322 }] }).errors[0]).toContain("reference disagrees");
      expect(result({ ...caseRow, expectedOutput: "unsupported" }).errors[0]).toContain("reference disagrees");
      expect(result({ ...caseRow, coverage: { ...caseRow.coverage, reason: "not the runner reason" } }).errors[0]).toContain("invocation boundary");
    });
  } finally { rmSync(checkout, { recursive: true, force: true }); }
});

test("official exclusions retain their IDs and reasons without changing candidate totals", () => {
  const gated: OfficialInventoryEntry = { ...entries[0]!, id: "gated",
    configuration: { ...entries[0]!.configuration!, executionGate: "skip-unsupported-option", executionGateReason: "module=system" } };
  const skipped: OfficialInventoryEntry = { ...entries[1]!, id: "skipped", configuration: null,
    status: "skipped-by-runner", runnerSkipReason: "skippedTests" };
  fixture((root, write) => {
    write(1, metaFor(["c"]), [compared("c")]);
    const authority = { ...inventory.authority, categories: [{ name: "compiler" as const, enumeratedSources: 2, runnerSkippedSources: 1,
      enumeratedInstances: 2, executionGatedInstances: 1 }] };
    const summary = aggregateOfficialProjects({ ...inventory, authority, entries: [gated, skipped, entries[2]!] }, INVENTORY_HASH, root, 1);
    expect(summary.errors).toEqual([]);
    expect(summary.coverage.enumeratedCategories).toEqual([{ name: "compiler", instances: 2 }]);
    expect(summary.executableCategories).toEqual([{ name: "compiler", instances: 1 }]);
    expect(officialProgramHeadline(summary.coverage, summary.executableCategories)).toContain("分项可执行实例：compiler 1");
    expect(summary.records.map(({ id }) => id)).toEqual(["c"]);
    expect(summary.coverage).toMatchObject({ restored: 1, executed: 1, compared: 1, uncovered: 0 });
    expect(summary.runnerExclusions).toEqual([
      { id: "gated", suite: "compiler", source: "compiler/a.ts", kind: "configuration", gate: "skip-unsupported-option", reason: "module=system" },
      { id: "skipped", suite: "compiler", source: "compiler/b.ts", kind: "source", reason: "skippedTests" },
    ]);
  });
});


function rcLocalSummaryBytes() {
  return gunzipSync(readFileSync(new URL("../config/evidence/ts71rc/local-program-summary-darwin-arm64.json.gz", import.meta.url)), {
    maxOutputLength: 16 * 1024 * 1024,
  });
}

test("RC local Program pins bind the real aggregate and every registered invocation gap", () => {
  const compressed = readFileSync(new URL("../config/evidence/ts71rc/local-program-summary-darwin-arm64.json.gz", import.meta.url));
  const raw = rcLocalSummaryBytes();
  expect(sha256(compressed)).toBe(TS71RC_LOCAL_PROGRAM.compressedSha256);
  expect(sha256(raw)).toBe(TS71RC_LOCAL_PROGRAM.summarySha256);
  expect(sha256(compressed)).toBe(lock.rc.localProgram.compressedSha256);
  expect(sha256(raw)).toBe(lock.rc.localProgram.summarySha256);
  expect(sha256(readFileSync(new URL("../scripts/official-project-suite.ts", import.meta.url)))).toBe(TS71RC_LOCAL_PROGRAM.suiteScriptSha256);
  expect(sha256(readFileSync(new URL("../scripts/official-project-aggregate.ts", import.meta.url)))).toBe(TS71RC_LOCAL_PROGRAM.aggregateScriptSha256);
  const summary = JSON.parse(raw.toString("utf8"));
  expect(summary).toMatchObject({ inventoryHash: lock.rc.program.inventorySha256, shards: 16, matchedIds: 14118, errors: [],
    coverage: { records: 14118, restored: 13984, executed: 13843, compared: 13843, rejected: 0, crashed: 0, timedOut: 0,
      uncovered: 275, byStage: { input: 134, invocation: 141, reference: 0, diagnostics: 0 } },
    verdicts: { pass: 13838, fail: 5 },
    evidence: { candidate: TS71RC_LOCAL_PROGRAM.candidate, parsedInputsSha256: lock.rc.program.inventorySha256 },
    executableCategories: [{ name: "compiler", instances: 7459 }, { name: "conformance", instances: 6659 }] });
  expect(summary.records).toHaveLength(14118);
  expect(summary.runnerExclusions).toHaveLength(1763);
  expect(ts71LocalProgramProjectionSha256(summary.records)).toBe(TS71RC_LOCAL_PROGRAM.projectionSha256);
  const rows = new Map(summary.records.map((row: { id: string }) => [row.id, row]));
  for (const row of [...rcEmbedded.cases, ...rcMapper.cases]) {
    expect(rows.get(row.id)).toMatchObject({ coverage: { result: "uncovered", stage: "invocation", restored: true, executed: false }, verdict: null });
  }
  for (const row of rcCheckOrder.cases) {
    expect(rows.get(row.id)).toMatchObject({ coverage: { result: "uncovered", stage: "input", restored: false, executed: false }, verdict: null });
  }
});

const rcShards = process.env.TSC_TS71_RC_SHARDS;
const rcAggregateCheckout = process.env.TSC_TS71_RC_CHECKOUT;
test.skipIf(!rcShards || !rcAggregateCheckout)("independently reaggregates the exact RC local summary from all 16 shards", () => {
  const inventoryBytes = gunzipSync(readFileSync(new URL("../config/evidence/ts71rc/program.json.gz", import.meta.url)), {
    maxOutputLength: 64 * 1024 * 1024,
  });
  const inventory = verifyOfficialInventory(JSON.parse(inventoryBytes.toString("utf8")), "rc");
  const actual = aggregateOfficialProjects(inventory, sha256(inventoryBytes), rcShards!, 16, rcAggregateCheckout!);
  expect(`${JSON.stringify(actual, null, 2)}\n`).toBe(rcLocalSummaryBytes().toString("utf8"));
}, 120_000);
