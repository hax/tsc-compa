import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { PROGRAM_PASSES, verifyCliInventory } from "../scripts/official-cli-inventory.ts";

const RUNNER = "3e9236361fa97a9e6c685f4833ac457ae2d8c50a";
const sha = "a".repeat(64);
const buildRecord = {
  test: "TestBuildSample", scenario: "sample", baseline: "tsbuild", id: "TestBuildSample/tsbuild/sample",
  baselineId: "tsbuild/sample", kind: "build", args: ["--b"], argsPresent: true, cwd: "/work/solution",
  edits: 0, envKeys: [], outputIsTTY: false, ignoreCase: false, windowsStyleRoot: "",
  restoration: "one-shot-build-candidate",
};
const capture = {
  test: "captured-official-cli", id: buildRecord.id, baselineId: buildRecord.baselineId, build: true,
  cwd: buildRecord.cwd, args: ["--b"],
  files: [{ path: "/work/solution/tsconfig.json", content: "{}" }],
  postFiles: [{ path: "/work/solution/tsconfig.json", content: "{}" }],
  output: "", status: 0,
};
const verify = (overrides: Record<string, unknown> = {}) => verifyCliInventory({
  runnerCommit: RUNNER, records: [buildRecord], captured: [capture], ...overrides,
});

describe("build Program receipts", () => {
  test("build is an observed pass, distinct from unobserved and not-created", () => {
    expect(PROGRAM_PASSES).toEqual(["non-incremental", "incremental", "build", "unobserved", "not-created"]);
    const lib = { path: "/home/src/tslibs/TS/Lib/lib.es2026.full.d.ts", sha256: sha, bytes: 651 };
    const verified = verify({ programs: [{ id: buildRecord.id, pass: "build", sourceFileCount: 2,
      defaultLibs: [lib], testLibs: [] }] });
    expect(verified.programs![0]).toMatchObject({ pass: "build", defaultLibs: [lib] });
  });

  test("unobserved is a gap, never read as 'no Program', and needs a reason", () => {
    expect(() => verify({ programs: [{ id: buildRecord.id, pass: "unobserved", sourceFileCount: 0,
      defaultLibs: [], testLibs: [] }] })).toThrow(/needs a reason/);
    expect(() => verify({ programs: [{ id: buildRecord.id, pass: "unobserved", sourceFileCount: 1,
      defaultLibs: [], testLibs: [], reason: "no observer" }] })).toThrow(/cannot have source files/);
    expect(() => verify({ programs: [{ id: buildRecord.id, pass: "unobserved", sourceFileCount: 0,
      defaultLibs: [{ path: "/home/src/tslibs/TS/Lib/lib.d.ts", sha256: sha, bytes: 1 }], testLibs: [], reason: "x" }] }))
      .toThrow(/cannot carry loaded libraries/);
    expect(() => verify({ programs: [
      { id: buildRecord.id, pass: "unobserved", sourceFileCount: 0, defaultLibs: [], testLibs: [], reason: "x" },
      { id: buildRecord.id, pass: "build", sourceFileCount: 1, defaultLibs: [], testLibs: [] },
    ] })).toThrow(/mix unobserved with an observed Program/);
  });

  test("multiple build Programs for one invocation stay valid and ordered", () => {
    const verified = verify({ programs: [
      { id: buildRecord.id, pass: "build", sourceFileCount: 1, defaultLibs: [], testLibs: [] },
      { id: buildRecord.id, pass: "build", sourceFileCount: 2, defaultLibs: [], testLibs: [] },
    ] });
    expect(verified.programs).toHaveLength(2);
  });

  test("observedPasses must name real observer passes", () => {
    expect(() => verify({ observedPasses: ["non-incremental", "incremental", "build"] })).not.toThrow();
    expect(() => verify({ observedPasses: ["build", "unobserved"] })).toThrow(/invalid observer pass/);
    expect(() => verify({ observedPasses: ["build", "bogus"] })).toThrow(/invalid observer pass/);
  });

  test("sources must be checkout-relative and hash-valid", () => {
    expect(() => verify({ sources: [{ path: "/abs/file.go", sha256: sha }] })).toThrow(/checkout-relative/);
    expect(() => verify({ sources: [{ path: "tsc/a.go", sha256: "nope" }] })).toThrow(/lowercase SHA-256/);
    expect(() => verify({ sources: [{ path: "tsc/a.go", sha256: sha }, { path: "tsc/a.go", sha256: sha }] }))
      .toThrow(/duplicates/);
  });
});

describe("build restoration invariants are enforced on stored evidence", () => {
  test("edits, host controls, watch argv and non-build argv are all rejected", () => {
    for (const bad of [
      { edits: 1 },
      { envKeys: ["X"] },
      { outputIsTTY: true },
      { ignoreCase: true },
      { windowsStyleRoot: "C:/" },
      { args: ["-b", "--watch"], argsPresent: true },
      { args: ["--noEmit"], argsPresent: true },
    ]) {
      expect(() => verifyCliInventory({ runnerCommit: RUNNER, records: [{ ...buildRecord, ...bad }], captured: [capture] }))
        .toThrow();
    }
  });

  test("a build capture carrying a watch argv is rejected", () => {
    expect(() => verifyCliInventory({ runnerCommit: RUNNER, records: [{ ...buildRecord, args: ["-b", "-w"] }],
      captured: [{ ...capture, args: ["-b", "-w"] }] })).toThrow(/watch/);
  });
});

describe("checked-in receipt fixture is regenerated from the pinned probe", () => {
  const fixture = JSON.parse(readFileSync(join(import.meta.dir, "fixtures", "official-cli-build-receipt.actual.json"), "utf8"));
  test("fixture validates and its probe hash matches the checked-in probe", () => {
    const verified = verifyCliInventory(fixture);
    const probe = readFileSync(join(import.meta.dir, "..", "scripts", "fixtures", "official-cli-inventory-probe_test.go.txt"));
    const probeHash = createHash("sha256").update(probe).digest("hex");
    expect(verified.sources?.some(({ path }) => path === "scripts/fixtures/official-cli-inventory-probe_test.go.txt")).toBe(false);
    expect(verified.observedPasses).toEqual(["non-incremental", "incremental", "build"]);
    // The probe file itself is pinned by the TypeScript wrapper; the fixture
    // records its own hash so consumers can compare without self-reference.
    expect(fixture.probeSha256).toBe(probeHash);
  });
  test("the fixture carries observed build Programs with their loaded libs", () => {
    const builds = (fixture.programs ?? []).filter((program: { pass: string }) => program.pass === "build");
    expect(builds.length).toBeGreaterThan(0);
    for (const program of builds) {
      expect(program.sourceFileCount).toBeGreaterThan(0);
      expect(Array.isArray(program.defaultLibs)).toBe(true);
    }
    expect((fixture.programs ?? []).some((program: { pass: string }) => program.pass === "unobserved")).toBe(true);
  });
});
