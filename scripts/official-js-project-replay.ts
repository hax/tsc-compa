// Compare the published old JS compilers against the observed ProjectRunner
// boundary. Resolve the case's original config with the candidate itself;
// recorded effective options and roots are only used to verify that boundary.
import { spawnSync } from "node:child_process";
import { lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, posix, resolve, sep } from "node:path";
import { isDeepStrictEqual as same } from "node:util";
import type ts from "typescript-6-0";
import { countCoverage, coverageHeadline, type CaseCoverage } from "../src/coverage.ts";
import { sha256 } from "../src/provenance.ts";
import { processFailure } from "../src/adapters/process-failure.ts";
import { authorityOf, decode, expectedIds, pins, verifyCapture } from "./official-js-project-capture-schema.mjs";

const candidates = {
  "5.9.3": { module: "typescript-5-9", sha256: "3ae902c92cc44dace175c0e69e13a4b0899f6983c6121d76b9ab8dd5795e7675" },
  "6.0.3": { module: "typescript-6-0", sha256: "569177652966bd528c319171c7dd22860dbf72bde116cbc4f644f1d02bb12e39" },
} as const;
type Version = keyof typeof candidates;
type Compiler = typeof ts & { optionDeclarations: readonly { name: string; type: string | Map<string, number | string> }[];
  matchFiles(path: string, extensions: readonly string[] | undefined, excludes: readonly string[] | undefined,
    includes: readonly string[] | undefined, caseSensitive: boolean, cwd: string, depth: number | undefined,
    getEntries: (path: string) => { files: string[]; directories: string[] }, realpath: (path: string) => string): string[] };
type Diagnostic = { file: string | null; start: number | null; length: number | null; code: number; category: number; message: string; related: Diagnostic[] };
type Source = { file: string; sha256: string };
type Row = { id: string; gap?: { stage: string; reason: string }; input?: { cwd: string; caseOptions: Record<string, unknown>;
  sources: Source[]; defaultLibrary: string; tree: { path: string; kind: string }[]; invocation: {
  operation: "project" | "inputFiles"; roots: string[]; config: { requested: string; base64: string } | null;
  moduleKind: number; harnessCompilerOptions: ts.CompilerOptions; effectiveCompilerOptions: ts.CompilerOptions;
} }; reference?: { result: "passed" | "failed"; reason: string | null; items: Diagnostic[] } };

class ProjectHostError extends Error {}
const hostFailure = (path: string, error: unknown) => new ProjectHostError(`无法核实官方文件 ${path}：${String(error)}`);

const mounts = [["/.src/tests", "tests"], ["/.ts", "built/local"], ["/.lib", "tests/lib"], ["/.projects", "tests/projects"]] as const;
export function projectHostFiles(root: string, cwd: string) {
  const files = new Map<string, string>(); // candidate writes only, never on the host
  const virtual = (p: string) => posix.resolve(cwd, p.replaceAll("\\", "/"));
  const physicalCache = new Map<string, string | undefined>();
  function physical(path: string): string | undefined {
    if (physicalCache.has(path)) return physicalCache.get(path);
    const mount = mounts.find(([target]) => path === target || path.startsWith(`${target}/`));
    if (!mount) return;
    const [target, source] = mount;
    const boundary = join(root, source);
    let requested = boundary;
    try {
      // Do not let the host OS silently merge A.ts and a.ts in the official
      // case-sensitive VFS. Match exact names before each host lookup.
      for (const name of path.slice(target.length).split("/").filter(Boolean)) {
        if (!readdirSync(requested).includes(name)) {
          physicalCache.set(path, undefined);
          return;
        }
        requested = join(requested, name);
      }
      const real = realpathSync(requested);
      if (real !== boundary && !real.startsWith(`${boundary}${sep}`)) throw new ProjectHostError(`Official mount entry escapes its root: ${path}`);
      physicalCache.set(path, real);
      return real;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT" || code === "ENOTDIR") { physicalCache.set(path, undefined); return; }
      throw hostFailure(path, error);
    }
  }
  function kind(path: string) {
    const p = virtual(path);
    if (files.has(p)) return "file";
    if (p === cwd.replace(/\/$/, "") || mounts.some(([prefix]) => prefix.startsWith(p === "/" ? "/" : `${p}/`)) ||
        [...files.keys()].some((key) => key.startsWith(`${p}/`))) return "directory";
    try {
      const host = physical(p);
      if (host === undefined) return;
      const entry = lstatSync(host);
      return entry.isFile() ? "file" : entry.isDirectory() ? "directory" : undefined;
    } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  }
  return {
    kind, virtual,
    read(path: string) {
      const p = virtual(path);
      const written = files.get(p);
      if (written !== undefined) return written.replace(/^\uFEFF/, "");
      if (kind(p) !== "file") return;
      try { return decode(readFileSync(physical(p)!)); }
      catch (error) { throw hostFailure(path, error); }
    },
    write(path: string, text: string) { files.set(virtual(path), text); },
    children(path: string) {
      const p = virtual(path);
      const result = { files: [] as string[], directories: [] as string[] };
      if (kind(p) !== "directory") return result;
      const names = new Set<string>();
      try { const host = physical(p); if (host) for (const name of readdirSync(host)) names.add(name); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
      for (const key of [cwd.replace(/\/$/, ""), ...mounts.map(([name]) => name), ...files.keys()]) {
        const prefix = p === "/" ? p : `${p}/`;
        if (key.startsWith(prefix)) names.add(key.slice(prefix.length).split("/", 1)[0]!);
      }
      for (const name of [...names].filter(Boolean).sort()) {
        const type = kind(posix.join(p, name));
        if (type) result[type === "file" ? "files" : "directories"].push(name);
      }
      return result;
    },
  };
}

const compactOptions = (o: ts.CompilerOptions) => JSON.parse(JSON.stringify(o));
export function projectHarnessOptions(compiler: Compiler, source: Record<string, unknown>, module: number): ts.CompilerOptions {
  const options: Record<string, unknown> = { noErrorTruncation: false, skipDefaultLibCheck: false,
    moduleResolution: compiler.ModuleResolutionKind.Classic, module, newLine: compiler.NewLineKind.CarriageReturnLineFeed };
  for (const name of ["mapRoot", "sourceRoot"]) {
    const value = source[name];
    const flag = `resolve${name[0]!.toUpperCase()}${name.slice(1)}`;
    options[name] = source[flag] && typeof value === "string" && value ? posix.resolve("/.src", value) : value;
  }
  for (const { name, type } of compiler.optionDeclarations) {
    if (name === "mapRoot" || name === "sourceRoot" || !Object.hasOwn(source, name)) continue;
    let value = source[name];
    if (typeof type !== "string") {
      if (typeof value !== "string") throw new Error(`invalid ProjectRunner enum ${name}`);
      value = type.get(value.toLowerCase()) || value;
    }
    options[name] = value;
  }
  return options as ts.CompilerOptions;
}

function diagnostic(compiler: Compiler, d: ts.DiagnosticRelatedInformation & { relatedInformation?: readonly ts.DiagnosticRelatedInformation[] }): Diagnostic {
  return { file: d.file?.fileName ?? null, start: d.start ?? null, length: d.length ?? null, code: d.code, category: d.category,
    message: compiler.flattenDiagnosticMessageText(d.messageText, "\n"), related: (d.relatedInformation ?? []).map((item) => diagnostic(compiler, item)) };
}

function replay(compiler: Compiler, root: string, row: Row, start: () => void, end: () => void) {
  const input = row.input!;
  const { cwd, caseOptions, invocation } = input;
  const fs = projectHostFiles(root, cwd);
  const realpath = fs.virtual; // mounted host files are exposed as regular VFS entries
  const fileExists = (file: string) => fs.kind(file) === "file";
  const directoryExists = (file: string) => fs.kind(file) === "directory";
  const readDirectory = (path: string, exts?: readonly string[], excludes?: readonly string[], includes?: readonly string[], depth?: number) =>
    compiler.matchFiles(path, exts, excludes, includes, true, cwd, depth, fs.children, realpath);
  let options = projectHarnessOptions(compiler, caseOptions, invocation.moduleKind);
  if (!same(compactOptions(options), invocation.harnessCompilerOptions)) return { stage: "input", reason: "候选版解释出的 ProjectRunner 指令与官方输入不同" };
  let roots = caseOptions.inputFiles as string[] | undefined;
  const requested = options.project ? posix.normalize(posix.join(options.project, "tsconfig.json"))
    : roots?.length ? undefined : compiler.findConfigFile("", fileExists);
  if (requested !== (invocation.config?.requested ?? undefined)) return { stage: "input", reason: "候选没有选中同一个原始项目配置" };
  let configErrors: ts.Diagnostic[] = [];
  if (requested) {
    if (fs.read(requested) !== decode(Buffer.from(invocation.config!.base64, "base64"))) return { stage: "input", reason: "项目配置原始文本与官方读取不一致" };
    const config = compiler.readJsonConfigFile(requested, fs.read);
    const parsed = compiler.parseJsonSourceFileConfigFileContent(config, { useCaseSensitiveFileNames: true, fileExists, readFile: fs.read,
      readDirectory: (p, e, x, i, d) => readDirectory(p, e, x, i, d).map((file) => posix.relative(cwd, posix.resolve(cwd, file))) },
      posix.dirname(requested) === "." ? "" : posix.dirname(requested), options);
    roots = parsed.fileNames;
    options = parsed.options;
    configErrors = [...(config as ts.TsConfigSourceFile & { parseDiagnostics: ts.Diagnostic[] }).parseDiagnostics, ...parsed.errors];
  }
  if (!same(roots, invocation.roots) || !same(compactOptions(options), invocation.effectiveCompilerOptions)) {
    return { stage: "input", reason: "配置解析后的入口或选项与官方 Program 记录不同" };
  }
  const sourceFiles = new Map<string, ts.SourceFile>();
  const host: ts.CompilerHost = {
    getSourceFile(file, options) {
      const key = fs.virtual(file);
      let result = sourceFiles.get(key);
      if (result) return result;
      const text = fs.read(file);
      if (text === undefined) return;
      result = compiler.createSourceFile(file, text, { ...(typeof options === "number" ? { languageVersion: options } : options),
        jsDocParsingMode: compiler.JSDocParsingMode.ParseForTypeErrors }, false);
      sourceFiles.set(key, result);
      return result;
    },
    getDefaultLibFileName: () => "/.ts/lib.es5.d.ts", getDefaultLibLocation: () => "/.ts",
    getNewLine: () => options.newLine === compiler.NewLineKind.LineFeed ? "\n" : "\r\n", getCurrentDirectory: () => cwd,
    getCanonicalFileName: (file) => file, useCaseSensitiveFileNames: () => true, fileExists, directoryExists,
    getDirectories: (path) => fs.children(path).directories, readDirectory, realpath, readFile: fs.read,
    writeFile: (file, text, bom) => fs.write(file, bom ? `\uFEFF${text}` : text), trace: () => {},
  };
  start();
  const program = compiler.createProgram(roots!, options, host);
  const observedRoots = [...program.getRootFileNames()];
  const loaded = program.getSourceFiles().map(({ fileName, text }) => ({ file: fileName, sha256: sha256(text) }));
  const loadedPaths = new Set(loaded.map(({ file }) => fs.virtual(file)));
  const rootDelivery = observedRoots.map((file) => ({ file, path: fs.virtual(file), loaded: loadedPaths.has(fs.virtual(file)) }));
  const defaultLibrary = host.getDefaultLibFileName(program.getCompilerOptions());
  const checked = compiler.getPreEmitDiagnostics(program);
  const emit = program.emit();
  end();
  const items = [...configErrors, ...checked, ...emit.diagnostics].map((d) => diagnostic(compiler, d));
  return { observedRoots, rootDelivery, defaultLibrary, loaded, items };
}

const STARTED = "tsc-compa: project candidate started";
const RETURNED = "tsc-compa: project candidate returned";
function identity(version: Version) {
  const pin = candidates[version];
  const path = Bun.resolveSync(pin.module, import.meta.dir);
  if (sha256(readFileSync(path)) !== pin.sha256) throw new Error(`Published compiler ${version} bytes do not match the lock`);
  return { version, path, sha256: pin.sha256 };
}

async function worker() {
  const { root, version, row } = await Bun.stdin.json() as { root: string; version: Version; row: Row };
  const compiler = (await import(identity(version).path)).default as Compiler;
  try { console.log(JSON.stringify(replay(compiler, root, row, () => console.error(STARTED), () => console.error(RETURNED)))); }
  catch (error) {
    if (error instanceof ProjectHostError) { console.log(JSON.stringify({ stage: "input", reason: error.message })); return; }
    console.error(error); process.exitCode = 2;
  }
}

function main() {
  const [versionArg, checkout, capture, output, grep] = process.argv.slice(2);
  if (!versionArg || !Object.hasOwn(candidates, versionArg) || !checkout || !capture || !output) throw new Error("Usage: official-js-project-replay.ts <version> <checkout> <verified capture.json> <out.json> [ID-regex]");
  const version = versionArg as Version;
  const root = realpathSync(checkout);
  const out = resolve(output);
  // Check the nearest existing ancestor before mkdir; a symlink alias of the
  // checkout must not let report generation write into the reference tree.
  let parent = dirname(out);
  while (!lstatSync(parent, { throwIfNoEntry: false })) parent = dirname(parent);
  const target = join(realpathSync(parent), posix.relative(parent, out));
  if (target === root || target.startsWith(`${root}${sep}`)) throw new Error("Write evidence outside the pinned checkout");
  const captureBytes = readFileSync(capture);
  const data = verifyCapture(JSON.parse(captureBytes.toString("utf8")), { authority: authorityOf(root, version), ids: expectedIds(root, pins[version][2]) });
  if (data.version !== 2) throw new Error("Candidate comparison requires ProjectRunner source and diagnostic observations (capture v2)");
  // Authenticate the observed reference, not only its shape. Re-run the same
  // fixed official runner on its existing JS bundle; never treat a claimant's
  // arbitrary diagnostics array as official just because it fits the schema.
  const probe = join(import.meta.dir, "fixtures", "official-js-project-capture.mjs");
  const verify = spawnSync("node", [probe, "verify", version, root, resolve(capture)], { encoding: "utf8", timeout: 5 * 60_000 });
  if (verify.status !== 0 || sha256(readFileSync(capture)) !== sha256(captureBytes)) throw new Error(`Official ProjectRunner verification failed: ${verify.stderr || verify.error}`);
  const candidate = identity(version);
  const filter = grep === undefined ? null : new RegExp(grep);
  const uncovered = (stage: "input" | "reference" | "invocation" | "diagnostics", reason: string, restored = false, executed = false): CaseCoverage =>
    ({ result: "uncovered", stage, reason, restored, executed });
  let matched = 0, different = 0;
  const rows = (data.records as Row[]).map((row) => {
    const { id } = row;
    if (row.gap) return { id, coverage: uncovered(row.gap.stage === "selection" ? "invocation" : "input", row.gap.reason) };
    if (filter && !filter.test(id)) return { id, coverage: uncovered("invocation", "本次未选择此官方实例") };
    if (row.reference?.result !== "passed") return { id, coverage: uncovered("reference", row.reference?.reason ?? "no verified official reference") };
    const run = spawnSync(process.execPath, [import.meta.path, "--worker"], { encoding: "utf8", timeout: 30_000, killSignal: "SIGKILL",
      input: JSON.stringify({ root, version, row }), maxBuffer: 16 << 20 });
    const started = run.stderr?.includes(`${STARTED}\n`) === true;
    const returned = run.stderr?.includes(`${RETURNED}\n`) === true;
    if (run.status !== 0 || run.error) {
      const failure = started && !returned ? processFailure(run, 1) : undefined;
      const coverage: CaseCoverage = failure
        ? { result: failure.kind === "deadline" ? "timeout" : "crash", restored: true, executed: true }
        : uncovered(started ? "diagnostics" : "invocation", run.error?.message || run.stderr || "no candidate evidence", started, started);
      return { id, coverage, failure, stderr: run.stderr };
    }
    let observed;
    try { observed = JSON.parse(run.stdout); }
    catch { return { id, coverage: uncovered("diagnostics", "候选进程未返回可读的诊断记录", started, started) }; }
    if (observed.reason || !started || !returned) return { id, coverage: uncovered("input", observed.reason ?? "未核实候选执行"), observed };
    const official = row.input!;
    if (!same(observed.observedRoots, official.invocation.roots) || observed.defaultLibrary !== official.defaultLibrary) {
      return { id, coverage: uncovered("input", "候选 Program 的有序入口或默认库入口与官方记录不同", true, true), observed };
    }
    const officialPaths = new Set(official.sources.map(({ file }) => posix.resolve(official.cwd, file.replaceAll("\\", "/"))));
    const expectedRootDelivery = official.invocation.roots.map((file) => {
      const path = posix.resolve(official.cwd, file.replaceAll("\\", "/"));
      return { file, path, loaded: officialPaths.has(path) };
    });
    if (!same(observed.loaded, official.sources) || !same(observed.rootDelivery, expectedRootDelivery)) {
      return { id, coverage: uncovered("input", "候选实际加载的入口、源码或声明库与官方记录不同", true, true), observed };
    }
    const expected = row.reference.items;
    if (!Array.isArray(observed.items) || !Array.isArray(expected)) {
      return { id, coverage: uncovered("diagnostics", "缺少候选或官方的诊断数组", true, true), observed };
    }
    const equal = same(expected, observed.items);
    if (equal) matched++; else different++;
    return { id, coverage: { result: "compared", restored: true, executed: true } as const, equal, expected, actual: observed.items,
      delivery: { roots: observed.rootDelivery, defaultLibrary: observed.defaultLibrary } };
  });
  const coverage = countCoverage(rows.map(({ coverage }) => coverage), rows.length);
  const report = { version, scope: "official-js-project-runner-diagnostics", candidate, authority: data.authority, captureSha256: sha256(captureBytes), coverage, matched, different,
    headline: `ProjectRunner 诊断｜${coverageHeadline(coverage)}`, rows };
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, `${JSON.stringify(report, null, 2)}\n`, { flag: "wx" });
  console.log(report.headline);
  console.log(JSON.stringify({ compared: coverage.compared, matched, different }));
}

if (import.meta.main) {
  if (process.argv[2] === "--worker") await worker();
  else main();
}
