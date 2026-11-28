import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { officialProjectCase } from "../scripts/official-project-suite.ts";
import type { OfficialInventoryEntry } from "../src/official-inventory.ts";
import { runProjectCase, type ReferenceEvidence } from "../src/project-runner.ts";
import { sha256 } from "../src/provenance.ts";

// The 13 candidate configuration rejections in Actions 46184421584 all came
// from this official runner condition. The source text and settings are small
// fixtures; the IDs are the exact plan IDs, not inferred from a cache.
const SUPPRESS_OUTPUT_PATH_IDS = [
  "conformance/jsdoc/checkJsdocOptionalParamOrder.ts",
  "conformance/jsdoc/checkJsdocParamOnVariableDeclaredFunctionExpression.ts",
  "conformance/jsdoc/checkJsdocParamTag1.ts",
  "conformance/jsdoc/checkJsdocTypeTag1.ts",
  "conformance/jsdoc/checkJsdocTypeTag2.ts",
  "conformance/jsdoc/checkJsdocTypeTagOnObjectProperty1.ts",
  "conformance/jsdoc/checkJsdocTypeTagOnObjectProperty2.ts",
  "conformance/jsdoc/checkJsdocTypedefInParamTag1.ts",
  "conformance/jsdoc/checkJsdocTypedefOnlySourceFile.ts",
  "conformance/jsdoc/jsdocParamTagTypeLiteral.ts",
  "conformance/jsdoc/jsdocTypeTag.ts",
  "conformance/jsdoc/jsdocTypeTagCast.ts",
  "conformance/salsa/malformedTags.ts",
] as const;

const SOURCE = "// @target: es2015\n// @allowJS: true\n// @suppressOutputPathCheck: true\n\n// @filename: 0.js\n// @ts-check\nfoo();\n";
const reference: ReferenceEvidence = { status: "ok", outcome: { diagnostics: [], fullText: "" } };

function entry(source: string, settings: Readonly<Record<string, string>>, text = SOURCE): OfficialInventoryEntry {
  return {
    id: `${source}#default`,
    suite: "conformance",
    source,
    sourceSha256: sha256(text),
    status: "enumerated",
    runnerSkipReason: null,
    configuration: { settings, name: "", configuredName: "0.js", executionGate: "runs", executionGateReason: null },
    reference: { status: "official-run-zero", path: null, sha256: null, reason: "fixture" },
  };
}

test("all 13 suppressOutputPathCheck instances are harness gaps before candidate execution", async () => {
  const checkout = mkdtempSync(join(tmpdir(), "tsc-official-conditions-"));
  let candidateCalls = 0;
  try {
    for (const source of SUPPRESS_OUTPUT_PATH_IDS) {
      const file = join(checkout, "tsc/testdata/tests/cases", source);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, SOURCE);
      const planned = officialProjectCase(checkout, entry(source, {
        target: "es2015", allowjs: "true", filename: "0.js", suppressoutputpathcheck: "true",
      }));
      const restoration = await planned.restore();
      expect(restoration).toMatchObject({ status: "uncovered" });
      if (restoration.status !== "uncovered") continue;
      expect(restoration.reason).toContain("suppressOutputPathCheck=true");
      expect(restoration.reason).toContain("不能作为候选配置拒绝或候选失败");
      const row = await runProjectCase(planned.id, restoration, reference, async () => {
        candidateCalls++;
        throw new Error("must not run");
      });
      expect(row.coverage).toEqual({
        result: "uncovered", stage: "input", reason: restoration.reason, restored: false, executed: false,
      });
    }
    expect(candidateCalls).toBe(0);
  } finally {
    rmSync(checkout, { recursive: true, force: true });
  }
});

test("allowNonTsExtensions is not misencoded as a CLI option", async () => {
  const checkout = mkdtempSync(join(tmpdir(), "tsc-official-conditions-"));
  let candidateCalls = 0;
  try {
    const source = "conformance/jsdoc/allowNonTs.ts";
    const file = join(checkout, "tsc/testdata/tests/cases", source);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, SOURCE);
    const planned = officialProjectCase(checkout, entry(source, {
      target: "esnext", allownontsextensions: "true",
    }));
    const restoration = await planned.restore();
    expect(restoration).toMatchObject({ status: "uncovered" });
    if (restoration.status !== "uncovered") return;
    expect(restoration.reason).toContain("allowNonTsExtensions=true");
    expect(restoration.reason).toContain("TS5025");
    const row = await runProjectCase(planned.id, restoration, reference, async () => {
      candidateCalls++;
      throw new Error("must not run");
    });
    expect(row.coverage.result).toBe("uncovered");
    expect(candidateCalls).toBe(0);
  } finally {
    rmSync(checkout, { recursive: true, force: true });
  }
});

test("a CLI-representable noCheck condition still reaches restoration", async () => {
  const checkout = mkdtempSync(join(tmpdir(), "tsc-official-conditions-"));
  try {
    const source = "compiler/noCheck.ts";
    const file = join(checkout, "tsc/testdata/tests/cases", source);
    mkdirSync(dirname(file), { recursive: true });
    const text = "// @target: es2015\n// @noCheck: true\n\n// @filename: a.ts\nexport {};\n";
    writeFileSync(file, text);
    const planned = officialProjectCase(checkout, entry(source, { target: "es2015", nocheck: "true" }, text));
    const restoration = await planned.restore();
    expect(restoration.status).toBe("ok");
    if (restoration.status !== "ok" || restoration.input.invocation.kind !== "files") return;
    expect(restoration.input.invocation.args).toContain("--nocheck");
  } finally {
    rmSync(checkout, { recursive: true, force: true });
  }
});
