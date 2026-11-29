import { expect, test } from "bun:test";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { materializeProjectInput, validateProjectInput, type ProjectInput } from "../src/project-input.ts";

function fixture(run: (root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), "tsc-compa-project-input-"));
  try {
    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("physical materialization cannot overwrite an existing file or collapse differently spelled paths", () => {
  for (const [first, second] of [["D.ts", "d.ts"], ["Src/first.ts", "src/second.ts"]] as const) fixture((dir) => {
    writeFileSync(join(dir, "volume-probe"), "");
    const insensitive = existsSync(join(dir, "VOLUME-PROBE"));
    const input: ProjectInput = { cwd: ".", invocation: { kind: "cli", args: [] },
      files: [{ path: first, text: "one" }, { path: second, text: "two" }] };
    if (insensitive) expect(() => materializeProjectInput(dir, input)).toThrow("宿主文件系统不能独立创建");
    else {
      expect(materializeProjectInput(dir, input).files).toHaveLength(2);
      expect(readFileSync(join(dir, second), "utf8")).toBe("two");
    }
    expect(readFileSync(join(dir, first), "utf8")).toBe("one");
  });
  fixture((dir) => {
    writeFileSync(join(dir, "preexisting.ts"), "sentinel");
    expect(() => materializeProjectInput(dir, { cwd: ".", invocation: { kind: "cli", args: [] },
      files: [{ path: "preexisting.ts", text: "do not overwrite" }] })).toThrow("不能独立创建文件");
    expect(readFileSync(join(dir, "preexisting.ts"), "utf8")).toBe("sentinel");
  });
});

test("普通嵌套文件与其目录前缀共享路径是合法输入", () => {
  const input: ProjectInput = {
    files: [
      { path: "STUDIES/file.ts", text: "export const value = 1;" },
      { path: "STUDIES/nested/file.ts", text: "export const nested = 2;" },
    ],
    cwd: ".",
    invocation: { kind: "files", files: ["STUDIES/file.ts", "STUDIES/nested/file.ts"], args: [] },
  };
  expect(validateProjectInput(input)).toEqual({ ok: true });
});

test("文件或链接本身占用 required directory 时才冲突", () => {
  const fileAtCwd: ProjectInput = {
    files: [{ path: "src", text: "not a directory" }, { path: "src/index.ts", text: "export {};" }],
    cwd: "src",
    invocation: { kind: "files", files: ["src/index.ts"], args: [] },
  };
  const issues = validateProjectInput(fileAtCwd);
  expect(issues.ok).toBe(false);
  if (!issues.ok) expect(issues.issues.some((issue) => issue.code === "file-directory-conflict")).toBe(true);

  const linkAtParent: ProjectInput = {
    files: [
      { kind: "symlink", path: "lib", target: "real" },
      { path: "lib/index.ts", text: "export {};" },
      { path: "real/index.ts", text: "export {};" },
    ],
    cwd: ".",
    invocation: { kind: "files", files: ["real/index.ts"], args: [] },
  };
  const linkIssues = validateProjectInput(linkAtParent);
  expect(linkIssues.ok).toBe(false);
  if (!linkIssues.ok) expect(linkIssues.issues.some((issue) => issue.code === "file-directory-conflict")).toBe(true);
});

test("符号链接 target 相对链接目录解析，不相对项目根", () => {
  fixture((root) => {
    const input: ProjectInput = {
      files: [
        { path: "lib/index.ts", text: "export const value = 1;" },
        { kind: "symlink", path: "src/node_modules/lib", target: "../../lib" },
      ],
      cwd: ".",
      invocation: { kind: "files", files: ["lib/index.ts"], args: [] },
    };
    const materialized = materializeProjectInput(root, input);
    expect(materialized.symlinks).toEqual([{
      path: "src/node_modules/lib", target: "../../lib", lexicalTarget: "lib",
    }]);
    expect(lstatSync(join(root, "src/node_modules/lib")).isSymbolicLink()).toBe(true);
    expect(readFileSync(join(root, "src/node_modules/lib/index.ts"), "utf8")).toBe("export const value = 1;");
  });
});

test("materialize 原样保留含 .. 的相对 target，不用 resolve 改写", () => {
  fixture((root) => {
    const input: ProjectInput = {
      files: [
        { path: "target/index.ts", text: "export {};" },
        { kind: "symlink", path: "alias/link", target: "../target" },
      ],
      cwd: ".",
      invocation: { kind: "files", files: ["target/index.ts"], args: [] },
    };
    const materialized = materializeProjectInput(root, input);
    expect(materialized.symlinks[0]).toEqual({ path: "alias/link", target: "../target", lexicalTarget: "target" });
  });
});

test("target 中 .. 穿过项目内链接前缀时保守拒绝", () => {
  const input: ProjectInput = {
    files: [
      { kind: "symlink", path: "pivot", target: "real" },
      { path: "real/index.ts", text: "export {};" },
      { kind: "symlink", path: "consumer/link", target: "../pivot/../../outside" },
    ],
    cwd: ".",
    invocation: { kind: "files", files: ["real/index.ts"], args: [] },
  };
  const validation = validateProjectInput(input);
  expect(validation.ok).toBe(false);
  if (!validation.ok) expect(validation.issues.some((issue) => issue.code === "symlink-traversal-ambiguous")).toBe(true);
});

test("cwd 祖先不能被文件占用，但 cwd 下普通文件合法", () => {
  const input: ProjectInput = {
    files: [
      { path: "project/src/index.ts", text: "export {};" },
      { path: "project/package.json", text: "{}" },
    ],
    cwd: "project",
    invocation: { kind: "files", files: ["project/src/index.ts"], args: [] },
  };
  expect(validateProjectInput(input)).toEqual({ ok: true });

  const conflict = validateProjectInput({ ...input, files: [{ path: "project", text: "not a dir" }, ...input.files] });
  expect(conflict.ok).toBe(false);
});

test("symlink cannot escape the project, even if a host target exists or a path re-enters", () => fixture((dir) => {
  const root = join(dir, "project");
  mkdirSync(root);
  writeFileSync(join(dir, "host-only.ts"), "throw 1;");
  for (const target of ["../host-only.ts", "../project/safe.ts", "nested/../../host-only.ts"]) {
    const input: ProjectInput = { cwd: ".", invocation: { kind: "cli", args: [] }, files: [
      { path: "safe.ts", text: "export {};" }, { path: "nested/x.ts", text: "" },
      { kind: "symlink", path: "link.ts", target },
    ] };
    expect(validateProjectInput(input)).toMatchObject({ ok: false, issues: [{ code: "symlink-target-escape" }] });
    expect(() => materializeProjectInput(root, input)).toThrow("symlink-target-escape");
    expect(lstatSync(join(root, "link.ts"), { throwIfNoEntry: false })).toBeUndefined();
  }
}));

test("a native link with an unresolved target is not silently used as verified input", () => fixture((dir) => {
  expect(() => materializeProjectInput(dir, { cwd: ".", invocation: { kind: "cli", args: [] }, files: [
    { kind: "symlink", path: "link.ts", target: "missing.ts" },
  ] })).toThrow("无法核实符号链接目标");
}));

test("绝对 target 和路径越界仍显式拒绝", () => {
  const input: ProjectInput = {
    files: [{ kind: "symlink", path: "link", target: "/abs/target" }],
    cwd: ".",
    invocation: { kind: "cli", args: [] },
  };
  const validation = validateProjectInput(input);
  expect(validation.ok).toBe(false);
  if (!validation.ok) expect(validation.issues.some((issue) => issue.code === "invalid-symlink-target")).toBe(true);
});

test("program options require files invocation, no CLI args and serializable values", () => {
  const base: ProjectInput = {
    files: [{ path: "a.ts", text: "export {};" }],
    cwd: ".",
    invocation: { kind: "files", files: ["a.ts"], args: [] },
    program: { diagnosticPolicy: "official-program", programPasses: "independent-pre-post", emitOn: "post-emit", compilerOptions: { target: 2, suppressOutputPathCheck: true }, preCompilerOptions: { target: 2, suppressOutputPathCheck: true, traceResolution: false } },
  };
  expect(validateProjectInput(base)).toEqual({ ok: true });
  for (const input of [
    { ...base, invocation: { kind: "project" as const, configPath: "tsconfig.json" } },
    { ...base, invocation: { kind: "files" as const, files: ["a.ts"], args: ["--target", "es2015"] } },
    { ...base, program: { ...base.program!, diagnosticPolicy: "cli" as never } },
    { ...base, program: { ...base.program!, programPasses: "shared-program" as never } },
    { ...base, program: { ...base.program!, emitOn: "pre-emit" as never } },
    { ...base, program: { ...base.program!, preCompilerOptions: { ...base.program!.preCompilerOptions, traceResolution: true } } },
    { ...base, program: { ...base.program!, compilerOptions: { target: undefined as never } } },
    { ...base, program: { ...base.program!, compilerOptions: { lib: [2 as never] } } },
    { ...base, program: { ...base.program!, compilerOptions: { paths: { x: ["y"] } } } },
  ]) {
    const validation = validateProjectInput(input);
    expect(validation.ok).toBe(false);
    if (!validation.ok) expect(validation.issues.some((issue) => issue.code === "invalid-program-options")).toBe(true);
  }
});

test("materialize rebases program path options and never adds them to argv", () => {
  fixture((root) => {
    const input: ProjectInput = {
      files: [{ path: "src/a.ts", text: "export {};" }, { path: "src/tsconfig.json", text: "{}" }],
      cwd: "src",
      invocation: { kind: "files", files: ["src/a.ts"], args: [] },
      program: {
        diagnosticPolicy: "official-program",
        programPasses: "independent-pre-post",
        emitOn: "post-emit",
        compilerOptions: { target: 2, outDir: "out", types: ["node"], suppressOutputPathCheck: true },
        preCompilerOptions: { target: 2, outDir: "out", types: ["node"], suppressOutputPathCheck: true, traceResolution: false },
      },
    };
    const materialized = materializeProjectInput(root, input);
    expect(materialized.program).toEqual({
      diagnosticPolicy: "official-program",
      programPasses: "independent-pre-post",
      emitOn: "post-emit",
      compilerOptions: { target: 2, outDir: join(root, "src/out"), types: ["node"], suppressOutputPathCheck: true },
      preCompilerOptions: { target: 2, outDir: join(root, "src/out"), types: ["node"], suppressOutputPathCheck: true, traceResolution: false },
    });
    expect(materialized.invocation).toEqual({ kind: "files", files: [join(root, "src/a.ts")], args: [] });
  });
});

test("同一路径的文件与链接声明冲突", () => {
  const dir = mkdtempSync(join(tmpdir(), "tsc-compa-project-input-"));
  try {
    expect(() => materializeProjectInput(dir, {
      files: [
        { path: "same", text: "file" },
        { kind: "symlink", path: "same", target: "real" },
      ],
      cwd: ".",
      invocation: { kind: "cli", args: [] },
    })).toThrow("重复");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("drive-rooted files are virtual Program inputs and never written into a host project", () => fixture((dir) => {
  const input: ProjectInput = { cwd: ".", files: [{ path: "C:/x.ts", text: "export {};" }],
    invocation: { kind: "files", files: ["C:/x.ts"], args: [] } };
  expect(validateProjectInput(input).ok).toBe(false);
  const program: NonNullable<ProjectInput["program"]> = { diagnosticPolicy: "official-program", programPasses: "independent-pre-post",
    emitOn: "post-emit", compilerOptions: {}, preCompilerOptions: { traceResolution: false } };
  expect(validateProjectInput({ ...input, program }).ok).toBe(true);
  expect(() => materializeProjectInput(dir, { ...input, program })).toThrow("不能落盘");
  expect(existsSync(join(dir, "C:"))).toBe(false);
  for (const compilerOptions of [{ outDir: "A:/" }, { typeRoots: ["B:/types"] }]) {
    const posixOnly: ProjectInput = { cwd: ".src", files: [{ path: ".src/x.ts", text: "" }],
      invocation: { kind: "files", files: [".src/x.ts"], args: [] },
      program: { ...program, compilerOptions, preCompilerOptions: { ...compilerOptions, traceResolution: false } } };
    const absent = join(dir, "options-only");
    expect(() => materializeProjectInput(absent, posixOnly)).toThrow("不能落盘");
    expect(existsSync(absent)).toBe(false);
  }

  for (const path of ["C:/../x.ts", "C:relative.ts", "C://x.ts", "C:/./x.ts"]) {
    expect(validateProjectInput({ ...input, files: [{ path, text: "" }], program }).ok).toBe(false);
  }
}));
