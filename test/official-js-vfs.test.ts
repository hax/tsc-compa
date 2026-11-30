import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildOfficialJsProgramInput, verifyOfficialJsProgramInput, type RawOfficialJsProgramInput } from "../src/official-js-program.ts";
import { officialJsVfs } from "../src/official-js-vfs.ts";
import { jsCandidateInputGap, jsInputFiles, lazyJsMounts, OfficialJsMountError, verifyJsMounts } from "../src/official-js-candidate.ts";
import { sha256 } from "../src/provenance.ts";

function captured(): RawOfficialJsProgramInput {
  const handles = [
    { path: "/.src/node_modules/FOO", target: "/.src/Packages/Foo" },
    { path: "/.src/Alias", target: "/.src/node_modules/FOO" },
    { path: "/.src/broken", target: "/.src/doesnotexist" },
    { path: "/.src/loop", target: "/.src/loop" },
  ];
  return {
    corpus: "6.0.3", commit: "1".repeat(40), runnerSha256: "2".repeat(64), id: "compiler/a.ts#default", source: "compiler/a.ts",
    label: "", suiteTitle: "compiler tests for tests/cases/compiler/a.ts", currentDirectory: "/.src", vfsCwd: "/.src",
    rootFiles: ["main.ts"], programRoots: ["main.ts"], rootTransform: [{ path: "main.ts", kind: "verbatim" }],
    configNormalized: false, caseSensitive: false, otherFiles: ["Packages/Foo/Index.ts", "packages/foo/index.ts"],
    documents: [{ unitName: "main.ts", content: "" }, { unitName: "Packages/Foo/Index.ts", content: "old", partition: "other" },
      { unitName: "packages/foo/index.ts", content: "new", partition: "other" }],
    observedTree: [{ path: "/.src/main.ts", sha256: sha256("") }, { path: "/.src/Packages/Foo/Index.ts", sha256: sha256("new") }],
    runnerSymlinks: handles, documentSymlinks: [], observedLinks: handles, rawCompilerOptions: null, harnessSettings: {}, effectiveOptions: {},
    officialDiagnostics: [], reference: { path: null, sha256: null, baselineText: null, passed: true, failure: null },
  };
}

test("virtual lookup follows observed aliases and preserves first spelling and the last write", () => {
  const input = verifyOfficialJsProgramInput(buildOfficialJsProgramInput(captured()));
  expect(jsCandidateInputGap(input)).toBeUndefined();
  const vfs = officialJsVfs(input, jsInputFiles(input, new Map()));
  expect(vfs.realpath("alias/INDEX.ts")).toBe("/.src/Packages/Foo/Index.ts");
  expect(vfs.read("node_modules/foo/index.ts")).toBe("new");
  expect(vfs.children("alias")).toEqual({ files: ["Index.ts"], directories: [] });
  expect(vfs.isFile("broken")).toBe(false);
  expect(vfs.read("loop")).toBeUndefined();
  vfs.write("alias/new.d.ts", "hi");
  expect(vfs.read("packages/foo/NEW.d.TS")).toBe("hi");
});

test("unobserved, substituted, or missing official link evidence cannot count as restored", () => {
  const raw = captured();
  expect(jsCandidateInputGap(buildOfficialJsProgramInput({ ...raw, observedLinks: undefined }))).toContain("missing observation");
  expect(() => buildOfficialJsProgramInput({ ...raw, observedLinks: [] })).toThrow("observed virtual symlinks disagree");
  const changed = structuredClone(buildOfficialJsProgramInput(raw));
  const links = changed.observedLinks as { path: string; target: string }[];
  links[0]!.target = "/.src/main.ts";
  expect(() => verifyOfficialJsProgramInput(changed)).toThrow("observed virtual symlinks disagree");
});

test("separate virtual drives never alias POSIX paths; drive letters keep the first spelling", () => {
  const orig = captured();
  const root = "A:/pkg/main.ts";
  const sources = [
    { unitName: root, content: "entry", partition: "root" as const },
    { unitName: "a:/PKG/Main.ts", content: "written last", partition: "root" as const },
    { unitName: "/A:/pkg/main.ts", content: "not a drive", partition: "other" as const },
    { unitName: "B:/pkg/main.ts", content: "other drive", partition: "other" as const },
  ];
  const links = [{ path: "/.src/from-drive", target: "B:/pkg" }, { path: "A:/pkg/other", target: "/.src/../A:/pkg/main.ts" }];
  const input = buildOfficialJsProgramInput({ ...orig, rootFiles: sources.slice(0, 2).map(({ unitName }) => unitName),
    programRoots: sources.slice(0, 2).map(({ unitName }) => unitName),
    rootTransform: sources.slice(0, 2).map(({ unitName: path }) => ({ path, kind: "verbatim" as const })),
    otherFiles: sources.slice(2).map(({ unitName }) => unitName), documents: sources,
    observedTree: [{ path: root, sha256: sha256("written last") }, ...sources.slice(2).map(({ unitName: path, content }) => ({ path, sha256: sha256(content) }))],
    runnerSymlinks: links, observedLinks: links,
  });
  expect(verifyOfficialJsProgramInput(input).tree).toEqual(input.tree);
  expect(jsCandidateInputGap(input)).toBeUndefined();
  const vfs = officialJsVfs(input, jsInputFiles(input, new Map()));
  expect(vfs.realpath("a:/PKG/Main.ts")).toBe(root);
  expect(vfs.read(root)).toBe("written last");
  expect(vfs.read("/.src/from-drive/main.ts")).toBe("other drive");
  expect(vfs.read("A:/pkg/other")).toBe("not a drive");
  expect(vfs.children("a:/")).toEqual({ files: [], directories: ["pkg"] });
  expect(vfs.realpath("/.src/from-drive/main.ts")).toBe("B:/pkg/main.ts");
});

test("shared runner mount is indexed once, lazy, isolated from fixture writes, and fails closed if bytes change", () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "tsc-js-mounts-")));
  try {
    mkdirSync(join(dir, "built/local"), { recursive: true });
    const filename = join(dir, "built/local/lib.d.ts");
    const text = "declare const shared: string;\n";
    writeFileSync(filename, text);
    const name = "lib.d.ts";
    const input = buildOfficialJsProgramInput({ ...captured(), hostMounts: [
      { path: "/.ts", source: "built/local", files: [name], treeSha256: sha256(`${name.length}:${name}${text}\n`) },
      { path: "/.lib", source: "tests/lib", files: [], treeSha256: null },
      { path: "/.projects", source: "tests/projects", files: [], treeSha256: null },
    ] });
    const verified = verifyJsMounts(input.hostMounts, dir);
    expect(verified).toEqual([{ virtualPath: "/.ts/lib.d.ts", hostPath: filename, sha256: sha256(text) }]);
    const shared = lazyJsMounts(verified);
    const files = jsInputFiles(input, new Map());
    const first = officialJsVfs(input, files, shared);
    const second = officialJsVfs(input, files, shared);
    expect(first.children("/.TS")).toEqual({ files: [name], directories: [] });
    first.write("/.ts/lib.d.ts", "changed only in this case");
    expect(first.read("/.ts/lib.d.ts")).toBe("changed only in this case");
    expect(second.read("/.ts/lib.d.ts")).toBe(text);
    writeFileSync(filename, "changed on disk");
    expect(() => verifyJsMounts(input.hostMounts, dir)).toThrow("official mount bytes changed");
    expect(() => officialJsVfs(input, files, lazyJsMounts(verified)).read("/.ts/lib.d.ts")).toThrow(OfficialJsMountError);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
