import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import program from "../config/evidence/ts71/embedded-config-gaps.json" with { type: "json" };
import cli from "../config/evidence/ts71/cli-typecheck-scope.json" with { type: "json" };
import pin from "../config/official-ts71-reference.json" with { type: "json" };
import rcEmbedded from "../config/evidence/ts71rc/embedded-config-gaps.json" with { type: "json" };
import rcMapper from "../config/evidence/ts71rc/content-mapper-gaps.json" with { type: "json" };
import rcCheckOrder from "../config/evidence/ts71rc/check-order-gaps.json" with { type: "json" };
import { executableEntries, verifyOfficialInventory } from "../src/official-inventory.ts";
import { verifyCliInventory } from "../scripts/official-cli-inventory.ts";
import { prepareReference } from "../scripts/reuse-official-ts71-reference.ts";
import { sha256 } from "../src/provenance.ts";

const evidence = (name: string) => gunzipSync(readFileSync(new URL(`../config/evidence/ts71/${name}.json.gz`, import.meta.url)));

test("the 97 embedded-config observations retain executable official IDs and their diagnostic evidence", () => {
  const raw = evidence("program");
  expect(sha256(raw)).toBe(pin.program.inventorySha256);
  expect(program.inventorySha256).toBe(pin.program.inventorySha256);
  expect(program.runnerCommit).toBe(pin.typescriptCommit);
  const inventory = verifyOfficialInventory(JSON.parse(raw.toString("utf8")));
  const byId = new Map(executableEntries(inventory).map((row) => [row.id, row]));
  const ids = program.cases.map((row) => row.id);
  expect(ids.length).toBe(97);
  expect(new Set(ids).size).toBe(97);
  const embedded = executableEntries(inventory).filter((row) => {
    const options = row.configuration?.runnerInput?.compilerOptions;
    return typeof options?.configFilePath === "string" && options.runExternalCode !== true;
  });
  expect([...ids].sort()).toEqual(embedded.map((row) => row.id).sort());
  expect(new Set(ids.map((id) => id.split("#")[0])).size).toBe(94);
  expect(program.cases.filter((row) => row.optionChange === "replaced-config-value")).toHaveLength(8);
  expect(program.cases.filter((row) => row.optionChange === "added-option")).toHaveLength(67);
  expect(program.cases.filter((row) => row.optionChange === "no-additional-case-options")).toHaveLength(22);
  expect(program.cases.filter((row) => row.officialDiagnosticCodes.length > 0)).toHaveLength(41);
  for (const row of program.cases) {
    expect(row.status).toBe("uncovered");
    const official = byId.get(row.id);
    const input = official?.configuration?.runnerInput;
    if (!official || !input) throw new Error(`Not an executable, captured Program ID: ${row.id}`);
    expect(input.compilerOptions.configFilePath).toBeString();
    expect(input.compilerOptions.runExternalCode).not.toBe(true);
    expect(row.officialDiagnosticCodes).toEqual((official.reference.runnerDiagnostics ?? []).map((diagnostic) => diagnostic.code));
    const directives = official.configuration!.settings;
    for (const option of [...row.optionsAdded, ...row.optionsReplaced.map(({ option }) => option)]) {
      expect(directives).toHaveProperty(option.toLowerCase());
      expect(input.compilerOptions[option]).not.toBeUndefined();
    }
    for (const { option, fromConfig, runner } of row.optionsReplaced) {
      expect(input.compilerOptions[option]).toEqual(runner);
      expect(fromConfig).not.toEqual(runner);
    }
  }
});


test("only explicitly audited CLI IDs can be marked as non-typecheck", () => {
  const raw = evidence("cli");
  expect(sha256(raw)).toBe(pin.cli.inventorySha256);
  expect(cli.inventorySha256).toBe(pin.cli.inventorySha256);
  expect(cli.runnerCommit).toBe(pin.typescriptCommit);
  const { output } = prepareReference("cli", raw);
  const inventory = verifyCliInventory(JSON.parse(output.toString("utf8")));
  const byId = new Map(inventory.records.map((row) => [row.id, row]));
  expect(byId.size).toBe(550);
  expect(new Set(cli.cases.map((row) => row.id)).size).toBe(cli.cases.length);
  const deferred = cli.cases.filter((row) => row.status === "deferred-non-typecheck");
  expect(["check", "build", "watch"].map((kind) => deferred.filter((row) => row.kind === kind).length)).toEqual([38, 7, 3]);
  expect(cli.cases.filter((row) => row.status === "typecheck")).toHaveLength(16);
  for (const row of cli.cases) {
    const entry = byId.get(row.id);
    if (!entry) throw new Error(`Unknown official CLI ID: ${row.id}`);
    expect(row.kind).toBe(entry.kind);
    expect(row.reason.length).toBeGreaterThan(0);
    expect(row.revisit.length).toBeGreaterThan(0);
    expect(row.baselineSha256).toMatch(/^[a-f0-9]{64}$/);
    if (row.status === "deferred-non-typecheck") expect(entry.edits).toBe(0);
  }
  for (const row of cli.cases.filter((row) => row.group === "list-files-only" || row.group === "color_diagnostics")) {
    expect(row.status).toBe("typecheck");
  }
  // A build followed by a clean is not the same as a clean-only invocation.
  expect(deferred.some((row) => row.id === "TestBuildClean/tsbuild/tsx_with_dts_emit")).toBe(false);
});


test("RC invocation boundaries are disjoint and retain every non-default checkOrder mode", () => {
  expect(rcEmbedded.observations).toEqual({ caseCount: 100, sourceCount: 97 });
  expect(rcMapper.observations).toEqual({ caseCount: 41, sourceCount: 31 });
  expect(rcCheckOrder.observations).toEqual({ caseCount: 134, sourceCount: 95 });
  for (const report of [rcEmbedded, rcMapper, rcCheckOrder]) {
    expect(report.release).toBe("rc");
    expect(report.runnerCommit).toBe(pin.rc.typescriptCommit);
    expect(report.inventorySha256).toBe(pin.rc.program.inventorySha256);
    expect(report.comparisonInstances).toBe(0);
    expect(report.cases.every((row) => row.status === "uncovered")).toBeTrue();
  }
  const embedded = new Set(rcEmbedded.cases.map(({ id }) => id));
  const mapper = new Set(rcMapper.cases.map(({ id }) => id));
  const checkOrder = new Set(rcCheckOrder.cases.map(({ id }) => id));
  expect([...embedded].some((id) => mapper.has(id) || checkOrder.has(id))).toBeFalse();
  expect([...mapper].some((id) => checkOrder.has(id))).toBeFalse();
  expect(Object.fromEntries(["reverse", "isolated", "typesfirst", "editorfirst"].map((order) =>
    [order, rcCheckOrder.cases.filter((row) => row.checkOrder === order).length]))).toEqual({
      reverse: 14, isolated: 12, typesfirst: 90, editorfirst: 18,
    });
});
