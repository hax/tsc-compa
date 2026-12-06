import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { EventEmitter } from "node:events";
import { Ts7ApiAdapter } from "../src/adapters/ts7-api.ts";
import {
  ProjectAsyncAdapter,
  terminateApiTransport,
  diagnosticFileIdentity,
  sdkLibraryFiles,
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
    async emitToString() { return { emitSkipped: false, diagnostics: [], outputFiles: new Map() }; },
    async dispose() {},
  };
}

interface SnapshotCall {
  fileSystem?: { kind: string; files: Record<string, string>; symlinks?: Record<string, { target: string }> };
  openProjects?: readonly string[];
  createPrograms?: readonly { rootFiles: readonly string[] | null; compilerOptions: Record<string, unknown> }[];
  ensurePrograms?: boolean;
}

/** Ordered one-Program snapshots preserve the official post-after-pre creation boundary. */
function fakeProgramSnapshots(programs: readonly ApiProgramLike[], calls: SnapshotCall[] = []) {
  let next = 0;
  const api = Object.assign(fakeApi().api, {
    async createSnapshot(call: SnapshotCall) {
      calls.push(call);
      const program = programs[next++];
      if (program === undefined) throw new Error("unexpected createSnapshot");
      return {
        operation: { createdPrograms: [program] },
        getProjects() { return []; },
        async dispose() {},
      } satisfies ProjectApiSnapshotLike;
    },
  });
  return { api, calls };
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
      const createdPrograms = call.createPrograms?.map(() => fakeProgram(value.groups ?? {}));
      const snapshot: ProjectApiSnapshotLike = {
        operation: createdPrograms === undefined ? undefined : { createdPrograms },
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


  test("official Program input creates exactly two createdPrograms and uses pre/post options", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "tsc-compa-program-fake-"));
    const fake = fakeProgramSnapshots([fakeProgram({ semantic: [] }), fakeProgram({ semantic: [] })]);
    const adapter = new ProjectAsyncAdapter({ api: fake.api, programRoot: cwd });
    const input: ProjectInput = {
      files: [{ path: "src/a.ts", text: "const x: string = 1;\n" }],
      cwd: "src",
      invocation: { kind: "files", files: ["src/a.ts"], args: [] },
      program: {
        diagnosticPolicy: "official-program",
        programPasses: "independent-pre-post",
        emitOn: "post-emit",
        compilerOptions: { target: 2, outDir: "post-out" },
        preCompilerOptions: { target: 2, outDir: "pre-out", traceResolution: false },
      },
    };
    try {
      const outcome = await adapter.checkProject("program", input);
      expect(outcome).toMatchObject({ status: "ok", executed: true });
      expect(fake.calls).toHaveLength(2);
      expect(fake.calls[0]!.createPrograms).toHaveLength(1);
      expect(fake.calls[1]!.createPrograms).toHaveLength(1);
      expect(fake.calls[0]!.createPrograms?.[0]?.compilerOptions).toMatchObject({ traceResolution: false });
      expect(String(fake.calls[0]!.createPrograms?.[0]?.compilerOptions.outDir)).toEndWith("/src/pre-out");
      expect(String(fake.calls[1]!.createPrograms?.[0]?.compilerOptions.outDir)).toEndWith("/src/post-out");
      expect(fake.calls[1]!.createPrograms?.[0]?.compilerOptions).not.toHaveProperty("traceResolution", false);
    } finally {
      await adapter.close();
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  test("official Program rejects a retained snapshot VFS instead of treating it as a full tree", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "tsc-compa-program-snapshot-fs-"));
    const fake = fakeProgramSnapshots([fakeProgram({}), fakeProgram({})]);
    const adapter = new ProjectAsyncAdapter({
      api: fake.api, programRoot: cwd,
      createFileSystem: () => ({ kind: "snapshot", files: {} }),
    });
    try {
      const outcome = await adapter.checkProject("snapshot-fs", {
        files: [{ path: "a.ts", text: "export {};" }], cwd: ".",
        invocation: { kind: "files", files: ["a.ts"], args: [] },
        program: {
          diagnosticPolicy: "official-program", programPasses: "independent-pre-post", emitOn: "post-emit",
          compilerOptions: { target: 2 }, preCompilerOptions: { target: 2, traceResolution: false },
        },
      });
      expect(outcome).toMatchObject({ status: "skip", executed: false });
      expect(outcome.message).toContain("requires an isolated full VFS");
      expect(fake.calls).toHaveLength(0);
    } finally {
      await adapter.close();
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  test("official Program creates post only after the pre pass diagnostics", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "tsc-compa-program-sequential-"));
    const log: string[] = [];
    const pre = fakeProgram({ semantic: [] });
    const post = fakeProgram({ semantic: [] });
    pre.getSemanticDiagnostics = async () => { log.push("pre:semantic"); return []; };
    post.getSemanticDiagnostics = async () => { log.push("post:semantic"); return []; };
    post.emitToString = async () => { log.push("post:emit"); return {}; };
    let next = 0;
    const api = Object.assign(fakeApi().api, {
      async createSnapshot() {
        const pass = next++ === 0 ? "pre" : "post";
        log.push(`create:${pass}`);
        return {
          operation: { createdPrograms: [pass === "pre" ? pre : post] },
          getProjects() { return []; },
          async dispose() {},
        } satisfies ProjectApiSnapshotLike;
      },
    });
    const adapter = new ProjectAsyncAdapter({ api, programRoot: cwd });
    try {
      const outcome = await adapter.checkProject("sequential", {
        files: [{ path: "a.ts", text: "export {};" }], cwd: ".",
        invocation: { kind: "files", files: ["a.ts"], args: [] },
        program: {
          diagnosticPolicy: "official-program", programPasses: "independent-pre-post", emitOn: "post-emit",
          compilerOptions: { target: 2 }, preCompilerOptions: { target: 2, traceResolution: false },
        },
      });
      expect(outcome.status).toBe("ok");
      expect(log.indexOf("pre:semantic")).toBeGreaterThan(log.indexOf("create:pre"));
      expect(log.indexOf("create:post")).toBeGreaterThan(log.indexOf("pre:semantic"));
      expect(log.indexOf("post:emit")).toBeGreaterThan(log.indexOf("create:post"));
      expect(log.indexOf("post:semantic")).toBeGreaterThan(log.indexOf("post:emit"));
    } finally {
      await adapter.close();
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  test("official Program reports pre/post count mismatch as unresolved skip, not compared", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "tsc-compa-program-count-"));
    const pre = fakeProgram({ semantic: [diagnostic({ code: 2322 }), diagnostic({ code: 2345 })] });
    const post = {
      ...fakeProgram({ semantic: [diagnostic({ code: 2322 })] }),
      async emitToString() { return { emitSkipped: false, diagnostics: [], outputFiles: new Map() }; },
    };
    const fake = fakeProgramSnapshots([pre, post]);
    const adapter = new ProjectAsyncAdapter({ api: fake.api, programRoot: cwd });
    try {
      const outcome = await adapter.checkProject("count", {
        files: [{ path: "a.ts", text: "export {};" }], cwd: ".",
        invocation: { kind: "files", files: ["a.ts"], args: [] },
        program: {
          diagnosticPolicy: "official-program", programPasses: "independent-pre-post", emitOn: "post-emit",
          compilerOptions: { target: 2 }, preCompilerOptions: { target: 2, traceResolution: false },
        },
      });
      expect(outcome).toMatchObject({ status: "skip", executed: true });
      expect(outcome.skipReason).toContain("数量不同");
      expect(outcome.message).toContain("pre=2");
      expect(outcome.message).toContain("post=1");
    } finally {
      await adapter.close();
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  test("official Program rejects a snapshot without exactly one createdProgram", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "tsc-compa-program-shared-"));
    const fake = Object.assign(fakeApi().api, {
      async createSnapshot() {
        return {
          operation: { createdPrograms: [] },
          getProjects() { return []; },
          async dispose() {},
        } satisfies ProjectApiSnapshotLike;
      },
    });
    const adapter = new ProjectAsyncAdapter({ api: fake, programRoot: cwd });
    const base = {
      files: [{ path: "a.ts", text: "export {};" }],
      cwd: ".",
      invocation: { kind: "files" as const, files: ["a.ts"], args: [] },
      program: {
        diagnosticPolicy: "official-program" as const,
        programPasses: "independent-pre-post" as const,
        emitOn: "post-emit" as const,
        compilerOptions: { target: 2 }, preCompilerOptions: { target: 2, traceResolution: false },
      },
    };
    try {
      const short = await adapter.checkProject("short", base);
      expect(short).toMatchObject({ status: "skip" });
      expect(short.skipReason).toContain("createdProgram");
    } finally {
      await adapter.close();
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  test("official Program rejects the same returned Program for both passes", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "tsc-compa-program-same-"));
    const shared = fakeProgram({ semantic: [] });
    const fake = fakeProgramSnapshots([shared, shared]);
    const adapter = new ProjectAsyncAdapter({ api: fake.api, programRoot: cwd });
    try {
      const outcome = await adapter.checkProject("same", {
        files: [{ path: "a.ts", text: "export {};" }], cwd: ".",
        invocation: { kind: "files", files: ["a.ts"], args: [] },
        program: {
          diagnosticPolicy: "official-program", programPasses: "independent-pre-post", emitOn: "post-emit",
          compilerOptions: { target: 2 }, preCompilerOptions: { target: 2, traceResolution: false },
        },
      });
      expect(outcome).toMatchObject({ status: "skip", executed: true });
      expect(outcome.skipReason).toContain("两个独立 Program");
    } finally {
      await adapter.close();
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  test("official Program deadline cancels the shared queue path", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "tsc-compa-program-deadline-"));
    const fake = fakeApi();
    fake.api.createSnapshot = async () => await new Promise<ProjectApiSnapshotLike>(() => {});
    const adapter = new ProjectAsyncAdapter({ api: fake.api, programRoot: cwd, timeoutMs: 20 });
    try {
      const outcome = await adapter.checkProject("deadline", {
        files: [{ path: "a.ts", text: "export {};" }], cwd: ".",
        invocation: { kind: "files", files: ["a.ts"], args: [] },
        program: {
          diagnosticPolicy: "official-program", programPasses: "independent-pre-post", emitOn: "post-emit",
          compilerOptions: { target: 2 }, preCompilerOptions: { target: 2, traceResolution: false },
        },
      });
      expect(outcome).toMatchObject({ status: "timeout", executed: true });
      expect(outcome.skipReason).toContain("超时");
    } finally {
      await adapter.close();
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  test("real TS7 official Program two-pass matches the pinned missingArgument1 baseline", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "tsc-compa-program-real-"));
    const fs = await import("node:fs");
    const adapter = new ProjectAsyncAdapter({ apiCwd: join(cwd, ".src"), programRoot: cwd });
    try {
      const text = fs.readFileSync(new URL("./fixtures/official-missingArgument1.txt", import.meta.url), "utf8");
      const input: ProjectInput = {
        files: [{ path: ".src/a.ts", text }], cwd: ".src",
        invocation: { kind: "files", files: [".src/a.ts"], args: [] },
        program: {
          diagnosticPolicy: "official-program", programPasses: "independent-pre-post", emitOn: "post-emit",
          compilerOptions: { newLine: 1, skipDefaultLibCheck: true, noErrorTruncation: true, target: 2 },
          preCompilerOptions: { newLine: 1, skipDefaultLibCheck: true, noErrorTruncation: true, target: 2, traceResolution: false },
        },
      };
      const outcome = await adapter.checkProject("official/missingArgument1", input);
      expect(outcome.status).toBe("ok");
      expect(outcome.diagnostics.map(({ code }) => code)).toEqual([2304, 2304, 1135, 2304]);
      expect(outcome.diagnostics.map(({ line, col }) => [line, col])).toEqual([[1, 0], [1, 4], [1, 6], [1, 7]]);
    } finally {
      await adapter.close();
      rmSync(cwd, { recursive: true, force: true });
    }
  }, 30_000);

  test("real TS7 official Program two-pass matches the pinned interfaceNaming1 baseline", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "tsc-compa-program-real-"));
    const fs = await import("node:fs");
    const adapter = new ProjectAsyncAdapter({ apiCwd: join(cwd, ".src"), programRoot: cwd });
    try {
      const text = fs.readFileSync(new URL("./fixtures/official-interfaceNaming1.txt", import.meta.url), "utf8");
      const input: ProjectInput = {
        files: [{ path: ".src/a.ts", text }], cwd: ".src",
        invocation: { kind: "files", files: [".src/a.ts"], args: [] },
        program: {
          diagnosticPolicy: "official-program", programPasses: "independent-pre-post", emitOn: "post-emit",
          compilerOptions: { newLine: 1, skipDefaultLibCheck: true, noErrorTruncation: true, target: 2 },
          preCompilerOptions: { newLine: 1, skipDefaultLibCheck: true, noErrorTruncation: true, target: 2, traceResolution: false },
        },
      };
      const outcome = await adapter.checkProject("official/interfaceNaming1", input);
      expect(outcome.status).toBe("ok");
      // Go's CompareDiagnostics sorts by path, then raw pos/end; the baseline
      // prints that sorted order even though the source directive line shifts
      // all positions by +1.
      expect(outcome.diagnostics.map(({ code }) => code)).toEqual([2693, 1438, 2693, 2363]);
      expect(outcome.diagnostics.map(({ line, col }) => [line, col])).toEqual([[1, 0], [1, 10], [3, 0], [3, 12]]);
      expect(outcome.fullText).toContain("a.ts(2,1): error TS2693");
    } finally {
      await adapter.close();
      rmSync(cwd, { recursive: true, force: true });
    }
  }, 30_000);

  test("official Program at the canonical virtual root preserves absolute module specifiers", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "tsc-compa-program-root-"));
    const adapter = new ProjectAsyncAdapter({ apiCwd: "/", programRoot: "/" });
    try {
      const input: ProjectInput = {
        files: [
          { path: "foo.jsx", text: "const Foo = () => (\n    <div>foo</div>\n);\nexport default Foo;\n" },
          { path: "bar.jsx", text: "import Foo from '/foo';\nconst a = <Foo />;\n" },
        ],
        cwd: ".src",
        invocation: { kind: "files", files: ["foo.jsx", "bar.jsx"], args: [] },
        program: {
          diagnosticPolicy: "official-program", programPasses: "independent-pre-post", emitOn: "post-emit",
          compilerOptions: { allowJs: true, checkJs: true, module: 1, newLine: 1, noErrorTruncation: true,
            strict: false, skipDefaultLibCheck: true, target: 2 },
          preCompilerOptions: { allowJs: true, checkJs: true, module: 1, newLine: 1, noErrorTruncation: true,
            strict: false, skipDefaultLibCheck: true, target: 2, traceResolution: false },
        },
      };
      const outcome = await adapter.checkProject("official/absolute", input);
      expect(outcome.status).toBe("ok");
      expect(outcome.diagnostics.map(({ code }) => code)).toEqual([6142, 17004, 17004]);
      const resolved = outcome.diagnostics.find(({ code }) => code === 6142)!;
      expect(resolved.message).toContain("'/foo'");
      expect(resolved.message).toContain("'/foo.jsx'");
      expect(outcome.fullText).toContain("bar.jsx(");
      expect(outcome.fullText).not.toContain("/bar.jsx(");
    } finally {
      await adapter.close();
      rmSync(cwd, { recursive: true, force: true });
    }
  }, 30_000);

  test("official Program keeps absolute jsxImportSource literal for React JSX resolution", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "tsc-compa-program-jsx-"));
    const adapter = new ProjectAsyncAdapter({ apiCwd: "/", programRoot: "/" });
    try {
      const source = [
        "declare namespace JSX { interface IntrinsicElements { 'h1': { children: string } }; type Element = string; }",
        "export {};",
      ].join("\n");
      const input: ProjectInput = {
        files: [
          { path: "jsx.d.ts", text: source },
          { path: "jsx/jsx-runtime.ts", text: "export {};\n" },
          { path: "jsx/jsx-dev-runtime.ts", text: "export {};\n" },
          { path: "test.tsx", text: "const Title = (props: { children: string }) => <h1>{props.children}</h1>;\n<Title>Hello</Title>;\n" },
        ],
        cwd: ".src",
        invocation: { kind: "files", files: ["jsx.d.ts", "jsx/jsx-runtime.ts", "jsx/jsx-dev-runtime.ts", "test.tsx"], args: [] },
        program: {
          diagnosticPolicy: "official-program", programPasses: "independent-pre-post", emitOn: "post-emit",
          compilerOptions: { jsx: 4, jsxImportSource: "/jsx", module: 1, newLine: 1, noErrorTruncation: true,
            skipDefaultLibCheck: true, target: 2 },
          preCompilerOptions: { jsx: 4, jsxImportSource: "/jsx", module: 1, newLine: 1, noErrorTruncation: true,
            skipDefaultLibCheck: true, target: 2, traceResolution: false },
        },
      };
      const outcome = await adapter.checkProject("official/jsx", input);
      expect(outcome.status).toBe("ok");
      expect(outcome.diagnostics.some(({ code }) => code === 2875)).toBe(false);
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

// These regressions exercise Ts7ApiAdapter's production project factory, not an
// independently rotating ProjectAsyncAdapter test factory.
describe("TS7 shared project session lifecycle", () => {
  function transport(mode: "healthy" | "timeout" | "death" | "pending-death" | "client-error") {
    const process = Object.assign(new EventEmitter(), {
      exitCode: null as number | null, signalCode: null as NodeJS.Signals | null,
      stdin: { end() {} }, kills: 0, unrefs: 0,
      kill(signal: NodeJS.Signals) { this.kills++; this.signalCode = signal; process.emit("exit", null, signal); return true; },
      unref() { this.unrefs++; },
    });
    let closes = 0, disposals = 0;
    const fake = fakeApi(() => ({}));
    fake.api.createSnapshot = async (call) => {
      if (mode === "timeout") return await new Promise<ProjectApiSnapshotLike>(() => {});
      if (mode === "pending-death") {
        setTimeout(() => { process.exitCode = 42; process.emit("exit", 42, null); }, 5);
        return await new Promise<ProjectApiSnapshotLike>(() => {});
      }
      const root = dirname(call.openProjects![0]!);
      const program = fakeProgram({});
      program.getSemanticDiagnostics = async () => {
        if (mode === "death") {
          process.exitCode = 42;
          process.emit("exit", 42, null);
          throw new Error("connection disposed after backend exit");
        }
        if (mode === "client-error") throw new Error("client diagnostic decoder failed");
        return [];
      };
      const p = { configFileName: call.openProjects![0], currentDirectory: root,
        parsedCommandLine: { errors: [], fileNames: [], options: {} }, program };
      return { getProjects: () => [p], getConfiguredProject: () => p, async dispose() { disposals++; } };
    };
    fake.api.close = async () => { closes++; };
    const api = Object.assign(fake.api, { client: { process } });
    return { api, process, closes: () => closes, disposals: () => disposals };
  }

  test("actual TS7 project factory retires the outer cached API after timeout", async () => {
    const sessions = [transport("timeout"), transport("healthy")];
    let created = 0;
    const adapter = new Ts7ApiAdapter({ timeoutMs: 25, apiFactory: async () => sessions[created++]!.api });
    try {
      expect((await adapter.checkProject("first", project(files()))).status).toBe("timeout");
      expect(await adapter.checkProject("second", project(files()))).toMatchObject({ status: "ok", executed: true });
      expect(created).toBe(2);
      expect(sessions[0]!.process.kills).toBe(1);
    } finally { await adapter.close(); }
  });

  for (const mode of ["death", "pending-death"] as const) {
    test(`observed backend ${mode} is crash evidence and the actual factory recovers`, async () => {
      const sessions = [transport(mode), transport("healthy")];
      let created = 0;
      const adapter = new Ts7ApiAdapter({ timeoutMs: 200, apiFactory: async () => sessions[created++]!.api });
      try {
        expect(await adapter.checkProject("first", project(files()))).toMatchObject({
          status: "crash", executed: true, processFailure: { kind: "exit", exitCode: 42 },
        });
        expect(await adapter.checkProject("second", project(files()))).toMatchObject({ status: "ok", executed: true });
        expect(created).toBe(2);
      } finally { await adapter.close(); }
    });
  }

  test("a live client's decoding exception is uncovered, not a candidate crash", async () => {
    const live = transport("client-error");
    const adapter = new Ts7ApiAdapter({ apiFactory: async () => live.api });
    try {
      expect(await adapter.checkProject("case", project(files()))).toMatchObject({ status: "skip", executed: true });
      expect(live.process.kills).toBe(0);
    } finally { await adapter.close(); }
  });

  test("a timed-out injected API is not killed or reacquired through the outer factory", async () => {
    const shared = transport("timeout");
    const adapter = new Ts7ApiAdapter({ api: shared.api, timeoutMs: 25 });
    try {
      expect((await adapter.checkProject("first", project(files()))).status).toBe("timeout");
      expect(await adapter.checkProject("second", project(files()))).toMatchObject({ status: "skip", executed: false });
      expect(shared.process.kills).toBe(0);
    } finally { await adapter.close(); }
  });
});

const nestedProjectWithRelated: ProjectInput = {
  cwd: "project", invocation: { kind: "project", configPath: "project/tsconfig.json" },
  files: [
    { path: "project/tsconfig.json", text: '{"compilerOptions":{"noEmit":true,"types":[]},"include":["src/**/*.ts"]}' },
    { path: "shared/types.ts", text: 'export interface Required { key: string; }\n' },
    { path: "project/src/main.ts", text: 'import type { Required } from "../../shared/types";\nexport const value: Required = {};\n' },
  ],
};

describe("real TS7 project factory regressions", () => {
  test("nested main and sibling related diagnostics use full input tree paths", async () => {
    const adapter = new Ts7ApiAdapter();
    try {
      const result = await adapter.checkProject("nested", nestedProjectWithRelated);
      expect(result.status).toBe("ok");
      const d = result.diagnostics.find((d) => d.code === 2741)!;
      expect(d).toMatchObject({ file: "project/src/main.ts", line: 1, col: 13 });
      expect(d.related).toContainEqual(expect.objectContaining({ file: "shared/types.ts", code: 2728 }));
      expect(d.fullText).toContain("project/src/main.ts(2,14)");
      expect(d.raw).toHaveProperty("fileName");
    } finally { await adapter.close(); }
  }, 30_000);

  test("real SDK session is recreated after a pending snapshot exceeds the deadline", async () => {
    const { API } = await import("typescript-7-1/async");
    const original = API.prototype.createSnapshot;
    const seen = new Set<unknown>();
    API.prototype.createSnapshot = async function (this: InstanceType<typeof API>, ...args: Parameters<typeof original>) {
      seen.add(this);
      const result = await original.apply(this, args);
      if (seen.size === 1) await new Promise(() => {});
      return result;
    } as typeof original;
    const adapter = new Ts7ApiAdapter({ timeoutMs: 2_000 });
    try {
      expect((await adapter.checkProject("timeout", project(files()))).status).toBe("timeout");
      expect((await adapter.checkProject("next", project(files()))).status).toBe("ok");
      expect(seen.size).toBe(2);
    } finally { API.prototype.createSnapshot = original; await adapter.close(); }
  }, 30_000);
});


describe("project session edge cases", () => {
  test("late factory resolution after close cannot leave a running backend", async () => {
    let release!: (api: ProjectApiClientLike) => void;
    const pending = new Promise<ProjectApiClientLike>((resolve) => { release = resolve; });
    let kills = 0;
    const fake = Object.assign(fakeApi().api, { client: { process: {
      stdin: { end() {} }, kill() { kills++; return true; }, unref() {},
    } } });
    const adapter = new Ts7ApiAdapter({ apiFactory: async () => pending, timeoutMs: 100 });
    const work = adapter.checkProject("late", project(files()));
    await new Promise((resolve) => setTimeout(resolve, 5));
    await adapter.close();
    release(fake);
    expect(await work).toMatchObject({ status: "skip", executed: false });
    expect(kills).toBe(1);
  });

  test("unresolved factory is a bounded invocation gap, never candidate timeout", async () => {
    const adapter = new Ts7ApiAdapter({ apiFactory: async () => new Promise(() => {}), timeoutMs: 20 });
    try {
      const result = await adapter.checkProject("init", project(files()));
      expect(result).toMatchObject({ status: "skip", executed: false });
      expect(result.message).toContain("初始化超时");
      expect(await adapter.checkProject("next", project(files()))).toMatchObject({ status: "skip", executed: false });
    } finally { await adapter.close(); }
  });

  test("factory returning an already-retired API is not silently executed again", async () => {
    let calls = 0;
    const fake = fakeApi();
    fake.api.createSnapshot = async () => { calls++; return new Promise(() => {}); };
    const adapter = new Ts7ApiAdapter({ apiFactory: async () => fake.api, timeoutMs: 20 });
    try {
      expect((await adapter.checkProject("first", project(files()))).status).toBe("timeout");
      expect(await adapter.checkProject("next", project(files()))).toMatchObject({ status: "skip", executed: false });
      expect(calls).toBe(1);
    } finally { await adapter.close(); }
  });

  test("real SDK launch failure is not a crash even when Node reports exitCode -2", async () => {
    const adapter = new Ts7ApiAdapter({ tsserverPath: "/nonexistent/tsc-compa-backend", timeoutMs: 500 });
    try {
      expect(await adapter.checkProject("launch", project(files()))).toMatchObject({ status: "skip", executed: false });
    } finally { await adapter.close(); }
  });

  test("parallel callers wait for each bounded snapshot rather than timing out in queue", async () => {
    let active = 0, max = 0, calls = 0;
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const fake = fakeApi();
    const original = fake.api.createSnapshot.bind(fake.api);
    fake.api.createSnapshot = async (args) => {
      active++; max = Math.max(max, active);
      if (++calls === 1) { entered.resolve(); await release.promise; }
      active--; return original(args);
    };
    const adapter = new Ts7ApiAdapter({ apiFactory: async () => fake.api, timeoutMs: 2_000 });
    try {
      const first = adapter.checkProject("a", project(files()));
      await Promise.race([entered.promise, first.then(() => { throw new Error("First case did not enter its snapshot"); })]);
      const second = adapter.checkProject("b", project(files()));
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(calls).toBe(1);
      release.resolve();
      const results = await Promise.all([first, second]);
      expect(results.map((r) => r.status)).toEqual(["ok", "ok"]);
      expect(max).toBe(1);
    } finally { release.resolve(); await adapter.close(); }
  });
});


test("real TS7 factory observes fatal death before deadline and rotates the backend", async () => {
  const { API } = await import("typescript-7-1/async");
  const original = API.prototype.createSnapshot;
  const seen = new Set<InstanceType<typeof API>>();
  API.prototype.createSnapshot = async function (this: InstanceType<typeof API>, ...args: Parameters<typeof original>) {
    seen.add(this);
    const snapshot = await original.apply(this, args);
    if (seen.size === 1) {
      (this as unknown as { client: { process: { kill(signal: string): boolean } } }).client.process.kill("SIGKILL");
      await new Promise(() => {});
    }
    return snapshot;
  } as typeof original;
  const adapter = new Ts7ApiAdapter({ timeoutMs: 2_000 });
  try {
    expect(await adapter.checkProject("dies", project(files()))).toMatchObject({
      status: "crash", executed: true, processFailure: { kind: "signal", signal: "SIGKILL" },
    });
    expect((await adapter.checkProject("next", project(files()))).status).toBe("ok");
    expect(seen.size).toBe(2);
  } finally { API.prototype.createSnapshot = original; await adapter.close(); }
}, 30_000);

test("timeout cancels a snapshot's temporary root even if a custom request never settles", async () => {
  const { existsSync } = await import("node:fs");
  let root = "";
  const fake = fakeApi();
  fake.api.createSnapshot = async (params) => {
    root = dirname(params.openProjects![0]!);
    return new Promise(() => {});
  };
  const adapter = new Ts7ApiAdapter({ apiFactory: async () => fake.api, timeoutMs: 20 });
  try {
    expect((await adapter.checkProject("hang", project(files()))).status).toBe("timeout");
    expect(root).not.toBe("");
    expect(existsSync(root)).toBe(false);
  } finally { await adapter.close(); }
});

// Exercise the real SDK's connection/initialize boundary, not a fresh fake
// factory that cannot reproduce races in the installed SDK.
interface InjectedSdkClient {
  process?: { pid?: number; exitCode: number | null; signalCode: NodeJS.Signals | null; kill(signal: NodeJS.Signals): boolean };
  connection?: { dispose(): void };
  connectViaSpawn(options: unknown): Promise<void>;
  sendRequestWithTiming(type: { method: string }, params: unknown): Promise<unknown>;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function waitForExit(child: NonNullable<InjectedSdkClient["process"]>) {
  for (let attempt = 0; attempt < 200 && child.exitCode === null && child.signalCode === null; attempt++) await sleep(5);
  expect(child.exitCode !== null || child.signalCode !== null).toBe(true);
}

describe("real TS7 lifecycle follow-up", () => {
  test("transport disposal before delayed exit belongs to the first case; next case succeeds", async () => {
    const { API } = await import("typescript-7-1/async");
    const original = API.prototype.createSnapshot;
    const sessions = new Set<InstanceType<typeof API>>();
    API.prototype.createSnapshot = async function (...args: Parameters<typeof original>) {
      sessions.add(this);
      const snapshot = await original.apply(this, args);
      if (sessions.size === 1) {
        const client = (this as unknown as { client: InjectedSdkClient }).client;
        const child = client.process!;
        snapshot.getProjects()[0]!.program.getSemanticDiagnostics = async () => {
          client.connection!.dispose();
          setTimeout(() => child.kill("SIGKILL"), 10);
          throw new Error("transport closed before child exit");
        };
      }
      return snapshot;
    };
    const adapter = new Ts7ApiAdapter({ timeoutMs: 2_000 });
    try {
      expect(await adapter.checkProject("first", project(files()))).toMatchObject({
        id: "first", status: "crash", executed: true, processFailure: { kind: "signal", signal: "SIGKILL" },
      });
      // No arbitrary delay between cases: recovery is part of checkProject.
      expect(await adapter.checkProject("next", project(files()))).toMatchObject({ id: "next", status: "ok", executed: true });
      expect(sessions.size).toBe(2);
    } finally { API.prototype.createSnapshot = original; await adapter.close(); }
  }, 30_000);

  test("a closed transport without exit evidence is uncovered and retired, not reused", async () => {
    const { API } = await import("typescript-7-1/async");
    const original = API.prototype.createSnapshot;
    const sessions = new Set<InstanceType<typeof API>>();
    API.prototype.createSnapshot = async function (...args: Parameters<typeof original>) {
      sessions.add(this);
      const snapshot = await original.apply(this, args);
      if (sessions.size === 1) {
        snapshot.getProjects()[0]!.program.getSemanticDiagnostics = async () => {
          (this as unknown as { client: InjectedSdkClient }).client.connection!.dispose();
          throw new Error("transport disposed without independently observed process exit");
        };
      }
      return snapshot;
    };
    const adapter = new Ts7ApiAdapter({ timeoutMs: 2_000 });
    try {
      expect(await adapter.checkProject("closed", project(files()))).toMatchObject({ status: "skip", executed: true });
      expect((await adapter.checkProject("next", project(files()))).status).toBe("ok");
      expect(sessions.size).toBe(2);
    } finally { API.prototype.createSnapshot = original; await adapter.close(); }
  }, 30_000);

  for (const mode of ["timeout", "explicit-close"] as const) {
    test(`${mode} during delayed spawn and stalled initialize cannot leak a late child`, async () => {
      const { API } = await import("typescript-7-1/async");
      const original = API.prototype.createSnapshot;
      const sessions: InstanceType<typeof API>[] = [];
      let release!: () => void;
      const gate = new Promise<void>((resolve) => { release = resolve; });
      let entered!: () => void;
      const connecting = new Promise<void>((resolve) => { entered = resolve; });
      let spawned!: (child: NonNullable<InjectedSdkClient["process"]>) => void;
      const childCreated = new Promise<NonNullable<InjectedSdkClient["process"]>>((resolve) => { spawned = resolve; });
      API.prototype.createSnapshot = async function (...args: Parameters<typeof original>) {
        if (!sessions.includes(this)) {
          sessions.push(this);
          if (sessions.length === 1) {
            const client = (this as unknown as { client: InjectedSdkClient }).client;
            const originalSpawn = client.connectViaSpawn.bind(client);
            client.connectViaSpawn = async (options) => {
              entered();
              await gate;
              try { await originalSpawn(options); } finally { if (client.process) spawned(client.process); }
            };
            const send = client.sendRequestWithTiming.bind(client);
            client.sendRequestWithTiming = async (type, params) => type.method === "initialize" ? new Promise(() => {}) : send(type, params);
          }
        }
        return original.apply(this, args);
      };
      const adapter = new Ts7ApiAdapter({ timeoutMs: mode === "timeout" ? 500 : 2_000, closeGraceMs: 10 });
      try {
        const work = adapter.checkProject("first", project(files()));
        await connecting;
        if (mode === "explicit-close") await adapter.close();
        expect((await work).status).toBe(mode === "timeout" ? "timeout" : "skip");
        // The process does not yet exist at retirement. Release spawn afterward.
        release();
        const child = await childCreated;
        await waitForExit(child);
        if (mode === "timeout") {
          expect((await adapter.checkProject("next", project(files()))).status).toBe("ok");
          expect(sessions.length).toBe(2);
        }
        await adapter.close();
        await waitForExit(child);
      } finally {
        release();
        API.prototype.createSnapshot = original;
        for (const api of sessions) terminateApiTransport(api as unknown as ProjectApiClientLike);
        await adapter.close();
      }
    }, 30_000);
  }

  test("explicit close while snapshot is in flight cancels it, never reports our SIGKILL as crash", async () => {
    const { API } = await import("typescript-7-1/async");
    const original = API.prototype.createSnapshot;
    let entered!: () => void;
    const ready = new Promise<void>((resolve) => { entered = resolve; });
    let root = "";
    let child!: NonNullable<InjectedSdkClient["process"]>;
    API.prototype.createSnapshot = async function (...args: Parameters<typeof original>) {
      root = dirname((args as unknown as [SnapshotCall])[0].openProjects![0]!);
      const snapshot = await original.apply(this, args);
      child = (this as unknown as { client: InjectedSdkClient }).client.process!;
      entered();
      await new Promise(() => {});
      return snapshot;
    };
    const adapter = new Ts7ApiAdapter({ timeoutMs: 2_000 });
    try {
      const work = adapter.checkProject("cancelled", project(files()));
      await ready;
      await adapter.close();
      expect(await work).toMatchObject({ status: "skip", skipReason: expect.stringContaining("取消") });
      expect((await import("node:fs")).existsSync(root)).toBe(false);
      await waitForExit(child);
    } finally { API.prototype.createSnapshot = original; await adapter.close(); }
  }, 30_000);
});


describe("diagnostic file identities", () => {
  test("only exact SDK library files and their bundled alias have a stable identity", () => {
    const known = ["/sdk/lib/lib.es5.d.ts"];
    expect(diagnosticFileIdentity("/project", "/sdk/lib/lib.es5.d.ts", known)).toBe("sdk-lib/lib.es5.d.ts");
    expect(diagnosticFileIdentity("/project", "bundled:///libs/lib.es5.d.ts", known)).toBe("sdk-lib/lib.es5.d.ts");
    for (const file of ["/unrelated/lib.es5.d.ts", "/sdk/lib/not-a-library.ts", "bundled:///libs/../lib.es5.d.ts", "bundled:///libs/unavailable.d.ts", "file:///secret/lib.es5.d.ts"]) {
      expect(diagnosticFileIdentity("/project", file, known)).toBeUndefined();
    }
    // Same basename inside the submitted tree remains a project file.
    expect(diagnosticFileIdentity("/project", "/project/lib.es5.d.ts", known)).toBe("lib.es5.d.ts");
    expect(diagnosticFileIdentity("/project", "/sdk/lib/lib.es5.d.ts", [])).toBeUndefined();
  });

  test("library enumeration does not whitelist arbitrary SDK-adjacent files or links", async () => {
    const { writeFileSync, mkdirSync, symlinkSync } = await import("node:fs");
    const directory = mkdtempSync(join(tmpdir(), "tsc-sdk-identity-test-"));
    try {
      writeFileSync(join(directory, "lib.es5.d.ts"), "");
      writeFileSync(join(directory, "lib.d.ts"), "");
      writeFileSync(join(directory, "secrets.ts"), "");
      mkdirSync(join(directory, "lib.nested.d.ts"));
      symlinkSync(join(directory, "secrets.ts"), join(directory, "lib.link.d.ts"));
      expect(sdkLibraryFiles(directory).map((file) => file.slice(file.lastIndexOf("/") + 1)).sort()).toEqual(["lib.d.ts", "lib.es5.d.ts"]);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  });

  test("project related diagnostics preserve known SDK identity without exposing unknown external paths", async () => {
    const fake = fakeApi((call) => ({ groups: { semantic: [diagnostic({
      fileName: join(dirname(call.openProjects![0]!), "src/a.ts"),
      relatedInformation: [
        diagnostic({ fileName: "/sdk/lib/lib.es5.d.ts", code: 6203 }),
        diagnostic({ fileName: "/unrelated/lib.es5.d.ts", code: 6203 }),
      ],
    })] } }));
    const adapter = new ProjectAsyncAdapter({ api: fake.api, sdkLibraryFiles: ["/sdk/lib/lib.es5.d.ts"] });
    try {
      const result = await adapter.checkProject("related", project(files()));
      expect(result.status).toBe("ok");
      expect(result.diagnostics[0]!.related![0]).toMatchObject({ file: "sdk-lib/lib.es5.d.ts", line: 0, col: 0, code: 6203 });
      expect(result.diagnostics[0]!.related![1]!.file).toBeUndefined();
      // Original diagnostics are intentionally retained as raw evidence.
      expect(result.diagnostics[0]!.related![1]!.raw).toHaveProperty("fileName", "/unrelated/lib.es5.d.ts");
    } finally { await adapter.close(); }
  });

  test("real TS7 related declaration points to its SDK library with a stable identity", async () => {
    const adapter = new Ts7ApiAdapter();
    try {
      const result = await adapter.checkProject("sdk-related", project([
        { path: "tsconfig.json", text: '{"compilerOptions":{"noEmit":true,"types":[]}}' },
        { path: "main.ts", text: "interface Array<T> { length: string; }" },
      ]));
      expect(result.status).toBe("ok");
      expect(result.diagnostics.find((d) => d.code === 2717)!.related).toContainEqual(expect.objectContaining({ file: "sdk-lib/lib.es5.d.ts", code: 6203, line: 1325, col: 4 }));
    } finally { await adapter.close(); }
  }, 30_000);
});
