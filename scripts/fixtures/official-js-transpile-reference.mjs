// Run the unmodified transpile tests. The official baseline includes emitted
// text and, where enabled, diagnostics. Do not infer a diagnostic-only verdict.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const [rootArg, configArg, outputArg] = process.argv.slice(2);
if (!rootArg || !configArg || !outputArg) throw new Error("Expected runner root, config and output");
const root = resolve(rootArg), config = resolve(configArg), output = resolve(outputArg);
const entry = join(root, "built/local/run.js");
const require = createRequire(entry);
const Mocha = require("mocha");
const mocha = new Mocha({ reporter: Mocha.reporters.Base, timeout: 120_000 }).grep(/^transpile tests /);
mocha.suite.emit("pre-require", globalThis, entry, mocha);
const previousArgs = process.argv;
try {
  process.chdir(root);
  process.argv = [process.execPath, entry, `--config=${config}`];
  require(entry);
} finally { process.argv = previousArgs; }
const results = [];
await new Promise((done) => {
  const run = mocha.run(done);
  run.on("pass", (test) => results.push({ title: test.fullTitle(), result: "pass" }));
  run.on("fail", (test, error) => results.push({ title: test.fullTitle(), result: "fail", reason: error.message }));
  run.on("pending", (test) => results.push({ title: test.fullTitle(), result: "pending" }));
});
const { version: packageVersion } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
writeFileSync(output, `${JSON.stringify({ packageVersion, results })}\n`);
