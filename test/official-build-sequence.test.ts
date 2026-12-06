import { expect, test } from "bun:test";
import { gunzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { buildSequenceActions, BUILD_SEQUENCE_ID, BUILD_SEQUENCE_DESCRIPTORS, NO_CHANGE_BUILD_SEQUENCE_ID, RC_BUILD_SEQUENCE_DESCRIPTORS, recoverBuildSequence } from "../scripts/official-build-sequence.ts";
import { runBuildSequence } from "../scripts/official-build-suite.ts";
import { verifyCliInventory } from "../scripts/official-cli-inventory.ts";
import { prepareReference } from "../scripts/reuse-official-ts71-reference.ts";
import { loadFixtureLibDelivery } from "../scripts/fixture-lib-candidate.ts";

const raw = gunzipSync(readFileSync(new URL("../config/evidence/ts71/build.json.gz", import.meta.url)));
const inventory = verifyCliInventory(JSON.parse(prepareReference("build", raw).output.toString()));
const record = inventory.records.find(({ id }) => id === BUILD_SEQUENCE_ID)!;
const noChangeRecord = inventory.records.find(({ id }) => id === NO_CHANGE_BUILD_SEQUENCE_ID)!;
const corpus = process.env.TSC_PINNED_CORPUS;
const manifest = process.env.TSC_OFFICIAL_FIXTURE_MANIFEST;

test("sequence recovery rejects changed args, host policy and edit count before reading the baseline", () => {
  expect(record.edits).toBe(2);
  for (const changed of [{ args: ["--b", "project"] }, { edits: 1 }, { ignoreCase: true }, { scenario: "not-clean" }]) {
    expect(() => recoverBuildSequence({ ...record, ...changed }, "/missing")).toThrow("identity or host controls");
  }
  expect(noChangeRecord.edits).toBe(1);
  for (const changed of [{ args: ["--b", "project"] }, { edits: 2 }, { ignoreCase: true }, { scenario: "clean" }]) {
    expect(() => recoverBuildSequence({ ...noChangeRecord, ...changed }, "/missing")).toThrow("identity or host controls");
  }
  expect(BUILD_SEQUENCE_DESCRIPTORS.map(({ id, phases }) => [id, phases.length])).toEqual([
    [BUILD_SEQUENCE_ID, 3], [NO_CHANGE_BUILD_SEQUENCE_ID, 2],
  ]);
});

test("an identical diagnostic result does not establish the same incremental build decision", () => {
  expect(buildSequenceActions("[10:07:43 AM] Project 'p/tsconfig.json' is up to date because newest input 'p/a.ts' is older than output 'p/a.js'", "/case"))
    .toEqual(["up-to-date:p/tsconfig.json"]);
  expect(buildSequenceActions("[10:07:43 AM] Building project 'p/tsconfig.json'...", "/case")).toEqual(["build:p/tsconfig.json"]);
  expect(buildSequenceActions("[10:07:43 AM] Building project '/foreign/tsconfig.json'...", "/case")).toEqual(["outside:/foreign/tsconfig.json"]);
});

test.skipIf(corpus === undefined)("pinned sequence binds original inputs, per-phase commands and clean deletions", () => {
  const sequence = recoverBuildSequence(record, corpus!);
  expect(sequence.files.map(({ path }) => path)).toEqual(["/home/src/workspaces/solution/project/src/main.tsx", "/home/src/workspaces/solution/project/tsconfig.json"]);
  const [initial, unchanged, clean] = sequence.phases;
  expect(unchanged!.argv).toEqual(initial!.argv);
  expect(unchanged!.post).toEqual(initial!.post);
  expect(clean!.argv).toEqual(["-b", "project", "--clean"]);
  expect([...initial!.post.keys()].filter((path) => !clean!.post.has(path))).toEqual(["project/src/main.d.ts", "project/src/main.js", "project/tsconfig.tsbuildinfo"]);
  const unavailable = runBuildSequence(record, corpus!, "/must-not-run", { libHashes: new Map(), syntheticLibBytes: 0 }, 5000);
  expect(unavailable).toMatchObject({ status: "uncovered", reason: expect.stringContaining("libraries disagree") });
});

test.skipIf(corpus === undefined)("pinned no-change sequence keeps the solution tree after the first build", () => {
  const sequence = recoverBuildSequence(noChangeRecord, corpus!);
  expect(sequence.files.map(({ path }) => path)).toEqual([
    "/home/src/workspaces/solution/src/folder/index.ts",
    "/home/src/workspaces/solution/src/folder/tsconfig.json",
    "/home/src/workspaces/solution/src/folder2/index.ts",
    "/home/src/workspaces/solution/src/folder2/tsconfig.json",
    "/home/src/workspaces/solution/src/tsconfig.json",
    "/home/src/workspaces/solution/tests/index.ts",
    "/home/src/workspaces/solution/tests/tsconfig.json",
    "/home/src/workspaces/solution/tsconfig.json",
  ]);
  const [initial, unchanged] = sequence.phases;
  expect(initial!.argv).toEqual(["--b", "--v"]);
  expect(unchanged!.argv).toEqual(initial!.argv);
  expect(initial!.actions).toEqual(["build:src/folder/tsconfig.json", "build:src/folder2/tsconfig.json", "build:tests/tsconfig.json"]);
  expect(unchanged!.actions).toEqual(["up-to-date:src/folder/tsconfig.json", "up-to-date:src/folder2/tsconfig.json", "up-to-date:tests/tsconfig.json"]);
  expect(unchanged!.post).toEqual(initial!.post);
});

test.skipIf(corpus === undefined || manifest === undefined)("published compiler preserves its own state across build, no-change rebuild and clean", () => {
  const fixture = loadFixtureLibDelivery(manifest!, corpus!);
  const result = runBuildSequence(record, corpus!, fixture.bin, { libHashes: fixture.libHashes, syntheticLibBytes: fixture.manifest.source.syntheticLibBytes }, 10_000);
  expect(result).toMatchObject({ status: "partial", restored: true, executed: true,
    buildSequence: { internalStateCompared: false, observedPhasesEqual: true } });
  const [first, next, clean] = result.buildSequence!.phases;
  expect(Object.keys(first!.candidateBuildInfoAfter!)).toEqual(["project/tsconfig.tsbuildinfo"]);
  expect(next!.candidateBuildInfoBefore).toEqual(first!.candidateBuildInfoAfter!);
  expect(clean!.candidateBuildInfoBefore).toEqual(next!.candidateBuildInfoAfter!);
  expect(clean!.candidateBuildInfoAfter).toEqual({});
}, 25_000);

test.skipIf(corpus === undefined || manifest === undefined)("published compiler leaves the solution tree unchanged on the no-change rebuild", () => {
  const fixture = loadFixtureLibDelivery(manifest!, corpus!);
  const result = runBuildSequence(noChangeRecord, corpus!, fixture.bin, { libHashes: fixture.libHashes, syntheticLibBytes: fixture.manifest.source.syntheticLibBytes }, 10_000);
  expect(result).toMatchObject({ status: "partial", restored: true, executed: true,
    buildSequence: { internalStateCompared: false, expectedPhases: 2, observedPhasesEqual: true } });
  const [first, next] = result.buildSequence!.phases;
  expect(Object.keys(first!.candidateBuildInfoAfter!)).toEqual([
    "src/folder/tsconfig.tsbuildinfo",
    "src/folder2/tsconfig.tsbuildinfo",
    "tests/tsconfig.tsbuildinfo",
  ]);
  expect(next!.candidateBuildInfoBefore).toEqual(first!.candidateBuildInfoAfter!);
  expect(next!.candidateBuildInfoAfter).toEqual(first!.candidateBuildInfoAfter!);
}, 25_000);

const rcCorpus = process.env.TSC_RC_PINNED_CORPUS;
const rcInventory = JSON.parse(gunzipSync(readFileSync(new URL("../config/evidence/ts71rc/build-watch/build-inventory.json.gz", import.meta.url))).toString("utf8"));
const rcRecord = rcInventory.records.find(({ id }: { id: string }) => id === BUILD_SEQUENCE_ID);
const rcNoChangeRecord = rcInventory.records.find(({ id }: { id: string }) => id === NO_CHANGE_BUILD_SEQUENCE_ID);

test("RC Build sequences use newly pinned tsc baselines instead of Beta bytes", () => {
  expect(RC_BUILD_SEQUENCE_DESCRIPTORS.map(({ command }) => command)).toEqual(["tsc", "tsc"]);
  expect(RC_BUILD_SEQUENCE_DESCRIPTORS.map(({ baselineSha256 }) => baselineSha256)).toEqual([
    "af9e36fa59d8288e7915aa8a34d00a57f7fb3194fcc8deb6e3e49453f991179b",
    "d08efa3ac275094d45ca3573b9d57a726c8c339be2d71432ae1e9c120cf79b58",
  ]);
  expect(RC_BUILD_SEQUENCE_DESCRIPTORS.map(({ baselineSha256 }) => baselineSha256))
    .not.toEqual(BUILD_SEQUENCE_DESCRIPTORS.map(({ baselineSha256 }) => baselineSha256));
});

test.skipIf(rcCorpus === undefined)("RC pinned baselines retain both multi-stage build timelines", () => {
  const clean = recoverBuildSequence(rcRecord, rcCorpus!, "rc");
  const solution = recoverBuildSequence(rcNoChangeRecord, rcCorpus!, "rc");
  expect(clean.phases.map(({ argv }) => argv)).toEqual([
    ["--b", "project", "-v", "--explainFiles"],
    ["--b", "project", "-v", "--explainFiles"],
    ["-b", "project", "--clean"],
  ]);
  expect([...clean.phases[0]!.post.keys()].filter((path) => !clean.phases[2]!.post.has(path)))
    .toEqual(["project/src/main.d.ts", "project/src/main.js", "project/tsconfig.tsbuildinfo"]);
  expect(solution.phases).toHaveLength(2);
  expect(solution.phases[1]!.post).toEqual(solution.phases[0]!.post);
});

test.skipIf(rcCorpus === undefined || manifest === undefined)("RC native compiler matches every observed phase in both sequences", () => {
  const fixture = loadFixtureLibDelivery(manifest!, rcCorpus!);
  for (const sequenceRecord of [rcRecord, rcNoChangeRecord]) {
    const result = runBuildSequence(sequenceRecord, rcCorpus!, fixture.bin,
      { libHashes: fixture.libHashes, syntheticLibBytes: fixture.manifest.source.syntheticLibBytes }, 10_000, "rc");
    expect(result).toMatchObject({ status: "partial", restored: true, executed: true,
      buildSequence: { internalStateCompared: false, observedPhasesEqual: true } });
    expect(result.buildSequence!.phases.every((phase) => phase.preservedPreviousBuildInfo && phase.emit?.scopedEqual)).toBe(true);
  }
}, 25_000);
