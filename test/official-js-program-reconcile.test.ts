import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { reconcileProgramReference } from "../scripts/official-js-program.ts";
import { jsWorkerFailure } from "../scripts/official-js-candidate-replay.ts";
import { reconcileOfficialJsProgram } from "../scripts/reconcile-official-js-program.ts";
import { buildOfficialJsProgramInput, type OfficialJsProgramInput } from "../src/official-js-program.ts";
import { sha256 } from "../src/provenance.ts";
import { aggregateOfficialJsProgramShards } from "../scripts/aggregate-official-js-program.ts";
import { officialJsProgramShard } from "../src/official-js-program-shard.ts";
import { OFFICIAL_JS_CORPORA, generateOfficialJsInventory } from "../src/official-js-inventory.ts";

const pin = OFFICIAL_JS_CORPORA["5.9.3"];
const hash = "a".repeat(64);
const inventory = generateOfficialJsInventory({
  corpus: pin.version, commit: pin.commit, runnerSha256: hash,
  config: { light: true, runners: ["compiler"], runUnitTests: false },
  files: ["A", "B"].map((name) => ({
    file: `compiler/${name}.ts`, sourceSha256: hash,
    configurations: [{ label: "", settings: {}, diagnosticCount: 0,
      reference: { errorsPath: null, errorsSha256: null, observedArtifact: null },
      execution: { configuredName: `${name}.ts`, diagnosticCount: 0, baselinePassed: true, baselineFailure: null,
        inputFiles: name === "A" ? [
          { name: "A.ts", sha256: sha256("first") }, { name: "/.src/a.ts", sha256: sha256("second") },
          { name: "b.ts", sha256: sha256("another path") },
        ] : [{ name: `${name}.ts`, sha256: hash }] } }],
  })),
});
const [a, b] = inventory.entries.map(({ id }) => id) as [string, string];

test("keeps the fixed denominator and an uncovered row for every capture gap", () => {
  const report = reconcileOfficialJsProgram(inventory, [], [{ id: a, reason: "config AST" }, { id: b, reason: "unsupported source" }], []);
  expect(report).toMatchObject({ officialInstances: 2, inputCaptures: 0, inputGaps: 2, candidateExecuted: 0,
    compared: 0, coverageComplete: false, issues: [] });
  expect(report.records).toEqual([
    { id: a, inputCapture: "uncovered", reason: "config AST" }, { id: b, inputCapture: "uncovered", reason: "unsupported source" },
  ]);
});

test("missing, conflicting, unknown and malformed claims do not become input proof", () => {
  const report = reconcileOfficialJsProgram(inventory, [{ id: a }, { id: "compiler/C.ts#default" }],
    [{ id: a, reason: "uncertain" }], []);
  expect(report).toMatchObject({ inputGaps: 2, inputCaptures: 0, candidateExecuted: 0 });
  expect(report.issues).toEqual(expect.arrayContaining([
    `Duplicate capture or gap for ${a}`, `Missing capture or gap for ${b}`, "Unexpected capture ID: compiler/C.ts#default",
  ]));
  expect(reconcileOfficialJsProgram(inventory, [{ id: a }], [{ id: b, reason: "unavailable" }], []).issues).toHaveLength(1);
});

function record(): OfficialJsProgramInput {
  return buildOfficialJsProgramInput({
    corpus: pin.version, commit: pin.commit, runnerSha256: hash,
    id: a, source: "compiler/A.ts", label: "", suiteTitle: "compiler tests for A.ts",
    currentDirectory: "/.src", vfsCwd: "/.src", caseSensitive: false,
    rootFiles: ["A.ts"], programRoots: ["A.ts"], rootTransform: [{ path: "A.ts", kind: "verbatim" }],
    configNormalized: false, otherFiles: ["/.src/a.ts", "b.ts"],
    documents: [
      { unitName: "A.ts", content: "first" },
      { unitName: "/.src/a.ts", content: "second", partition: "other" },
      { unitName: "b.ts", content: "another path", partition: "other" },
    ],
    observedTree: [{ path: "/.src/A.ts", sha256: sha256("second") }, { path: "/.src/b.ts", sha256: sha256("another path") }],
    runnerSymlinks: [], documentSymlinks: [], harnessSettings: {}, rawCompilerOptions: null, effectiveOptions: {},
    reference: { path: null, sha256: null, baselineText: null, passed: true, failure: null }, officialDiagnostics: [],
  });
}

test("reconciliation never counts a missing observation or an incomplete ordered write sequence as input proof", () => {
  const input = record();
  const withClaim = (claim: unknown) => reconcileOfficialJsProgram(inventory, [claim], [{ id: b, reason: "not captured" }], []);
  expect(withClaim(input)).toMatchObject({ inputCaptures: 1, inputGaps: 1, issues: [] });
  const [entry, other] = input.tree;
  const staleEntry = { ...entry, writes: [0], content: "first", length: 5, sha256: sha256("first") };
  const editedTree = (replacement: unknown, observedTree = input.observedTree) => ({ ...input, tree: [replacement, other], observedTree });
  const attempts: Array<[unknown, string]> = [
    [{ ...input, observedTree: [] }, "observedTree must be a non-empty array"],
    [{ ...input, observedTree: undefined }, "observedTree must be a non-empty array"],
    [editedTree(staleEntry, [{ path: "/.src/A.ts", sha256: sha256("first") }, input.observedTree[1]!]), "does not list every write in order"],
    [editedTree({ ...entry, writes: [1] }), "does not list every write in order"],
    [editedTree({ ...entry, writes: [1, 0] }), "does not list every write in order"],
    [editedTree({ ...entry, writes: [0, 2, 1] }), "does not list every write in order"],
    [editedTree({ ...staleEntry, writes: [0, 1] }), "does not match its last write"],
    [editedTree({ ...entry, unitName: "/.src/a.ts" }, [{ ...input.observedTree[0]!, path: "/.src/a.ts" }, input.observedTree[1]!]),
      "does not preserve the first write's path spelling"],
  ];
  // Update the document, final VFS entry and observation together: their
  // internal hashes agree, only the independent runner can see the swap.
  const replacement = { content: "different", length: 9, sha256: sha256("different") };
  attempts.push([{
    ...editedTree({ ...entry, ...replacement }, [{ path: "/.src/A.ts", sha256: replacement.sha256 }, input.observedTree[1]!]),
    documents: input.documents.map((document, index) => index === 1 ? { ...document, ...replacement } : document),
  }, "does not match the independently executed reference documents"]);
  for (const [claim, error] of attempts) {
    const rejected = withClaim(claim);
    expect(rejected).toMatchObject({ inputCaptures: 0, inputGaps: 2, candidateExecuted: 0, compared: 0 });
    expect(rejected.issues[0]).toContain(error);
    expect(rejected.records[0]).toMatchObject({ id: a, inputCapture: "uncovered" });
  }
});


test("reconciliation binds the independently parsed config by canonical name and content identity", () => {
  const base = record();
  const configText = '// preserve original JSONC\n{"files":["A.ts"],}\n';
  const config = { fileName: "/.src/tsconfig.json", sha256: sha256(configText), length: configText.length };
  const configDocument = { unitName: "tsconfig.json", text: configText };
  const input = {
    ...base, options: { ...base.options, configFile: config, configDocument },
    configNormalized: true, programRoots: ["/.src/A.ts"], rootTransform: [{ path: "/.src/A.ts", kind: "config-absolute" }],
  };
  const withConfig = { ...inventory, entries: inventory.entries.map((entry) => {
    const execution = entry.configuration.execution;
    if (entry.id !== a || execution === null) return entry;
    return { ...entry, configuration: { ...entry.configuration, execution: {
      ...execution, inputFiles: [{ name: "tsconfig.json", sha256: config.sha256 }, ...execution.inputFiles],
    } } };
  }) };
  const reconcile = (row: unknown) => reconcileOfficialJsProgram(withConfig, [row], [{ id: b, reason: "not captured" }], []);
  expect(reconcile(input)).toMatchObject({ inputCaptures: 1, issues: [] });
  expect(reconcile({ ...input, configNormalized: false, programRoots: base.programRoots, rootTransform: base.rootTransform })).toMatchObject({
    inputCaptures: 0, issues: [expect.stringContaining("configNormalized disagrees with the parsed config identity")],
  });
  expect(reconcile({ ...input, options: { ...input.options, configFile: { ...config, fileName: "/other/tsconfig.json" } } })).toMatchObject({
    inputCaptures: 0, inputGaps: 2, issues: [expect.stringContaining("path does not match")],
  });
  const withDocument = (doc: typeof configDocument) => ({ ...input, options: { ...input.options, configDocument: doc } });
  expect(reconcile(withDocument({ ...configDocument, text: configText.replace("A.ts", "B.ts") }))).toMatchObject({
    inputCaptures: 0, issues: [expect.stringContaining("bytes do not match")],
  });
  expect(reconcile(withDocument({ ...configDocument, unitName: "./tsconfig.json" }))).toMatchObject({
    inputCaptures: 0, issues: [expect.stringContaining("spelling does not match")],
  });
  expect(reconcile({ ...input, options: { ...input.options, configFile: { ...config, fileName: "./tsconfig.json" }, configDocument: undefined } })).toMatchObject({
    inputCaptures: 0, issues: [expect.stringContaining("config identity does not match")],
  });
  // Reclassify the prepended config as an ordinary write, while keeping the
  // Program's observed tree internally consistent. The independent role wins.
  const forged = buildOfficialJsProgramInput({
    corpus: base.corpus, commit: base.commit, runnerSha256: base.runnerSha256, id: base.id, source: base.source,
    label: base.label, suiteTitle: base.suiteTitle, currentDirectory: base.currentDirectory, vfsCwd: base.vfsCwd,
    rootFiles: ["tsconfig.json", ...base.rootFiles], programRoots: base.programRoots,
    rootTransform: [{ path: "tsconfig.json", kind: "json-filtered" }, ...base.rootTransform],
    otherFiles: base.otherFiles, configNormalized: false, caseSensitive: base.caseSensitive,
    documents: [{ unitName: "tsconfig.json", content: configText },
      { unitName: "A.ts", content: "first" },
      { unitName: "/.src/a.ts", content: "second", partition: "other" },
      { unitName: "b.ts", content: "another path", partition: "other" }],
    runnerSymlinks: [], documentSymlinks: [], harnessSettings: {}, rawCompilerOptions: null, effectiveOptions: {},
    observedTree: [...base.observedTree, { path: config.fileName, sha256: config.sha256 }],
    reference: { path: null, sha256: null, baselineText: null, passed: true, failure: null }, officialDiagnostics: [],
  });
  expect(reconcile(forged)).toMatchObject({ inputCaptures: 0, issues: [expect.stringContaining("config role does not match")] });
  // Existing identity-only captures remain valid evidence for actual Program
  // writes; they simply cannot provide source text for candidate config parsing.
  expect(reconcile({ ...input, options: { ...input.options, configDocument: undefined } })).toMatchObject({ inputCaptures: 1, issues: [] });
});


test("official Program shards partition fixed IDs independent of capture performance", () => {
  const ids = Array.from({ length: 101 }, (_, index) => `${index}`);
  const shards = ["1/3", "2/3", "3/3"].map((shard) => officialJsProgramShard(ids, shard));
  expect(shards.map((shard) => shard.length)).toEqual([34, 34, 33]);
  expect(shards[1]!.slice(0, 3)).toEqual(["1", "4", "7"]);
  expect(new Set(shards.flat()).size).toBe(ids.length);
  for (const bad of ["1/2", "0/3", "4/3", "1/1025", "1/-2", "01/3"]) {
    expect(() => officialJsProgramShard(ids, bad)).toThrow();
  }
});

function scope(shard: string, coverage: Record<string, unknown>) {
  const ids = officialJsProgramShard(inventory.entries, shard).map(({ id }) => id);
  return { shard, officialInventoryInstances: inventory.entries.length, inventorySha256: hash, referenceRunnerSha256: inventory.authority.runnerSha256,
    candidate: { version: "5.9.3", sha256: "b".repeat(64) }, planned: ids.length, plannedIdsSha256: sha256(JSON.stringify(ids)),
    issues: [], records: ids.map((id) => ({ id, coverage })) };
}

test("aggregating partial coverage inserts each missing official ID, not a smaller denominator", () => {
  const first = scope("1/2", { result: "compared", restored: true, executed: true });
  const outcome = aggregateOfficialJsProgramShards(inventory, hash, 2, [first]);
  expect(outcome.coverage).toMatchObject({ official: 2, compared: 1, restored: 1, executed: 1, uncovered: 1 });
  expect(outcome.missingShards).toEqual(["2/2"]);
  expect(outcome.records[1]!.coverage).toMatchObject({ result: "uncovered", stage: "invocation" });
  expect(outcome.headline).toStartWith("覆盖不完整");
  const second = scope("2/2", { result: "timeout", restored: true, executed: true });
  expect(aggregateOfficialJsProgramShards(inventory, hash, 2, [second, first]).coverage).toMatchObject({
    official: 2, compared: 1, timedOut: 1, uncovered: 0,
  });
  for (const bad of [
    { ...second, records: first.records }, { ...second, plannedIdsSha256: hash },
    { ...second, records: [] }, { ...second, candidate: { ...second.candidate, sha256: hash } },
    { ...second, issues: ["duplicate"] }, scope("2/2", { result: "compared", restored: true, executed: false }),
  ]) expect(() => aggregateOfficialJsProgramShards(inventory, hash, 2, [first, bad])).toThrow();
  expect(() => aggregateOfficialJsProgramShards(inventory, hash, 2, [first, first])).toThrow("Duplicate");
});


test("missing and changed source/baseline files are isolated to their official instance", () => {
  const checkout = mkdtempSync(join(tmpdir(), "tsc-js-case-isolation-"));
  try {
    const runGit = (...args: string[]) => {
      const result = spawnSync("git", ["-C", checkout, ...args], { encoding: "utf8", timeout: 5_000 });
      if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
      return result.stdout.trim();
    };
    runGit("init", "-q");
    const tree = runGit("write-tree");
    const commit = runGit("-c", "user.name=test", "-c", "user.email=test@example.test", "-c", "commit.gpgSign=false", "commit-tree", tree, "-m", "fixture");
    runGit("update-ref", "HEAD", commit);
    const runner = "official runner fixture";
    const runnerSha256 = sha256(runner);
    mkdirSync(join(checkout, "built/local"), { recursive: true });
    mkdirSync(join(checkout, "tests/cases/compiler"), { recursive: true });
    mkdirSync(join(checkout, "tests/baselines/reference"), { recursive: true });
    writeFileSync(join(checkout, "built/local/run.js"), runner);
    for (const name of ["A", "B"]) writeFileSync(join(checkout, `tests/cases/compiler/${name}.ts`), name);
    const good = { ...record(), commit, runnerSha256, suiteTitle: "compiler tests for tests/cases/compiler/A.ts" };
    const baseline = "error TS2209: Ambiguous project root.\n";
    const baselineSha = sha256(baseline);
    const suspect = { ...good, id: b, source: "compiler/B.ts", suiteTitle: "compiler tests for tests/cases/compiler/B.ts",
      reference: { ...good.reference, path: "B.errors.txt", sha256: baselineSha, diagnostics: [
        { file: null, code: 2209, category: 1, start: null, length: null, message: "Ambiguous project root.", related: [] },
      ] } };
    const pinned = { ...inventory, authority: { ...inventory.authority, corpus: { ...pin, commit }, runnerSha256 },
      entries: inventory.entries.map((entry) => ({ ...entry, sourceSha256: sha256(entry.id === a ? "A" : "B"),
        configuration: entry.id === a ? entry.configuration : { ...entry.configuration,
          execution: { ...entry.configuration.execution!, diagnosticCount: 1, inputFiles: good.documents.map(({ unitName, sha256 }) => ({ name: unitName, sha256 })) } },
        reference: entry.id === a ? entry.reference : { ...entry.reference, path: "B.errors.txt", sha256: baselineSha },
      })) };
    const check = () => reconcileProgramReference([suspect, good], checkout, pinned);
    expect(check()).toMatchObject({ reconciledReferenceIdentities: 1, stageGaps: [{ id: b, stage: "reference", reason: expect.stringContaining("ENOENT") }] });
    writeFileSync(join(checkout, "tests/baselines/reference/B.errors.txt"), "changed");
    expect(check()).toMatchObject({ reconciledReferenceIdentities: 1, stageGaps: [{ id: b, stage: "reference", reason: "official baseline bytes changed" }] });
    writeFileSync(join(checkout, "tests/baselines/reference/B.errors.txt"), baseline);
    expect(check()).toMatchObject({ reconciledReferenceIdentities: 2, stageGaps: [] });
    writeFileSync(join(checkout, "tests/cases/compiler/B.ts"), "changed");
    expect(check()).toMatchObject({ reconciledReferenceIdentities: 1, stageGaps: [{ id: b, stage: "input" }] });
    writeFileSync(join(checkout, "built/local/run.js"), "changed");
    expect(check).toThrow("Independent inventory and pinned runner checkout disagree");
  } finally { rmSync(checkout, { recursive: true, force: true }); }
}, 20_000);


test("worker deadlines count against the candidate only inside the invocation boundary", () => {
  const error = Object.assign(new Error("deadline"), { code: "ETIMEDOUT" });
  const stopped = (stderr: string) => ({ error, signal: "SIGKILL" as const, status: null, stderr, stdout: "", output: [], pid: 1 });
  const started = "tsc-compa: candidate input ready\n";
  const returned = "tsc-compa: candidate returned\n";
  expect(jsWorkerFailure(stopped(""))).toEqual({ candidateStarted: false, candidateReturned: false, failure: undefined });
  expect(jsWorkerFailure(stopped(started))).toEqual({ candidateStarted: true, candidateReturned: false,
    failure: { kind: "deadline", errorCode: "ETIMEDOUT", signal: "SIGKILL" } });
  expect(jsWorkerFailure(stopped(started + returned))).toEqual({ candidateStarted: true, candidateReturned: true, failure: undefined });
});
