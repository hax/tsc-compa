import { expect, test } from "bun:test";
import { API, type CreateSnapshotParams } from "typescript-7-1/async";
import { Ts7ApiAdapter, type ApiProgramLike } from "../src/adapters/ts7-api.ts";
import { executeOfficialProgramInput, type ProjectApiClientLike } from "../src/adapters/project-async.ts";
import { programOwnedSourceLookup, programSourceHash, verifyProgramDelivery } from "../src/program-receipt.ts";
import type { ProjectInput } from "../src/project-input.ts";

const input: ProjectInput = {
  cwd: ".src", invocation: { kind: "files", files: [".src/use.ts"], args: [] },
  files: [
    { path: ".src/use.ts", text: "import Chunk = require('./mod1'); declare var c: Chunk; c.chunk;" },
    { path: ".src/mod1.ts", text: "export = class { chunk = 1; }" },
    { path: ".src/unread.ts", text: "not valid TS; intentionally not loaded" },
    { path: ".src/package.json", text: '{"type":"commonjs"}' },
  ],
  program: { diagnosticPolicy: "official-program", programPasses: "independent-pre-post", emitOn: "post-emit",
    compilerOptions: { target: 2, module: 1 }, preCompilerOptions: { target: 2, module: 1, traceResolution: false }, caseSensitive: true },
};

function fakeApi(options: { missingEnumeration?: boolean; missingSource?: boolean; lateCorruption?: boolean } = {}) {
  const reads: string[] = [];
  let snapshots = 0, enumerations = 0;
  const api = {
    async createSnapshot(params: Parameters<ProjectApiClientLike["createSnapshot"]>[0]) {
      const snapshotId = ++snapshots;
      const requested = params.createPrograms![0]!;
      const program = {
        id: "program", async getSourceFileNames() {
          enumerations++;
          return ["/.src/use.ts", "/.src/mod1.ts", "/.src/mod1.ts", "/sdk/lib.es5.d.ts", "/outside/unowned.ts", "bundled:///libs/lib.d.ts"];
        },
        async getSourceFile(path: string) {
          reads.push(path);
          if (options.missingSource && path === "/.src/mod1.ts") return undefined;
          return { text: options.lateCorruption && snapshotId === 2 && path === "/.src/mod1.ts"
            ? "export = class {}" : params.fileSystem!.files[path]! };
        },
        async getProgramDiagnostics() { return []; }, async getGlobalDiagnostics() { return []; },
        async getConfigFileParsingDiagnostics() { return []; }, async getSyntacticDiagnostics() { return []; },
        async getSemanticDiagnostics() { return []; }, async getDeclarationDiagnostics() { return []; },
        async emitToString() { return {}; }, async dispose() {},
      };
      if (options.missingEnumeration) delete (program as Partial<typeof program>).getSourceFileNames;
      return { id: snapshotId, operation: { createdPrograms: [program as unknown as ApiProgramLike] },
        getProjects() { return []; },
        getProject() { return { currentDirectory: "/.src", program: program as unknown as ApiProgramLike,
          parsedCommandLine: { fileNames: requested.rootFiles!, options: requested.compilerOptions, errors: [] } }; },
        async dispose() {},
      };
    }, async close() {},
  } as unknown as ProjectApiClientLike;
  return { api, reads, get enumerations() { return enumerations; } };
}

test("each pass captures actual loaded owned files once, never SDK/outside/unread files", async () => {
  const fake = fakeApi();
  const out = await executeOfficialProgramInput(fake.api, "capture", input, { programRoot: "/", sdkLibraryFiles: ["/sdk/lib.es5.d.ts"] });
  expect(out.status).toBe("ok");
  expect(fake.enumerations).toBe(2);
  expect(fake.reads).toEqual(["/.src/use.ts", "/.src/mod1.ts", "/.src/use.ts", "/.src/mod1.ts"]);
  for (const pass of [out.programEvidence!.delivery!.pre, out.programEvidence!.delivery!.post]) {
    expect(pass.loadedOwnedFiles).toEqual(["/.src/use.ts", "/.src/mod1.ts"]);
    expect(Object.keys(pass.observedOwnedFileHashes!)).toEqual([...pass.loadedOwnedFiles!]);
    expect(pass.observedOwnedFileHashes!["/.src/mod1.ts"]).toBe(programSourceHash("export = class { chunk = 1; }"));
  }
  expect(verifyProgramDelivery(input, out.programEvidence)).toBeUndefined();
  // This receipt asserts only the delivered VFS for unread/package files, not SDK reads of them.
  expect(out.programEvidence!.delivery!.pre.observedOwnedFileHashes!["/.src/package.json"]).toBeUndefined();
});

test("independent validation rejects non-root hash corruption in either pass", async () => {
  const out = await executeOfficialProgramInput(fakeApi().api, "capture", input, { programRoot: "/" });
  for (const field of ["pre", "post"] as const) {
    const proof = structuredClone(out.programEvidence!);
    proof.delivery![field].observedOwnedFileHashes = { ...proof.delivery![field].observedOwnedFileHashes, "/.src/mod1.ts": programSourceHash("export = class {}") };
    expect(verifyProgramDelivery(input, proof)).toContain("文件内容或选项");
  }
});

test("post-only changed SDK dependency text is not accepted", async () => {
  const out = await executeOfficialProgramInput(fakeApi({ lateCorruption: true }).api, "capture", input, { programRoot: "/" });
  expect(out.status).toBe("ok");
  expect(out.programEvidence!.delivery!.pre.observedOwnedFileHashes!["/.src/mod1.ts"])
    .not.toBe(out.programEvidence!.delivery!.post.observedOwnedFileHashes!["/.src/mod1.ts"]);
  expect(verifyProgramDelivery(input, out.programEvidence)).toContain("文件内容或选项");
});

test("missing SDK enumeration or a missing loaded source cannot yield verified delivery", async () => {
  const withoutNames = await executeOfficialProgramInput(fakeApi({ missingEnumeration: true }).api, "missing", input, { programRoot: "/" });
  expect(verifyProgramDelivery(input, withoutNames.programEvidence)).toContain("没有从实际检查器");
  const withoutSource = await executeOfficialProgramInput(fakeApi({ missingSource: true }).api, "missing", input, { programRoot: "/" });
  expect(withoutSource.status).toBe("skip");
  expect(withoutSource.message).toContain("已加载用例文件");
});

test("receipt validation rejects absent lists, extra hashes, duplicates and unknown source identities", async () => {
  const out = await executeOfficialProgramInput(fakeApi().api, "capture", input, { programRoot: "/" });
  for (const mutate of [
    (p: NonNullable<typeof out.programEvidence>) => { delete p.delivery!.pre.loadedOwnedFiles; },
    (p: NonNullable<typeof out.programEvidence>) => { p.delivery!.pre.observedOwnedFileHashes = { ...p.delivery!.pre.observedOwnedFileHashes, "/outside/a.ts": "0".repeat(64) }; },
    (p: NonNullable<typeof out.programEvidence>) => { p.delivery!.pre.loadedOwnedFiles = ["/.src/use.ts", "/.src/mod1.ts", "/.src/mod1.ts"]; },
    (p: NonNullable<typeof out.programEvidence>) => { p.delivery!.pre.loadedOwnedFiles = ["/.src/use.ts", "/outside/a.ts"]; },
  ]) { const p = structuredClone(out.programEvidence!); mutate(p); expect(verifyProgramDelivery(input, p)).toBeDefined(); }
});

test("owned path normalization supports explicit links and case policy, excludes arbitrary host files", () => {
  const lookup = programOwnedSourceLookup({ "/Owned/dep.ts": "\uFEFFexport {};" }, { "/Alias": "/Owned", "/Alias2": "/Alias" }, false);
  expect(lookup("/alias2/DEP.ts")).toEqual({ path: "/Owned/dep.ts", text: "\uFEFFexport {};" });
  expect(lookup("/unowned/dep.ts")).toBeUndefined();
  expect(lookup("bundled:///libs/lib.es5.d.ts")).toBeUndefined();
  expect(programOwnedSourceLookup({ "/Owned/dep.ts": "x" }, {}, true)("/owned/dep.ts")).toBeUndefined();
  expect(programOwnedSourceLookup({}, { "/cycle": "/cycle" })("/cycle/a.ts")).toBeUndefined();
  expect(programSourceHash("\uFEFFexport {};")).toBe(programSourceHash("export {};"));
  expect(() => programOwnedSourceLookup({ "/A.ts": "a", "/a.ts": "b" }, {}, false)).toThrow("重名文件");
});

async function realCheck(source: ProjectInput, corruption: boolean | "delete" | "package" = false) {
  const reads: string[] = [];
  const adapter = new Ts7ApiAdapter({ programRoot: "/", programApiFactory: async request => {
    const api = new API({ cwd: request.cwd, useCaseSensitiveFileNames: request.caseSensitive });
    const create = api.createSnapshot.bind(api);
    api.createSnapshot = (async (params?: CreateSnapshotParams) => {
      const delivered = structuredClone(params);
      if (corruption === true) delivered!.fileSystem!.files!["/.src/mod1.ts"] = "export = class {}";
      if (corruption === "delete") delete delivered!.fileSystem!.files!["/.src/mod1.ts"];
      if (corruption === "package") delivered!.fileSystem!.files!["/.src/package.json"] = '{"type":"module"}';
      const snapshot = await create(delivered ?? {});
      for (const program of snapshot.operation.createdPrograms ?? []) {
        const getSource = program.getSourceFile.bind(program);
        program.getSourceFile = async path => { reads.push(String(path)); return getSource(path); };
      }
      return snapshot;
    }) as typeof api.createSnapshot;
    return api as unknown as ProjectApiClientLike;
  } });
  try { return { outcome: await adapter.checkProject("real", source), reads }; }
  finally { await adapter.close(); }
}

test("real fixed TS7: cloned non-root delivery corruption is rejected, correct input accepted", async () => {
  const control = await realCheck(input);
  expect(control.outcome.status).toBe("ok");
  expect(control.outcome.diagnostics).toHaveLength(0);
  expect(verifyProgramDelivery(input, control.outcome.programEvidence)).toBeUndefined();
  const changed = await realCheck(input, true);
  expect(changed.outcome.diagnostics.map(d => d.code)).toContain(2339);
  expect(verifyProgramDelivery(input, changed.outcome.programEvidence)).toContain("文件内容或选项");
  expect(changed.reads).toEqual(["/.src/mod1.ts", "/.src/use.ts", "/.src/mod1.ts", "/.src/use.ts"]);
}, 30_000);

test("real TS7 outgoing VFS receipts detect omitted dependencies and changed non-source files", async () => {
  const control = await realCheck(input);
  expect(verifyProgramDelivery(input, control.outcome.programEvidence, true)).toBeUndefined();
  for (const corruption of ["delete", "package"] as const) {
    const { outcome } = await realCheck(input, corruption);
    expect(outcome.status).toBe("ok");
    expect(outcome.programEvidence?.delivery?.pre.wireVfsSha256).toBeUndefined();
    expect(outcome.programEvidence?.delivery?.post.wireVfsSha256).toBeUndefined();
    expect(verifyProgramDelivery(input, outcome.programEvidence, true)).toContain("实际发送的完整虚拟文件树");
  }
}, 30_000);

test("real fixed TS7: loaded symlink dependencies and BOM/case-insensitive paths verify", async () => {
  const source: ProjectInput = { ...input, files: [
    { path: ".src/use.ts", text: '\uFEFFimport { v } from "./ALIAS/dep"; const a: string = v;' },
    { path: ".src/lib/dep.ts", text: '\uFEFFexport const v: string = "ok";' },
    { kind: "symlink", path: ".src/alias", target: "lib" },
  ], program: { ...input.program!, caseSensitive: false } };
  const result = await realCheck(source);
  expect(result.outcome.status).toBe("ok");
  expect(result.outcome.diagnostics).toHaveLength(0);
  expect(verifyProgramDelivery(source, result.outcome.programEvidence)).toBeUndefined();
  expect(result.reads).toHaveLength(4);
}, 30_000);

test("receipt enumeration stays bounded by loaded owned files, not SDK or unread tree size", async () => {
  const fake = fakeApi();
  const create = fake.api.createSnapshot.bind(fake.api);
  fake.api.createSnapshot = async params => {
    const snapshot = await create(params);
    const program = snapshot.operation!.createdPrograms![0]! as ApiProgramLike & { getSourceFileNames(): Promise<readonly string[]> };
    const names = program.getSourceFileNames.bind(program);
    program.getSourceFileNames = async () => [...await names(), ...Array.from({ length: 10_000 }, (_, i) => `/sdk/lib${i}.d.ts`)];
    return snapshot;
  };
  const largeInput: ProjectInput = { ...input, files: [...input.files,
    ...Array.from({ length: 1_000 }, (_, i) => ({ path: `.src/unread-${i}.ts`, text: "unread" }))] };
  const out = await executeOfficialProgramInput(fake.api, "bounded-reads", largeInput, { programRoot: "/" });
  expect(fake.enumerations).toBe(2);
  expect(fake.reads).toHaveLength(4);
  expect(verifyProgramDelivery(largeInput, out.programEvidence)).toBeUndefined();
});

test("real fixed TS7: symlink entry is verified against its loaded target without a second SDK read", async () => {
  const source: ProjectInput = { ...input, files: [
    { path: ".src/real.ts", text: "export const x = 1;" },
    { kind: "symlink", path: ".src/use.ts", target: "real.ts" },
  ] };
  const result = await realCheck(source);
  expect(result.outcome.status).toBe("ok");
  expect(result.outcome.diagnostics).toHaveLength(0);
  expect(verifyProgramDelivery(source, result.outcome.programEvidence)).toBeUndefined();
  expect(result.reads).toHaveLength(2);
}, 30_000);

test("real fixed TS7 can reject a delivered root without the harness calling it missing input", async () => {
  const checker = new Ts7ApiAdapter({ programRoot: "/", useCaseSensitiveFileNames: true });
  try {
    const rejected: ProjectInput = {
      cwd: ".src", invocation: { kind: "files", files: [".src/a.js"], args: [] },
      files: [{ path: ".src/a.js", text: "var x;" }],
      program: { diagnosticPolicy: "official-program", programPasses: "independent-pre-post", emitOn: "post-emit",
        compilerOptions: { target: 2, allowJs: false, checkJs: true, noEmit: true },
        preCompilerOptions: { target: 2, allowJs: false, checkJs: true, noEmit: true, traceResolution: false } },
    };
    const result = await checker.checkProject("unloaded-root", rejected);
    expect(result.status).toBe("ok");
    expect(result.diagnostics.some(({ code }) => code === 6504)).toBe(true);
    expect(result.programEvidence?.delivery?.pre.observedRootHashes).toEqual({});
    expect(verifyProgramDelivery(rejected, result.programEvidence)).toBeUndefined();
  } finally { await checker.close(); }
});

test("real TS7 preserves drive spelling and checks the actual sources on two virtual drives", async () => {
  const project: ProjectInput = { ...input, files: [
    { path: "A:/foo/bar.ts", text: "var x: number;" },
    { path: "B:/foo/baz.ts", text: "var y: number;" },
  ], invocation: { kind: "files", files: ["A:/foo/bar.ts", "B:/foo/baz.ts"], args: [] },
  program: { ...input.program!, compilerOptions: { target: 2, outDir: "A:/" },
    preCompilerOptions: { target: 2, outDir: "A:/", traceResolution: false } } };
  const adapter = new Ts7ApiAdapter({ programRoot: "/" });
  try {
    const result = await adapter.checkProject("two-drive-fixture", project);
    expect(result.status).toBe("ok");
    expect(result.diagnostics.map(({ code }) => code)).toEqual([5009]);
    expect(verifyProgramDelivery(project, result.programEvidence, true)).toBeUndefined();
    for (const pass of [result.programEvidence!.delivery!.pre, result.programEvidence!.delivery!.post]) {
      expect(pass.roots).toEqual(["A:/foo/bar.ts", "B:/foo/baz.ts"]);
      expect(pass.observedRootHashes).toEqual({ "A:/foo/bar.ts": programSourceHash("var x: number;"),
        "B:/foo/baz.ts": programSourceHash("var y: number;") });
    }
  } finally { await adapter.close(); }
});
