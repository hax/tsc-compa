// Run only the diagnostic check for each configured official ProjectRunner case.
// The fixed Mocha runner and its baseline comparison execute unchanged.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const [rootArg, configArg, outputArg] = process.argv.slice(2);
if (!rootArg || !configArg || !outputArg) throw new Error("Expected pinned runner root, config and output path");
const root = resolve(rootArg), config = resolve(configArg), output = resolve(outputArg);
const entry = join(root, "built/local/run.js");
const require = createRequire(entry);
const Mocha = require("mocha");
const mocha = new Mocha({ reporter: Mocha.reporters.Base, timeout: 120_000 }).grep(/Correct errors for tests\/cases\/project\//);
mocha.suite.emit("pre-require", globalThis, entry, mocha);
const previousArgs = process.argv;
try {
  process.chdir(root);
  process.argv = [process.execPath, entry, `--config=${config}`];
  require(entry);
} finally {
  process.argv = previousArgs;
}
const records = [];
await new Promise((done) => {
  const runner = mocha.run(done);
  runner.on("pass", (test) => records.push({ title: test.fullTitle(), result: "pass" }));
  runner.on("fail", (test, error) => records.push({ title: test.fullTitle(), result: "fail", reason: error.message }));
  runner.on("pending", (test) => records.push({ title: test.fullTitle(), result: "pending" }));
});
const { version: packageVersion } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
writeFileSync(output, JSON.stringify({ packageVersion, records }));
