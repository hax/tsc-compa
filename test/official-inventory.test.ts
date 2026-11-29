import { describe, expect, test } from "bun:test";
import {
  OFFICIAL_REFERENCE_ROOT, executableEntries, inventoryConfigurationOf, inventoryCoverageGaps,
  verifyOfficialInventory, type OfficialInventory,
} from "../src/official-inventory.ts";
import { generateOfficialInventory } from "../scripts/official-inventory.ts";

function raw(configurations: unknown[], runnerStatus = "enumerated") {
  return {
    runnerCommit: "3e9236361fa97a9e6c685f4833ac457ae2d8c50a", suites: ["compiler", "conformance"], compilerGlob: "\\.tsx?$", counts: {},
    records: [
      { suite: "compiler", source: "compiler/A.ts", basename: "A.ts", sourceSha256: "a".repeat(64), runnerStatus,
        ...(runnerStatus === "enumerated" ? { configurations } : {}) },
      { suite: "compiler", source: "compiler/Skip.ts", basename: "Skip.ts", sourceSha256: "b".repeat(64), runnerStatus: "skipped-by-runner", runnerSkip: "skippedTests", configurations: [] },
    ],
  } as never;
}
const config = (name: string, configuredName: string, diagnosticCount: number, skipStatic?: string) => ({
  name, configuredName, options: { target: "es2015" }, optionsCanonical: { target: "2" }, diagnosticCount,
  ...(skipStatic === undefined ? {} : { skipStatic, skipStaticCode: skipStatic === "skip-unsupported-option" ? "target=es5" : "module=amd" }),
});

describe("official inventory envelope", () => {
  test("the configuration map is preserved, and a named zero requires a real official check", () => {
    const generated = generateOfficialInventory("/nonexistent", raw([config("target=es2015", "A(target=es2015).ts", 0)]));
    const entry = executableEntries(generated)[0]!;
    expect(generated.authority.runnerCommit).toBe("3e9236361fa97a9e6c685f4833ac457ae2d8c50a");
    expect(generated.authority.referenceRoot).toBe(OFFICIAL_REFERENCE_ROOT);
    expect(generated.authority.verified).toBe(true);
    expect(inventoryCoverageGaps(generated).map((gap) => gap.name)).toContain("cli");
    expect(entry.reference.status).toBe("official-run-zero");
    expect(entry.reference.runnerDiagnosticCount).toBe(0);
    const copy = inventoryConfigurationOf(entry)!;
    expect(copy.settings).toEqual({ target: "es2015" });
    expect(copy.settings).not.toBe(entry.configuration?.settings);
  });

  test("accepts multiple configurations for one source and checks both configured names", () => {
    const inventory = generateOfficialInventory("/nonexistent", raw([
      config("target=es2015", "A(target=es2015).ts", 0),
      config("target=es5", "A(target=es5).ts", 2, "skip-unsupported-option"),
    ]));
    expect(inventory.summary.enumeratedSources).toBe(1);
    expect(inventory.summary.enumeratedInstances).toBe(2);
    expect(inventory.authority.categories[0]).toMatchObject({ enumeratedSources: 1, runnerSkippedSources: 1, enumeratedInstances: 2, executionGatedInstances: 1 });
    expect(inventory.entries.map((entry) => entry.id)).toEqual(["compiler/A.ts#target=es2015", "compiler/A.ts#target=es5", "compiler/Skip.ts#runner-skip"]);
  });

  test("preserves official Program input, including explicit false and runner cwd", () => {
    const runnerInput = { cwd: "/.src", baseDirectory: "/.src/project", rootFiles: ["/.src/project/a.ts"],
      compilerOptions: { strict: false, lib: ["lib.es2020.d.ts"] }, caseSensitive: true, captureSuggestions: true };
    const inventory = generateOfficialInventory("/nonexistent", raw([{ ...config("", "A.ts", 0), runnerInput }]));
    expect(executableEntries(inventory)[0]?.configuration?.runnerInput).toEqual(runnerInput);
    const drive = { ...runnerInput, cwd: "C:/", baseDirectory: "C:/project", rootFiles: ["D:/a.ts"] };
    expect(executableEntries(generateOfficialInventory("/nonexistent", raw([{ ...config("", "A.ts", 0), runnerInput: drive }])))[0]?.configuration?.runnerInput).toEqual(drive);
    expect(() => generateOfficialInventory("/nonexistent", raw([{ ...config("", "A.ts", 0),
      runnerInput: { ...runnerInput, rootFiles: ["/.src/../a.ts"] },
    }]))).toThrow("absolute official virtual path");
  });

  test("rejects malformed source counts, default/configured names, duplicate IDs, and unhashed skips", () => {
    const valid = generateOfficialInventory("/nonexistent", raw([config("", "A.ts", 0)]));
    const clone = (): OfficialInventory => JSON.parse(JSON.stringify(valid));
    const alter = (fn: (value: any) => void) => { const value = clone(); fn(value); return value; };
    expect(() => verifyOfficialInventory(alter((value) => { value.summary.enumeratedSources = 2; }))).toThrow("summary.enumeratedSources");
    expect(() => verifyOfficialInventory(alter((value) => { value.entries[0].configuration.configuredName = "A"; }))).toThrow("configuredName");
    expect(() => verifyOfficialInventory(alter((value) => { value.entries[1].id = value.entries[0].id; }))).toThrow("duplicate ID");
    expect(() => verifyOfficialInventory(alter((value) => { value.entries[0].sourceSha256 = ""; }))).toThrow("sourceSha256");
    expect(() => verifyOfficialInventory(alter((value) => { value.entries[0].reference.runnerDiagnosticCount = 1; }))).toThrow("contradicts official-run-zero");
    expect(() => verifyOfficialInventory(alter((value) => { value.authority.categories[0].enumeratedInstances++; }))).toThrow("compiler.enumeratedInstances does not match entries");
  });

  test("rejects shifted category counts even when every global total still agrees", () => {
    const valid = generateOfficialInventory("/nonexistent", raw([
      config("target=es2015", "A(target=es2015).ts", 0),
      config("target=es5", "A(target=es5).ts", 0, "skip-unsupported-option"),
    ]));
    for (const key of ["enumeratedSources", "runnerSkippedSources", "enumeratedInstances", "executionGatedInstances"] as const) {
      const forged = structuredClone(valid);
      forged.authority.categories[0]![key]--;
      forged.authority.categories[1]![key]++;
      expect(() => verifyOfficialInventory(forged)).toThrow(`compiler.${key} does not match entries`);
    }
    const missingReason = structuredClone(valid);
    missingReason.entries[2]!.runnerSkipReason = "  ";
    expect(() => verifyOfficialInventory(missingReason)).toThrow("skipped source with a reason");
    const falseReason = structuredClone(valid);
    falseReason.entries[0]!.configuration!.executionGateReason = "not excluded";
    expect(() => verifyOfficialInventory(falseReason)).toThrow("executionGateReason contradicts the gate");
  });

  test("never promotes a missing baseline or gated configuration to official zero", () => {
    const missing = generateOfficialInventory("/nonexistent", raw([config("", "A.ts", 3)]));
    expect(missing.entries[0]!.reference.status).toBe("inferred-unsupported");
    const gated = generateOfficialInventory("/nonexistent", raw([config("target=es5", "A(target=es5).ts", 0, "skip-unsupported-option")]));
    expect(gated.entries[0]!.configuration!.executionGate).toBe("skip-unsupported-option");
    expect((gated.entries[0]!.reference.status as string)).not.toBe("official-run-zero");
  });

  test("recognizes an executed nonzero reference without a published errors file", () => {
    const diagnostic = { pos: 0, end: 0, code: 2322, category: 1, text: "example" };
    const found = generateOfficialInventory("/nonexistent", raw([{ ...config("", "A.ts", 1), diagnostics: [diagnostic] }]));
    expect(executableEntries(found)[0]?.reference).toMatchObject({ status: "official-run-diagnostics", runnerDiagnostics: [diagnostic] });
    expect(() => generateOfficialInventory("/nonexistent", raw([{ ...config("", "A.ts", 2), diagnostics: [diagnostic] }]))).toThrow("count mismatch");
  });
});
