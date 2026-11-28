import { expect, test } from "bun:test";
import { lstatSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync, mkdirSync } from "node:fs";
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
    mkdirSync(join(root, "lib"), { recursive: true });
    writeFileSync(join(root, "lib", "index.ts"), "export const value = 1;");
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
    mkdirSync(join(root, "target"), { recursive: true });
    writeFileSync(join(root, "target", "index.ts"), "export {};");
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
