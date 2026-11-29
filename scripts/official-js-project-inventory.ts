// Enumerate the official JS ProjectRunner separately from compiler/conformance.
// A registration is not proof of execution, including when no baseline exists.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { checkoutCommit, PROBE_SOURCE } from "./official-js-inventory.ts";
import { OFFICIAL_JS_CORPORA, type OfficialJsVersion } from "../src/official-js-inventory.ts";
import { sha256 } from "../src/provenance.ts";

const CONFIG = { light: true, runners: ["project"], runUnitTests: false } as const;
const TITLE = /^Compiling project for .+: testcase (tests\/cases\/project\/.+\.json) \(@module: (commonjs|amd)\)$/;
const GAP = "已由官方 ProjectRunner 枚举；尚未核实完整项目输入、执行或候选诊断。";

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("Invalid official ProjectRunner registration");
  return value as Record<string, unknown>;
}

function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error("Invalid official ProjectRunner registration list");
  return value;
}

export function projectRegistrations(raw: unknown, version: OfficialJsVersion, expectedSources: ReadonlySet<string>) {
  const evidence = object(raw);
  const config = object(evidence.config);
  const registration = object(evidence.registration);
  if (evidence.schema !== "tsc-compa-official-js-runner-raw" || evidence.version !== 1 || evidence.loadError !== null ||
      object(evidence.runner).packageVersion !== version || config.light !== true || config.runUnitTests !== false ||
      JSON.stringify(config.runners) !== JSON.stringify(CONFIG.runners) || list(registration.errors).length !== 0) {
    throw new Error("Official ProjectRunner registration was not verified");
  }
  const root = object(evidence.suite);
  const suites = list(root.suites);
  const project = object(suites[0]);
  if (root.title !== "<root>" || list(root.tests).length !== 0 || suites.length !== 1 ||
      project.title !== "projects tests" || list(project.tests).length !== 0) throw new Error("Unexpected official ProjectRunner suite");
  const caseSuites = list(project.suites);
  if (caseSuites.length === 0 || caseSuites.length !== expectedSources.size * 2 || registration.describeCalls !== caseSuites.length + 1) {
    throw new Error("Official ProjectRunner instance count does not reconcile");
  }
  const seen = new Set<string>();
  let registeredTests = 0;
  const records = caseSuites.map((item, index) => {
    const row = object(item);
    const match = typeof row.title === "string" ? TITLE.exec(row.title) : null;
    const path = match?.[1];
    const module = match?.[2];
    if (!path || (module !== "commonjs" && module !== "amd")) throw new Error(`Cannot identify official project registration ${index + 1}`);
    const source = path.slice("tests/cases/".length);
    const id = `${source}#module=${module}`;
    if (!expectedSources.has(source) || seen.has(id)) throw new Error(`Unexpected or duplicate official ProjectRunner ID ${id}`);
    const tests = list(row.tests);
    const correctErrors = `Correct errors for ${path}`;
    if (list(row.suites).length !== 0 || tests.filter((name) => name === correctErrors).length !== 1 || tests.length !== 4 ||
        tests.some((name) => typeof name !== "string") || new Set(tests).size !== tests.length) {
      throw new Error(`Official ProjectRunner did not register the expected diagnostic test for ${id}`);
    }
    registeredTests += tests.length;
    seen.add(id);
    return { id, source, module, officialTest: `${String(row.title)} ${correctErrors}`, coverage: {
      restored: false, executed: false, result: "uncovered", stage: "input", reason: GAP,
    } as const };
  });
  if (registration.itCalls !== registeredTests) throw new Error("Official ProjectRunner test count does not reconcile");
  return records;
}

function listSources(root: string): Set<string> {
  const files = new Set<string>();
  const visit = (prefix: string) => {
    for (const entry of readdirSync(join(root, "tests/cases", prefix), { withFileTypes: true })) {
      const path = `${prefix}/${entry.name}`;
      if (entry.isDirectory()) visit(path);
      else if (entry.isFile() && entry.name.endsWith(".json")) files.add(path);
    }
  };
  visit("project");
  return files;
}

function main(args: string[]) {
  const [versionArg, checkoutArg, outputArg] = args;
  const version = versionArg as OfficialJsVersion;
  if (args.length !== 3 || !Object.hasOwn(OFFICIAL_JS_CORPORA, version) || !checkoutArg || !outputArg) {
    throw new Error("Usage: official-js-project-inventory.ts <5.9.3|6.0.3> <pinned JS checkout> <output.json>");
  }
  const checkout = resolve(checkoutArg);
  const output = resolve(outputArg);
  const commit = checkoutCommit(checkout);
  if (commit !== OFFICIAL_JS_CORPORA[version].commit) throw new Error(`Unexpected official ProjectRunner checkout ${commit}`);
  const scratch = mkdtempSync(join(tmpdir(), "tsc-js-project-inventory-"));
  try {
    const config = join(scratch, "config.json");
    const probe = join(scratch, "probe.json");
    writeFileSync(config, JSON.stringify(CONFIG));
    const run = spawnSync(process.execPath, [PROBE_SOURCE, checkout, config, probe], { cwd: checkout, encoding: "utf8", timeout: 120_000 });
    if (run.status !== 0) throw new Error(`Official ProjectRunner probe failed: ${run.stderr || run.stdout || run.error}`);
    const sources = listSources(checkout);
    const registrations = projectRegistrations(JSON.parse(readFileSync(probe, "utf8")), version, sources);
    const records = registrations.map((record) => ({ ...record, sourceSha256: sha256(readFileSync(join(checkout, "tests/cases", record.source))) }));
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(output, `${JSON.stringify({ schema: "tsc-compa-official-js-project-inventory", version: 1,
      authority: { category: "project", typescriptVersion: version, commit, runnerSha256: sha256(readFileSync(join(checkout, "built/local/run.js"))) },
      coverage: { sources: sources.size, official: records.length, restored: 0, executed: 0, compared: 0, uncovered: records.length }, records,
    }, null, 2)}\n`);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (import.meta.main) main(process.argv.slice(2));
