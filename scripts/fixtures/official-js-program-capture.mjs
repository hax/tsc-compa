// Capture the exact input the pinned official JavaScript compiler runner hands
// to its in-process Program, one record per executed configuration.
//
// Usage: node official-js-program-capture.mjs <runner-root> <config-path> <output-path> [grep] [--phases] [selection-json]
//
// `Compiler.compileFiles` is wrapped to
// record arguments and the resulting Program identity; the original function
// still creates the Program, emits, and compares the official baseline. The
// optional phase taps observe its actual calls without changing their results.
//
// For each call this records:
// - the complete document setup actually written into the harness VFS,
// - cwd, selected root files in order, and the otherFiles partition,
// - harness settings, raw compiler options, and effective Program options,
// - runner symlinks and document symlinks,
// - the official errors baseline and the diagnostics it was compared against.
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { loadPhaseRunner } from "./official-js-phase-instrument.mjs";

const [runnerRootArg, configPathArg, outputPathArg, grepArg, phaseArg, selectionArg] = process.argv.slice(2);
if (!runnerRootArg || !configPathArg || !outputPathArg) {
  throw new Error("usage: node official-js-program-capture.mjs <runner-root> <config-path> <output-path> [grep]");
}
const runnerRoot = resolve(runnerRootArg);
const configPath = resolve(configPathArg);
const outputPath = resolve(outputPathArg);
const entry = join(runnerRoot, "built", "local", "run.js");
let grep = grepArg ? new RegExp(grepArg) : /Correct errors for /;
if (selectionArg !== undefined) {
  const selection = JSON.parse(readFileSync(selectionArg, "utf8"));
  if (!Array.isArray(selection) || selection.length === 0 || selection.length > 50 || new Set(selection).size !== selection.length ||
      selection.some((title) => typeof title !== "string" || !/^(compiler|conformance) tests for tests\/cases\//.test(title))) {
    throw new Error("phase shard requires 1–50 distinct official suite titles");
  }
  const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  grep = new RegExp(`^(?:compiler|conformance) tests (?:${selection.map(escape).join("|")}) Correct errors for [^\n]+$`);
}
const sha256 = (value) => createHash("sha256").update(value).digest("hex");

const { default: Mocha } = await import(pathToFileURL(join(runnerRoot, "node_modules", "mocha", "index.js")).href);
const mochaDir = mkdtempSync(join(tmpdir(), "tsc-js-program-capture-"));
const mochaOutput = join(mochaDir, "mocha.json");
if (phaseArg === "--phases" && !grepArg && selectionArg === undefined) throw new Error("phase capture needs an explicit grep");
const mocha = new Mocha({ reporter: "json", reporterOptions: { output: mochaOutput }, timeout: 120_000 });
mocha.grep(grep);
mocha.suite.emit("pre-require", globalThis, entry, mocha);

const originalDescribe = globalThis.describe;
const originalIt = globalThis.it;
let suiteChain = [];
let currentCase = null;
const records = [];
const registration = { describeCalls: 0, itCalls: 0, errors: [] };

globalThis.describe = (title, fn) => {
  registration.describeCalls++;
  const previous = suiteChain;
  suiteChain = [...previous, String(title)];
  try {
    return originalDescribe(title, fn);
  } finally {
    suiteChain = previous;
  }
};
for (const key of ["skip", "only", "each"]) globalThis.describe[key] = originalDescribe[key];

globalThis.it = (title, fn) => {
  registration.itCalls++;
  const chain = suiteChain;
  return originalIt(title, function (...args) {
    const previous = currentCase;
    currentCase = { chain, title: String(title), fullTitle: this.test.fullTitle() };
    try {
      return fn.apply(this, args);
    } finally {
      currentCase = previous;
    }
  });
};
for (const key of ["skip", "only", "each"]) globalThis.it[key] = originalIt[key];

// `CompilerTest` builds the Program inside the suite's `before` hook, before any
// `it` runs. Track the owning suite during hook registration so the compile
// record is attributed to the same suite as the later baseline comparison.
const originalBefore = globalThis.before;
globalThis.before = (title, fn) => {
  const chain = [...suiteChain];
  // Mocha's `before(fn)` overload has no title; the hook itself receives none.
  const hook = typeof title === "function" ? title : fn;
  return originalBefore(function (...args) {
    const previous = currentCase;
    currentCase = { chain, title: "before", fullTitle: null };
    try {
      return hook.apply(this, args);
    } finally {
      currentCase = previous;
    }
  });
};

/**
 * JSON-safe projection of the options Program received.
 *
 * `configFile` is a parsed SourceFile (AST + text) and cannot be stored as
 * JSON, but dropping it loses the path base that module resolution needs. Keep
 * its identity — file name, content hash, length — so a replay can verify it,
 * and keep `configFilePath`/`pathsBasePath` verbatim as strings.
 */
function plainOptions(options) {
  if (options === null || typeof options !== "object") return null;
  const out = {};
  for (const key of Object.keys(options).sort()) {
    const value = options[key];
    if (value === undefined || typeof value === "function" || typeof value === "symbol" || typeof value === "bigint") continue;
    out[key] = Array.isArray(value) ? [...value] : value !== null && typeof value === "object" ? { ...value } : value;
  }
  return out;
}

/**
 * `configFile` is a non-enumerable own property on real Program options, so
 * Object.keys never sees it. Read it explicitly and keep a verifiable identity;
 * the parsed AST itself is not JSON.
 */
function configFileIdentity(options) {
  if (options === null || typeof options !== "object") return null;
  const descriptor = Object.getOwnPropertyDescriptor(options, "configFile");
  const value = descriptor === undefined ? undefined : descriptor.value;
  if (value === null || typeof value !== "object" || typeof value.fileName !== "string") return null;
  const text = typeof value.text === "string" ? value.text : "";
  return { fileName: value.fileName, sha256: sha256(text), length: text.length };
}

/**
 * Reconstruct exactly what this case wrote into the harness VFS from the
 * `compileFiles` arguments. The VFS itself also contains read-only host mounts
 * (`/.ts`, `/.lib`); walking it would silently attribute those to the case.
 */
function documentsOf(inputFiles, otherFiles) {
  // Exact harness write sequence: inputFiles then otherFiles, duplicates kept.
  // The VFS applies these in order, so a repeated unitName keeps only its last
  // content; dropping the earlier writes would misrepresent what Program saw.
  return [...inputFiles, ...otherFiles].map((file) => ({
    unitName: String(file.unitName),
    content: String(file.content),
    fileOptions: { ...(file.fileOptions ?? {}) },
  }));
}

/**
 * The harness VFS is the authority for the final case tree: writes to `a.ts`
 * and `/.src/a.ts`, or to `A.ts`/`a.ts` when the harness folds case, land on
 * one physical file whose later write wins. Ask the VFS itself after Program
 * creation instead of reconstructing a map from the raw unit names.
 */
function observedTreeOf(inputFiles, otherFiles, vfs, cwd) {
  const observed = new Map();
  for (const file of [...inputFiles, ...otherFiles]) {
    try {
      // Keep the requested spelling, not `realpathSync`: after a case-folding
      // write the VFS returns the first directory entry (`A.ts`), while the
      // Program's source identity is the request (`a.ts`). Only regular
      // documents are read; links are captured separately.
      const path = globalThis.ts.getNormalizedAbsolutePath(String(file.unitName), cwd);
      const stats = vfs.statSync(path);
      if (!stats.isFile()) continue;
      const content = String(vfs.readFileSync(path, "utf8"));
      // The VFS address is the requested spelling after the harness case
      // policy, so `A.ts` and `a.ts` can be the same entry.
      const address = path;
      let existingKey;
      for (const key of observed.keys()) {
        if (vfs.stringComparer(key, address) === 0) { existingKey = key; break; }
      }
      if (existingKey === undefined) observed.set(address, { path: address, sha256: sha256(content) });
      else observed.set(existingKey, { path: existingKey, sha256: sha256(content) });
    } catch {
      // A write can be shadowed or the path can traverse a link; the capture
      // reports the omission and conversion fails closed rather than inventing
      // a final tree.
    }
  }
  return [...observed.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/**
 * The harness `createFromFileSystem` creates, for each document, one symlink
 * per comma-separated `symlink` file option: link path as written, target the
 * document resolved against the VFS cwd. Reconstruct that exactly.
 */
function documentSymlinksOf(inputFiles, otherFiles, cwd) {
  const links = [];
  for (const file of [...inputFiles, ...otherFiles]) {
    const raw = file.fileOptions?.symlink ?? file.fileOptions?.Symlink;
    if (typeof raw !== "string" || raw.trim().length === 0) continue;
    const target = globalThis.ts.getNormalizedAbsolutePath(String(file.unitName), cwd);
    for (const link of raw.split(",").map((value) => value.trim()).filter((value) => value.length > 0)) {
      links.push({ path: link, target, source: "document-symlink", document: String(file.unitName) });
    }
  }
  return links;
}

/** Use the runner's own virtual listing, not just the @link declarations. */
function observedLinksOf(vfs) {
  return vfs.getFileListing().split("\n").flatMap((line) => {
    const match = /^[ *]((?:[A-Za-z]:)?\/[^\r\n]*?) -> ((?:[A-Za-z]:)?\/[^\r\n]*)$/.exec(line);
    return match === null ? [] : [{ path: match[1], target: match[2] }];
  });
}

/** Host-backed mounts the harness adds; they are not part of the case tree. */
const HOST_MOUNTS = [["/.ts", "built/local"], ["/.lib", "tests/lib"], ["/.projects", "tests/projects"]];
let hostMountEvidence = null;
function listFiles(root, prefix) {
  const out = [];
  let entries = [];
  try { entries = readdirSync(root, { withFileTypes: true }); } catch { return out; }
  for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    const relative = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) out.push(...listFiles(join(root, entry.name), relative));
    else if (entry.isFile()) out.push(relative);
  }
  return out;
}
function hostMountsOf(runnerRoot) {
  if (hostMountEvidence !== null) return hostMountEvidence;
  const mounts = [];
  for (const [path, relative] of HOST_MOUNTS) {
    const directory = join(runnerRoot, relative);
    const files = listFiles(directory, "");
    // Delimit every name so concatenation cannot alias different trees.
    const tree = createHash("sha256");
    for (const name of files) {
      tree.update(`${name.length}:`);
      tree.update(name);
      try { tree.update(readFileSync(join(directory, name))); } catch { tree.update("<unreadable>"); }
      tree.update("\n");
    }
    mounts.push({ path, source: relative, files, treeSha256: files.length === 0 ? null : tree.digest("hex") });
  }
  hostMountEvidence = mounts;
  return mounts;
}

let phaseRunner;
let observedRunnerSha256;
let Harness;
const previousArgv = process.argv;
let loadError = null;
try {
  process.argv = [process.execPath, entry, `--config=${configPath}`];
  process.chdir(runnerRoot);
  if (phaseArg === "--phases") {
    const bytes = readFileSync(entry);
    observedRunnerSha256 = sha256(bytes);
    phaseRunner = loadPhaseRunner(entry, bytes.toString("utf8"), join(mochaDir, "baselines"));
    Harness = phaseRunner.harness;
  } else Harness = createRequire(pathToFileURL(entry).href)(entry);
} catch (error) {
  loadError = error instanceof Error ? `${error.stack ?? error.message}` : String(error);
} finally {
  process.argv = previousArgv;
}

const compileCalls = new Map();
const baselineResults = new Map();
if (loadError === null) {
  const originalCompile = Harness.Compiler.compileFiles;
  Harness.Compiler.compileFiles = function (inputFiles, otherFiles, harnessSettings, compilerOptions, currentDirectory, symlinks) {
    if (currentCase !== null) phaseRunner?.begin();
    const result = originalCompile.apply(this, arguments);
    const phases = currentCase === null ? undefined : phaseRunner?.take();
    if (currentCase !== null) {
      const suiteTitle = currentCase.chain[currentCase.chain.length - 1] ?? "";
      const key = suiteTitle;
      const vfs = result.host.vfs;
      const program = result.program;
      const prior = compileCalls.get(key);
      if (prior !== undefined) throw new Error(`suite ${suiteTitle} compiled more than once`);
      compileCalls.set(key, {
        suiteTitle,
        phases,
        testTitle: currentCase.title,
        inputFiles: inputFiles.map((file) => ({
          unitName: String(file.unitName),
          sha256: sha256(String(file.content)),
          fileOptions: { ...(file.fileOptions ?? {}) },
        })),
        otherFiles: otherFiles.map((file) => ({
          unitName: String(file.unitName),
          sha256: sha256(String(file.content)),
          fileOptions: { ...(file.fileOptions ?? {}) },
        })),
        harnessSettings: { ...(harnessSettings ?? {}) },
        // The harness keys the VFS with `!useCaseSensitiveFileNames` from the
        // *options*; absent leaves the harness default in place. Read the host
        // policy from `result.options`, or fall back to the VFS itself.
        caseSensitive: typeof result.options?.useCaseSensitiveFileNames === "boolean"
          ? result.options.useCaseSensitiveFileNames
          : result.host?.sys?.useCaseSensitiveFileNames ?? !vfs.ignoreCase,
        rawCompilerOptions: plainOptions(compilerOptions),
        rawConfigFile: configFileIdentity(compilerOptions),
        currentDirectory: currentDirectory ?? null,
        vfsCwd: vfs.cwd(),
        runnerSymlinks: symlinks
          ? Object.entries(symlinks).map(([path, value]) => ({ path, target: String(value?.symlink ?? value) }))
          : [],
        documents: documentsOf(inputFiles, otherFiles),
        observedTree: observedTreeOf(inputFiles, otherFiles, vfs, vfs.cwd()),
        ...(phaseRunner === undefined ? {} : { observedLinks: observedLinksOf(vfs) }),
        documentSymlinks: documentSymlinksOf(inputFiles, otherFiles, vfs.cwd()),
        hostMounts: hostMountsOf(runnerRoot),
        effectiveOptions: plainOptions(result.options),
        effectiveConfigFile: configFileIdentity(result.options),
        programRootFiles: program?.getRootFileNames?.() ?? null,
        programSourceNames: program?.getSourceFiles?.().map((source) => source.fileName) ?? null,
      });
    }
    return result;
  };
  /**
   * Official diagnostics carry nested message chains. Flattening with the
   * harness's own helper keeps every child line in the recorded reference;
   * storing only the top-level text silently drops lines the baseline compares.
   */
  const flatten = (message) => {
    if (typeof message === "string") return message;
    if (message === undefined || message === null) return "";
    return globalThis.ts.flattenDiagnosticMessageText(message, "\n");
  };
  const originalBaseline = Harness.Compiler.doErrorBaseline;
  Harness.Compiler.doErrorBaseline = function (configuredName, inputFiles, diagnostics) {
    if (currentCase !== null) {
      const suiteTitle = currentCase.chain[currentCase.chain.length - 1] ?? "";
      if (baselineResults.has(suiteTitle)) throw new Error(`suite ${suiteTitle} compared its baseline more than once`);
      // CompilerTest.verifyDiagnostics prepends the exact original config
      // document; compileFiles receives its parsed options, not that document.
      const config = compileCalls.get(suiteTitle)?.effectiveConfigFile;
      const unit = inputFiles[0];
      const sourceName = suiteTitle.match(/tests for (tests\/cases\/[^ ]+)/)?.[1];
      const configInput = sourceName === undefined ? undefined : phaseRunner?.configInput(sourceName);
      const configDocument = config && typeof unit?.content === "string" &&
        /(^|[\\/])(?:tsconfig|jsconfig)\.json$/i.test(unit.unitName) && sha256(unit.content) === config.sha256
        ? { unitName: String(unit.unitName), text: unit.content } : undefined;
      baselineResults.set(suiteTitle, {
        configDocument, configInput,
        configuredName: String(configuredName),
        diagnostics: diagnostics.map((diagnostic) => ({
          code: Number(diagnostic.code),
          category: Number(diagnostic.category),
          file: diagnostic.file ? String(diagnostic.file.fileName) : null,
          start: diagnostic.start ?? null,
          length: diagnostic.length ?? null,
          message: flatten(diagnostic.messageText),
          related: (diagnostic.relatedInformation ?? []).map((related) => ({
            code: Number(related.code),
            category: Number(related.category),
            file: related.file ? String(related.file.fileName) : null,
            start: related.start ?? null,
            length: related.length ?? null,
            message: flatten(related.messageText),
          })),
        })),
      });
    }
    return originalBaseline.apply(this, arguments);
  };
}

const testResults = new Map();
let runError = null;
if (loadError === null) {
  try {
    if (phaseRunner) {
      let count = 0;
      mocha.suite.eachTest((test) => { if (grep.test(test.fullTitle())) count++; });
      if (count > 50) throw new Error(`phase capture selection matched ${count} tests; limit is 50`);
    }
    await new Promise((resolveRun) => {
      const runner = mocha.run(resolveRun);
      runner.on("pass", (test) => testResults.set(test.fullTitle(), { passed: true, message: null }));
      runner.on("fail", (test, error) => testResults.set(test.fullTitle(), {
        passed: false,
        message: error instanceof Error ? error.message : String(error),
      }));
      runner.on("end", () => resolveRun(0));
    });
  } catch (error) {
    runError = error instanceof Error ? `${error.stack ?? error.message}` : String(error);
  }
}

for (const [suiteTitle, call] of compileCalls) {
  const baseline = baselineResults.get(suiteTitle);
  const compileRoots = call.inputFiles.map((file) => file.unitName);
  const result = [...testResults.entries()].find(([title]) => title.startsWith(`compiler tests ${suiteTitle} Correct errors`) ||
    title.startsWith(`conformance tests ${suiteTitle} Correct errors`))?.[1];
  const failure = result === undefined ? "official diagnostic test did not report a result" : result.message;
  records.push({
    ...call,
    fullTitle: suiteTitle,
    compileRoots,
    baseline: baseline ?? null,
    baselinePassed: result?.passed === true && failure === null,
    baselineFailure: failure,
  });
}

const mochaResult = loadMochaResult(mochaOutput);
rmSync(mochaDir, { recursive: true, force: true });
writeFileSync(outputPath, `${JSON.stringify({
  schema: "tsc-compa-official-js-program-raw",
  version: 1,
  runner: {
    root: runnerRoot,
    entry: "built/local/run.js",
    observedRunnerSha256,
    packageVersion: JSON.parse(readFileSync(join(runnerRoot, "package.json"), "utf8")).version,
    instrumentation: phaseRunner ? "runtime baseline/input wrapper + compilerImpl/getPreEmitDiagnostics phase taps"
      : "runtime wrapper around Compiler.compileFiles and doErrorBaseline",
  },
  registration,
  mocha: mochaResult,
  loadError,
  runError,
  records,
}, null, 2)}\n`);
if (loadError !== null || runError !== null) process.exitCode = 1;

function loadMochaResult(path) {
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8"));
    return {
      stats: parsed.stats,
      passes: (parsed.passes ?? []).map((test) => test.fullTitle),
      failures: (parsed.failures ?? []).map((failure) => ({ fullTitle: failure.fullTitle, message: failure.err?.message ?? null })),
    };
  } catch {
    return { stats: null, passes: [], failures: [] };
  }
}
