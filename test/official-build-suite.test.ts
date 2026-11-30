import { describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { tmpdir } from "node:os";
import { sha256 } from "../src/provenance.ts";
import { classifyEmit, parseBuildOutput, runOne } from "../scripts/official-build-suite.ts";
import { verifyCliInventory } from "../scripts/official-cli-inventory.ts";

const inventory = (captured: readonly unknown[], records: readonly unknown[]) => verifyCliInventory({
  runnerCommit: "3e9236361fa97a9e6c685f4833ac457ae2d8c50a", records, captured,
});

const buildRecord = {
  test: "TestBuildSample", scenario: "sample", baseline: "tsbuild", id: "TestBuildSample/tsbuild/sample",
  baselineId: "tsbuild/sample", kind: "build", args: ["--b"], argsPresent: true, cwd: "/work/solution",
  edits: 0, envKeys: [], outputIsTTY: false, ignoreCase: false, windowsStyleRoot: "",
  restoration: "one-shot-build-candidate",
};

const capture = {
  test: "captured-official-cli", id: buildRecord.id, baselineId: buildRecord.baselineId, build: true,
  cwd: buildRecord.cwd, args: ["--b"],
  files: [{ path: "/work/solution/tsconfig.json", content: "{}" }, { path: "/work/solution/a.ts", content: "export {};" }],
  postFiles: [
    { path: "/work/solution/tsconfig.json", content: "{}" },
    { path: "/work/solution/a.ts", content: "export {};" },
    { path: "/work/solution/a.js", content: "export {};\n" },
  ],
  output: "[HH:MM:SS AM] Projects in this build: \r\n    * tsconfig.json\r\n\r\n",
  status: 0,
};

describe("build inventory contract", () => {
  test("a one-shot build is restorable; edits still are not", () => {
    const ok = verifyCliInventory({ runnerCommit: "3e9236361fa97a9e6c685f4833ac457ae2d8c50a",
      records: [buildRecord], captured: [capture] });
    expect(ok.records[0]).toMatchObject({ kind: "build", restoration: "one-shot-build-candidate" });
    expect(() => verifyCliInventory({ runnerCommit: "3e9236361fa97a9e6c685f4833ac457ae2d8c50a",
      records: [{ ...buildRecord, edits: 1, restoration: "not-supported", reason: "edits" }], captured: [capture] }))
      .toThrow(/not a one-shot candidate/);
  });

  test("postFiles requires build=true and must not be spliced onto a check capture", () => {
    expect(() => verifyCliInventory({ runnerCommit: "3e9236361fa97a9e6c685f4833ac457ae2d8c50a",
      records: [{ ...buildRecord, kind: "check", restoration: "one-shot-check-candidate" }],
      captured: [{ ...capture, build: false }] })).toThrow(/build=true/);
    expect(() => verifyCliInventory({ runnerCommit: "3e9236361fa97a9e6c685f4833ac457ae2d8c50a",
      records: [{ ...buildRecord, kind: "watch", restoration: "not-supported", reason: "watch" }],
      captured: [capture] })).toThrow(/not a one-shot candidate/);
  });
});

describe("build emit classification", () => {
  test("buildinfo bytes are unknown, but file existence and compiler outputs are compared", () => {
    const pre = new Map([["tsconfig.json", "h1"]]);
    const expected = new Map([...pre, ["a.js", "h3"], ["tsconfig.tsbuildinfo", "old-buildinfo"],
      ["tsconfig.tsbuildinfo.readable.baseline.txt", "runner-written"]]);
    const actual = new Map([...pre, ["a.js", "h3"], ["tsconfig.tsbuildinfo", "new-buildinfo"]]);
    expect(classifyEmit(expected, actual, pre)).toMatchObject({ added: [], changed: [], missing: [],
      notComparable: ["tsconfig.tsbuildinfo"], runnerOnly: ["tsconfig.tsbuildinfo.readable.baseline.txt"], exact: null, scopedEqual: true });
    actual.delete("tsconfig.tsbuildinfo");
    expect(classifyEmit(expected, actual, pre)).toMatchObject({ missing: ["tsconfig.tsbuildinfo"], exact: false, scopedEqual: false });
  });

  test("records overwrites, deletions, missing and extra effects on existing paths", () => {
    const pre = new Map([["a.js", "before"], ["old.js", "old"]]);
    const expected = new Map([["a.js", "after"]]);
    expect(classifyEmit(expected, pre, pre)).toMatchObject({ added: ["old.js"], changed: ["a.js"], expectedDeletions: ["old.js"], actualDeletions: [], exact: false });
    expect(classifyEmit(expected, expected, pre)).toMatchObject({ added: [], changed: [], expectedDeletions: ["old.js"], actualDeletions: ["old.js"], exact: true });
    expect(classifyEmit(pre, expected, pre)).toMatchObject({ missing: ["old.js"], changed: ["a.js"], exact: false });
  });
});

test("build output verifies the official cwd and rejects hidden or out-of-project diagnostic output", () => {
  expect(parseBuildOutput("/work/solution", "/work/solution", "/work/solution/a.ts(1,2): error TS2322: expected\n"))
    .toMatchObject({ status: "ok", diagnostics: [{ file: "a.ts", line: 0, col: 1, code: 2322, message: "expected" }] });
  expect(parseBuildOutput("/work/solution", "/work/solution", "/other/a.ts(1,2): error TS2322: bad\n")).toMatchObject({ status: "unsupported" });
  expect(parseBuildOutput("/work/solution", "/work/solution", "[12:34:56 AM] error TS2322: hidden\n")).toMatchObject({ status: "unsupported" });
});

test("a workflow-relative launch path, fatal exit and changed continuation are not equal", () => {
  const root = mkdtempSync(join(tmpdir(), "tsc-official-build-entry-"));
  try {
    const body = { ...capture, output: "", postFiles: capture.files };
    const binDirectory = join(root, "bin");
    mkdirSync(binDirectory);
    const checker = join(binDirectory, "tsc");
    const executable = relative(process.cwd(), checker);
    for (const [shell, signal, exit] of [["kill -SEGV $$", "SIGSEGV", null], ["exit 42", null, 42]] as const) {
      writeFileSync(checker, `#!/bin/sh\n${shell}\n`);
      chmodSync(checker, 0o700);
      expect(runOne(body, executable, 5000)).toMatchObject({ status: "crash", process: { signal, actualExit: exit } });
    }
    const header = "a.ts(1,1): error TS2322: bad assignment";
    const continued = { ...body, status: 1, output: `${header}\n  Retain this explanation.\n` };
    writeFileSync(checker, `#!/bin/sh\nprintf '%s\\n' '${header}'\nexit 1\n`);
    const cleanReceipt = { id: capture.id, pass: "build" as const, sourceFileCount: 1, defaultLibs: [], testLibs: [] };
    const noLibraryFixture = { libHashes: new Map<string, string>(), syntheticLibBytes: 651 };
    expect(runOne(continued, executable, 5000, { fixture: noLibraryFixture, receipts: [cleanReceipt] }))
      .toMatchObject({ diagnostics: { equal: false, expectedCount: 1, actualCount: 1 } });
    expect(runOne(continued, executable, 5000)).toMatchObject({ status: "partial", diagnostics: { equal: null } });
    writeFileSync(checker, "#!/bin/sh\nexit 5\n");
    expect(runOne(body, executable, 5000)).toMatchObject({ status: "partial", process: { officialExit: 0, actualExit: 5, sameExit: false } });
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("build aggregate statistics cannot hide unrecognized output", () => {
  const stats = "Projects in scope: 1\nProjects built: 1\nAggregate Files: 2\nAggregate Total time: 0.029s\n";
  expect(parseBuildOutput("/work/solution", "/work/solution", stats)).toMatchObject({ status: "ok", diagnostics: [], actorLines: 4 });
  expect(parseBuildOutput("/work/solution", "/work/solution", `${stats}Aggregate Errors: 3\n`)).toMatchObject({ status: "unsupported" });
});

test("build execution keeps sibling configs relative to the original cwd and compares their effects", () => {
  const root = mkdtempSync(join(tmpdir(), "tsc-official-build-siblings-"));
  try {
    const checker = join(root, "tsc");
    writeFileSync(checker, `#!/bin/sh\ntest "$1" = "-b" && test -f ../configs/base.json || exit 9\necho generated > a.js\n`);
    chmodSync(checker, 0o700);
    const base = { path: "/work/configs/base.json", content: "{}" };
    const result = runOne({ ...capture, args: ["-b"], output: "", files: [...capture.files, base],
      postFiles: [...capture.files, base, { path: "/work/solution/a.js", content: "generated\n" }],
    }, checker, 5_000, { fixture: { libHashes: new Map(), syntheticLibBytes: 0 },
      receipts: [{ id: capture.id, pass: "build", sourceFileCount: 1, defaultLibs: [], testLibs: [] }] });
    expect(result).toMatchObject({ status: "diagnostics-and-emit", diagnostics: { equal: true }, emit: { scopedEqual: true },
      pre: expect.arrayContaining([expect.objectContaining({ path: "configs/base.json" })]) });
    expect(runOne({ ...capture, args: ["-b", "@flags.rsp"] }, checker, 5_000)).toMatchObject({ status: "uncovered" });
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("partial historical links neither hide regular file changes nor become verified deletions", () => {
  const pre = new Map([["link", "symlink:../old"], ["a.d.ts", "old"]]);
  const expected = new Map([["a.d.ts", "new"]]);
  const actual = new Map([["link", "symlink:../new"], ["a.d.ts", "new"], ["new-link", "symlink:a.d.ts"]]);
  expect(classifyEmit(expected, actual, pre, ["link"])).toMatchObject({ scope: "observed-files-only", exact: null,
    unobservedPaths: ["link", "new-link"], scopedEqual: true, expectedDeletions: [], actualDeletions: [] });
  actual.set("a.d.ts", "different");
  expect(classifyEmit(expected, actual, pre, ["link"])).toMatchObject({ scope: "observed-files-only", changed: ["a.d.ts"], scopedEqual: false, exact: false });
});


test("Build preserves case-supplied libraries and output siblings without changing the shared fixture", () => {
  const root = mkdtempSync(join(tmpdir(), "tsc-official-build-libs-"));
  try {
    const checker = join(root, "tsc");
    const content = "// override ﬁxture\n";
    const defaultLibrary = "// synthetic\n";
    const actualText = `#!/bin/sh
set -eu
lib=../../tslibs/TS/Lib
test "$PWD" = "$(pwd)"
test "$1" = "--b"
test "$lib/tsc" -ef "$0"
grep -qx '// override ﬁxture' "$lib/lib.d.ts"
grep -qx '// synthetic' "$lib/lib.es5.d.ts"
test ! -e ../out/a.js
mkdir ../out
printf 'built\\n' > ../out/a.js
printf '// changed\\n' > "$lib/lib.d.ts"
`;
    writeFileSync(checker, actualText);
    chmodSync(checker, 0o700);
    const original = join(root, "lib.d.ts");
    writeFileSync(original, defaultLibrary);
    writeFileSync(join(root, "lib.es5.d.ts"), defaultLibrary);
    const libPath = "/home/src/tslibs/TS/Lib/lib.d.ts";
    const cwd = "/home/src/work/solution";
    const files = [{ path: `${cwd}/a.ts`, content: "export {};" }, { path: libPath, content }];
    const own = { ...capture, cwd, files, output: "", postFiles: [files[0]!, { path: libPath, content: "// changed\n" },
      { path: "/home/src/work/out/a.js", content: "built\n" }] };
    const fixture = { binarySha256: sha256(actualText), syntheticLibBytes: Buffer.byteLength(defaultLibrary),
      libHashes: new Map(["lib.d.ts", "lib.es5.d.ts"].map((name) => [name, sha256(defaultLibrary)])) };
    const receipt = { id: own.id, pass: "build" as const, sourceFileCount: 2, testLibs: [],
      defaultLibs: [{ path: libPath, sha256: sha256(content), bytes: Buffer.byteLength(content) }] };
    const proof = { fixture, receipts: [receipt] };
    expect(runOne(own, checker, 5_000, proof)).toMatchObject({ status: "diagnostics-and-emit", restored: true, executed: true,
      libraryInputs: receipt.defaultLibs, libraryBinarySha256: fixture.binarySha256, emit: { exact: true, scopedEqual: true } });
    expect(readFileSync(original, "utf8")).toBe(defaultLibrary);
    expect(runOne({ ...own, postFiles: [files[0]!, { path: libPath, content }, own.postFiles[2]!] }, checker, 5_000, proof))
      .toMatchObject({ emit: { exact: false, changed: [libPath] } });
    expect(runOne(own, checker, 5_000, { ...proof, receipts: [{ ...receipt,
      defaultLibs: [{ ...receipt.defaultLibs[0]!, bytes: content.length }] }] }))
      .toMatchObject({ status: "uncovered", reason: expect.stringContaining("交付与官方构建 Program 不符") });
    expect(runOne(own, checker, 5_000, { ...proof, receipts: [{ ...receipt, id: "unrelated-case" }] }))
      .toMatchObject({ status: "uncovered", reason: expect.stringContaining("未取得官方构建 Program") });
    expect(runOne(own, checker, 5_000, { ...proof, fixture: { ...fixture, binarySha256: sha256("wrong") } }))
      .toMatchObject({ status: "uncovered", reason: expect.stringContaining("二进制副本哈希不符") });
    const disguised = { ...own, files: [files[0]!, { path: libPath, symlink: "../elsewhere" }] };
    expect(runOne(disguised, checker, 5_000, proof)).toMatchObject({ status: "uncovered" });
    const strayWriter = actualText + "touch ../../outside-reported-root\n";
    writeFileSync(checker, strayWriter);
    expect(runOne(own, checker, 5_000, { ...proof, fixture: { ...fixture, binarySha256: sha256(strayWriter) } }))
      .toMatchObject({ status: "partial", emitGap: expect.stringContaining("outside-reported-root") });
    writeFileSync(checker, actualText);
    writeFileSync(join(root, "lib.es5.d.ts"), "wrong shared bytes");
    expect(runOne(own, checker, 5_000, proof)).toMatchObject({ status: "uncovered", reason: expect.stringContaining("共享声明库已改变") });
  } finally { rmSync(root, { recursive: true, force: true }); }
});

const outputPaths = {
  root: "/work/solution", cwd: "/work/solution", libraryRoot: "/work/typescript", libraries: new Set(["lib.d.ts"]),
  bundledNames: new Set(["lib.dom.d.ts"]), files: new Set(["a.ts", "b.d.ts", "tsconfig.json", "node_modules/@typescript/lib-dom/index.d.ts"]),
  emitted: new Set(["a.js"]),
};

const from = "/work/solution/a.ts";
const start = `======== Resolving module './b' from '${from}'. ========`;
const step = "File '/work/solution/b.d.ts' exists - use it as a name resolution result.";
const end = "======== Module name './b' was successfully resolved to '/work/solution/b.d.ts'. ========";
const note = "a.ts(1,1): error TS2307: Bad import.";
const explain = "../typescript/lib.d.ts\n   Default library for target 'ES2026'\na.ts\n   Part of 'files' list in tsconfig.json";
const parseOutput = (text: string) => parseBuildOutput(outputPaths.root, outputPaths.cwd, text, outputPaths);

test("Build keeps repeated multi-project file lists, verified trace frames, and diagnostics separate", () => {
  const project1 = "[HH:MM:SS AM] Building project 'tsconfig.json'...";
  const project2 = "[01:02:03 AM] Building project 'other/tsconfig.json'...";
  const output = [project1, start, step, end, note, "TSFILE: /work/solution/a.js", explain, project2, explain, ""].join("\n");
  expect(parseOutput(output)).toMatchObject({ status: "ok", actorLines: 2,
    files: [
      { kind: "emitted", file: "a.js" }, { kind: "explain", file: "@official-lib/lib.d.ts" }, { kind: "explain", file: "a.ts" },
      { kind: "explain", file: "@official-lib/lib.d.ts" }, { kind: "explain", file: "a.ts" },
    ], traces: [{ module: "./b", from: "a.ts", resolved: "b.d.ts", lines: [start, step, end] }],
    diagnostics: [{ file: "a.ts", code: 2307, continuation: [] }],
  });
  expect(parseOutput(`${note}\n  The file is in the program because:\n    Part of 'files' list in tsconfig.json\n`))
    .toMatchObject({ status: "ok", diagnostics: [{ code: 2307,
      continuation: ["  The file is in the program because:", "    Part of 'files' list in tsconfig.json"] }] });
  expect(parseOutput("error TS6053: File '/work/solution/x.ts' not found.")).toMatchObject({
    status: "ok", diagnostics: [{ code: 6053, message: "File 'x.ts' not found." }],
  });
});

test("Build does not discard unknown files, malformed trace frames, fake status, or diagnostics concealed in either block", () => {
  const synthetic = "/work/solution/__lib_node_modules_lookup_lib.dom.d.ts__.ts";
  const lib = (directory: string, module: string) => [
    `======== Resolving module '${module}' from '${directory}'. ========`,
    `======== Module name '${module}' was successfully resolved to '/work/solution/node_modules/@typescript/lib-dom/index.d.ts'. ========`,
  ].join("\n");
  expect(parseOutput(lib(synthetic, "@typescript/lib-dom"))).toMatchObject({ status: "ok", traces: [{ from: synthetic.split("/").at(-1) }] });
  for (const invalid of [
    lib(synthetic, "@typescript/lib-es5"), lib(synthetic.replace("/solution/", "/solution/unknown/"), "@typescript/lib-dom"),
    `${start}\n${step}`, `${start}\n${note}\n${end}`, `${start}\n${step}\n${end.replace("b.d.ts", "missing.d.ts")}`,
    "TSFILE: /other/a.js", "/other/a.ts\n   Part of 'files' list in tsconfig.json",
    "a.ts\n   unknown explanation", `a.ts\n   ${note}`, "    * a.json",
    "[00:00:00 AM] Project 'a.json' is out of date because of an unknown failure",
  ]) expect(parseOutput(invalid)).toMatchObject({ status: "unsupported" });
});

test("successful parse without an error cannot explain a failed build; a list-only invocation cannot prove a clean check", () => {
  const root = mkdtempSync(join(tmpdir(), "tsc-official-build-no-errors-"));
  try {
    const checker = join(root, "tsc");
    writeFileSync(checker, "#!/bin/sh\nexit 1\n");
    chmodSync(checker, 0o700);
    const proof = { fixture: { libHashes: new Map<string, string>(), syntheticLibBytes: 0 },
      receipts: [{ id: capture.id, pass: "build" as const, sourceFileCount: 1, defaultLibs: [], testLibs: [] }] };
    expect(runOne({ ...capture, output: "", status: 1 }, checker, 5_000, proof)).toMatchObject({
      status: "partial", diagnostics: { equal: null, reason: expect.stringContaining("未取得对应的错误诊断") },
    });
    writeFileSync(checker, "#!/bin/sh\nexit 0\n");
    expect(runOne({ ...capture, output: "", args: ["--b", "--listFilesOnly"] }, checker, 5_000, proof)).toMatchObject({
      status: "partial", diagnostics: { equal: null, reason: expect.stringContaining("不执行完整类型检查") },
    });
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("Build preserves a verified symlink alias in a trace and rejects an escape", () => {
  const alias = end.replace("/b.d.ts", "/pkg/b.d.ts");
  const paths = { ...outputPaths, files: new Set([...outputPaths.files, "packages/b.d.ts"]), links: new Map([["pkg", "packages"]]) };
  expect(parseBuildOutput(paths.root, paths.cwd, `${start}\n${alias}`, paths))
    .toMatchObject({ status: "ok", traces: [{ resolved: "pkg/b.d.ts" }] });
  for (const target of ["../packages", "pkg"]) {
    expect(parseBuildOutput(paths.root, paths.cwd, `${start}\n${alias}`, { ...paths, links: new Map([["pkg", target]]) }))
      .toMatchObject({ status: "unsupported" });
  }
});


test("sibling build outputs do not become inputs and stdout/stderr remain separate evidence", () => {
  const root = mkdtempSync(join(tmpdir(), "tsc-official-build-output-sibling-"));
  try {
    const checker = join(root, "tsc");
    writeFileSync(checker, "#!/bin/sh\nset -eu\ntest ! -e ../generated/a.js\nmkdir ../generated\nprintf 'generated' > ../generated/a.js\necho 'error TS2307: expected' >&2\nexit 1\n");
    chmodSync(checker, 0o700);
    const own = { ...capture, output: "error TS2307: expected\n", status: 1, postFiles: [...capture.files,
      { path: "/work/generated/a.js", content: "generated" }] };
    const proof = { fixture: { libHashes: new Map<string, string>(), syntheticLibBytes: 0 },
      receipts: [{ id: own.id, pass: "build" as const, sourceFileCount: 1, defaultLibs: [], testLibs: [] }] };
    expect(runOne(own, checker, 5_000, proof)).toMatchObject({ status: "diagnostics-and-emit", diagnostics: { equal: true },
      emit: { exact: true }, output: { stdout: "", stderr: own.output }, text: { equal: false, stdoutSha256: sha256(""), stderrSha256: sha256(own.output) } });
  } finally { rmSync(root, { recursive: true, force: true }); }
});
