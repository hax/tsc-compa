import { describe, expect, test } from "bun:test";
import {
  assessOfficialJsProgramGaps, buildOfficialJsProgramInput, canonicalJson, programOptionsSha256,
  verifyOfficialJsProgramInput, type RawOfficialJsProgramInput,
} from "../src/official-js-program.ts";

const HASH = "a".repeat(64);
const COMMIT = "050880ce59e30b356b686bd3144efe24f875ebc8";

const raw = (overrides: Partial<RawOfficialJsProgramInput> = {}): RawOfficialJsProgramInput => ({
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
  otherFiles: [],
  documents: [{ unitName: "a.ts", content: "export {};\n" }],
  runnerSymlinks: [],
  documentSymlinks: [],
  harnessSettings: { target: "es2015" },
  rawCompilerOptions: null,
  effectiveOptions: { target: 2 },
  reference: { path: null, sha256: null, baselineText: null, passed: true, failure: null },
  officialDiagnostics: [],
  ...overrides,
});

describe("official JS Program input evidence", () => {
  test("keeps exact roots, tree, options and links", () => {
    const input = buildOfficialJsProgramInput(raw({
      rootFiles: ["a.ts", "types/lib.d.ts"],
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
    expect(input.otherFiles).toEqual(["other.ts"]);
    expect(input.documents.map((document) => document.unitName)).toEqual(["a.ts", "other.ts", "types/lib.d.ts"]);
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
    expect(() => buildOfficialJsProgramInput(raw({
      documents: [{ unitName: "a.ts", content: "x" }, { unitName: "a.ts", content: "y" }],
    }))).toThrow("duplicate document");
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
      rootFiles: ["/.lib/react16.d.ts", "a.ts"],
      documents: [{ unitName: "/.lib/react16.d.ts", content: "export {};\n" }, { unitName: "a.ts", content: "export {};\n" }],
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
