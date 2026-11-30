import { expect, test } from "bun:test";
import { API } from "typescript-7-1/async";
import { createFileSystemWithLib } from "typescript-7-1/fs";
import { virtualInheritedConfig } from "../scripts/official-ts71-config-overlay.ts";
import type { ProjectInput } from "../src/project-input.ts";
import { sha256 } from "../src/provenance.ts";

const original = { path: "project/tsconfig.json", text: '{"compilerOptions":{"strictNullChecks":true},"files":["a.ts"]}' };
const input: ProjectInput = { cwd: "project", files: [original, { path: "project/a.ts", text: "const v: string = undefined;" }],
  invocation: { kind: "project", configPath: original.path } };

test("a virtual sibling extends original bytes and cannot shadow a file, directory, or link", () => {
  const old = structuredClone(input);
  const derived = virtualInheritedConfig(input, { strictNullChecks: false });
  expect(derived.path).toBe("project/tsconfig-cli.json");
  expect(derived.originalPath).toBe(original.path);
  expect(derived.originalSha256).toBe(sha256(original.text));
  expect(JSON.parse(derived.text)).toEqual({ extends: "./tsconfig.json", compilerOptions: { strictNullChecks: false } });
  expect(derived.sha256).toBe(sha256(derived.text));
  expect(input).toEqual(old);
  for (const file of [{ path: "project/TSCONFIG-CLI.json", text: "{}" }, { path: "project/tsconfig-cli.json/a.ts", text: "" },
    { kind: "symlink" as const, path: derived.path, target: "tsconfig.json" }]) {
    expect(() => virtualInheritedConfig({ ...input, files: [...input.files, file] }, {})).toThrow("虚拟配置路径与原项目冲突");
  }
});

test("release API explicitly opens each config; overlay changes options without changing base input or file selection", async () => {
  const overlay = virtualInheritedConfig(input, { strictNullChecks: false });
  const fs = createFileSystemWithLib([["/project/tsconfig.json", original.text],
    ["/project/a.ts", "const v: string = undefined;"], [`/${overlay.path}`, overlay.text]]);
  const api = new API({ cwd: "/project" });
  try {
    await using snapshot = await api.createSnapshot({ openProjects: [`/${original.path}`, `/${overlay.path}`], fileSystem: fs, ensurePrograms: true });
    const base = snapshot.getConfiguredProject(`/${original.path}`)!;
    const derived = snapshot.getConfiguredProject(`/${overlay.path}`)!;
    expect([...base.parsedCommandLine.fileNames] as string[]).toEqual(["/project/a.ts"]);
    expect([...derived.parsedCommandLine.fileNames] as string[]).toEqual(["/project/a.ts"]);
    expect((await base.program.getSemanticDiagnostics()).map(({ code }) => code)).toEqual([2322]);
    expect(await derived.program.getSemanticDiagnostics()).toEqual([]);
    expect([...await derived.program.getConfigFileNames()] as string[]).toContain(`/${original.path}`);
  } finally { await api.close(); }
});
