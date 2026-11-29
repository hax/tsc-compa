import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CLI_INVENTORY_KINDS, probeEnv, summarizeCliInventory, verifyCliInventory,
  type CliInventoryEvidence,
} from "../scripts/official-cli-inventory.ts";

const record = (overrides: Record<string, unknown> = {}) => ({
  test: "TestTscComposite", scenario: "composite", baseline: "tsc", baselineId: "tsc/plain check",
  id: "TestTscComposite/tsc/plain_check",
  kind: "check", args: ["--composite", "false"], argsPresent: true, cwd: "", edits: 0, envKeys: [],
  outputIsTTY: false, ignoreCase: false, windowsStyleRoot: "",
  restoration: "one-shot-check-candidate", occurrences: 1, ...overrides,
});

const evidence = (...records: Record<string, unknown>[]): CliInventoryEvidence =>
  verifyCliInventory({ runnerCommit: "3e9236361fa97a9e6c685f4833ac457ae2d8c50a", records });

const withCaptured = (recordValue: Record<string, unknown>, captured: Record<string, unknown>): CliInventoryEvidence =>
  verifyCliInventory({ runnerCommit: "3e9236361fa97a9e6c685f4833ac457ae2d8c50a", records: [recordValue], captured: [captured] });

const capture = (recordValue: Record<string, unknown>, overrides: Record<string, unknown> = {}) => ({
  test: "captured-official-cli", id: recordValue.id, baselineId: recordValue.baselineId,
  files: [{ path: "/p/a.ts", content: "export {}" }], cwd: "/p", args: recordValue.args,
  output: "", status: 0, diagnostics: 0, ...overrides,
});

test("capture evidence must carry the same baselineId, args and effective cwd as its record", () => {
  const base = record({ id: "TestTsc/tsc/captured", baselineId: "tsc/captured", cwd: "/p" });
  expect(withCaptured(base, capture(base)).captured).toHaveLength(1);
  expect(() => withCaptured(base, capture(base, { baselineId: "tsc/other" }))).toThrow("baselineId");
  expect(() => withCaptured(base, capture(base, { args: ["--noEmit"] }))).toThrow("args do not exactly match");
  expect(() => withCaptured(base, capture(base, { cwd: "/q" }))).toThrow("cwd");
  const defaultCwd = record({ id: "TestTsc/tsc/default", baselineId: "tsc/default", cwd: "" });
  expect(withCaptured(defaultCwd, capture(defaultCwd, { cwd: "/home/src/workspaces/project" })).captured).toHaveLength(1);
  const nilArgs = record({ id: "TestTsc/tsc/nil", baselineId: "tsc/nil", cwd: "/p", args: null, argsPresent: false });
  expect(withCaptured(nilArgs, capture(nilArgs, { args: null })).captured).toHaveLength(1);
  expect(() => withCaptured(nilArgs, capture(nilArgs, { args: [] }))).toThrow("args do not exactly match");
});

test("capture evidence cannot splice another invocation's input", () => {
  const first = record({ id: "TestA/tsc/same", baselineId: "tsc/same", cwd: "/p" });
  const second = record({ id: "TestB/tsc/same", baselineId: "tsc/same", cwd: "/q" });
  expect(() => verifyCliInventory({ runnerCommit: "3e9236361fa97a9e6c685f4833ac457ae2d8c50a",
    records: [first, second], captured: [capture(first, { id: second.id })] })).toThrow("cwd");
});

test("a plain one-shot check is the only restoration candidate", () => {
  const verified = evidence(record());
  expect(verified.records[0]).toMatchObject({ kind: "check", restoration: "one-shot-check-candidate", args: ["--composite", "false"] });
  expect(summarizeCliInventory(verified)).toMatchObject({ records: 1, restorable: 1, byKind: { check: 1, build: 0, watch: 0 } });
});

test("watch and build are enumerated but never called restored", () => {
  const watch = record({ id: "TestWatch/tscWatch/watch", baselineId: "tscWatch/watch", baseline: "tscWatch", kind: "watch", args: ["--watch"], restoration: "not-supported",
    reason: "watch lifecycle is not a one-shot CLI invocation" });
  const build = record({ id: "TestBuildClean/tsbuild/build", baselineId: "tsbuild/build", baseline: "tsbuild", kind: "build", args: ["--build"], restoration: "not-supported",
    reason: "build/project runner call is enumerated from its original argv/cwd but not restored by this prototype" });
  const verified = evidence(watch, build);
  expect(verified.records.map(({ kind }) => kind)).toEqual(["watch", "build"]);
  expect(summarizeCliInventory(verified)).toMatchObject({
    records: 2, restorable: 0, byKind: { check: 0, build: 1, watch: 1 },
    byRestoration: { "one-shot-check-candidate": 0, "not-supported": 2 },
  });
  expect(() => evidence({ ...watch, restoration: "one-shot-check-candidate" })).toThrow("claims restoration for watch");
  expect(() => evidence({ ...build, restoration: "one-shot-check-candidate" })).toThrow("claims restoration for build");
});

test("edits and runner host controls are not claimed restored", () => {
  for (const recordOverride of [
    { edits: 1, restoration: "not-supported", reason: "case has edits; incremental replay is outside the one-shot CLI prototype" },
    { envKeys: ["NO_COLOR"], restoration: "not-supported", reason: "case sets environment variables; not represented by the initial one-shot fixture" },
    { outputIsTTY: true, restoration: "not-supported", reason: "case controls TTY output; not represented by the initial one-shot fixture" },
    { ignoreCase: true, restoration: "not-supported", reason: "case requests case-insensitive host; not represented by the initial one-shot fixture" },
    { windowsStyleRoot: "C:/", restoration: "not-supported", reason: "case uses a Windows-style virtual root; not represented by the initial one-shot fixture" },
  ]) {
    expect(evidence(record(recordOverride)).records[0]!.restoration).toBe("not-supported");
  }
  expect(() => evidence(record({ edits: 1 }))).toThrow("claims restoration without a plain one-shot check environment");
});

test("a stopBuildOnErrors case with nil argv is recorded as absent, not empty", () => {
  const nilArgv = record({ id: "TestBuildStop/tsbuild/nil-argv", baselineId: "tsbuild/nil-argv", baseline: "tsbuild", kind: "build", args: null, argsPresent: false,
    edits: 1, restoration: "not-supported", reason: "build case has edits" });
  expect(evidence(nilArgv).records[0]).toMatchObject({ args: null, argsPresent: false });
});

test("unrestored records need a reason; IDs and restorations are validated", () => {
  expect(() => evidence(record({ restoration: "not-supported" }))).toThrow("reason is required");
  expect(() => evidence(record({ id: "TestX/tsc/a", baselineId: "tsc/a" }), record({ id: "TestX/tsc/a", baselineId: "tsc/b" }))).toThrow("duplicate invocation ID");
  expect(evidence(record({ id: "TestX/tsc/a", baselineId: "tsc/error" }), record({ id: "TestY/tsc/a", baselineId: "tsc/error" })).records).toHaveLength(2);
  expect(() => evidence(record({ kind: "cli" }))).toThrow("kind is unknown");
  expect(() => evidence(record({ restoration: "full-list" }))).toThrow("restoration is unknown");
  expect(evidence(record({ id: "TestX/tsc/nil", baselineId: "tsc/nil", argsPresent: false, args: null, restoration: "not-supported", reason: "nil argv" })).records[0]!.args).toBeNull();
  expect(() => evidence(record({ argsPresent: true, args: null }))).toThrow("args present but args are null");
});

test("probe environment points at the pinned checkout and explicit cache roots", () => {
  const env = probeEnv("/tmp/corpus", "/tmp/out.json");
  expect(env).toMatchObject({
    GOTOOLCHAIN: "local", GOWORK: "off", PWD: "/tmp/corpus/tsc",
    TSC_CLI_INVENTORY_OUT: "/tmp/out.json",
  });
  expect(env.GOCACHE).toBeDefined();
  expect(env.GOPATH).toBeDefined();
  expect(CLI_INVENTORY_KINDS).toEqual(["check", "build", "watch"]);
});

test("a checked-in evidence sample matches the validator and summary contract", () => {
  const verified = verifyCliInventory(JSON.parse(readFileSync(join(import.meta.dir, "fixtures", "official-cli-inventory.sample.json"), "utf8")));
  expect(summarizeCliInventory(verified)).toMatchObject({
    records: 3, restorable: 1,
    byKind: { check: 2, build: 1, watch: 0 },
    byRestoration: { "one-shot-check-candidate": 1, "not-supported": 2 },
  });
});

test("shared baseline IDs remain separate invocations and are counted, not merged", () => {
  const a = record({ id: "TestA/tsc/shared", baselineId: "tsc/shared" });
  const b = record({ id: "TestB/tsc/shared", baselineId: "tsc/shared", scenario: "different" });
  const summary = summarizeCliInventory(evidence(a, b));
  expect(summary).toMatchObject({ records: 2, baselineIds: 1, sharedBaselineIds: 1, sharedInvocationDelta: 1 });
  expect(evidence(a, b).records.map(({ id }) => id)).toEqual(["TestA/tsc/shared", "TestB/tsc/shared"]);
});

test("the probe fixture targets the pinned runner entry", () => {
  const probe = readFileSync(join(import.meta.dir, "..", "scripts", "fixtures", "official-cli-inventory-probe_test.go.txt"), "utf8");
  expect(probe).toContain("func recordCliInventory(t *testing.T, test *tscInput, scenario string)");
  expect(probe).toContain("func writeCliInventory()");
  expect(probe).toContain("cliInventoryRunnerCommit = \"3e9236361fa97a9e6c685f4833ac457ae2d8c50a\"");
  expect(probe).toContain("OnNonIncrementalProgram");
  expect(probe).toContain("OnIncrementalProgram");
  expect(probe).toContain("defaultLibs");
});

test("non-incremental Program observer is wired into the pinned execute path", () => {
  const source = readFileSync(join(import.meta.dir, "..", "scripts", "official-cli-inventory.ts"), "utf8");
  expect(source).toContain("OnNonIncrementalProgram(*compiler.Program)");
  expect(source).toContain("observer.OnNonIncrementalProgram(program)");
  expect(source).toContain("OnIncrementalProgram(*compiler.Program)");
  expect(source).toContain("observer.OnIncrementalProgram(incrementalProgram.GetProgram())");
  expect(source).toContain("execute/tsc.go Program observer hook insertion failed");
});


test("Program receipts are optional but validated when present", () => {
  const base = record({ id: "TestReceipt/tsc/base", baselineId: "tsc/base" });
  const sha = "a".repeat(64);
  const receipt = (overrides: Record<string, unknown> = {}) => ({ id: base.id, pass: "non-incremental", sourceFileCount: 2,
    defaultLibs: [{ path: "/home/src/tslibs/TS/Lib/lib.d.ts", sha256: sha, bytes: 10 }], testLibs: [], ...overrides });
  const evidenceWith = (programs: unknown) => verifyCliInventory({ runnerCommit: "3e9236361fa97a9e6c685f4833ac457ae2d8c50a", records: [base], programs });
  expect(evidenceWith([receipt()]).programs).toHaveLength(1);
  expect(evidenceWith([receipt({ pass: "incremental" })]).programs![0]!.pass).toBe("incremental");
  expect(evidenceWith([receipt({ pass: "not-created", sourceFileCount: 0, defaultLibs: [], reason: "returned before Program" })]).programs).toHaveLength(1);
  expect(() => evidenceWith([receipt({ id: "missing/id" })])).toThrow("no invocation record");
  expect(() => evidenceWith([receipt({ pass: "unknown" })])).toThrow("pass is unknown");
  expect(() => evidenceWith([receipt({ defaultLibs: [{ path: "relative.d.ts", sha256: sha, bytes: 1 }] })])).toThrow("must be absolute");
  expect(() => evidenceWith([receipt({ defaultLibs: [{ path: "/p/a.d.ts", sha256: "nope", bytes: 1 }] })])).toThrow("lowercase SHA-256");
  expect(() => evidenceWith([receipt({ pass: "not-created" })])).toThrow("needs a reason");
  expect(evidenceWith(undefined).programs).toBeUndefined();
});

test("captured Program receipt fixture records the actual default-lib observation", () => {
  const raw = readFileSync(join(import.meta.dir, "fixtures", "official-cli-program-receipt.actual.json"), "utf8");
  const verified = verifyCliInventory(JSON.parse(raw));
  expect(verified.programs).toHaveLength(4);
  const byId = new Map((verified.programs ?? []).map((program) => [program.id, program]));
  expect(byId.get("TestTscCommandline/tsc/global_diagnostics_produced_during_ordinary_semantic_checking")).toMatchObject({
    pass: "non-incremental",
    defaultLibs: [{ path: "/home/src/tslibs/TS/Lib/lib.es2026.full.d.ts", bytes: 651 }],
  });
  expect(byId.get("TestForceConsistentCasingInFileNames/tsc/two_files_exist_on_disk_that_differs_only_in_casing"))
    .toMatchObject({ pass: "non-incremental", defaultLibs: [{ bytes: 651 }] });
  expect(byId.get("TestTscIgnoreConfig/tsc/specifying_files")).toMatchObject({ pass: "not-created", defaultLibs: [] });
  expect(byId.get("TestTscIncremental/tsc/serializing_composite_project")).toMatchObject({ pass: "incremental", defaultLibs: [{ bytes: 651 }] });
});
