import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  OFFICIAL_JS_CORPORA, baselineStem, generateOfficialJsInventory, referenceFor,
  settingsFromLabel, verifyOfficialJsInventory, type RawOfficialJsRunner,
} from "../src/official-js-inventory.ts";

const HASH = "a".repeat(64);
const config = (label: string, diagnosticCount: number | null = 0, errors = false) => ({
  label,
  settings: settingsFromLabel(label),
  diagnosticCount,
  reference: errors
    ? { errorsPath: `${baselineStem("compiler/A.ts", label)}.errors.txt`, errorsSha256: HASH, observedArtifact: null }
    : { errorsPath: null, errorsSha256: null, observedArtifact: "A.js" },
});
const raw = (overrides: Partial<RawOfficialJsRunner> = {}): RawOfficialJsRunner => ({
  corpus: "6.0.3",
  commit: OFFICIAL_JS_CORPORA["6.0.3"].commit,
  config: { light: true, runners: ["compiler"] },
  runnerSha256: "b".repeat(64),
  files: [
    { file: "compiler/A.ts", sourceSha256: HASH, configurations: [config("")] },
    { file: "compiler/B.ts", sourceSha256: "c".repeat(64), configurations: [config("@target: es5", 2, true), config("@target: es2015")] },
    { file: "conformance/C.tsx", sourceSha256: "d".repeat(64), configurations: [config("@module: commonjs, @target: es5")] },
  ],
  ...overrides,
});

describe("official JS runner inventory", () => {
  test("keeps the official label and derives the official settings map", () => {
    expect(settingsFromLabel("@target: es5, @useDefineForClassFields: true")).toEqual({
      target: "es5", useDefineForClassFields: "true",
    });
    expect(settingsFromLabel("@module: commonjs, @target: esnext")).toEqual({ module: "commonjs", target: "esnext" });
    expect(() => settingsFromLabel("target=es5")).toThrow("not an official runner label");
    expect(() => settingsFromLabel("@target: es5, @target: es2015")).toThrow("repeats target");
  });

  test("flattens directories and appends the configuration in sorted key order", () => {
    expect(baselineStem("conformance/es6/Symbols/ES5SymbolProperty1.ts", "@target: es5")).toBe("ES5SymbolProperty1(target=es5)");
    expect(baselineStem("compiler/A.ts", "@module: esnext, @target: es5")).toBe("A(module=esnext,target=es5)");
    expect(baselineStem("compiler/autoAccessor6.ts", "@target: es2015, @useDefineForClassFields: true"))
      .toBe("autoAccessor6(target=es2015,usedefineforclassfields=true)");
    expect(baselineStem("compiler/dotted.name.ts", "")).toBe("dotted.name");
  });

  test("a missing errors file and an emitted artifact never prove zero diagnostics", () => {
    const withArtifact = referenceFor("A", 0, { errorsPath: null, errorsSha256: null, observedArtifact: "A.js" });
    expect(withArtifact.status).toBe("inferred-zero");
    expect(withArtifact.reason).toContain("does not prove zero");
    expect(referenceFor("A", 0, { errorsPath: null, errorsSha256: null, observedArtifact: null }).status).toBe("inferred-zero");
    expect(referenceFor("A", 2, { errorsPath: null, errorsSha256: null, observedArtifact: "A.js" }).status).toBe("inferred-unsupported");
    expect(referenceFor("A", null, { errorsPath: null, errorsSha256: null, observedArtifact: null }).status).toBe("inferred-zero");
  });

  test("an errors file requires its hash and a recorded official count", () => {
    const evidence = { errorsPath: "A.errors.txt", errorsSha256: HASH, observedArtifact: null };
    expect(referenceFor("A", 1, evidence).status).toBe("errors-file");
    expect(() => referenceFor("A", 0, evidence)).not.toThrow();
    expect(() => referenceFor("A", null, evidence)).toThrow("no official diagnostic count");
    expect(() => referenceFor("A", 1, { ...evidence, errorsSha256: null })).toThrow("without a SHA-256");
  });

  test("counts instances, not source files, and never advertises other runners as covered", () => {
    const inventory = generateOfficialJsInventory(raw());
    expect(inventory.summary).toMatchObject({
      files: 3, instances: 4, defaultInstances: 1, namedInstances: 3,
      withErrorsFile: 1, verifiedZero: 0, withErrorsFileZeroSections: 0,
      inferredZeroWithArtifact: 3, inferredZeroWithoutArtifact: 0, unsupportedReference: 0,
    });
    expect(inventory.categories.compiler).toMatchObject({ files: 2, instances: 3 });
    expect(inventory.categories.conformance).toMatchObject({ files: 1, instances: 1 });
    expect(inventory.entries.map((entry) => entry.id)).toEqual([
      "compiler/A.ts#default",
      "compiler/B.ts#@target: es2015",
      "compiler/B.ts#@target: es5",
      "conformance/C.tsx#@module: commonjs, @target: es5",
    ]);
    expect(inventory.authority.unsupportedSuites.map((suite) => suite.name)).toEqual(
      expect.arrayContaining(["project", "fourslash", "transpile", "unittests", "tsc", "tsbuild"]),
    );
    const zero = inventory.entries.find((entry) => entry.id === "compiler/A.ts#default")!;
    expect(zero.reference.observedArtifact).toBe("A.js");
    expect(zero.reference.status).toBe("inferred-zero");
    expect(inventory.authority.execution).toBe("not-run");
  });

  test("rejects unpinned commits, duplicate labels, and settings that disagree with the label", () => {
    expect(() => generateOfficialJsInventory(raw({ commit: "0".repeat(40) }))).toThrow("is not pinned");
    expect(() => generateOfficialJsInventory(raw({ corpus: "7.0.0" as never }))).toThrow("unknown corpus");
    expect(() => generateOfficialJsInventory(raw({
      files: [{ file: "compiler/A.ts", sourceSha256: HASH, configurations: [config(""), config("")] }],
    }))).toThrow("repeats configuration");
    expect(() => generateOfficialJsInventory(raw({
      files: [{ file: "compiler/A.ts", sourceSha256: HASH, configurations: [{ ...config(""), settings: { target: "es5" } }] }],
    }))).toThrow("settings do not match label");
    expect(() => generateOfficialJsInventory(raw({
      files: [{ file: "compiler/A.ts", sourceSha256: HASH, configurations: [] }],
    }))).toThrow("has no configurations");
    expect(() => generateOfficialJsInventory(raw({
      files: [{ file: "../compiler/A.ts", sourceSha256: HASH, configurations: [config("")] }],
    }))).toThrow("not a compiler/conformance");
    expect(() => generateOfficialJsInventory(raw({
      files: [{ file: "compiler/A.ts", sourceSha256: HASH, configurations: [config("")] }, { file: "compiler/A.ts", sourceSha256: HASH, configurations: [config("")] }],
    }))).toThrow("appears more than once");
  });

  test("verification rebuilds the envelope and rejects inflated summaries", () => {
    const valid = generateOfficialJsInventory(raw());
    expect(verifyOfficialJsInventory(JSON.parse(JSON.stringify(valid))).summary).toEqual(valid.summary);
    const inflated = JSON.parse(JSON.stringify(valid));
    inflated.summary.instances++;
    expect(() => verifyOfficialJsInventory(inflated)).toThrow("summary.instances");
    const wrongCrosstab = JSON.parse(JSON.stringify(valid));
    wrongCrosstab.authority.corpus.commit = "0".repeat(40);
    expect(() => verifyOfficialJsInventory(wrongCrosstab)).toThrow("does not match the pinned tag");
    const driftedId = JSON.parse(JSON.stringify(valid));
    driftedId.entries[0].id = "compiler/A.ts#renamed";
    expect(() => verifyOfficialJsInventory(driftedId)).toThrow("must be compiler/A.ts#default");
    const unknownStatus = JSON.parse(JSON.stringify(valid));
    unknownStatus.entries[0].reference.status = "official-run-zero";
    expect(() => verifyOfficialJsInventory(unknownStatus)).toThrow("unknown reference status");
  });
});

describe("pinned runtime counts", () => {
  const read = (version: string) => JSON.parse(readFileSync(new URL(`./fixtures/official-js-inventory-summary-${version}.json`, import.meta.url), "utf8"));
  test("5.9.3 records 13,737 registered instances, all execution-verified", () => {
    const summary = read("5.9.3");
    expect(summary.execution).toBe("complete");
    expect(summary.counts).toMatchObject({
      files: 12374, instances: 13737, defaultInstances: 11839, namedInstances: 1898,
      withErrorsFile: 6377, verifiedZero: 7360, verifiedNonzero: 6377, withErrorsFileZeroSections: 0,
      inferredZeroWithArtifact: 0, inferredZeroWithoutArtifact: 0, unsupportedReference: 0,
    });
    expect(summary.categories.compiler).toMatchObject({ files: 6483, instances: 6748 });
    expect(summary.categories.conformance).toMatchObject({ files: 5891, instances: 6989 });
  });
  test("6.0.3 records 14,973 registered instances, all execution-verified", () => {
    const summary = read("6.0.3");
    expect(summary.execution).toBe("complete");
    expect(summary.counts).toMatchObject({
      files: 12444, instances: 14973, defaultInstances: 10791, namedInstances: 4182,
      withErrorsFile: 9055, verifiedZero: 5918, verifiedNonzero: 9055, withErrorsFileZeroSections: 0,
      inferredZeroWithArtifact: 0, inferredZeroWithoutArtifact: 0, unsupportedReference: 0,
    });
    expect(summary.categories.compiler).toMatchObject({ files: 6537, instances: 7276 });
    expect(summary.categories.conformance).toMatchObject({ files: 5907, instances: 7697 });
  });
});
