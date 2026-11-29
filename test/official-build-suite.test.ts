import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { verifyCliInventory } from "../scripts/official-cli-inventory.ts";

const PARSER = join(import.meta.dir, "..", "scripts", "official-build-suite.ts");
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

describe.skipIf(!existsSync(PARSER))("build replay tape", () => {
  test("emitted files compare per category; tsbuildinfo is recorded as not comparable", async () => {
    // The suite exports nothing (CLI entrypoint); assert its contract by running
    // it against a real one-project build with a fake bin that emits files.
    const dir = mkdtempSync(join(tmpdir(), "build-suite-"));
    const bin = join(dir, "fake-build");
    writeFileSync(bin, `#!/bin/sh\nprintf 'export {};\\n' > a.js\nprintf '{"version":"x"}' > tsconfig.tsbuildinfo\n`);
    chmodSync(bin, 0o755);
    const inv = join(dir, "inventory.json");
    writeFileSync(inv, JSON.stringify({ runnerCommit: "3e9236361fa97a9e6c685f4833ac457ae2d8c50a",
      records: [buildRecord], captured: [{ ...capture, postFiles: [
        { path: "/work/solution/tsconfig.json", content: "{}" },
        { path: "/work/solution/a.ts", content: "export {};" },
        { path: "/work/solution/a.js", content: "export {};\n" },
        { path: "/work/solution/tsconfig.tsbuildinfo", content: "anything" },
      ], output: "" }] }));
    const out = join(dir, "replay.json");
    const proc = Bun.spawnSync({ cmd: [process.execPath, PARSER, inv, bin, out], cwd: join(import.meta.dir, ".."),
      stdout: "pipe", stderr: "pipe" });
    expect(proc.exitCode).toBe(0);
    const result = JSON.parse(await Bun.file(out).text());
    expect({ status: result.cases[0].status, reason: result.cases[0].reason }).toMatchObject({ status: "compared" });
    expect(result.cases[0].emit).toMatchObject({ added: [], changed: [], missing: [], exact: true });
    expect(result.cases[0].emit.notComparable).toContain("tsconfig.tsbuildinfo");
    rmSync(dir, { recursive: true, force: true });
  });
});
