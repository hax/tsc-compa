import { describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { classifyEmit, parseBuildOutput } from "../scripts/official-build-suite.ts";
import { verifyCliInventory } from "../scripts/official-cli-inventory.ts";

const inventory = (captured: readonly unknown[], records: readonly unknown[]) => verifyCliInventory({
  runnerCommit: "3e9236361fa97a9e6c685f4833ac457ae2d8c50a", records, captured,
});

const buildRecord = {
  test: "TestBuildSample", scenario: "sample", baseline: "tsbuild", id: "TestBuildSample/tsbuild/sample",
  baselineId: "tsbuild/sample", kind: "build", args: ["--b"], argsPresent: true, cwd: "/work/solution",
  edits: 0, envKeys: [], outputIsTTY: false, ignoreCase: false, windowsStyleRoot: "",
  restoration: "one-shot-build-candidate",
};

const capture = {
  test: "captured-official-cli", id: buildRecord.id, baselineId: buildRecord.baselineId, build: true,
  cwd: buildRecord.cwd, args: ["--b"],
  files: [{ path: "/work/solution/tsconfig.json", content: "{}" }, { path: "/work/solution/a.ts", content: "export {};" }],
  postFiles: [
    { path: "/work/solution/tsconfig.json", content: "{}" },
    { path: "/work/solution/a.ts", content: "export {};" },
    { path: "/work/solution/a.js", content: "export {};\n" },
  ],
  output: "[HH:MM:SS AM] Projects in this build: \r\n    * tsconfig.json\r\n\r\n",
  status: 0,
};

describe("build inventory contract", () => {
  test("a one-shot build is restorable; edits still are not", () => {
    const ok = verifyCliInventory({ runnerCommit: "3e9236361fa97a9e6c685f4833ac457ae2d8c50a",
      records: [buildRecord], captured: [capture] });
    expect(ok.records[0]).toMatchObject({ kind: "build", restoration: "one-shot-build-candidate" });
    expect(() => verifyCliInventory({ runnerCommit: "3e9236361fa97a9e6c685f4833ac457ae2d8c50a",
      records: [{ ...buildRecord, edits: 1, restoration: "not-supported", reason: "edits" }], captured: [capture] }))
      .toThrow(/not a one-shot candidate/);
  });

  test("postFiles requires build=true and must not be spliced onto a check capture", () => {
    expect(() => verifyCliInventory({ runnerCommit: "3e9236361fa97a9e6c685f4833ac457ae2d8c50a",
      records: [{ ...buildRecord, kind: "check", restoration: "one-shot-check-candidate" }],
      captured: [{ ...capture, build: false }] })).toThrow(/build=true/);
    expect(() => verifyCliInventory({ runnerCommit: "3e9236361fa97a9e6c685f4833ac457ae2d8c50a",
      records: [{ ...buildRecord, kind: "watch", restoration: "not-supported", reason: "watch" }],
      captured: [capture] })).toThrow(/not a one-shot candidate/);
  });
});

describe("build emit classification", () => {
  test("buildinfo bytes are unknown, but file existence and compiler outputs are compared", () => {
    const pre = new Map([["tsconfig.json", "h1"]]);
    const expected = new Map([...pre, ["a.js", "h3"], ["tsconfig.tsbuildinfo", "old-buildinfo"],
      ["tsconfig.tsbuildinfo.readable.baseline.txt", "runner-written"]]);
    const actual = new Map([...pre, ["a.js", "h3"], ["tsconfig.tsbuildinfo", "new-buildinfo"]]);
    expect(classifyEmit(expected, actual, pre)).toMatchObject({ added: [], changed: [], missing: [],
      notComparable: ["tsconfig.tsbuildinfo"], runnerOnly: ["tsconfig.tsbuildinfo.readable.baseline.txt"], exact: null, scopedEqual: true });
    actual.delete("tsconfig.tsbuildinfo");
    expect(classifyEmit(expected, actual, pre)).toMatchObject({ missing: ["tsconfig.tsbuildinfo"], exact: false, scopedEqual: false });
  });

  test("records overwrites, deletions, missing and extra effects on existing paths", () => {
    const pre = new Map([["a.js", "before"], ["old.js", "old"]]);
    const expected = new Map([["a.js", "after"]]);
    expect(classifyEmit(expected, pre, pre)).toMatchObject({ added: ["old.js"], changed: ["a.js"], expectedDeletions: ["old.js"], actualDeletions: [], exact: false });
    expect(classifyEmit(expected, expected, pre)).toMatchObject({ added: [], changed: [], expectedDeletions: ["old.js"], actualDeletions: ["old.js"], exact: true });
    expect(classifyEmit(pre, expected, pre)).toMatchObject({ missing: ["old.js"], changed: ["a.js"], exact: false });
  });
});

test("build output verifies the official cwd and rejects hidden or out-of-project diagnostic output", () => {
  expect(parseBuildOutput("/work/solution", "/work/solution", "/work/solution/a.ts(1,2): error TS2322: expected\n"))
    .toMatchObject({ status: "ok", diagnostics: [{ file: "a.ts", line: 0, col: 1, code: 2322, message: "expected" }] });
  expect(parseBuildOutput("/work/solution", "/work/solution", "/other/a.ts(1,2): error TS2322: bad\n")).toMatchObject({ status: "unsupported" });
  expect(parseBuildOutput("/work/solution", "/work/solution", "[12:34:56 AM] error TS2322: hidden\n")).toMatchObject({ status: "unsupported" });
});

test("using a workflow-relative executable keeps explicit crash and missing build rows", () => {
  const root = mkdtempSync(join(tmpdir(), "tsc-official-build-entry-"));
  try {
    const missing = { ...buildRecord, id: "TestBuildSample/tsbuild/unrestored", edits: 1,
      restoration: "not-supported", reason: "edit replay not supported" };
    const config = inventory([{ ...capture, output: "", postFiles: capture.files }], [buildRecord, missing]);
    const configPath = join(root, "inventory.json"), output = join(root, "out.json");
    writeFileSync(configPath, JSON.stringify(config));
    mkdirSync(join(root, "bin"));
    const checker = join(root, "bin", "tsc");
    const suite = join(dirname(import.meta.path), "../scripts/official-build-suite.ts");
    for (const [body, signal, exit] of [["kill -SEGV $$", "SIGSEGV", null], ["exit 42", null, 42]] as const) {
      writeFileSync(checker, `#!/bin/sh\n${body}\n`);
      chmodSync(checker, 0o700);
      const result = spawnSync(process.execPath, [suite, configPath, "bin/tsc", output], { cwd: root, encoding: "utf8", timeout: 20_000 });
      expect(result.status).toBe(0);
      expect(JSON.parse(readFileSync(output, "utf8"))).toMatchObject({ total: 2, crashed: 1, uncovered: 1, coherentScopedMatches: 0,
        cases: [{ id: buildRecord.id, status: "crash", process: { signal, actualExit: exit } },
          { id: missing.id, status: "uncovered", reason: "edit replay not supported" }] });
    }
    const header = "a.ts(1,1): error TS2322: bad assignment";
    const continued = { ...capture, status: 1, output: `${header}\n  Retain this explanation.\n`, postFiles: capture.files };
    writeFileSync(configPath, JSON.stringify(inventory([continued], [buildRecord, missing])));
    writeFileSync(checker, `#!/bin/sh\nprintf '%s\\n' '${header}'\nexit 1\n`);
    const shortened = spawnSync(process.execPath, [suite, configPath, "bin/tsc", output], { cwd: root, encoding: "utf8", timeout: 20_000 });
    expect(shortened.status).toBe(0);
    expect(JSON.parse(readFileSync(output, "utf8"))).toMatchObject({ coherentScopedMatches: 0,
      cases: [{ diagnostics: { equal: false, expectedCount: 1, actualCount: 1 } }, { status: "uncovered" }] });
    writeFileSync(configPath, JSON.stringify(config));
    writeFileSync(checker, "#!/bin/sh\nexit 5\n");
    const rejected = spawnSync(process.execPath, [suite, configPath, "bin/tsc", output], { cwd: root, encoding: "utf8", timeout: 20_000 });
    expect(rejected.status).toBe(0);
    expect(JSON.parse(readFileSync(output, "utf8"))).toMatchObject({ crashed: 0, coherentScopedMatches: 0,
      cases: [{ id: buildRecord.id, status: "partial", process: { officialExit: 0, actualExit: 5, sameExit: false } },
        { id: missing.id, status: "uncovered" }] });
  } finally { rmSync(root, { recursive: true, force: true }); }
});
