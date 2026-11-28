import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ProjectAsyncAdapter,
  type ProjectApiClientLike,
  type ProjectApiSnapshotLike,
} from "../src/adapters/project-async.ts";
import type { ProjectInput } from "../src/project-input.ts";
import type { ApiDiagnosticResponse, ApiProgramLike } from "../src/adapters/ts7-api.ts";

const diagnostic = (patch: Partial<ApiDiagnosticResponse> = {}): ApiDiagnosticResponse => ({
  pos: 0, end: 1,
  startPosition: { line: 0, character: 0 },
  endPosition: { line: 0, character: 1 },
  code: 2322,
  category: 1,
  text: "Type 'number' is not assignable to type 'string'.",
  ...patch,
});

function fakeProgram(groups: {
  program?: ApiDiagnosticResponse[]; global?: ApiDiagnosticResponse[]; config?: ApiDiagnosticResponse[];
  syntactic?: ApiDiagnosticResponse[]; semantic?: ApiDiagnosticResponse[];
}): ApiProgramLike {
  return {
    async getProgramDiagnostics() { return groups.program ?? []; },
    async getGlobalDiagnostics() { return groups.global ?? []; },
    async getConfigFileParsingDiagnostics() { return groups.config ?? []; },
    async getSyntacticDiagnostics() { return groups.syntactic ?? []; },
    async getSemanticDiagnostics() { return groups.semantic ?? []; },
    async getDeclarationDiagnostics() { return []; },
    async dispose() {},
  };
}

interface SnapshotCall {
  fileSystem?: { kind: string; files: Record<string, string>; symlinks?: Record<string, { target: string }> };
  openProjects?: readonly string[];
  createPrograms?: readonly { rootFiles: readonly string[] | null; compilerOptions: Record<string, unknown> }[];
  ensurePrograms?: boolean;
}

function fakeApi(handler: (call: SnapshotCall) => { errors?: readonly ApiDiagnosticResponse[]; groups?: Parameters<typeof fakeProgram>[0]; configFileName?: string; currentDirectory?: string } = () => ({})) {
  const calls: SnapshotCall[] = [];
  const api: ProjectApiClientLike = {
    async parseCommandLine(commandLine) { return { fileNames: [], raw: {}, errors: [] }; },
    async createProgram() { throw new Error("unused"); },
    async createSnapshot(call) {
      calls.push(call);
      const value = handler(call);
      const fileSystem = call.fileSystem;
      const root = Object.keys(fileSystem?.files ?? {})[0]?.split("/").slice(0, -1).join("/") ?? "/";
      const project = {
        configFileName: value.configFileName ?? call.openProjects?.[0],
        currentDirectory: value.currentDirectory ?? root,
        parsedCommandLine: { fileNames: [], errors: value.errors ?? [] },
        program: fakeProgram(value.groups ?? {}),
      };
      const snapshot: ProjectApiSnapshotLike = {
        getProjects() { return [project]; },
        getConfiguredProject(fileName) { return project.configFileName === fileName ? project : undefined; },
        async dispose() {},
      };
      return snapshot;
    },
    async close() {},
  };
  return { api, calls };
}

const project = (files: ProjectInput["files"], configPath = "tsconfig.json", cwd = "."): ProjectInput => ({
  files, cwd, invocation: { kind: "project", configPath },
});

const files = (): ProjectInput["files"] => [
  { path: "tsconfig.json", text: JSON.stringify({ compilerOptions: { strict: true }, include: ["src/**/*.ts"] }) },
  { path: "src/a.ts", text: "const x: string = 1;\n" },
];

describe("ProjectAsyncAdapter", () => {
  test("opens the exact config with ensurePrograms and one snapshot per case", async () => {
    const fake = fakeApi(() => ({ groups: { semantic: [] } }));
    const adapter = new ProjectAsyncAdapter({ api: fake.api });
    try {
      const outcome = await adapter.checkProject("case", project(files()));
      expect(outcome).toMatchObject({ id: "case", status: "ok", executed: true, diagnostics: [] });
      expect(fake.calls).toHaveLength(1);
      expect(fake.calls[0]!.openProjects).toHaveLength(1);
      expect(fake.calls[0]!.openProjects![0]!.endsWith("/tsconfig.json")).toBe(true);
      expect(fake.calls[0]!.ensurePrograms).toBe(true);
      expect(Object.keys(fake.calls[0]!.fileSystem!.files).some((path) => path.endsWith("/src/a.ts"))).toBe(true);

      await adapter.checkProject("case2", project(files()));
      expect(fake.calls).toHaveLength(2);
    } finally {
      await adapter.close();
    }
  });

  test("missing requested config is uncovered instead of falling back to another project", async () => {
    const fake = fakeApi(() => ({ configFileName: "different.json", groups: { semantic: [] } }));
    const adapter = new ProjectAsyncAdapter({ api: fake.api });
    try {
      const outcome = await adapter.checkProject("case", project(files()));
      expect(outcome.status).toBe("skip");
      expect(outcome.executed).toBe(true);
      expect(outcome.skipReason).toContain("未返回请求的配置项目");
    } finally {
      await adapter.close();
    }
  });

  test("config/global/syntax diagnostics and locationless diagnostics are preserved", async () => {
    const fake = fakeApi(() => ({
      errors: [diagnostic({ fileName: "/proj/tsconfig.json", code: 5023, text: "Unknown compiler option 'bogus'." })],
      groups: {
        global: [diagnostic({ text: "Cannot find global type 'Array'.", startPosition: undefined, endPosition: undefined })],
        syntactic: [diagnostic({ fileName: "/proj/src/a.ts", code: 1134, text: "Variable declaration expected." })],
        semantic: [diagnostic({ fileName: "/proj/src/a.ts", code: 9999, text: "must not be fetched" })],
      },
    }));
    const adapter = new ProjectAsyncAdapter({ api: fake.api });
    try {
      const outcome = await adapter.checkProject("case", project(files()));
      expect(outcome.status).toBe("ok");
      expect(outcome.disposition).toBe("configuration-rejected");
      // The project parser's own errors are what `openProjects` exposes; the fake
      // diagnostic intentionally returns no position for the global entry.
      expect(outcome.diagnostics.map((d) => d.code)).toEqual([2322, 1134]);
      expect(outcome.diagnostics[0]).toMatchObject({ location: null, category: 1 });
      expect(outcome.diagnostics[0]!.file).toBeUndefined();
      expect(outcome.diagnostics[0]!.line).toBeUndefined();
      expect(outcome.diagnostics[0]!.severity).toBe("error");
      expect(outcome.diagnostics[1]).toMatchObject({ line: 0, col: 0, code: 1134 });
    } finally {
      await adapter.close();
    }
  });

  test("cli kind is truthful uncovered; files kind is only harness direct roots", async () => {
    const fake = fakeApi(() => ({ groups: { semantic: [] } }));
    const adapter = new ProjectAsyncAdapter({ api: fake.api });
    try {
      const cli = await adapter.checkProject("cli", { files: files(), cwd: ".", invocation: { kind: "cli", args: ["--noEmit"] } });
      expect(cli).toMatchObject({ status: "skip", executed: false });
      expect(cli.skipReason).toContain("CLI");
      const args = await adapter.checkProject("files-args", { files: files(), cwd: ".", invocation: { kind: "files", files: ["src/a.ts"], args: ["--strict"] } });
      expect(args).toMatchObject({ status: "skip", executed: false });
      expect(fake.calls).toHaveLength(0);
      const direct = await adapter.checkProject("files", { files: files(), cwd: ".", invocation: { kind: "files", files: ["src/a.ts"], args: [] } });
      expect(direct.status).toBe("ok");
      expect(fake.calls[0]!.createPrograms?.[0]?.rootFiles?.[0]?.endsWith("/src/a.ts")).toBe(true);
    } finally {
      await adapter.close();
    }
  });

  test("relative symlink target is resolved from the link directory", async () => {
    const fake = fakeApi(() => ({ groups: { semantic: [] } }));
    const adapter = new ProjectAsyncAdapter({ api: fake.api });
    const input: ProjectInput = project([
      { path: "tsconfig.json", text: "{}" },
      { path: "src/target/a.ts", text: "export const a = 1;\n" },
      { kind: "symlink", path: "src/node_modules/lib", target: "../../target" },
    ]);
    try {
      expect((await adapter.checkProject("case", input)).status).toBe("ok");
      const symlink = fake.calls[0]!.fileSystem!.symlinks!;
      const key = Object.keys(symlink).find((path) => path.endsWith("/src/node_modules/lib"))!;
      expect(key).toBeDefined();
      const target = symlink[key]!.target.replaceAll("\\", "/");
      expect(target).toBe(`${key.slice(0, -"/src/node_modules/lib".length)}/target`);
    } finally {
      await adapter.close();
    }
  });

  test("invalid input and symlink escape are uncovered before execution", async () => {
    const fake = fakeApi(() => ({ groups: { semantic: [] } }));
    const adapter = new ProjectAsyncAdapter({ api: fake.api });
    try {
      for (const input of [
        project([{ path: "a.ts", text: "" }, { kind: "symlink", path: "link", target: "../outside" }]),
        { ...project(files()), cwd: "../outside" },
      ]) {
        const outcome = await adapter.checkProject("bad", input);
        expect(outcome).toMatchObject({ status: "skip", executed: false });
        expect(`${outcome.skipReason} ${outcome.message}`).toMatch(/项目输入无效|越出项目根/);
      }
      expect(fake.calls).toHaveLength(0);
    } finally {
      await adapter.close();
    }
  });

  test("a timed-out injected session does not make the later check queue forever", async () => {
    let never!: Promise<never>;
    const blocked = new Promise<never>(() => {});
    const fake = fakeApi(() => ({ groups: { semantic: [] } }));
    const originalCreate = fake.api.createSnapshot.bind(fake.api);
    fake.api.createSnapshot = async (call) => {
      if (never === undefined) never = blocked;
      await never;
      return originalCreate(call);
    };
    const adapter = new ProjectAsyncAdapter({ api: fake.api, timeoutMs: 20 });
    try {
      const first = await adapter.checkProject("first", project(files()));
      expect(first.status).toBe("timeout");
      const started = Date.now();
      const second = await adapter.checkProject("second", project(files()));
      expect(second.status).toBe("skip");
      expect(second.executed).toBe(false);
      expect(Date.now() - started).toBeLessThan(500);
      const closed = Date.now();
      await adapter.close();
      expect(Date.now() - closed).toBeLessThan(500);
    } finally {
      await adapter.close();
    }
  });

  test("a re-creatable transport rotates after timeout and a later case succeeds", async () => {
    let created = 0;
    const factory = async (): Promise<ProjectApiClientLike> => {
      const current = ++created;
      const fake = fakeApi(() => ({ groups: { semantic: [] } }));
      if (current === 1) {
        fake.api.createSnapshot = async () => await new Promise<ProjectApiSnapshotLike>(() => {});
      }
      return fake.api;
    };
    const adapter = new ProjectAsyncAdapter({ apiFactory: factory, timeoutMs: 20, manageApi: false, recreateOnTimeout: true });
    try {
      const first = await adapter.checkProject("first", project(files()));
      expect(first.status).toBe("timeout");
      const second = await adapter.checkProject("second", project(files()));
      expect(second.status).toBe("ok");
      expect(created).toBe(2);
    } finally {
      await adapter.close();
    }
  });
});

describe("ProjectAsyncAdapter (real TS7 async API)", () => {
  test("loads the original tsconfig, extends/include and project-relative diagnostics", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "tsc-compa-project-async-test-"));
    const adapter = new ProjectAsyncAdapter({ apiCwd: cwd });
    const input: ProjectInput = {
      cwd: ".",
      invocation: { kind: "project", configPath: "tsconfig.json" },
      files: [
        { path: "tsconfig.json", text: JSON.stringify({ extends: "./base.json", include: ["src/**/*.ts"] }) },
        { path: "base.json", text: JSON.stringify({ compilerOptions: { strict: true, noEmit: true, types: [] } }) },
        { path: "package.json", text: JSON.stringify({ name: "fixture" }) },
        { path: "src/a.ts", text: "const x: string = 1;\nexport { x };\n" },
        { path: "tools/ignored.ts", text: "const bad: number = 'not included';\n" },
      ],
    };
    try {
      const outcome = await adapter.checkProject("project", input);
      expect(outcome.status).toBe("ok");
      expect(outcome.executed).toBe(true);
      expect(outcome.diagnostics).toHaveLength(1);
      expect(outcome.diagnostics[0]).toMatchObject({
        file: "src/a.ts", line: 0, col: 6, code: 2322, category: 1, severity: "error",
      });
      expect(outcome.fullText).toBe("src/a.ts(1,7): error TS2322: Type 'number' is not assignable to type 'string'.");
      expect(outcome.fullText).not.toContain(cwd);
    } finally {
      await adapter.close();
      rmSync(cwd, { recursive: true, force: true });
    }
  }, 30_000);

  test("preserves a locationless config diagnostic", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "tsc-compa-project-async-test-"));
    const adapter = new ProjectAsyncAdapter({ apiCwd: cwd });
    const input: ProjectInput = {
      cwd: ".",
      invocation: { kind: "project", configPath: "tsconfig.json" },
      files: [
        { path: "tsconfig.json", text: JSON.stringify({ compilerOptions: { types: [] }, extends: "./absent.json" }) },
        { path: "a.ts", text: "export const a = 1;\n" },
      ],
    };
    try {
      const outcome = await adapter.checkProject("project", input);
      expect(outcome.status).toBe("ok");
      expect(outcome.disposition).toBe("configuration-rejected");
      expect(outcome.diagnostics.length).toBeGreaterThanOrEqual(1);
      const configError = outcome.diagnostics.find((d) => d.code === 5083)!;
      expect(configError).toMatchObject({ category: 1, severity: "error", location: null });
      expect(configError.file).toBeUndefined();
      expect(configError.line).toBeUndefined();
      expect(configError.col).toBeUndefined();
    } finally {
      await adapter.close();
      rmSync(cwd, { recursive: true, force: true });
    }
  }, 30_000);
});
