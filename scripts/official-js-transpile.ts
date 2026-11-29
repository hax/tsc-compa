// Capture the pinned TranspileRunner's real test registrations and baseline outcomes.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix, resolve } from "node:path";
import { checkoutCommit, PROBE_SOURCE } from "./official-js-inventory.ts";
import { OFFICIAL_JS_CORPORA, type OfficialJsVersion } from "../src/official-js-inventory.ts";
import { sha256 } from "../src/provenance.ts";

const config = { light: true, runners: ["transpile"], runUnitTests: false } as const;
const category = "transpile tests";
const message = "候选侧尚未还原官方逐文件转译调用，未比较输出或诊断。";
const runner = new URL("./fixtures/official-js-transpile-reference.mjs", import.meta.url).pathname;

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("Invalid TranspileRunner object");
  return value as Record<string, unknown>;
}
function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error("Invalid TranspileRunner list");
  return value;
}

export function transpileRegistrations(raw: unknown, version: OfficialJsVersion) {
  const envelope = object(raw), run = object(envelope.runner), actualConfig = object(envelope.config), stats = object(envelope.registration);
  if (envelope.schema !== "tsc-compa-official-js-runner-raw" || envelope.version !== 1 || envelope.loadError !== null ||
      run.packageVersion !== version || actualConfig.light !== true || actualConfig.runUnitTests !== false ||
      JSON.stringify(actualConfig.runners) !== JSON.stringify(config.runners) || list(stats.errors).length !== 0) {
    throw new Error("Unverified official TranspileRunner registration");
  }
  const root = object(envelope.suite), suites = list(root.suites);
  if (root.title !== "<root>" || list(root.tests).length !== 0 || suites.length !== 1) throw new Error("Unexpected TranspileRunner root");
  const suite = object(suites[0]), sources = list(suite.suites);
  if (suite.title !== category || list(suite.tests).length !== 0 || sources.length === 0 || stats.describeCalls !== sources.length + 1) {
    throw new Error("TranspileRunner source registrations do not reconcile");
  }
  const ids = new Set<string>(), titles = new Set<string>(), sourcePaths = new Set<string>();
  const records = sources.flatMap((sourceSuite) => {
    const suite = object(sourceSuite), path = suite.title;
    if (typeof path !== "string" || !/^tests\/cases\/transpile\//.test(path) || posix.normalize(path) !== path ||
        path.includes("#") || /[\\\u0000-\u001f]/.test(path) || !/\.[cm]?[tj]sx?$/i.test(path) || sourcePaths.has(path) || list(suite.suites).length !== 0) {
      throw new Error(`Invalid or duplicate TranspileRunner source ${String(path)}`);
    }
    sourcePaths.add(path);
    const stem = posix.basename(path, posix.extname(path));
    return list(suite.tests).map((test) => {
      const match = typeof test === "string" ? /^transpile test (.+) has expected (js|declaration) output$/.exec(test) : null;
      const configured = match?.[1], kind = match?.[2];
      if (configured === undefined || (kind !== "js" && kind !== "declaration") ||
          (configured !== stem && !(configured.startsWith(`${stem}(`) && configured.endsWith(")")))) {
        throw new Error(`Cannot identify registered TranspileRunner test ${String(test)}`);
      }
      const source = path.slice("tests/cases/".length);
      const configuration = configured === stem ? "default" : configured.slice(stem.length + 1, -1);
      if (configuration.length === 0 || /[\u0000-\u001f]/.test(configuration)) throw new Error(`Bad variant for ${source}`);
      const id = `${source}#${configuration}:${kind}`, officialTest = `${category} ${path} ${test}`;
      if (ids.has(id) || titles.has(officialTest)) throw new Error(`Duplicate TranspileRunner ID ${id}`);
      ids.add(id); titles.add(officialTest);
      return { id, source, configuration, kind, officialTest, coverage: {
        result: "uncovered", stage: "input", reason: message, restored: false, executed: false,
      } as const };
    });
  });
  if (records.length === 0 || stats.itCalls !== records.length) throw new Error("TranspileRunner invocation count does not reconcile");
  return { sources: [...sourcePaths].map((source) => source.slice("tests/cases/".length)), records };
}

type Registrations = ReturnType<typeof transpileRegistrations>;
type Reference = { status: "passed" | "failed" | "not-verified"; reason?: string };
export function reconcileTranspileReference(registration: Registrations, raw: unknown, version: OfficialJsVersion) {
  const evidence = object(raw);
  if (evidence.packageVersion !== version) throw new Error("Unexpected TranspileRunner version");
  const known = new Set(registration.records.map((record) => record.officialTest));
  const found = new Map<string, Reference>();
  const otherFailures: { title: string; reason: string }[] = [];
  for (const objectValue of list(evidence.results)) {
    const { title, result, reason } = object(objectValue);
    if (typeof title !== "string" || (result !== "pass" && result !== "fail" && result !== "pending") ||
        (result === "fail" && (typeof reason !== "string" || reason.length === 0))) throw new Error("Invalid TranspileRunner result");
    if (!known.has(title)) {
      if (result !== "fail") throw new Error(`Unregistered TranspileRunner test: ${title}`);
      otherFailures.push({ title, reason: String(reason) });
      continue;
    }
    if (found.has(title)) throw new Error(`Duplicate TranspileRunner result: ${title}`);
    found.set(title, result === "pass" ? { status: "passed" } : result === "fail"
      ? { status: "failed", reason: String(reason) } : { status: "not-verified", reason: "官方测试未执行" });
  }
  const totals = { passed: 0, failed: 0, "not-verified": 0 };
  const records = registration.records.map((record) => {
    const referenceCheck = found.get(record.officialTest) ?? { status: "not-verified", reason: "没有收到官方测试结果" } as const;
    totals[referenceCheck.status]++;
    return { ...record, referenceCheck };
  });
  return { records, referenceChecks: { ...totals, otherFailures } };
}

function main(args: string[]) {
  const [versionArg, directory, filename] = args;
  const version = versionArg as OfficialJsVersion;
  if (args.length !== 3 || !Object.hasOwn(OFFICIAL_JS_CORPORA, version) || !directory || !filename) {
    throw new Error("Usage: official-js-transpile.ts <5.9.3|6.0.3> <pinned checkout> <output.json>");
  }
  const root = resolve(directory), output = resolve(filename), pin = OFFICIAL_JS_CORPORA[version];
  if (checkoutCommit(root) !== pin.commit) throw new Error(`Official TranspileRunner must use ${pin.commit}`);
  const entry = join(root, "built/local/run.js"), runnerSha256 = sha256(readFileSync(entry));
  const scratch = mkdtempSync(join(tmpdir(), "tsc-js-transpile-"));
  try {
    const configPath = join(scratch, "config.json");
    writeFileSync(configPath, JSON.stringify(config));
    const run = (script: string, name: string): unknown => {
      const report = join(scratch, name);
      const child = spawnSync("node", [script, root, configPath, report], { cwd: root, encoding: "utf8", timeout: 180_000 });
      if (child.status !== 0) throw new Error(`TranspileRunner failed: ${child.stderr || child.stdout || child.error}`);
      return JSON.parse(readFileSync(report, "utf8"));
    };
    const registration = transpileRegistrations(run(PROBE_SOURCE, "registration.json"), version);
    const report = reconcileTranspileReference(registration, run(runner, "execution.json"), version);
    if (sha256(readFileSync(entry)) !== runnerSha256) throw new Error("TranspileRunner changed during execution");
    const sources = registration.sources.map((source) => ({ source, sha256: sha256(readFileSync(join(root, "tests/cases", source))) }));
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(output, `${JSON.stringify({ schema: "tsc-compa-official-js-transpile", version: 1,
      authority: { category: "transpile", corpus: pin, runnerSha256 },
      coverage: { sources: sources.length, official: report.records.length, restored: 0, executed: 0, compared: 0, uncovered: report.records.length },
      sources, ...report,
    }, null, 2)}\n`);
    if (report.referenceChecks.passed !== report.records.length || report.referenceChecks.otherFailures.length !== 0) process.exitCode = 1;
  } finally { rmSync(scratch, { recursive: true, force: true }); }
}

if (import.meta.main) main(process.argv.slice(2));
