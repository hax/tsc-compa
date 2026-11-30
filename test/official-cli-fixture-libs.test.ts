import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { deliverFixtureLibs, pinnedNpmNative } from "../scripts/fixture-lib-candidate.ts";
import { TscCliAdapter } from "../src/adapters/tsc-cli.ts";
import { verifyCliInventory } from "../scripts/official-cli-inventory.ts";
import { plannedOfficialCliCases } from "../scripts/official-cli-suite.ts";
import { OFFICIAL_CLI_RUNNER_COMMIT } from "../src/official-cli-fixture.ts";

const WRAPPER_TSC = join(import.meta.dir, "..", "node_modules/typescript-7-1/bin/tsc");
const REAL_TSC = pinnedNpmNative().native.path;
const CORPUS = process.env.TSC_PINNED_CORPUS ?? "/private/tmp/ts-pinned-source";
const hasFixtureSource = existsSync(join(CORPUS, "tsc/internal/execute/tsctests/sys.go")) && existsSync(WRAPPER_TSC);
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

  test("a missing Program receipt stays uncovered even with a complete fixture delivery", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fixture-lib-suite-cli-"));
    try {
      const delivery = deliverFixtureLibs({ nativeBinary: REAL_TSC, corpusRoot: CORPUS, directory: dir });
      const inventory = verifyCliInventory({ runnerCommit: OFFICIAL_CLI_RUNNER_COMMIT, records: [record], captured: [capture] });
      const withoutFixture = await plannedOfficialCliCases(inventory)[0]!.reference();
      expect(withoutFixture.status).toBe("uncovered");
      if (withoutFixture.status === "uncovered") expect(withoutFixture.reason).toContain("没有记录 Program");
      // A fixture only supplies the default libraries; it cannot prove which
      // execution path produced the captured reference (incremental included).
      const withFixture = await plannedOfficialCliCases(inventory, { fixture: delivery })[0]!.reference();
      expect(withFixture.status).toBe("uncovered");
      if (withFixture.status === "uncovered") expect(withFixture.reason).toContain("没有记录 Program");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test("a runner-only /.lib file inside the capture stays an input gap, never a candidate diff", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fixture-lib-suite-testlib-capture-"));
    try {
      const delivery = deliverFixtureLibs({ nativeBinary: REAL_TSC, corpusRoot: CORPUS, directory: dir });
      const inventory = verifyCliInventory({ runnerCommit: OFFICIAL_CLI_RUNNER_COMMIT, records: [record],
        captured: [{ ...capture, files: [...capture.files, { path: "/.lib/react.d.ts", content: "export {};" }] }],
        programs: [{ id: record.id, pass: "non-incremental", sourceFileCount: 2, defaultLibs: [reducedLib], testLibs: [] }] });
      const [entry] = plannedOfficialCliCases(inventory, { fixture: delivery });
      const restoration = await entry!.restore();
      expect(restoration.status).toBe("uncovered");
      if (restoration.status === "uncovered") expect(restoration.reason).toContain("runner-provided library path");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test("format differences record observed bytes only, never an inferred TTY", () => {
    const file = join(import.meta.dir, "..", "scripts", "official-cli-suite.ts");
    const source = readFileSync(file, "utf8");
    expect(source).toContain("observed-output.json");
    expect(source).toContain("ansiObserved");
    expect(source).toContain("不推断 TTY");
    expect(source.includes("outputIsTTY: officialPretty")).toBe(false);
  });
});

describe.skipIf(!hasFixtureSource)("adapter binding to the fixture binary", () => {
  test("an unrelated bin is refused; the fixture bin is what runs and is reported", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fixture-lib-adapter-"));
    try {
      const delivery = deliverFixtureLibs({ nativeBinary: REAL_TSC, corpusRoot: CORPUS, directory: dir });
      const binding = {
        bin: delivery.bin, copiedSha256: delivery.manifest.native.copiedSha256,
        manifestSha256: delivery.manifest.manifestSha256, syntheticLibSha256: delivery.syntheticLibSha256,
        delivered: delivery.manifest.delivered.length, sourceNativeSha256: delivery.manifest.native.sourceSha256,
        wrapperPath: delivery.wrapper.path, wrapperSha256: delivery.wrapper.sha256, wrapperVersion: delivery.wrapper.version,
      };
      // The pinned npm wrapper is accepted as the named candidate, but the
      // adapter must switch execution to the delivery native binary.
      const viaWrapper = new TscCliAdapter({ bin: WRAPPER_TSC, fixture: binding });
      expect(viaWrapper.executedBin).toBe(realpathSync(delivery.bin));
      // Any other executable path must be refused.
      expect(() => new TscCliAdapter({ bin: process.execPath, fixture: binding })).toThrow(/要求执行/);
      const adapter = new TscCliAdapter({ bin: delivery.bin, fixture: binding });
      expect(adapter.executedBin).toBe(realpathSync(delivery.bin));
      expect(adapter.toolIdentity).toMatchObject({
        path: delivery.wrapper.path, sha256: delivery.wrapper.sha256,
        native: { path: realpathSync(delivery.bin), sha256: delivery.manifest.native.copiedSha256 },
        fixtureLibs: { manifestSha256: delivery.manifest.manifestSha256, syntheticLibSha256: delivery.syntheticLibSha256 },
      });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test("tampered fixture bin or wrapper identity is refused at bind time", () => {
    const dir = mkdtempSync(join(tmpdir(), "fixture-lib-adapter-tamper-"));
    try {
      const delivery = deliverFixtureLibs({ nativeBinary: REAL_TSC, corpusRoot: CORPUS, directory: dir });
      const binding = {
        bin: delivery.bin, copiedSha256: delivery.manifest.native.copiedSha256,
        manifestSha256: delivery.manifest.manifestSha256, syntheticLibSha256: delivery.syntheticLibSha256,
        delivered: delivery.manifest.delivered.length, sourceNativeSha256: delivery.manifest.native.sourceSha256,
        wrapperPath: delivery.wrapper.path, wrapperSha256: delivery.wrapper.sha256, wrapperVersion: delivery.wrapper.version,
      };
      expect(() => new TscCliAdapter({ bin: delivery.bin,
        fixture: { ...binding, copiedSha256: "d".repeat(64) } })).toThrow(/哈希/);
      expect(() => new TscCliAdapter({ bin: delivery.bin,
        fixture: { ...binding, sourceNativeSha256: "e".repeat(64) } })).toThrow(/哈希/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
