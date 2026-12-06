import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import {
  OFFICIAL_REFERENCE_ROOT, executableEntries, inventoryConfigurationOf, inventoryCoverageGaps,
  verifyOfficialInventory, type OfficialInventory,
} from "../src/official-inventory.ts";
import { generateOfficialInventory, officialInventoryProjectionHashes, rawProbe } from "../scripts/official-inventory.ts";
import { sha256 } from "../src/provenance.ts";
import lock from "../config/official-ts71-reference.json" with { type: "json" };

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
  test("automatic release selection accepts only a known commit and keeps explicit release checks", () => {
    const inventory = generateOfficialInventory("/nonexistent", raw([config("", "A.ts", 0)]));
    expect(verifyOfficialInventory(inventory).authority.runnerCommit).toBe("3e9236361fa97a9e6c685f4833ac457ae2d8c50a");
    const unknown = structuredClone(inventory);
    unknown.authority.runnerCommit = "0".repeat(40);
    expect(() => verifyOfficialInventory(unknown)).toThrow("Unknown official runner commit");
    const rc = structuredClone(inventory);
    rc.authority.runnerCommit = "75280642094620aaa7fa01077be1f456d0178655";
    expect(() => verifyOfficialInventory(rc)).toThrow("pinned rc package");
  });
});


describe("RC official inventory evidence", () => {
  const compressed = (name: string) => readFileSync(new URL(`../config/evidence/ts71rc/${name}`, import.meta.url));
  const verifiedBytes = () => gunzipSync(compressed("program.json.gz"), { maxOutputLength: 64 * 1024 * 1024 });
  const rawBytes = () => gunzipSync(compressed("program-probe.json.gz"), { maxOutputLength: 64 * 1024 * 1024 });
  const verified = () => verifyOfficialInventory(JSON.parse(verifiedBytes().toString("utf8")), "rc");

  test("locks the local raw and verified bytes and reproduces the M10 projections", () => {
    expect(sha256(verifiedBytes())).toBe(lock.rc.program.inventorySha256);
    expect(sha256(rawBytes())).toBe(lock.rc.program.rawInventorySha256);
    expect(sha256(compressed("program.json.gz"))).toBe(lock.rc.program.compressedSha256);
    expect(sha256(compressed("program-probe.json.gz"))).toBe(lock.rc.program.rawCompressedSha256);
    expect(sha256(readFileSync(new URL("../scripts/fixtures/official-inventory-probe_test.go.txt", import.meta.url))))
      .toBe(lock.rc.program.probeSha256);
    expect(lock.rc.provenance.kind).toBe("local-official-go-runner");
    expect(lock.rc.provenance.actionsRun).toBeNull();
    expect(lock.rc.program).not.toHaveProperty("run");
    expect(lock.rc.program).not.toHaveProperty("artifact");

    const inventory = verified();
    expect(inventory.summary).toEqual({ enumeratedSources: 13159, runnerSkippedSources: 42,
      enumeratedInstances: 15839, executionGatedInstances: 1721, entries: 15881 });
    expect(inventory.authority.categories.map(({ name, enumeratedInstances, executionGatedInstances }) =>
      [name, enumeratedInstances - executionGatedInstances])).toEqual([["compiler", 7459], ["conformance", 6659]]);
    const projection = officialInventoryProjectionHashes(inventory);
    expect(projection.executableIds).toHaveLength(14118);
    expect(projection.executableIdsSha256).toBe("12fe9697f8693c32a7117f675846e7b135d0e22b0224e7180dbe9ab4ba51d99b");
    expect(projection.exclusionsSha256).toBe("209737dc3b76f361966b18fb3916a0a43bdb7aa3fd0708003a041b32e6acefc3");
    expect(verifyOfficialInventory(JSON.parse(verifiedBytes().toString("utf8"))).authority.runnerCommit).toBe(lock.rc.typescriptCommit);
    expect(() => verifyOfficialInventory(JSON.parse(verifiedBytes().toString("utf8")), "beta")).toThrow("pinned beta commit");
  });

  test("retains every raw stable ID, runner exclusion, Program input and diagnostic observation", () => {
    const raw = rawProbe(JSON.parse(rawBytes().toString("utf8")), "rc");
    const inventory = verified();
    const expectedIds = raw.records.flatMap((record) => record.runnerStatus === "skipped-by-runner"
      ? [`${record.source}#runner-skip`]
      : record.configurations.map((configuration) => `${record.source}#${configuration.name || "default"}`));
    expect(inventory.entries.map(({ id }) => id)).toEqual([...expectedIds].sort());
    const byId = new Map(inventory.entries.map((entry) => [entry.id, entry]));
    for (const record of raw.records) {
      if (record.runnerStatus === "skipped-by-runner") {
        expect(byId.get(`${record.source}#runner-skip`)).toMatchObject({
          sourceSha256: record.sourceSha256, runnerSkipReason: record.runnerSkip, configuration: null,
        });
        continue;
      }
      for (const configuration of record.configurations) {
        const entry = byId.get(`${record.source}#${configuration.name || "default"}`);
        expect(entry).toBeDefined();
        expect(entry!.sourceSha256).toBe(record.sourceSha256);
        expect(entry!.configuration?.settings).toEqual(configuration.options);
        expect(entry!.configuration?.runnerInput).toEqual(configuration.runnerInput);
        expect(entry!.reference.runnerDiagnosticCount).toBe(configuration.diagnosticCount);
        if (configuration.diagnostics !== undefined) expect(entry!.reference.runnerDiagnostics).toEqual(configuration.diagnostics);
      }
    }
  });

  for (const [file, key, cases, sources] of [
    ["embedded-config-gaps.json", "embeddedConfig", 100, 97],
    ["content-mapper-gaps.json", "contentMapper", 41, 31],
    ["check-order-gaps.json", "checkOrder", 134, 95],
  ] as const) {
    test(`${key} preserves only RC invocation gaps, never comparisons`, () => {
      const bytes = readFileSync(new URL(`../config/evidence/ts71rc/${file}`, import.meta.url));
      expect(sha256(bytes)).toBe(lock.rc.program[key].sha256);
      const report = JSON.parse(bytes.toString("utf8"));
      expect(report).toMatchObject({ release: "rc", runnerCommit: lock.rc.typescriptCommit,
        inventorySha256: lock.rc.program.inventorySha256, comparisonInstances: 0,
        observations: { caseCount: cases, sourceCount: sources } });
      expect(report.cases).toHaveLength(cases);
      expect(new Set(report.cases.map((row: { id: string }) => row.id)).size).toBe(cases);
      const executable = new Map(verified().entries.filter((entry) => entry.configuration?.executionGate === "runs")
        .map((entry) => [entry.id, entry]));
      for (const row of report.cases) {
        const entry = executable.get(row.id);
        expect(entry).toBeDefined();
        expect(row.status).toBe("uncovered");
        expect(row.rootFiles).toEqual(entry!.configuration!.runnerInput!.rootFiles);
        expect(row.compilerOptions).toEqual(entry!.configuration!.runnerInput!.compilerOptions);
        expect(row.officialDiagnosticCodes).toEqual((entry!.reference.runnerDiagnostics ?? []).map(({ code }) => code));
        expect(row.reference).toEqual({ status: entry!.reference.status, path: entry!.reference.path,
          sha256: entry!.reference.sha256, runnerDiagnosticCount: entry!.reference.runnerDiagnosticCount ?? null });
        if (key === "embeddedConfig") expect(row.compilerOptions.configFilePath).toBeString();
        if (key === "contentMapper") expect(row.compilerOptions.runExternalCode).toBe(true);
        if (key === "checkOrder") {
          expect(entry!.configuration!.settings.checkorder?.toLowerCase()).not.toBe("default");
          expect(row.checkOrder).toBe(entry!.configuration!.settings.checkorder);
        }
      }
    });
  }

  const checkout = process.env.TSC_TS71_RC_CHECKOUT;
  test.skipIf(!checkout)("raw Go evidence regenerates the exact verified RC inventory", () => {
    const raw = rawProbe(JSON.parse(rawBytes().toString("utf8")), "rc");
    const regenerated = generateOfficialInventory(checkout!, raw, "rc");
    expect(`${JSON.stringify(regenerated, null, 2)}\n`).toBe(verifiedBytes().toString("utf8"));
  }, 30_000);
});
