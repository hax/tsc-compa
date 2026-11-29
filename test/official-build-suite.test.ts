import { describe, expect, test } from "bun:test";
import { classifyEmit } from "../scripts/official-build-suite.ts";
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
  test("compares emitted files but never tsbuildinfo or runner-written baselines", () => {
    const pre = new Map([["tsconfig.json", "h1"], ["a.ts", "h2"]]);
    const expected = new Map([
      ["a.js", "h3"],
      ["tsconfig.tsbuildinfo", "expected-buildinfo"],
      ["old/tsconfig.tsbuildinfo.readable.baseline.txt", "runner-written"],
    ]);
    const actual = new Map([
      ["a.js", "h3"],
      ["tsconfig.tsbuildinfo", "actual-buildinfo"],
      ["new.tsbuildinfo", "x"],
    ]);
    const result = classifyEmit(expected, actual, pre);
    expect(result).toMatchObject({ added: [], changed: [], missing: [] });
    expect([...result.notComparable].sort()).toEqual([
      "new.tsbuildinfo", "old/tsconfig.tsbuildinfo.readable.baseline.txt", "tsconfig.tsbuildinfo",
    ]);
  });

  test("a missing or changed real artifact fails the emit axis", () => {
    const pre = new Map([["tsconfig.json", "h1"]]);
    expect(classifyEmit(new Map([["a.js", "h3"]]), new Map(), pre)).toMatchObject({ missing: ["a.js"] });
    expect(classifyEmit(new Map([["a.js", "h3"]]), new Map([["a.js", "h4"]]), pre)).toMatchObject({ changed: ["a.js"] });
    expect(classifyEmit(new Map(), new Map([["extra.js", "h5"]]), pre)).toMatchObject({ added: ["extra.js"] });
  });
});
