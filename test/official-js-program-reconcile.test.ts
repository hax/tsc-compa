import { expect, test } from "bun:test";
import { reconcileOfficialJsProgram } from "../scripts/reconcile-official-js-program.ts";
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
        inputFiles: [{ name: `${name}.ts`, sha256: hash }] } }],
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
