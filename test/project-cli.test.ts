import { chmodSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import type { ProjectFile, ProjectInput } from "../src/project-input.ts";
import { materializeProjectInput } from "../src/project-input.ts";
import { isConfigurationRejection, projectInvocationArgv, runProjectCli } from "../src/adapters/project-cli.ts";
import { TscCliAdapter, tscPartialProjectParse, tscProjectParse } from "../src/adapters/tsc-cli.ts";
import { CheckerCliAdapter } from "../src/adapters/checker-cli.ts";
import { CliAdapter } from "../src/adapters/cli.ts";
import { BunCheckAdapter, bunProjectParse } from "../src/adapters/bun-check.ts";
import { runProjectCase } from "../src/project-runner.ts";
import { parsePlainDiagnostics } from "../src/adapters/plain-diagnostics.ts";

const REAL_TSC = join(import.meta.dir, "..", "node_modules/typescript-7-1/bin/tsc");
const BUN = process.env.BUN_CHECK_BIN;

const input = (files: ProjectFile[], invocation: ProjectInput["invocation"] = { kind: "project", configPath: "tsconfig.json" }, cwd = "."): ProjectInput => ({
  files, cwd, invocation,
});

function project(files: ProjectFile[], config = '{"compilerOptions":{"strict":true,"noEmit":true}}'): ProjectFile[] {
  return [{ path: "tsconfig.json", text: `${config}\n` }, ...files];
}

function fakeBin(body: string): string {
  const dir = mkdtempSync(join(tmpdir(), "tsc-project-bin-"));
  const bin = join(dir, "checker");
  writeFileSync(bin, `#!/bin/sh\n${body}\n`);
  chmodSync(bin, 0o755);
  return bin;
}

function withMaterialized<T>(files: ProjectFile[], fn: (materialized: ReturnType<typeof materializeProjectInput>, root: string) => T): T {
  const root = mkdtempSync(join(tmpdir(), "tsc-project-root-"));
  try { return fn(materializeProjectInput(root, input(files)), root); }
  finally { rmSync(root, { recursive: true, force: true }); }
}

describe("shared project-input materialization", () => {
  test("explicit cwd '.' resolves to the project root and files/links stay inside", () => {
    withMaterialized([
      { path: "repo/tsconfig.json", text: "{}" },
      { path: "repo/src/a.ts", text: "export const a = 1;\n" },
      { path: "repo/link", kind: "symlink", target: "src" },
    ], (m, root) => {
      expect(m.cwd).toBe(root);
      expect(m.files).toEqual([join(root, "repo/tsconfig.json"), join(root, "repo/src/a.ts")]);
      expect(m.symlinks).toEqual([{ path: "repo/link", target: "src", lexicalTarget: "repo/src" }]);
    });
  });

  test("nested invocation cwd and config/file paths are absolute", () => {
    withMaterialized([
      { path: "repo/tsconfig.json", text: "{}" },
      { path: "repo/src/a.ts", text: "" },
    ], (m, root) => {
      const nestedRoot = join(root, "second");
      const nested = materializeProjectInput(nestedRoot, input(
        [{ path: "repo/tsconfig.json", text: "{}" }, { path: "repo/src/a.ts", text: "" }],
        { kind: "project", configPath: "repo/tsconfig.json" },
        "repo",
      ));
      expect(nested.cwd).toBe(join(nestedRoot, "repo"));
      expect(nested.invocation).toEqual({ kind: "project", configPath: join(nestedRoot, "repo/tsconfig.json") });
      expect(m.invocation).toEqual({ kind: "project", configPath: join(root, "tsconfig.json") });
    });
  });

  test("files invocation preserves args verbatim and materializes entry files absolutely", () => {
    withMaterialized([{ path: "repo/a.ts", text: "" }], (m, root) => {
      const materialized = materializeProjectInput(join(root, "second"), input(
        [{ path: "repo/a.ts", text: "" }],
        { kind: "files", files: ["repo/a.ts"], args: ["--strict", "../literal.ts"] },
        "repo",
      ));
      expect(materialized.invocation).toEqual({
        kind: "files", args: ["--strict", "../literal.ts"], files: [join(root, "second/repo/a.ts")],
      });
      expect(projectInvocationArgv(materialized)).toEqual(["--strict", "../literal.ts", join(root, "second/repo/a.ts")]);
    });
  });

  test("escaping and absolute paths are rejected by the shared validator", () => {
    for (const files of [
      [{ path: "../a.ts", text: "" }],
      [{ path: "/tmp/a.ts", text: "" }],
      [{ path: "C:\\tmp\\a.ts", text: "" }],
      [{ path: "alias", kind: "symlink" as const, target: "/tmp/outside" }],
    ] satisfies ProjectFile[][]) {
      const root = mkdtempSync(join(tmpdir(), "tsc-project-root-"));
      try { expect(() => materializeProjectInput(root, input(files))).toThrow(); }
      finally { rmSync(root, { recursive: true, force: true }); }
    }
  });
});

describe("shared output parsing", () => {
  test("preserveProject keeps positioned and bare diagnostics in original order", () => {
    const parsed = parsePlainDiagnostics("/tmp/project", "/tmp/project", [
      "error TS2209: The project root is ambiguous.",
      "a.ts(1,7): error TS2322: bad",
      "tsconfig.json(1,1): error TS5023: unknown option",
    ].join("\n"), { preserveProject: true });
    expect(parsed.projectDiagnostics?.map((d) => [d.code, d.location, d.file, d.line, d.col])).toEqual([
      [2209, null, undefined, undefined, undefined],
      [2322, undefined, "a.ts", 0, 6],
      [5023, undefined, "tsconfig.json", 0, 0],
    ]);
    expect(parsed.diagnostics).toHaveLength(2);
    expect(parsed.unpositioned).toHaveLength(1);
  });

  test("tsc project parse keeps global TS2209 as comparable evidence, not crash", () => {
    const outcome = tscProjectParse("/tmp/project", "/tmp/project", "error TS2209: ambiguous root\n", "", 1);
    expect(outcome).toMatchObject({
      status: "ok", diagnostics: [{ code: 2209, location: null, severity: "error" }],
    });
  });

  test("configuration rejection is tagged only when all bare diagnostics are trusted rejection codes", () => {
    expect(tscProjectParse("/tmp/project", "/tmp/project", "error TS6046: bad module\n", "", 1))
      .toMatchObject({ status: "ok", disposition: "configuration-rejected" });
    expect(isConfigurationRejection({ code: 6046 })).toBe(true);
    expect(isConfigurationRejection({ code: 1005 })).toBe(false);
    expect(tscProjectParse("/tmp/project", "/tmp/project", "nothing useful\n", "", 0))
      .toMatchObject({ status: "skip" });
  });

  test("mixed outside/message/suggestion/unknown output is not silently accepted as ok", () => {
    const outside = tscProjectParse("/tmp/project", "/tmp/project",
      "/tmp/outside/lib.d.ts(1,1): error TS2314: outside\na.ts(1,7): error TS2322: inside\n", "", 2);
    expect(outside).toMatchObject({ status: "skip", diagnostics: [{ file: "a.ts", code: 2322 }] });
    expect(outside.status === "skip" ? outside.reason : "").toContain("项目目录外");

    const suggestion = tscProjectParse("/tmp/project", "/tmp/project",
      "a.ts(1,7): suggestion TS80001: advisory\n", "", 0);
    expect(suggestion.status).toBe("skip");

    const unknown = tscProjectParse("/tmp/project", "/tmp/project",
      "a.ts(1,7): error TS2322: inside\nconsole debug line\n", "", 0);
    expect(unknown).toMatchObject({ status: "skip", diagnostics: [{ code: 2322 }] });
    expect(unknown.status === "skip" ? unknown.reason : "").toContain("无法分类");
  });

  test("positioned configuration rejection TS5023 is tagged as a configuration rejection", () => {
    const outcome = tscProjectParse("/tmp/project", "/tmp/project",
      "tsconfig.json(1,1): error TS5023: Unknown compiler option.\n", "", 2);
    expect(outcome).toMatchObject({ status: "ok", disposition: "configuration-rejected",
      diagnostics: [{ file: "tsconfig.json", code: 5023 }] });
  });

  test("partial timeout parsing retains complete blocks and ignores a truncated trailing line", () => {
    const partial = tscPartialProjectParse("/tmp/project", "/tmp/project", "error TS2209: ambiguous\na.ts(1,7): error TS2322: bad\n", "");
    expect(partial).toMatchObject({ status: "ok", diagnostics: [{ code: 2209 }, { code: 2322 }] });
    const truncated = tscPartialProjectParse("/tmp/project", "/tmp/project", "error TS2209: ambiguous\na.ts(1,7): error TS2322: trunc", "");
    expect(truncated).toMatchObject({ status: "ok", diagnostics: [{ code: 2209 }] });
    expect(tscPartialProjectParse("/tmp/project", "/tmp/project", "a.ts(1,7): error TS2322: trunc", "")).toMatchObject({ status: "skip" });
  });
});

describe("runProjectCli evidence and lifecycle", () => {
  test("materialized root matches the physical cwd a real CLI prints (macOS /var alias)", async () => {
    let observedRoot: string | undefined;
    let observedCwd: string | undefined;
    const outcome = await runProjectCli("alias", input([{ path: "a.ts", text: "export {};" }]), {
      invocation: () => ({ args: [process.execPath, "-e", "console.log(process.cwd())"], timeoutMs: 5_000, lastNormalExit: 0 }),
      parse: (root, cwd, stdout) => {
        observedRoot = root;
        observedCwd = cwd;
        expect(realpathSync(root)).toBe(root);
        expect(stdout.trim()).toBe(root);
        return { status: "ok", diagnostics: [], fullText: "" };
      },
    });
    expect(outcome.status).toBe("ok");
    expect(observedRoot).toBeDefined();
    expect(observedCwd).toBe(observedRoot);
  });

  test("materialization failure skips without executing; parser throw is an executed harness gap", async () => {
    let parsed = false;
    const bad = await runProjectCli("bad", input([{ path: "../escape.ts", text: "" }]), {
      invocation: () => ({ args: [process.execPath], timeoutMs: 1_000, lastNormalExit: 1 }),
      parse: () => { parsed = true; return { status: "ok", diagnostics: [] }; },
    });
    expect(bad).toMatchObject({ status: "skip", executed: false, diagnostics: [] });
    expect(parsed).toBe(false);

    const gap = await runProjectCli("gap", input([{ path: "a.ts", text: "" }]), {
      invocation: () => ({ args: [process.execPath, "-e", "process.exit(0)"], timeoutMs: 2_000, lastNormalExit: 1 }),
      parse: () => { throw new Error("parser bug"); },
    });
    expect(gap).toMatchObject({ status: "skip", executed: true, rawOutput: { stdout: "", stderr: "" } });
  });

  test("a missing post-run receipt preserves diagnostics and does not count as a crash", () => {
    const outcome = runProjectCli("receipt", input([{ path: "a.ts", text: "export {};" }]), {
      invocation: () => ({ args: [process.execPath, "-e", ""], timeoutMs: 5_000, lastNormalExit: 2 }),
      parse: () => ({ status: "ok", diagnostics: [{ code: 2209, location: null }] }),
      verifyCompletion: () => { throw new Error("state not written"); },
    });
    expect(outcome).toMatchObject({ status: "skip", executed: true, diagnostics: [{ code: 2209 }],
      preparedInvocation: { executable: process.execPath },
      skipReason: expect.stringContaining("state not written") });
  });

  test("launch failure skips with executed:false; completed run parses output", async () => {
    const missing = await runProjectCli("missing", input([{ path: "a.ts", text: "" }]), {
      invocation: () => ({ args: ["/definitely/missing/checker"], timeoutMs: 1_000, lastNormalExit: 1 }),
      parse: () => ({ status: "ok", diagnostics: [] }),
    });
    expect(missing).toMatchObject({ status: "skip", executed: false, exitCode: null, diagnostics: [] });
    const ok = await runProjectCli("ok", input([{ path: "a.ts", text: "" }]), {
      invocation: () => ({ args: [process.execPath, "-e", "console.log('clean')"], timeoutMs: 2_000, lastNormalExit: 1 }),
      parse: (_root, _cwd, stdout) => ({ status: "ok", diagnostics: [], fullText: "", checkMs: stdout.trim() === "clean" ? 1 : 2 }),
    });
    expect(ok).toMatchObject({ status: "ok", diagnostics: [], fullText: "", checkMs: 1, exitCode: 0, rawOutput: { stdout: "clean\n" } });
  });

  test("unhandled abnormal exits stay crash; deadline keeps process evidence", async () => {
    const abnormal = await runProjectCli("abnormal", input([{ path: "a.ts", text: "" }]), {
      invocation: () => ({ args: [process.execPath, "-e", "process.exit(42)"], timeoutMs: 2_000, lastNormalExit: 2 }),
      parse: () => ({ status: "ok", diagnostics: [] }),
    });
    expect(abnormal).toMatchObject({ status: "crash", exitCode: 42, processFailure: { kind: "exit", exitCode: 42 } });

    for (const trap of ["exit 0", ""]) {
      const bin = fakeBin(`trap '${trap}' TERM\nprintf 'ready\\n'\nSECONDS=0\nwhile [ "$SECONDS" -lt 4 ]; do :; done`);
      try {
        const outcome = await runProjectCli("timeout", input([{ path: "a.ts", text: "" }]), {
          invocation: () => ({ args: [bin], timeoutMs: 120, lastNormalExit: 1 }),
          parse: () => ({ status: "ok", diagnostics: [] }),
          parsePartial: () => ({ status: "ok", diagnostics: [{ code: 2322, severity: "error", file: "a.ts", line: 0, col: 6 }] }),
        });
        expect(outcome).toMatchObject({ status: "timeout", exitCode: null, processFailure: { kind: "deadline" },
          diagnostics: [{ code: 2322 }] });
      } finally { rmSync(join(bin, ".."), { recursive: true, force: true }); }
    }
  });
});

describe("project checkers", () => {
  test("TscCliAdapter.checkProject runs the original config with real diagnostics", async () => {
    const { TscCliAdapter } = await import("../src/adapters/tsc-cli.ts");
    const outcome = await new TscCliAdapter({ bin: REAL_TSC }).checkProject("config", input(project([
      { path: "src/a.ts", text: 'const x: number = "s";\nexport {};\n' },
    ])));
    expect(outcome).toMatchObject({ status: "ok", exitCode: 2 });
    expect(outcome.diagnostics).toMatchObject([{ file: "src/a.ts", line: 0, col: 6, code: 2322, severity: "error" }]);
    expect(outcome.fullText).toContain("src/a.ts(1,7): error TS2322");
    expect(outcome.rawOutput?.stdout).toContain("TS2322");
  });

  test("TscCliAdapter.checkProject preserves a real CLI config rejection", async () => {
    const { TscCliAdapter } = await import("../src/adapters/tsc-cli.ts");
    const outcome = await new TscCliAdapter({ bin: REAL_TSC }).checkProject("config-error", input(
      project([{ path: "src/a.ts", text: "export {};\n" }]),
      { kind: "cli", args: ["--module", "not-a-module"] },
    ));
    expect(outcome).toMatchObject({ status: "ok", disposition: "configuration-rejected" });
    expect(outcome.diagnostics.some((d) => d.code === 6046 && d.location === null)).toBe(true);
    expect(`${outcome.rawOutput?.stdout}${outcome.rawOutput?.stderr}`).toContain("TS6046");
  });

  test("BunCheckAdapter.checkProject uses the pinned env binary or skips with reason", async () => {
    if (BUN === undefined) {
      console.error("BUN_CHECK_BIN 未设置：跳过真实 Bun 项目检查（仍运行 Bun 适配器的合成测试）");
      return;
    }
    const { BunCheckAdapter } = await import("../src/adapters/bun-check.ts");
    const outcome = await new BunCheckAdapter({ bin: BUN }).checkProject("config", input(project([
      { path: "src/a.ts", text: 'const x: number = "s";\nexport {};\n' },
    ])));
    expect(outcome).toMatchObject({ status: "ok", exitCode: 1 });
    expect(outcome.diagnostics).toMatchObject([{ file: "src/a.ts", line: 0, col: 6, code: 2322 }]);
  });
});


describe("BunCheckAdapter project output without a real binary", () => {
  test("positioned and configuration diagnostics use the shared project parser", async () => {
    const { BunCheckAdapter } = await import("../src/adapters/bun-check.ts");
    const bin = fakeBin([
      "echo 'a.ts(1,7): error TS2322: bad'",
      "echo 'tsconfig.json(1,1): error TS5108: removed' >&2",
      "echo 'Found 2 errors, checked 1 file [1.00ms]' >&2",
      "exit 1",
    ].join("\n"));
    try {
      const outcome = await new BunCheckAdapter({ bin }).checkProject("bun-config", {
        files: [{ path: "tsconfig.json", text: "{}" }, { path: "a.ts", text: "export {};" }],
        cwd: ".",
        invocation: { kind: "project", configPath: "tsconfig.json" },
      });
      expect(outcome).toMatchObject({ status: "ok", exitCode: 1, disposition: "configuration-rejected" });
      expect(outcome.diagnostics.map((d) => d.code)).toContain(2322);
      expect(outcome.diagnostics.map((d) => d.code)).toContain(5108);
    } finally { rmSync(join(bin, ".."), { recursive: true, force: true }); }
  });
});

test("subdirectory CLI coordinates and unpositioned continuation use the project-root evidence", () => {
  const result = tscProjectParse("/project", "/project/.src", [
    "file.ts(2,4): error TS2391: Missing implementation.",
    "error TS5055: Cannot write file.",
    "  Add a tsconfig.json for more context.",
    "",
  ].join("\n"), "", 2);
  expect(result.status).toBe("ok");
  if (result.status !== "ok") return;
  expect(result.diagnostics).toMatchObject([
    { file: ".src/file.ts", line: 1, col: 3, code: 2391 }, { location: null, code: 5055 },
  ]);
  expect(result.fullText).toBe(".src/file.ts(2,4): error TS2391: Missing implementation.\nerror TS5055: Cannot write file.\n  Add a tsconfig.json for more context.");
});


test("JSON project adapters preserve cwd paths and never claim clean after discarding a row", async () => {
  const sample = { file: "a.ts", line: 1, col: 1, severity: "error", code: 2322, message: "bad" };
  const restored = input([{ path: "sub/a.ts", text: "export {};" }], { kind: "cli", args: ["a.ts"] }, "sub");
  for (const { rows, exit, expectedStatus } of [
    { rows: [{ code: 2322, message: "position absent, schema invalid" }], exit: 0, expectedStatus: "skip" },
    { rows: [sample, { ...sample, file: "../../outside/a.ts" }], exit: 0, expectedStatus: "skip" },
    { rows: [sample, { ...sample, severity: "other" }], exit: 0, expectedStatus: "skip" },
    { rows: [sample], exit: 1, expectedStatus: "ok" },
    { rows: [{ ...sample, file: null, line: null, col: null }], exit: 1, expectedStatus: "ok" },
  ]) {
    const stdout = JSON.stringify(rows);
    const bin = fakeBin(`printf '%s\n' '${stdout}'
exit ${exit}`);
    try {
      for (const adapter of [new CliAdapter({ name: "generic-json", bin }), new CheckerCliAdapter({ bin })]) {
        const result = await adapter.checkProject("json", restored);
        expect(result).toMatchObject({ status: expectedStatus, rawOutput: { stdout: `${stdout}\n` } });
        if (rows[0]?.file === "a.ts") expect(result.diagnostics).toMatchObject([{ file: "sub/a.ts", line: 0, col: 0 }]);
        if (rows[0]?.file === null) expect(result.diagnostics).toMatchObject([{ location: null, code: 2322 }]);
        if (result.status === "skip") expect(result).toMatchObject({ executed: true });
      }
    } finally { rmSync(join(bin, ".."), { recursive: true, force: true }); }
  }
});

test("CLI summaries cannot report errors while the project is recorded as clean", async () => {
  const restored = input([{ path: "a.ts", text: "export {};" }], { kind: "cli", args: ["a.ts"] });
  for (const { stdout, make } of [
    { stdout: "Found 1 error: missing diagnostic block", make: (bin: string) => new TscCliAdapter({ bin }) },
    { stdout: "Found 1 error.", make: (bin: string) => new TscCliAdapter({ bin }) },
    { stdout: "Found 1 error, checked 1 file [1ms]", make: (bin: string) => new BunCheckAdapter({ bin }) },
  ]) {
    const bin = fakeBin(`echo '${stdout}'\nexit 0`);
    try {
      const checker = make(bin);
      const row = await runProjectCase("missing", { status: "ok", input: restored },
        { status: "ok", outcome: { diagnostics: [], fullText: "" } }, checker.checkProject.bind(checker));
      expect(row.coverage).toMatchObject({ result: "uncovered", stage: "diagnostics", executed: true });
      expect(row.actualRawOutput?.stdout).toContain(stdout);
    } finally { rmSync(join(bin, ".."), { recursive: true, force: true }); }
  }
});

test("executor records the exact prepared argv and passes it to the parser", async () => {
  const bin = fakeBin(`test "$#" -eq 3 && test "$1" = --strict && test "$2" = false && test "$3" = a.ts || exit 72`);
  try {
    const result = await new TscCliAdapter({ bin, extraArgs: ["--strict", "true"] }).checkProject("argv", input(
      [{ path: "a.ts", text: "export {};" }], { kind: "cli", args: ["--strict", "false", "a.ts"] },
    ));
    expect(result).toMatchObject({ status: "ok", rawOutput: { stdout: "", stderr: "" },
      preparedInvocation: { executable: bin, args: ["--strict", "false", "a.ts"] } });
  } finally { rmSync(join(bin, ".."), { recursive: true, force: true }); }
});

test("a prepared argv that drops a selected explainFiles flag is an invocation gap", async () => {
  const bin = fakeBin(`echo clean`);
  try {
    const restored = input([{ path: "a.ts", text: "export {};" }], { kind: "cli", args: ["--explainFiles", "a.ts"] });
    const result = await runProjectCase("dropped", { status: "ok", input: restored },
      { status: "ok", outcome: { diagnostics: [], fullText: "" } },
      async () => {
        const outcome = await new TscCliAdapter({ bin }).checkProject("dropped", restored);
        return { ...outcome, invocationIssue: "prepared argv lost --explainFiles" };
      });
    expect(result.coverage).toMatchObject({ result: "uncovered", stage: "invocation" });
    expect(result.invocationIssue).toContain("--explainFiles");
  } finally { rmSync(join(bin, ".."), { recursive: true, force: true }); }
});

test("unclassified summary-like text and lone Bun annotations stay diagnostic gaps", () => {
  for (const text of ["No 2 errors: incomplete", "Error summary: capture failed", "  Diagnostics: unknown"]) {
    expect(tscProjectParse("/project", "/project", text, "", 0)).toMatchObject({ status: "skip" });
    expect(bunProjectParse("/project", "/project", text, "", 0)).toMatchObject({ status: "skip" });
  }
  const annotation = "::error file=a.ts,line=1,col=1,endLine=1,endColumn=2,title=TS2322::bad";
  expect(bunProjectParse("/project", "/project", annotation, "", 0)).toMatchObject({ status: "skip" });
  expect(bunProjectParse("/project", "/project", "a.ts(1,1): error TS2322: bad", annotation, 1))
    .toMatchObject({ status: "ok", diagnostics: [{ code: 2322, severity: "error", file: "a.ts" }] });
  expect(bunProjectParse("/project", "/project", "a.ts(1,1): error TS2322: bad", annotation.replace("::bad", "::different"), 1))
    .toMatchObject({ status: "skip" });
});


test("CLI adapters refuse a direct Program request without materializing or spawning", async () => {
  const req: ProjectInput = {
    ...input([{ path: "a.ts", text: "export const value: string = null;" }], { kind: "files", files: ["a.ts"], args: [] }),
    program: { diagnosticPolicy: "official-program", programPasses: "independent-pre-post", emitOn: "post-emit",
      compilerOptions: { strict: false, target: 2 }, preCompilerOptions: { strict: false, target: 2, traceResolution: false } },
  };
  const bin = "/must-not-spawn-for-official-program";
  for (const adapter of [new TscCliAdapter({ bin }), new BunCheckAdapter({ bin }),
    new CheckerCliAdapter({ bin }), new CliAdapter({ name: "generic-json", bin })]) {
    const result = await adapter.checkProject("program", req);
    expect(result).toEqual({ id: "program", status: "skip", executed: false, diagnostics: [], skipReason: "CLI 无法执行官方 Program 调用" });
  }
  const unexpected = (): never => { throw new Error("Program input reached a CLI hook"); };
  expect(runProjectCli("program", req, { prepare: unexpected, invocation: unexpected, parse: unexpected }))
    .toMatchObject({ status: "skip", executed: false, skipReason: "CLI 无法执行官方 Program 调用" });
});
