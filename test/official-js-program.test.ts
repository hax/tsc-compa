import { describe, expect, test } from "bun:test";
import { sha256 as sha256Of } from "../src/provenance.ts";
import {
  assessOfficialJsProgramGaps, buildOfficialJsProgramInput, canonicalJson, normalizedAbsolutePath, officialRootPlan,
  programOptionsSha256, verifyOfficialJsProgramInput, type RawOfficialJsProgramInput,
} from "../src/official-js-program.ts";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkoutCommit, convertRecords, type ProgramCapture } from "../scripts/official-js-program.ts";

const HASH = "a".repeat(64);
const COMMIT = "050880ce59e30b356b686bd3144efe24f875ebc8";

const raw = (overrides: Partial<RawOfficialJsProgramInput> = {}): RawOfficialJsProgramInput => {
  const fixture: RawOfficialJsProgramInput = {
    corpus: "6.0.3",
    commit: COMMIT,
    runnerSha256: HASH,
    id: "compiler/A.ts#default",
    source: "compiler/A.ts",
    label: "",
    suiteTitle: "compiler tests for tests/cases/compiler/A.ts",
    currentDirectory: "/.src",
    vfsCwd: "/.src",
    rootFiles: ["a.ts"],
    programRoots: ["a.ts"],
    rootTransform: [{ path: "a.ts", kind: "verbatim" }],
    configNormalized: false,
    caseSensitive: true,
    otherFiles: [],
    documents: [{ unitName: "a.ts", content: "export {};\n" }],
    observedTree: [],
    runnerSymlinks: [],
    documentSymlinks: [],
    harnessSettings: { target: "es2015" },
    rawCompilerOptions: null,
    effectiveOptions: { target: 2 },
    reference: { path: null, sha256: null, baselineText: null, passed: true, failure: null },
    officialDiagnostics: [],
    ...overrides,
    ...(overrides.rootFiles !== undefined && overrides.programRoots === undefined
      ? {
          programRoots: overrides.rootFiles.filter((path) => !/\.json$/i.test(path)),
          rootTransform: overrides.rootFiles.map((path) => {
            const normalized = path.startsWith("/") ? path : `/.src/${path}`;
            if (/\.json$/i.test(normalized)) return { path: normalized, kind: "json-filtered" as const };
            return { path: normalized === path ? path : normalized, kind: normalized === path ? "verbatim" as const : "config-absolute" as const };
          }),
        }
      : {}),
  };
  // Synthetic test fixture only: production records must use observed runner
  // VFS entries, never derive this field from their document writes.
  if (overrides.observedTree === undefined) {
    const entries = new Map<string, { path: string; sha256: string }>();
    for (const { unitName, content } of fixture.documents) {
      const path = normalizedAbsolutePath(unitName, fixture.vfsCwd);
      const key = fixture.caseSensitive === false ? path.toLowerCase() : path;
      entries.set(key, { path: entries.get(key)?.path ?? path, sha256: sha256Of(content) });
    }
    fixture.observedTree = [...entries.values()];
  }
  return fixture;
};

describe("official JS Program input evidence", () => {
  test("keeps exact roots, tree, options and links", () => {
    const input = buildOfficialJsProgramInput(raw({
      rootFiles: ["a.ts", "types/lib.d.ts"],
      programRoots: ["a.ts", "types/lib.d.ts"],
      rootTransform: [
        { path: "a.ts", kind: "verbatim" },
        { path: "types/lib.d.ts", kind: "verbatim" },
      ],
      otherFiles: ["other.ts"],
      documents: [
        { unitName: "a.ts", content: "export {};\n", fileOptions: { foo: "bar" } },
        { unitName: "types/lib.d.ts", content: "declare const x: number;\n" },
        { unitName: "other.ts", content: "export const y = 1;\n" },
      ],
      runnerSymlinks: [{ path: "/.src/monorepo/node_modules/pkg", target: "/.src/monorepo/pkg" }],
      harnessSettings: { target: "es2015", module: "commonjs" },
      rawCompilerOptions: { baseUrl: "/.src" },
      effectiveOptions: { baseUrl: "/.src", target: 2, module: 1 },
    }));
    expect(input.complete).toBe(true);
    expect(input.rootFiles).toEqual(["a.ts", "types/lib.d.ts"]);
    expect(input.programRoots).toEqual(["a.ts", "types/lib.d.ts"]);
    expect(input.rootTransform).toEqual([
      { path: "a.ts", kind: "verbatim" },
      { path: "types/lib.d.ts", kind: "verbatim" },
    ]);
    expect(input.otherFiles).toEqual(["other.ts"]);
    expect(input.documents.map((document) => document.unitName)).toEqual(["a.ts", "types/lib.d.ts", "other.ts"]);
    expect(input.tree.map((entry) => entry.unitName)).toEqual(["/.src/a.ts", "/.src/other.ts", "/.src/types/lib.d.ts"]);
    expect(input.documents.find((document) => document.unitName === "a.ts")!.fileOptions).toEqual({ foo: "bar" });
    expect(input.links).toEqual([{ path: "/.src/monorepo/node_modules/pkg", target: "/.src/monorepo/pkg", source: "runner-symlink" }]);
    expect(input.options.harness).toEqual({ target: "es2015", module: "commonjs" });
    expect(input.options.raw).toEqual({ baseUrl: "/.src" });
    expect(input.options.effectiveSha256).toBe(programOptionsSha256({ baseUrl: "/.src", target: 2, module: 1 }));
    expect(verifyOfficialJsProgramInput(JSON.parse(JSON.stringify(input)))).toEqual(input);
  });

  test("rejects roots or other files that were not delivered", () => {
    expect(() => buildOfficialJsProgramInput(raw({ rootFiles: ["missing.ts"] }))).toThrow("not among the captured documents");
    expect(() => buildOfficialJsProgramInput(raw({ otherFiles: ["missing.ts"] }))).toThrow("not among the captured documents");
    expect(() => buildOfficialJsProgramInput(raw({ rootFiles: ["a.ts"], otherFiles: ["a.ts"] }))).toThrow("both a root and an other file");
  });

  test("rejects failed comparisons, unbacked non-zero diagnostics and duplicate documents", () => {
    expect(() => buildOfficialJsProgramInput(raw({
      reference: { path: null, sha256: null, baselineText: null, passed: false, failure: "changed" },
    }))).toThrow("did not pass");
    expect(() => buildOfficialJsProgramInput(raw({
      officialDiagnostics: [{ code: 2322, category: 1, file: "/a.ts", start: 0, length: 1, message: "x", related: [] }],
    }))).toThrow("no errors baseline was compared");
    // Repeated @filename is legal in the official runner: later writes win.
    const overwritten = buildOfficialJsProgramInput(raw({
      documents: [{ unitName: "a.ts", content: "first" }, { unitName: "a.ts", content: "second" }],
    }));
    expect(overwritten.documents.map((document) => document.order)).toEqual([0, 1]);
    expect(overwritten.tree).toHaveLength(1);
    expect(overwritten.tree[0]).toMatchObject({
      unitName: "/.src/a.ts",
      sha256: overwritten.documents[1]!.sha256,
      length: "second".length,
      content: "second",
      writes: [0, 1],
    });
  });

  test("verification rejects forged option hashes and status mismatches", () => {
    const input = buildOfficialJsProgramInput(raw());
    const forged = JSON.parse(JSON.stringify(input));
    forged.options.effective.target = 99;
    expect(() => verifyOfficialJsProgramInput(forged)).toThrow("effective option hash does not match");

    const status = JSON.parse(JSON.stringify(input));
    status.reference.passed = false;
    expect(() => verifyOfficialJsProgramInput(status)).toThrow("reference did not pass");

    const diagnostics = JSON.parse(JSON.stringify(input));
    diagnostics.reference.path = diagnostics.reference.path ?? "A.errors.txt";
    diagnostics.reference.sha256 = HASH;
    diagnostics.reference.diagnostics = [{ code: 2322, category: 1, file: "/a.ts", start: 0, length: 1, message: "x", related: [] }];
    expect(() => verifyOfficialJsProgramInput(diagnostics)).toThrow("diagnostic hash does not match");
  });

  test("reports recognized loss gaps without mistaking them for candidate failures", () => {
    const withLib = buildOfficialJsProgramInput(raw({
      rootFiles: ["a.ts"],
      programRoots: ["a.ts", "/.lib/react16.d.ts"],
      rootTransform: [
        { path: "a.ts", kind: "verbatim" },
        { path: "/.lib/react16.d.ts", kind: "test-lib" },
      ],
      effectiveOptions: { target: 2, libFiles: "react16.d.ts" },
      hostMounts: [{ path: "/.lib", source: "tests/lib", files: ["react.d.ts", "react16.d.ts"], treeSha256: HASH }],
      documents: [{ unitName: "a.ts", content: "export {};\n" }],
    }));
    expect(assessOfficialJsProgramGaps(withLib).map((gap) => gap.code)).toContain("host-mounted-library");

    const absolute = buildOfficialJsProgramInput(raw({
      rootFiles: ["/foo.jsx"],
      documents: [{ unitName: "/foo.jsx", content: "export {};\n" }],
    }));
    expect(assessOfficialJsProgramGaps(absolute)).toEqual([{ code: "absolute-virtual-root", detail: "/foo.jsx" }]);

    const normal = buildOfficialJsProgramInput(raw());
    expect(assessOfficialJsProgramGaps(normal)).toEqual([]);
  });

  test("canonical JSON is key-order independent", () => {
    expect(canonicalJson({ b: 1, a: [2, { d: 3, c: 4 }] })).toBe(canonicalJson({ a: [2, { c: 4, d: 3 }], b: 1 }));
  });
});

describe("capture conversion fail-closed per instance", () => {
  const capture = (records: ProgramCapture["records"]): ProgramCapture => ({
    schema: "tsc-compa-official-js-program-raw",
    version: 1,
    runner: { root: "/runner", entry: "built/local/run.js", packageVersion: "6.0.3", instrumentation: "runtime wrapper" },
    registration: { describeCalls: 1, itCalls: 1, errors: [] },
    mocha: { stats: null, passes: [], failures: [] },
    loadError: null,
    runError: null,
    records,
  });

  const repeated = (): ProgramCapture["records"][number] => {
    const first = "file1";
    const second = "file3-first";
    const last = "file3-second";
    return {
      suiteTitle: "conformance tests for tests/cases/conformance/A.ts",
      testTitle: "before",
      compileRoots: ["file1.ts", "file3.ts", "file3.ts"],
      inputFiles: [
        { unitName: "file1.ts", sha256: sha256Of(first), fileOptions: {} },
        { unitName: "file3.ts", sha256: sha256Of(second), fileOptions: {} },
        { unitName: "file3.ts", sha256: sha256Of(last), fileOptions: {} },
      ],
      otherFiles: [],
      harnessSettings: {},
      rawCompilerOptions: null,
      currentDirectory: "/.src",
      vfsCwd: "/.src",
      runnerSymlinks: [],
      documentSymlinks: [],
      documents: [
        { unitName: "file1.ts", content: first },
        { unitName: "file3.ts", content: second },
        { unitName: "file3.ts", content: last },
      ],
      observedTree: [
        { path: "/.src/file1.ts", sha256: sha256Of(first) },
        { path: "/.src/file3.ts", sha256: sha256Of(last) },
      ],
      effectiveOptions: {},
      programRootFiles: ["file1.ts", "file3.ts", "file3.ts"],
      programSourceNames: ["file1.ts", "file3.ts"],
      fullTitle: "conformance tests for tests/cases/conformance/A.ts",
      baseline: { configuredName: "A.ts", diagnostics: [] },
      baselinePassed: true,
      baselineFailure: null,
    };
  };

  const record = (overrides: Partial<ProgramCapture["records"][number]> = {}): ProgramCapture["records"][number] => ({
    suiteTitle: "compiler tests for tests/cases/compiler/A.ts",
    testTitle: "before",
    compileRoots: ["a.ts"],
    inputFiles: [{ unitName: "a.ts", sha256: "0".repeat(64), fileOptions: {} }],
    otherFiles: [],
    harnessSettings: { target: "es2015" },
    rawCompilerOptions: null,
    currentDirectory: "/.src",
    vfsCwd: "/.src",
    runnerSymlinks: [],
    documentSymlinks: [],
    documents: [{ unitName: "a.ts", content: "export {};\n" }],
    observedTree: [{ path: "/.src/a.ts", sha256: sha256Of("export {};\n") }],
    effectiveOptions: { target: 2 },
    programRootFiles: ["a.ts"],
    programSourceNames: ["a.ts"],
    fullTitle: "compiler tests for tests/cases/compiler/A.ts",
    baseline: { configuredName: "A.ts", diagnostics: [] },
    baselinePassed: true,
    baselineFailure: null,
    ...overrides,
  });

  test("a single bad record becomes a gap while good records still convert", () => {
    const good = record();
    good.inputFiles[0]!.sha256 = sha256Of(good.documents[0]!.content);
    const bad = record({ documents: [{ unitName: "a.ts", content: "changed\n" }] });
    const { inputs, gaps } = convertRecords(capture([good, bad]), "/runner", "/runner/tests/baselines/reference", "6.0.3", COMMIT, HASH);
    expect(inputs).toHaveLength(1);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]!.reason).toContain("hash differs");
  });

  test("a repeated @filename keeps its write order and final VFS state", () => {
    // Real shape from 5.9.3 autoAccessorNoUseDefineForClassFields.ts: file3.ts
    // is declared twice and both occurrences are passed to compileFiles.
    const record = repeated();
    const { inputs, gaps } = convertRecords(capture([record]), "/runner", "/runner/tests/baselines/reference", "6.0.3", COMMIT, HASH);
    expect(gaps).toEqual([]);
    const [input] = inputs;
    expect(input!.rootFiles).toEqual(["file1.ts", "file3.ts", "file3.ts"]);
    const built = verifyOfficialJsProgramInput(input!);
    expect(built.documents.map((document) => document.order)).toEqual([0, 1, 2]);
    expect(built.documents.map((document) => document.unitName)).toEqual(["file1.ts", "file3.ts", "file3.ts"]);
    expect(built.tree).toHaveLength(2);
    expect(built.tree[0]).toMatchObject({ unitName: "/.src/file1.ts", sha256: sha256Of("file1"), length: 5, content: "file1", writes: [0] });
    expect(built.tree[1]).toMatchObject({ unitName: "/.src/file3.ts", sha256: sha256Of("file3-second"), length: 12, content: "file3-second", writes: [1, 2] });
  });

  test("a failed baseline comparison is a gap, not evidence", () => {
    const failed = record({ baselinePassed: false, baselineFailure: "The baseline file A.errors.txt has changed." });
    failed.inputFiles[0]!.sha256 = sha256Of(failed.documents[0]!.content);
    const { inputs, gaps } = convertRecords(capture([failed]), "/runner", "/runner/tests/baselines/reference", "6.0.3", COMMIT, HASH);
    expect(inputs).toHaveLength(0);
    expect(gaps[0]!.reason).toContain("did not pass");
  });

  test("a failed pre-emit observation cannot use a post-emit tree as input evidence", () => {
    const unverified = { ...repeated(), inputObservationGap: "missing pre-emit VFS observation" };
    const result = convertRecords(capture([unverified]), "/runner", "/runner/tests/baselines/reference", "6.0.3", COMMIT, HASH);
    expect(result.inputs).toEqual([]);
    expect(result.gaps[0]?.reason).toContain("missing pre-emit VFS observation");
  });

  test("a capture without an observed final VFS tree is a gap", () => {
    const missing = record();
    missing.inputFiles[0]!.sha256 = sha256Of(missing.documents[0]!.content);
    delete missing.observedTree;
    const { inputs, gaps } = convertRecords(capture([missing]), "/runner", "/runner/tests/baselines/reference", "6.0.3", COMMIT, HASH);
    expect(inputs).toHaveLength(0);
    expect(gaps[0]!.reason).toContain("no observed final VFS tree");
  });
});

describe("reviewer blockers: path base, per-file symlinks, root transform", () => {
  test("configFilePath and pathsBasePath survive as strings", () => {
    // Real shape from compiler/pathMappingWithoutBaseUrl1.ts: dropping these
    // makes the same runner report TS2307 for `p1`.
    const options = {
      configFilePath: "/project/tsconfig.json",
      paths: { p1: ["./lib/p1"] },
      pathsBasePath: "/project",
      module: 1,
    };
    const input = buildOfficialJsProgramInput(raw({
      rootFiles: ["/project/index.ts"],
      documents: [
        { unitName: "/project/index.ts", content: "import { p1 } from 'p1';\n" },
        { unitName: "/project/lib/p1/index.ts", content: "export const p1 = 0;\n" },
      ],
      effectiveOptions: options,
      rawCompilerOptions: { configFilePath: "/project/tsconfig.json", paths: { p1: ["./lib/p1"] }, pathsBasePath: "/project", module: 1 },
    }));
    expect(input.options.effective).toMatchObject({
      configFilePath: "/project/tsconfig.json",
      pathsBasePath: "/project",
    });
    expect(input.options.raw).toMatchObject({ configFilePath: "/project/tsconfig.json", pathsBasePath: "/project" });
    // An AST-shaped configFile can only be represented by its identity.
    const withAst = buildOfficialJsProgramInput(raw({
      effectiveOptions: options,
      configNormalized: true, programRoots: ["/.src/a.ts"], rootTransform: [{ path: "/.src/a.ts", kind: "config-absolute" }],
      effectiveConfigFile: { fileName: "/project/tsconfig.json", sha256: sha256Of("{}"), length: 2 },
    }));
    expect(assessOfficialJsProgramGaps(withAst).map((gap) => gap.code)).toContain("configuration-file-object");
  });

  test("a document @symlink becomes a real link, not a bare option string", () => {
    // Real shape from compiler/moduleResolutionWithSymlinks.ts.
    const link = "/src/library-b/node_modules/library-a/index.ts";
    const target = "/src/library-a/index.ts";
    const input = buildOfficialJsProgramInput(raw({
      rootFiles: ["/src/app.ts", "/src/library-a/index.ts", "/src/library-b/index.ts"],
      documents: [
        { unitName: "/src/app.ts", content: "export {};\n" },
        { unitName: "/src/library-a/index.ts", content: "export class MyClass {}\n", fileOptions: { symlink: link } },
        { unitName: "/src/library-b/index.ts", content: "export {};\n" },
      ],
      documentSymlinks: [{ path: link, target }],
    }));
    expect(input.links).toEqual([{ path: link, target, source: "document-symlink" }]);
    expect(input.documents.find((document) => document.unitName === target)!.fileOptions).toEqual({ symlink: link });
  });

  test("only known root transformations are accepted", () => {
    const withJson = buildOfficialJsProgramInput(raw({
      rootFiles: ["a.ts", "node_modules/typescript/package.json"],
      programRoots: ["a.ts"],
      rootTransform: [
        { path: "a.ts", kind: "verbatim" },
        { path: "node_modules/typescript/package.json", kind: "json-filtered" },
      ],
      documents: [
        { unitName: "a.ts", content: "export {};\n" },
        { unitName: "node_modules/typescript/package.json", content: "{}\n" },
      ],
    }));
    expect(withJson.rootTransform).toEqual([
      { path: "a.ts", kind: "verbatim" },
      { path: "node_modules/typescript/package.json", kind: "json-filtered" },
    ]);

    // A TS source disappearing from Program roots is not a legal transform.
    expect(() => buildOfficialJsProgramInput(raw({
      rootFiles: ["a.ts", "b.ts"],
      programRoots: ["a.ts"],
      documents: [{ unitName: "a.ts", content: "export {};\n" }, { unitName: "b.ts", content: "export {};\n" }],
    }))).toThrow("the official root plan produces");

    // A forged transform list is rejected during verification too.
    const forged = JSON.parse(JSON.stringify(withJson));
    forged.rootTransform = [];
    expect(() => verifyOfficialJsProgramInput(forged)).toThrow("rootTransform does not match the official root plan");
  });
});

describe("root plan rejects non-equivalent programs", () => {
  test("reordering or duplicating roots is not equivalent", () => {
    const two = (programRoots: string[], rootTransform: { path: string; kind: "verbatim" | "cwd-absolute" }[]) => raw({
      rootFiles: ["a.ts", "b.ts"],
      programRoots,
      rootTransform,
      documents: [{ unitName: "a.ts", content: "export {};\n" }, { unitName: "b.ts", content: "export {};\n" }],
    });
    expect(() => buildOfficialJsProgramInput(two(["b.ts", "a.ts"], [
      { path: "a.ts", kind: "verbatim" }, { path: "b.ts", kind: "verbatim" },
    ]))).toThrow("order and multiplicity matter");
    // A duplicate root changes the sequence even though both roots are present.
    expect(() => buildOfficialJsProgramInput(two(["a.ts", "a.ts"], [
      { path: "a.ts", kind: "verbatim" }, { path: "b.ts", kind: "verbatim" },
    ]))).toThrow("order and multiplicity matter");
  });

  test("an unrequested host library root is rejected", () => {
    expect(() => buildOfficialJsProgramInput(raw({
      rootFiles: ["a.ts"],
      programRoots: ["a.ts", "/.ts/not-delivered.d.ts"],
      rootTransform: [
        { path: "a.ts", kind: "verbatim" },
        { path: "/.ts/not-delivered.d.ts", kind: "built-file" },
      ],
      effectiveOptions: { includeBuiltFile: "not-delivered.d.ts" },
      hostMounts: [{ path: "/.ts", source: "built/local", files: ["lib.d.ts"], treeSha256: HASH }],
    }))).toThrow("not present in the captured /.ts mount");
  });

  test("a requested libFiles entry must exist in the recorded mount", () => {
    expect(() => buildOfficialJsProgramInput(raw({
      rootFiles: ["a.ts"],
      programRoots: ["a.ts", "/.lib/nope.d.ts"],
      rootTransform: [
        { path: "a.ts", kind: "verbatim" },
        { path: "/.lib/nope.d.ts", kind: "test-lib" },
      ],
      effectiveOptions: { libFiles: "nope.d.ts" },
      hostMounts: [{ path: "/.lib", source: "tests/lib", files: ["react.d.ts"], treeSha256: HASH }],
    }))).toThrow("not present in the captured /.lib mount");
  });
});

describe("runner commit authentication", () => {
  test("a marker alone is not provenance", () => {
    const dir = mkdtempSync(join(tmpdir(), "tsc-js-marker-"));
    try {
      writeFileSync(join(dir, ".tsc-compa-runner-commit"), "c63de15a992d37f0d6cec03ac7631872838602cb");
      expect(() => checkoutCommit(dir)).toThrow("not authenticated");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe("PR #48 capture fidelity blockers", () => {
  test("relative and cwd-absolute names are one VFS file and the later write wins", () => {
    // Real harness behaviour: `a.ts` and `/.src/a.ts` are the same address.
    const input = buildOfficialJsProgramInput(raw({
      rootFiles: ["a.ts"],
      programRoots: ["a.ts"],
      rootTransform: [{ path: "a.ts", kind: "verbatim" }],
      documents: [
        { unitName: "a.ts", content: 'const n: number = "bad";' },
        { unitName: "/.src/a.ts", content: "const n: number = 1;", partition: "other" },
      ],
    }));
    // Actual final VFS and Program source text from the pinned 5.9.3 harness:
    // the later numeric assignment wins and the diagnostic set is empty.
    expect(input.tree).toHaveLength(1);
    expect(input.tree[0]).toMatchObject({
      unitName: "/.src/a.ts",
      sha256: sha256Of("const n: number = 1;"),
      content: "const n: number = 1;",
      writes: [0, 1],
    });
    expect(verifyOfficialJsProgramInput(JSON.parse(JSON.stringify(input))).tree).toEqual(input.tree);

    // A harness-observed final tree is an independent check, not a second
    // spelling of the raw write list. If it disagrees, conversion fails closed.
    const observed = buildOfficialJsProgramInput(raw({
      rootFiles: ["a.ts"],
      programRoots: ["a.ts"],
      rootTransform: [{ path: "a.ts", kind: "verbatim" }],
      documents: [{ unitName: "a.ts", content: "final\n" }],
      observedTree: [{ path: "/.src/a.ts", sha256: sha256Of("final\n") }],
    }));
    expect(observed.observedTree).toEqual([{ path: "/.src/a.ts", sha256: sha256Of("final\n") }]);
    expect(() => buildOfficialJsProgramInput(raw({
      rootFiles: ["a.ts"],
      programRoots: ["a.ts"],
      rootTransform: [{ path: "a.ts", kind: "verbatim" }],
      documents: [{ unitName: "a.ts", content: "final\n" }],
      observedTree: [{ path: "/.src/a.ts", sha256: sha256Of("stale\n") }],
    }))).toThrow("reconstructed final tree disagrees with the observed VFS");
    const forgedObservation = JSON.parse(JSON.stringify(observed));
    forgedObservation.observedTree[0].sha256 = sha256Of("forged\n");
    expect(() => verifyOfficialJsProgramInput(forgedObservation)).toThrow("observedTree disagrees with the reconstructed final tree");
  });

  test("case-insensitive harness folds A.ts and a.ts into one file", () => {
    const input = buildOfficialJsProgramInput(raw({
      caseSensitive: false,
      rootFiles: ["A.ts"],
      programRoots: ["A.ts"],
      rootTransform: [{ path: "A.ts", kind: "verbatim" }],
      otherFiles: [],
      documents: [
        { unitName: "A.ts", content: "first\n" },
        { unitName: "a.ts", content: "second\n", partition: "root" },
      ],
    }));
    expect(input.tree).toHaveLength(1);
    // The VFS keeps the first directory-entry spelling; the later write wins.
    expect(input.tree[0]).toMatchObject({ unitName: "/.src/A.ts", content: "second\n", writes: [0, 1] });
  });

  test("omitted case policy is the harness default, explicit false folds", () => {
    // `Harness.Compiler.compileFiles` defaults `useCaseSensitiveFileNames` to
    // true; only an explicit false creates an ignore-case VFS.
    const documents = [
      { unitName: "A.ts", content: "first\n" },
      { unitName: "a.ts", content: "second\n", partition: "root" as const },
    ];
    const defaults = buildOfficialJsProgramInput(raw({
      caseSensitive: undefined,
      rootFiles: ["A.ts"],
      programRoots: ["A.ts"],
      rootTransform: [{ path: "A.ts", kind: "verbatim" }],
      documents,
    }));
    expect(defaults.caseSensitive).toBe(true);
    expect(defaults.tree).toHaveLength(2);
    const folded = buildOfficialJsProgramInput(raw({
      caseSensitive: false,
      rootFiles: ["A.ts"],
      programRoots: ["A.ts"],
      rootTransform: [{ path: "A.ts", kind: "verbatim" }],
      documents,
    }));
    expect(folded.tree).toHaveLength(1);
  });

  test("root normalization matches the official path routine", () => {
    for (const name of ["./a.ts", "sub/../a.ts"]) {
      expect(officialRootPlan({
        compileRoots: [name], cwd: "/.src", configNormalized: true, mounts: [],
      }).programRoots).toEqual(["/.src/a.ts"]);
    }
    // Without a config the harness passes the name through unchanged.
    expect(officialRootPlan({
      compileRoots: ["./a.ts"], cwd: "/.src", configNormalized: false, mounts: [],
    }).programRoots).toEqual(["./a.ts"]);
    // Ported `ts.getNormalizedAbsolutePath` quirks, verified against 5.9.3:
    // a redundant `//` root and a DOS drive path are rooted and not prefixed.
    expect(normalizedAbsolutePath("//", "/.src")).toBe("//");
    expect(normalizedAbsolutePath("///a.ts", "/.src")).toBe("///a.ts");
    expect(normalizedAbsolutePath("C:/x", "/.src")).toBe("C:/x");
    expect(normalizedAbsolutePath("a/../../b", "/.src")).toBe("/b");
  });
});
