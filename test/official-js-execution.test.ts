import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { generateOfficialJsInventory, verifyOfficialJsInventory, type RawOfficialJsRunner } from "../src/official-js-inventory.ts";
import { buildRawExecution, sourceAndLabelOf, type ExecutionProbe } from "../scripts/official-js-execution.ts";

const HASH = "a".repeat(64);
const execution = (overrides: Record<string, unknown> = {}) => ({
  configuredName: "A.ts",
  diagnosticCount: 0,
  inputFiles: [{ name: "A.ts", sha256: HASH }],
  baselinePassed: true,
  baselineFailure: null,
  ...overrides,
});

describe("official JS execution evidence", () => {
  test("recovers the exact source and original label casing from the official suite title", () => {
    expect(sourceAndLabelOf("compiler tests for tests/cases/compiler/Foo.ts")).toEqual({ source: "compiler/Foo.ts", label: "" });
    expect(sourceAndLabelOf("conformance tests for tests/cases/conformance/classes/autoAccessor6.ts (@target: esnext, @useDefineForClassFields: true)"))
      .toEqual({ source: "conformance/classes/autoAccessor6.ts", label: "@target: esnext, @useDefineForClassFields: true" });
    expect(() => sourceAndLabelOf("not a case suite")).toThrow("not an official case suite title");
  });

  test("execution evidence produces verified zero or nonzero, not inferred zero", () => {
    const inventory = generateOfficialJsInventory({
      corpus: "6.0.3",
      commit: "050880ce59e30b356b686bd3144efe24f875ebc8",
      config: {},
      runnerSha256: null,
      files: [
        {
          file: "compiler/A.ts", sourceSha256: HASH,
          configurations: [{
            label: "", settings: {}, diagnosticCount: 0,
            execution: execution(),
            reference: { errorsPath: null, errorsSha256: null, observedArtifact: "A.js" },
          }],
        },
        {
          file: "compiler/B.ts", sourceSha256: "b".repeat(64),
          configurations: [{
            label: "@target: es5", settings: { target: "es5" }, diagnosticCount: 2,
            execution: execution({ configuredName: "B(target=es5).ts", diagnosticCount: 2, inputFiles: [{ name: "b.ts", sha256: HASH }] }),
            reference: { errorsPath: "B(target=es5).errors.txt", errorsSha256: HASH, observedArtifact: null },
          }],
        },
        {
          file: "compiler/C.ts", sourceSha256: "c".repeat(64),
          configurations: [{
            label: "", settings: {}, diagnosticCount: null,
            execution: null,
            reference: { errorsPath: null, errorsSha256: null, observedArtifact: "C.js" },
          }],
        },
      ],
    });
    expect(inventory.authority.execution).toBe("partial");
    expect(inventory.summary).toMatchObject({ verifiedZero: 1, verifiedNonzero: 1, inferredZeroWithArtifact: 1 });
    const zero = inventory.entries.find((entry) => entry.source === "compiler/A.ts")!;
    expect(zero.reference.status).toBe("verified-zero");
    expect(zero.configuration.execution).toEqual(execution());
    const nonzero = inventory.entries.find((entry) => entry.source === "compiler/B.ts")!;
    expect(nonzero.reference.status).toBe("verified-nonzero");
    expect(nonzero.reference.reason).toContain("2 diagnostics");
  });

  test("a failed official baseline comparison is never execution evidence", () => {
    const base = {
      corpus: "6.0.3" as const,
      commit: "050880ce59e30b356b686bd3144efe24f875ebc8",
      config: {},
      runnerSha256: null,
      files: [{
        file: "compiler/A.ts", sourceSha256: HASH,
        configurations: [{
          label: "", settings: {}, diagnosticCount: 0,
          execution: execution({ baselinePassed: false, baselineFailure: "The baseline file A.errors.txt has changed." }),
          reference: { errorsPath: null, errorsSha256: null, observedArtifact: "A.js" },
        }],
      }],
    } satisfies RawOfficialJsRunner;
    expect(() => generateOfficialJsInventory(base)).toThrow("official baseline comparison failed");
  });

  test("an executed nonzero count requires the official errors baseline it was compared against", () => {
    const raw: RawOfficialJsRunner = {
      corpus: "6.0.3",
      commit: "050880ce59e30b356b686bd3144efe24f875ebc8",
      config: {},
      runnerSha256: null,
      files: [{
        file: "compiler/A.ts", sourceSha256: HASH,
        configurations: [{
          label: "", settings: {}, diagnosticCount: 2,
          execution: execution({ diagnosticCount: 2 }),
          reference: { errorsPath: null, errorsSha256: null, observedArtifact: null },
        }],
      }],
    };
    expect(() => generateOfficialJsInventory(raw)).toThrow("without an errors baseline");
  });

  test("verification rejects a status that disagrees with the executed count", () => {
    const inventory = generateOfficialJsInventory({
      corpus: "6.0.3",
      commit: "050880ce59e30b356b686bd3144efe24f875ebc8",
      config: {},
      runnerSha256: null,
      files: [{
        file: "compiler/A.ts", sourceSha256: HASH,
        configurations: [{
          label: "", settings: {}, diagnosticCount: 0,
          execution: execution(),
          reference: { errorsPath: null, errorsSha256: null, observedArtifact: null },
        }],
      }],
    });
    const edited = JSON.parse(JSON.stringify(inventory));
    edited.entries[0].reference.status = "verified-nonzero";
    edited.summary.verifiedZero = 0;
    edited.summary.verifiedNonzero = 1;
    edited.categories.compiler.verifiedZero = 0;
    edited.categories.compiler.verifiedNonzero = 1;
    expect(() => verifyOfficialJsInventory(edited)).toThrow("does not match executed diagnostic count");
  });

  test("an executed nonzero record without an official errors file is rejected by the probe", () => {
    const probe = {
      runner: { root: "/r", packageVersion: "6.0.3", instrumentation: "runtime wrapper" },
      registration: { describeCalls: 1, itCalls: 1, errors: [] },
      mocha: { stats: { tests: 1, passes: 1, failures: 0 }, passes: [], failures: [] },
      loadError: null,
      runError: null,
      records: [{
        configuredName: "A.ts",
        suiteTitle: "compiler tests for tests/cases/compiler/A.ts",
        testTitle: "Correct errors for tests/cases/compiler/A.ts",
        fullTitle: "x",
        inputFiles: [{ name: "a.ts", sha256: HASH }],
        diagnosticCount: 3,
        baselinePassed: true,
        baselineFailure: null,
      }],
    } satisfies ExecutionProbe;
    expect(() => buildRawExecution(probe, "/nonexistent-runner", "/nonexistent-baselines", "6.0.3", "050880ce59e30b356b686bd3144efe24f875ebc8")).toThrow("has no official errors baseline");
  });

  test("execution evidence is tied to its configured name and input units", () => {
    const raw = (evidence: ReturnType<typeof execution>): RawOfficialJsRunner => ({
      corpus: "6.0.3",
      commit: "050880ce59e30b356b686bd3144efe24f875ebc8",
      config: {},
      runnerSha256: null,
      files: [{
        file: "compiler/A.ts", sourceSha256: HASH,
        configurations: [{
          label: "", settings: {}, diagnosticCount: 0,
          execution: evidence,
          reference: { errorsPath: null, errorsSha256: null, observedArtifact: null },
        }],
      }],
    });
    expect(() => generateOfficialJsInventory(raw(execution({ configuredName: "B.ts" })))).toThrow("does not match A.ts");
    expect(() => generateOfficialJsInventory(raw(execution({ inputFiles: [] })))).toThrow("no input files");
    expect(() => generateOfficialJsInventory(raw(execution({ inputFiles: [{ name: "A.ts", sha256: "not-a-hash" }] })))).toThrow("has no SHA-256");
  });

  test("execution records must match the verified inventory and pass their baseline", () => {
    const source = "compiler/importHelpersWithExportStarAs.ts";
    const label = "@esModuleInterop: true, @module: commonjs";
    const configuredName = "importHelpersWithExportStarAs(esmoduleinterop=true,module=commonjs).ts";
    const probe = (record: Record<string, unknown>, failures: { fullTitle: string; message: string | null }[] = []) => ({
      runner: { root: "/r", packageVersion: "6.0.3", instrumentation: "runtime wrapper" },
      registration: { describeCalls: 1, itCalls: 1, errors: [] },
      mocha: { stats: { tests: 1, passes: failures.length === 0 ? 1 : 0, failures: failures.length }, passes: [], failures },
      loadError: null,
      runError: null,
      records: [{
        configuredName,
        suiteTitle: `compiler tests for tests/cases/${source} (${label})`,
        testTitle: `Correct errors for tests/cases/${source}`,
        fullTitle: `compiler tests compiler tests for tests/cases/${source} (${label}) Correct errors for tests/cases/${source}`,
        inputFiles: [{ name: "a.ts", sha256: HASH }, { name: "b.ts", sha256: HASH }, { name: "tslib.d.ts", sha256: HASH }],
        diagnosticCount: 0,
        baselinePassed: true,
        baselineFailure: null,
        ...record,
      }],
    } satisfies ExecutionProbe);
    const root = mkdtempSync(join(tmpdir(), "tsc-official-js-fixture-"));
    const reference = join(root, "tests/baselines/reference");
    const expected = [{ id: `${source}#${label}`, source, label }];
    try {
      for (const path of [join(root, "tests/cases", source), join(root, "built/local/run.js")]) {
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, "/* fixture bytes */");
      }
      const raw = buildRawExecution(probe({}), root, reference, "6.0.3", "050880ce59e30b356b686bd3144efe24f875ebc8", expected);
      expect(raw.files[0]!.configurations[0]!.execution).toMatchObject({ configuredName, diagnosticCount: 0, baselinePassed: true });
      expect(() => buildRawExecution(probe({ baselinePassed: false, baselineFailure: "changed" }), root, reference, "6.0.3", "050880ce59e30b356b686bd3144efe24f875ebc8", expected)).toThrow("did not pass");
      expect(() => buildRawExecution(probe({}, [{ fullTitle: "x", message: "failed" }]), root, reference, "6.0.3", "050880ce59e30b356b686bd3144efe24f875ebc8", expected)).toThrow("failing tests");
      expect(() => buildRawExecution(probe({}), root, reference, "6.0.3", "050880ce59e30b356b686bd3144efe24f875ebc8", [{ id: `${source}#default`, source, label: "" }])).toThrow("does not match the verified inventory");
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});
