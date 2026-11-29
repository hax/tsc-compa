import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { deliverFixtureLibs } from "../scripts/fixture-lib-candidate.ts";
import { verifyCliInventory } from "../scripts/official-cli-inventory.ts";
import { plannedOfficialCliCases } from "../scripts/official-cli-suite.ts";
import { OFFICIAL_CLI_RUNNER_COMMIT } from "../src/official-cli-fixture.ts";

const REAL_TSC = join(import.meta.dir, "..", "node_modules/typescript-7-1/bin/tsc");
const CORPUS = process.env.TSC_PINNED_CORPUS ?? "/private/tmp/ts-pinned-source";
const hasFixtureSource = existsSync(join(CORPUS, "tsc/internal/execute/tsctests/sys.go")) && existsSync(REAL_TSC);
const SYNTHETIC_SHA = "7dee939514de4bde7a51760a39e2b3bfa068bfc4a2939e1dbad2bfdf2dc4662e";

const cwd = "/work/project";
const args = ["--noEmit", "src/main.ts"];
const record = { test: "TestCheck", scenario: "main", baseline: "tsc", id: "TestCheck/tsc/main", baselineId: "tsc/main", kind: "check",
  args, argsPresent: true, cwd, edits: 0, envKeys: [], outputIsTTY: false, ignoreCase: false, windowsStyleRoot: "", restoration: "one-shot-check-candidate" };
const capture = { test: "captured-official-cli", id: record.id, baselineId: record.baselineId, cwd, args,
  files: [{ path: `${cwd}/src/main.ts`, content: "export {};" }],
  output: [
    "\u001b[96msrc/main.ts\u001b[0m:\u001b[93m1\u001b[0m:\u001b[93m7\u001b[0m - \u001b[91merror\u001b[0m\u001b[90m TS2322: \u001b[0mbad.",
    "\u001b[7m1\u001b[0m x",
    "\u001b[7m \u001b[0m \u001b[91m~\u001b[0m",
    "",
    "Found 1 error in src/main.ts\u001b[90m:1\u001b[0m",
    "",
  ].join("\n"), status: 2 };

const reducedLib = { path: "/home/src/tslibs/TS/Lib/lib.es2026.full.d.ts", sha256: SYNTHETIC_SHA, bytes: 651 };

describe.skipIf(!hasFixtureSource)("fixture default-lib delivery unlocks the pinned type environment", () => {
  test("matching delivered hashes turn the reduced-lib gap into a comparable reference", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fixture-lib-suite-"));
    try {
      const delivery = deliverFixtureLibs({ nativeBinary: REAL_TSC, corpusRoot: CORPUS, directory: dir });
      expect(delivery.syntheticLibSha256).toBe(SYNTHETIC_SHA);
      const inventory = verifyCliInventory({
        runnerCommit: OFFICIAL_CLI_RUNNER_COMMIT, records: [record], captured: [capture],
        programs: [{ id: record.id, pass: "non-incremental", sourceFileCount: 2, defaultLibs: [reducedLib], testLibs: [] }],
      });
      const plain = await plannedOfficialCliCases(inventory)[0]!.reference();
      expect(plain.status).toBe("uncovered");
      if (plain.status === "uncovered") expect(plain.reason).toContain("synthetic reduced");
      const fixture = await plannedOfficialCliCases(inventory, { fixture: delivery })[0]!.reference();
      expect(fixture.status).toBe("ok");
      if (fixture.status === "ok") {
        expect(fixture.outcome.diagnostics).toMatchObject([{ file: "src/main.ts", code: 2322 }]);
        expect(fixture.outcome.rawOutput?.stdout).toBe(capture.output);
      }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test("a lib the official Program loaded but the fixture did not deliver keeps the gap", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fixture-lib-suite-missing-"));
    try {
      const delivery = deliverFixtureLibs({ nativeBinary: REAL_TSC, corpusRoot: CORPUS, directory: dir });
      const inventory = verifyCliInventory({
        runnerCommit: OFFICIAL_CLI_RUNNER_COMMIT, records: [record], captured: [capture],
        programs: [{ id: record.id, pass: "non-incremental", sourceFileCount: 3,
          defaultLibs: [reducedLib, { path: "/home/src/tslibs/TS/Lib/lib.dom.d.ts", sha256: "b".repeat(64), bytes: 12 }], testLibs: [] }],
      });
      const reference = await plannedOfficialCliCases(inventory, { fixture: delivery })[0]!.reference();
      expect(reference.status).toBe("uncovered");
      if (reference.status === "uncovered") expect(reference.reason).toContain("fixture 默认库交付未覆盖");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test("runner-only /.lib test libraries still block comparison even with default libs delivered", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fixture-lib-suite-testlib-"));
    try {
      const delivery = deliverFixtureLibs({ nativeBinary: REAL_TSC, corpusRoot: CORPUS, directory: dir });
      const inventory = verifyCliInventory({
        runnerCommit: OFFICIAL_CLI_RUNNER_COMMIT, records: [record], captured: [capture],
        programs: [{ id: record.id, pass: "non-incremental", sourceFileCount: 3, defaultLibs: [reducedLib],
          testLibs: [{ path: "/.lib/react.d.ts", sha256: SYNTHETIC_SHA, bytes: 1 }] }],
      });
      const reference = await plannedOfficialCliCases(inventory, { fixture: delivery })[0]!.reference();
      expect(reference.status).toBe("uncovered");
      if (reference.status === "uncovered") expect(reference.reason).toContain("runner-only");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test("a fixture whose delivered libs do not match the receipt hash stays uncovered", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fixture-lib-suite-hash-"));
    try {
      const delivery = deliverFixtureLibs({ nativeBinary: REAL_TSC, corpusRoot: CORPUS, directory: dir });
      const inventory = verifyCliInventory({
        runnerCommit: OFFICIAL_CLI_RUNNER_COMMIT, records: [record], captured: [capture],
        programs: [{ id: record.id, pass: "non-incremental", sourceFileCount: 2,
          defaultLibs: [{ ...reducedLib, sha256: "c".repeat(64) }], testLibs: [] }],
      });
      const reference = await plannedOfficialCliCases(inventory, { fixture: delivery })[0]!.reference();
      expect(reference.status).toBe("uncovered");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test("CLI-only workflow needs no Program enumeration when the fixture covers the full pinned lib set", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fixture-lib-suite-cli-"));
    try {
      const delivery = deliverFixtureLibs({ nativeBinary: REAL_TSC, corpusRoot: CORPUS, directory: dir });
      const inventory = verifyCliInventory({ runnerCommit: OFFICIAL_CLI_RUNNER_COMMIT, records: [record], captured: [capture] });
      const withoutFixture = await plannedOfficialCliCases(inventory)[0]!.reference();
      expect(withoutFixture.status).toBe("uncovered");
      if (withoutFixture.status === "uncovered") expect(withoutFixture.reason).toContain("没有记录 Program");
      const withFixture = await plannedOfficialCliCases(inventory, { fixture: delivery })[0]!.reference();
      expect(withFixture.status).toBe("ok");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test("captured runner-only /.lib files keep the gap when there is no Program receipt", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fixture-lib-suite-testlib-capture-"));
    try {
      const delivery = deliverFixtureLibs({ nativeBinary: REAL_TSC, corpusRoot: CORPUS, directory: dir });
      const inventory = verifyCliInventory({ runnerCommit: OFFICIAL_CLI_RUNNER_COMMIT, records: [record],
        captured: [{ ...capture, files: [...capture.files, { path: "/.lib/react.d.ts", content: "export {};" }] }] });
      const reference = await plannedOfficialCliCases(inventory, { fixture: delivery })[0]!.reference();
      expect(reference.status).toBe("uncovered");
      if (reference.status === "uncovered") expect(reference.reason).toContain("runner-only");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test("environment-only format differences are reported separately, not folded into compatibility", () => {
    const file = join(import.meta.dir, "..", "scripts", "official-cli-suite.ts");
    const source = readFileSync(file, "utf8");
    expect(source).toContain("fixture-environment.json");
    expect(source).toContain("argv 未改动，诊断语义仍按兼容档比较");
  });
});
