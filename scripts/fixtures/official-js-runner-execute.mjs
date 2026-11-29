// Execute the pinned official JavaScript compiler runner and capture the
// diagnostics each registered configuration actually produced.
//
// Usage: node official-js-runner-execute.mjs <runner-root> <config-path> <output-path> [grep]
//
// The runner is loaded unmodified. Before Mocha starts, the exported
// `Harness.Compiler.doErrorBaseline` is wrapped so the exact input files and
// diagnostics handed to the official errors baseline are recorded. The original
// function still runs and still performs the official baseline comparison, so a
// record is usable only when its `Correct errors` test passes.
//
// Only `Correct errors` tests are selected by default: one per registered
// configuration. The other five tests in each official case suite share the
// same Program result and would only repeat work.
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const [runnerRootArg, configPathArg, outputPathArg, grepArg] = process.argv.slice(2);
if (!runnerRootArg || !configPathArg || !outputPathArg) {
  throw new Error("usage: node official-js-runner-execute.mjs <runner-root> <config-path> <output-path> [grep]");
}
const runnerRoot = resolve(runnerRootArg);
const configPath = resolve(configPathArg);
const outputPath = resolve(outputPathArg);
const entry = join(runnerRoot, "built", "local", "run.js");
const grep = grepArg ? new RegExp(grepArg) : /Correct errors for /;
const sha256 = (text) => createHash("sha256").update(text).digest("hex");

const { default: Mocha } = await import(pathToFileURL(join(runnerRoot, "node_modules", "mocha", "index.js")).href);
const mochaDir = mkdtempSync(join(tmpdir(), "tsc-js-execute-mocha-"));
const mochaOutput = join(mochaDir, "mocha.json");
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

globalThis.__tscCompaCaptureOfficialJsExecution = (configuredName, inputFiles, diagnostics) => {
  if (currentCase === null) throw new Error("diagnostics hook fired outside a case test");
  records.push({
    configuredName: String(configuredName),
    suiteTitle: currentCase.chain[currentCase.chain.length - 1] ?? "",
    testTitle: currentCase.title,
    fullTitle: currentCase.fullTitle,
    inputFiles: inputFiles.map((file) => {
      if (typeof file?.content !== "string") throw new Error(`official input ${String(file?.unitName)} has no content`);
      return { name: String(file.unitName), sha256: sha256(file.content) };
    }),
    diagnosticCount: diagnostics.length,
    baselinePassed: null,
    baselineFailure: null,
  });
};

const previousArgv = process.argv;
let loadError = null;
try {
  process.argv = [process.execPath, entry, `--config=${configPath}`];
  process.chdir(runnerRoot);
  const Harness = createRequire(pathToFileURL(entry).href)(entry);
  const original = Harness.Compiler?.doErrorBaseline;
  if (typeof original !== "function") throw new Error("official Harness.Compiler.doErrorBaseline is missing");
  Harness.Compiler.doErrorBaseline = function (configuredName, inputFiles, diagnostics, pretty) {
    globalThis.__tscCompaCaptureOfficialJsExecution(configuredName, inputFiles, diagnostics);
    return original.call(this, configuredName, inputFiles, diagnostics, pretty);
  };
} catch (error) {
  loadError = error instanceof Error ? `${error.stack ?? error.message}` : String(error);
} finally {
  process.argv = previousArgv;
}

const testResults = new Map();
let runError = null;
if (loadError === null) {
  try {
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

for (const record of records) {
  const result = testResults.get(record.fullTitle);
  if (result === undefined) {
    record.baselinePassed = false;
    record.baselineFailure = "official test did not report a pass or fail result";
  } else {
    record.baselinePassed = result.passed;
    record.baselineFailure = result.message;
  }
}

const mochaResult = loadMochaResult(mochaOutput);
rmSync(mochaDir, { recursive: true, force: true });
writeFileSync(outputPath, `${JSON.stringify({
  schema: "tsc-compa-official-js-runner-execution",
  version: 1,
  runner: {
    root: runnerRoot,
    entry: "built/local/run.js",
    packageVersion: JSON.parse(readFileSync(join(runnerRoot, "package.json"), "utf8")).version,
    instrumentation: "runtime wrapper around Harness.Compiler.doErrorBaseline",
  },
  config: JSON.parse(readFileSync(configPath, "utf8")),
  grep: String(grep),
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
