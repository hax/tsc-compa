// Load the pinned official JavaScript test runner without running any test.
//
// Usage: node official-js-runner-probe.mjs <runner-root> <config-path> <output-path>
//
// The official runner registers suites through Mocha globals. This probe supplies
// minimal `describe`/`it` implementations, evaluates the same `describe`
// callbacks, and records the resulting tree. Test callbacks are never invoked.
// The output is raw evidence for `official-js-inventory.ts`, not an inventory.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [runnerRootArg, configPathArg, outputPathArg] = process.argv.slice(2);
if (!runnerRootArg || !configPathArg || !outputPathArg) {
  throw new Error("usage: node official-js-runner-probe.mjs <runner-root> <config-path> <output-path>");
}
const runnerRoot = resolve(runnerRootArg);
const configPath = resolve(configPathArg);
const outputPath = resolve(outputPathArg);
const entry = join(runnerRoot, "built", "local", "run.js");

const rootSuite = { title: "<root>", tests: [], suites: [] };
let currentSuite = rootSuite;
let describeCalls = 0;
let itCalls = 0;
const registrationErrors = [];

function describe(title, callback) {
  describeCalls++;
  const node = { title: String(title), tests: [], suites: [] };
  currentSuite.suites.push(node);
  const previous = currentSuite;
  currentSuite = node;
  try {
    callback?.();
  } catch (error) {
    registrationErrors.push({ suite: node.title, message: error instanceof Error ? error.message : String(error) });
  } finally {
    currentSuite = previous;
  }
  return node;
}
function it(title) {
  itCalls++;
  currentSuite.tests.push(String(title));
}
for (const hook of ["before", "after", "beforeEach", "afterEach"]) globalThis[hook] = () => {};
for (const name of ["describe", "context", "suite"]) {
  describe.skip = describe;
  describe.only = describe;
  describe.each = () => describe;
  globalThis[name] = describe;
}
for (const name of ["it", "specify", "test"]) {
  it.skip = it;
  it.only = it;
  it.each = () => it;
  globalThis[name] = it;
}

const originalArgv = process.argv;
process.argv = [process.execPath, entry, `--config=${configPath}`];
process.chdir(runnerRoot);
let loadError = null;
try {
  createRequire(pathToFileURL(entry).href)(entry);
} catch (error) {
  loadError = error instanceof Error ? `${error.stack ?? error.message}` : String(error);
} finally {
  process.argv = originalArgv;
}

writeFileSync(outputPath, `${JSON.stringify({
  schema: "tsc-compa-official-js-runner-raw",
  version: 1,
  runner: {
    root: runnerRoot,
    entry: "built/local/run.js",
    packageVersion: JSON.parse(readFileSync(join(runnerRoot, "package.json"), "utf8")).version,
    sha256: null,
  },
  config: JSON.parse(readFileSync(configPath, "utf8")),
  registration: { describeCalls, itCalls, errors: registrationErrors },
  loadError,
  suite: rootSuite,
}, null, 2)}\n`);
if (loadError !== null) process.exitCode = 1;
