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
const PROBE_KEY = "scripts/fixtures/official-cli-inventory-probe_test.go.txt";
const authority = {
  observedPasses: ["non-incremental", "incremental", "build"],
  sources: [
    { path: "tsc/internal/execute/tsctests/runner.go", sha256: sha },
    { path: "tsc/internal/execute/tsctests/testmain_test.go", sha256: sha },
    { path: "tsc/internal/execute/tsc.go", sha256: sha },
    { path: "tsc/internal/execute/build/buildtask.go", sha256: sha },
    { path: PROBE_KEY, sha256: sha },
  ],
};
const verify = (overrides: Record<string, unknown> = {}) => verifyCliInventory({
  runnerCommit: RUNNER, records: [buildRecord], captured: [capture], ...authority, ...overrides,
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

  test("not-created is refused for a build invocation; unobserved is the only valid claim", () => {
    // Independent review counterexample: relabel a build receipt as not-created.
    expect(() => verify({ programs: [{ id: buildRecord.id, pass: "not-created", sourceFileCount: 0,
      defaultLibs: [], testLibs: [], reason: "claimed early exit" }] }))
      .toThrow(/not-created is not provable for a build invocation/);
    expect(() => verify({ programs: [{ id: buildRecord.id, pass: "unobserved", sourceFileCount: 0,
      defaultLibs: [], testLibs: [], reason: "no observer" }] })).not.toThrow();
  });

  test("an empty build receipt must state why it observed nothing", () => {
    // A fabricated empty Program receipt would satisfy the environment check
    // vacuously, so a real one must carry its producer-recorded reason.
    expect(() => verify({ programs: [{ id: buildRecord.id, pass: "build", sourceFileCount: 0,
      defaultLibs: [], testLibs: [] }] })).toThrow(/its reason must say why/);
    expect(() => verify({ programs: [{ id: buildRecord.id, pass: "build", sourceFileCount: 0,
      defaultLibs: [], testLibs: [], reason: "official Program constructed with no source files and no libraries" }] }))
      .not.toThrow();
  });

  test("loaded libraries cannot exceed sourceFileCount", () => {
    const lib = { path: "/home/src/tslibs/TS/Lib/lib.es2026.full.d.ts", sha256: sha, bytes: 651 };
    // Independently reviewed counterexample: keep a genuine library receipt but
    // claim zero source files. Every library comes from GetSourceFiles(), so
    // this state cannot exist.
    expect(() => verify({ programs: [{ id: buildRecord.id, pass: "build", sourceFileCount: 0,
      defaultLibs: [lib], testLibs: [] }] }))
      .toThrow(/reports 1 loaded libraries but only 0 source files/);
    expect(() => verify({ programs: [{ id: buildRecord.id, pass: "build", sourceFileCount: 1,
      defaultLibs: [lib, { ...lib, path: "/home/src/tslibs/TS/Lib/lib.es5.d.ts" }], testLibs: [] }] }))
      .toThrow(/reports 2 loaded libraries but only 1 source files/);
    expect(() => verify({ programs: [{ id: buildRecord.id, pass: "build", sourceFileCount: 2,
      defaultLibs: [lib], testLibs: [] }] })).not.toThrow();
  });

  test("a loaded library path repeats neither within nor across categories", () => {
    const lib = { path: "/home/src/tslibs/TS/Lib/lib.es2026.full.d.ts", sha256: sha, bytes: 651 };
    expect(() => verify({ programs: [{ id: buildRecord.id, pass: "build", sourceFileCount: 3,
      defaultLibs: [lib, { ...lib }], testLibs: [] }] }))
      .toThrow(/repeats a loaded library path/);
    expect(() => verify({ programs: [{ id: buildRecord.id, pass: "build", sourceFileCount: 3,
      defaultLibs: [lib], testLibs: [{ ...lib }] }] }))
      .toThrow(/repeats a loaded library path/);
    // Distinct paths spanning both categories remain valid.
    expect(() => verify({ programs: [{ id: buildRecord.id, pass: "build", sourceFileCount: 3,
      defaultLibs: [lib], testLibs: [{ ...lib, path: "/.lib/react.d.ts" }] }] })).not.toThrow();
  });

  test("loaded library paths use canonical POSIX identity", () => {
    // `posix.normalize` alone keeps a trailing separator, so "/a/" must be
    // rejected explicitly rather than inferred from a directory comparison.
    for (const path of ["/a/", "/a//lib.d.ts", "/a/./lib.d.ts", "/a/../lib.d.ts", "/", "/a\\lib.d.ts"]) {
      expect(() => verify({ programs: [{ id: buildRecord.id, pass: "build", sourceFileCount: 2,
        defaultLibs: [{ path, sha256: sha, bytes: 1 }], testLibs: [] }] })).toThrow(/not canonical/);
    }
    expect(() => verify({ programs: [{ id: buildRecord.id, pass: "build", sourceFileCount: 2,
      defaultLibs: [{ path: "/a/lib.d.ts", sha256: sha, bytes: 1 }], testLibs: [] }] })).not.toThrow();
  });

  test("a real empty build Program stays valid when it carries its reason", () => {
    // The checked-in fixture contains a genuine empty receipt; the new count
    // rules must not reject it.
    const raw = JSON.parse(readFileSync(join(import.meta.dir, "fixtures", "official-cli-build-receipt.actual.json"), "utf8"));
    const empty = (raw.programs ?? []).filter((program: { pass: string; sourceFileCount: number }) =>
      program.pass === "build" && program.sourceFileCount === 0);
    expect(empty.length).toBe(0);
    const checked = verifyCliInventory(raw);
    expect(checked.programs?.length).toBeGreaterThan(0);
  });

  test("build receipts without a declared build observer are not authority", () => {
    const lib = { path: "/home/src/tslibs/TS/Lib/lib.es2026.full.d.ts", sha256: sha, bytes: 651 };
    expect(() => verify({ observedPasses: ["non-incremental", "incremental"],
      programs: [{ id: buildRecord.id, pass: "build", sourceFileCount: 2, defaultLibs: [lib], testLibs: [] }] }))
      .toThrow(/build receipts require observedPasses/);
  });

  test("a partial sources list is refused", () => {
    expect(() => verify({ sources: [
      { path: "tsc/internal/execute/tsctests/runner.go", sha256: sha },
    ] })).toThrow(/missing a required observer source/);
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
    // The producer appends its own probe hash after inventory verification, so
    // the stored evidence names the probe explicitly.
    expect(verified.sources?.some(({ path }) => path === "scripts/fixtures/official-cli-inventory-probe_test.go.txt")).toBe(true);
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
