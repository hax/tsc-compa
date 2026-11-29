// Generate or verify the pinned official JavaScript runner inventory.
//
// The probe in `scripts/fixtures/official-js-runner-probe.mjs` loads the pinned
// official test runner (`built/local/run.js`) and records the suites it
// registers. Configurations and settings therefore come from the official
// `compilerRunner` of that exact tag, not from the locally installed compiler.
// Reference diagnostics are read from that checkout's own `tests/baselines`
// directory. A missing `.errors.txt` is not proof of zero diagnostics, even
// if the official runner published another artifact for the same configuration.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import {
  OFFICIAL_JS_CORPORA, OFFICIAL_JS_SUITES,
  type OfficialJsReferenceEvidence, type OfficialJsVersion, type RawOfficialJsConfiguration, type RawOfficialJsFile, type RawOfficialJsRunner,
  baselineStem, generateOfficialJsInventory, settingsFromLabel, verifyOfficialJsInventory,
} from "../src/official-js-inventory.ts";
import { sha256 } from "../src/provenance.ts";

export const PROBE_SOURCE = new URL("./fixtures/official-js-runner-probe.mjs", import.meta.url).pathname;
export const PROBE_CONFIG = { light: true, runners: ["compiler"], runUnitTests: false } as const;

interface RawSuite {
  title: string;
  tests: string[];
  suites: RawSuite[];
}
interface RawProbe {
  runner: { root: string; packageVersion: string; sha256: string | null };
  config: Record<string, unknown>;
  registration: { describeCalls: number; itCalls: number; errors: { suite: string; message: string }[] };
  loadError: string | null;
  suite: RawSuite;
}

const CASE_SUITE = /^(compiler|conformance) tests for (tests\/cases\/(?:compiler|conformance)\/[^()]+\.tsx?)(?: \((@[a-z][a-zA-Z0-9_]*: .+?(?:, @[a-z][a-zA-Z0-9_]*: .+?)*)\))?$/;
const ERRORS_LINE = /^(.+?)\((\d+),(\d+)\):\s+(error|warning)\s+TS\d+:/gm;
const PRETTY_MARKER = /\x1b\[[0-9;]*m/;
const SHA256 = /^[a-f0-9]{64}$/;

function object(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`${field} must be an object`);
  return value as Record<string, unknown>;
}
function readProbe(path: string): RawProbe {
  const parsed = object(JSON.parse(readFileSync(path, "utf8")), "probe");
  if (parsed.schema !== "tsc-compa-official-js-runner-raw" || parsed.version !== 1) throw new Error("unexpected probe schema");
  if (parsed.loadError !== null) throw new Error(`official runner failed to load: ${parsed.loadError}`);
  const registration = object(parsed.registration, "registration");
  if (!Array.isArray(registration.errors) || registration.errors.length > 0) throw new Error("official runner registered suites with errors");
  const runner = object(parsed.runner, "runner");
  if (typeof runner.packageVersion !== "string") throw new Error("probe has no runner package version");
  return {
    runner: { root: String(runner.root), packageVersion: runner.packageVersion, sha256: typeof runner.sha256 === "string" ? runner.sha256 : null },
    config: object(parsed.config, "config"),
    registration: { describeCalls: Number(registration.describeCalls), itCalls: Number(registration.itCalls), errors: [] },
    loadError: null,
    suite: object(parsed.suite, "suite") as unknown as RawSuite,
  };
}

/** Every registered case suite, with the title itself as the sole authority. */
export function caseSuites(probe: RawProbe): { suite: string; source: string; label: string }[] {
  const found: { suite: string; source: string; label: string }[] = [];
  const visit = (node: RawSuite): void => {
    for (const child of node.suites) {
      const match = CASE_SUITE.exec(child.title);
      if (match !== null) {
        found.push({ suite: match[1]!, source: match[2]!.replace(/^tests\/cases\//, ""), label: match[3] ?? "" });
        // Configuration suites contain only tests, never nested case suites.
        continue;
      }
      visit(child);
    }
  };
  visit(probe.suite);
  return found;
}

export function diagnosticCountOf(path: string): number {
  return diagnosticCountInText(readFileSync(path, "utf8"), path);
}

export function diagnosticCountInText(content: string, source = "official JS baseline"): number {
  // A location-less diagnostic (for example TS5107) is emitted before the
  // per-file sections. The official count is location-less + all sections.
  const summary = content.split(/^====.*$/m)[0]!;
  // `TS-1` is the harness's own pre/post-emit mismatch note; it is part of the
  // diagnostic array the official runner compares, so it counts as well.
  const locationless = [...summary.matchAll(/(?:^|\r?\n)(?:error|warning|message|suggestion) TS-?\d+:/g)].length;
  // Library diagnostics are rendered with `(--,--)` placeholders, not 1-based
  // line/column pairs, but they are still per-file baseline entries.
  // `message`/`suggestion` lines are diagnostics too: the official runner counts
  // them in the array it compares, so the baseline summary must include them.
  const summaryCount = [...summary.matchAll(/^.+?\((?:\d+,\d+|--,--)\):\s+(?:error|warning|message|suggestion)\s+TS-?\d+:/gm)].length;
  if (locationless > 0) {
    const sectionCounts = [...content.matchAll(/^==== .*?\((\d+) errors?\) ====$/gm)].map((match) => Number(match[1]));
    return locationless + (sectionCounts.length === 0 ? summaryCount : sectionCounts.reduce((total, value) => total + value, 0));
  }
  if (summaryCount > 0) return summaryCount;
  // Multi-file baselines may list diagnostics only inside per-file sections.
  // Each section header is one file's count; the configuration total is their sum.
  const sectionCounts = [...content.matchAll(/^==== .*?\((\d+) errors?\) ====$/gm)].map((match) => Number(match[1]));
  if (sectionCounts.length === 0) {
    if (PRETTY_MARKER.test(summary)) throw new Error(`errors baseline ${source} is pretty-printed and has no section count`);
    return 0;
  }
  return sectionCounts.reduce((total, value) => total + value, 0);
}

function referenceOf(referenceRoot: string, source: string, label: string): OfficialJsReferenceEvidence {
  const stem = baselineStem(source, label);
  const errors = basename(`${stem}.errors.txt`);
  const errorsPath = join(referenceRoot, errors);
  if (existsSync(errorsPath)) {
    // Reject collisions: two sources in different directories can flatten to one stem.
    return { errorsPath: errors, errorsSha256: sha256(readFileSync(errorsPath)), observedArtifact: null };
  }
  for (const suffix of [".js", ".types", ".symbols", ".d.ts"]) {
    if (existsSync(join(referenceRoot, `${stem}${suffix}`))) {
      return { errorsPath: null, errorsSha256: null, observedArtifact: baseline(`${stem}${suffix}`) };
    }
  }
  return { errorsPath: null, errorsSha256: null, observedArtifact: null };
}

const baseline = (name: string): string => name;

/** Fail loudly rather than silently dropping a suite the probe found. */
export function checkRegistration(probe: RawProbe, suites: readonly { suite: string; source: string; label: string }[]): void {
  const sources = new Set(suites.map((entry) => `tests/cases/${entry.source}`));
  const expectedSources = new Set<string>();
  const visit = (node: RawSuite): void => {
    for (const child of node.suites) {
      if (child.title === "Setup compiler for compiler baselines") continue;
      const match = CASE_SUITE.exec(child.title);
      if (match !== null) expectedSources.add(match[2]!);
      visit(child);
    }
  };
  visit(probe.suite);
  for (const source of expectedSources) if (!sources.has(source)) throw new Error(`runner suite for ${source} was not parsed`);
  for (const suite of OFFICIAL_JS_SUITES) {
    if (!suites.some((entry) => entry.suite === suite)) throw new Error(`runner registered no ${suite} cases`);
  }
}

function officialCaseFiles(runnerRoot: string): Set<string> {
  const casesRoot = join(runnerRoot, "tests", "cases");
  const found = new Set<string>();
  const visit = (dir: string, prefix: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const next = join(dir, entry.name);
      const relative = `${prefix}/${entry.name}`;
      if (entry.isDirectory()) visit(next, relative);
      else if (entry.isFile() && /\.tsx?$/.test(entry.name)) found.add(relative);
    }
  };
  for (const suite of OFFICIAL_JS_SUITES) visit(join(casesRoot, suite), suite);
  return found;
}

/** The runner must register every case file its directory enumerator sees. */
export function checkSourceCoverage(runnerRoot: string, suites: readonly { source: string }[]): void {
  const expected = officialCaseFiles(runnerRoot);
  const registered = new Set(suites.map((entry) => entry.source));
  const missing = [...expected].filter((source) => !registered.has(source)).sort();
  const extra = [...registered].filter((source) => !expected.has(source)).sort();
  if (missing.length > 0 || extra.length > 0) {
    throw new Error(`runner registration does not match tests/cases (${missing.length} missing, ${extra.length} extra): ${[...missing, ...extra].slice(0, 10).join(", ")}`);
  }
}

export function buildRawEvidence(probe: RawProbe, runnerRoot: string, referenceRoot: string, corpus: OfficialJsVersion): RawOfficialJsRunner {
  const suites = caseSuites(probe);
  checkRegistration(probe, suites);
  checkSourceCoverage(runnerRoot, suites);
  const bySource = new Map<string, { label: string }[]>();
  for (const entry of suites) {
    const list = bySource.get(entry.source) ?? [];
    if (list.some((config) => config.label === entry.label)) throw new Error(`duplicate ${entry.source} (${entry.label || "default"})`);
    list.push({ label: entry.label });
    bySource.set(entry.source, list);
  }
  const files: RawOfficialJsFile[] = [];
  const errorsByStem = new Map<string, string>();
  for (const source of [...bySource.keys()].sort()) {
    const sourcePath = join(referenceRoot, "..", "..", "cases", source);
    if (!existsSync(sourcePath)) throw new Error(`runner registered missing source ${source}`);
    const configurations: RawOfficialJsConfiguration[] = [];
    for (const config of bySource.get(source)!) {
      const reference = referenceOf(referenceRoot, source, config.label);
      if (reference.errorsPath !== null) {
        const prior = errorsByStem.get(reference.errorsPath);
        if (prior !== undefined && prior !== source) {
          throw new Error(`official baselines collide: ${prior} and ${source} both use ${reference.errorsPath}`);
        }
        errorsByStem.set(reference.errorsPath, source);
      }
      configurations.push({
        label: config.label,
        settings: settingsFromLabel(config.label),
        diagnosticCount: reference.errorsPath === null ? 0 : diagnosticCountOf(join(referenceRoot, reference.errorsPath)),
        reference,
      });
    }
    files.push({ file: source, sourceSha256: sha256(readFileSync(sourcePath)), configurations });
  }
  return { corpus, commit: "", config: { ...probe.config }, runnerSha256: probe.runner.sha256, files };
}

export function runProbe(runnerRoot: string, output: string, expectedVersion?: OfficialJsVersion): RawProbe {
  const root = realpathSync(resolve(runnerRoot));
  const version = String(object(JSON.parse(readFileSync(join(root, "package.json"), "utf8")), "package").version);
  if (expectedVersion !== undefined && version !== expectedVersion) {
    throw new Error(`runner checkout package version ${version} is not the requested ${expectedVersion}`);
  }
  const config = join(root, "tsc-compa-probe.config.json");
  writeFileSync(config, JSON.stringify(PROBE_CONFIG));
  const probeOutput = join(mkdtempSync(join(tmpdir(), "tsc-js-inventory-")), "probe.json");
  try {
    const run = spawnSync(process.execPath, [PROBE_SOURCE, root, config, probeOutput], { cwd: root, encoding: "utf8", timeout: 10 * 60_000 });
    if (run.status !== 0) throw new Error(`official runner probe failed (${run.status}): ${run.stderr || run.stdout || run.error}`);
    const probe = readProbe(probeOutput);
    if (probe.runner.packageVersion !== version) throw new Error(`probe version ${probe.runner.packageVersion} does not match ${version}`);
    if (expectedVersion !== undefined && probe.runner.packageVersion !== expectedVersion) {
      throw new Error(`probe version ${probe.runner.packageVersion} is not the requested ${expectedVersion}`);
    }
    const entry = join(root, "built", "local", "run.js");
    if (!statSync(entry).isFile()) throw new Error(`official runner entry ${entry} is missing`);
    return { ...probe, runner: { ...probe.runner, sha256: sha256(readFileSync(entry)) } };
  } finally {
    rmSync(dirname(probeOutput), { recursive: true, force: true });
    rmSync(config, { force: true });
  }
}

/**
 * The commit of a runner checkout. Git HEAD is the only authority: a text
 * marker in a copied directory cannot impersonate a release. When git cannot be
 * read the checkout is unauthenticated and this fails instead of falling back.
 */
export function checkoutCommit(runnerRoot: string): string {
  const run = spawnSync("git", ["-C", runnerRoot, "rev-parse", "HEAD"], { encoding: "utf8", timeout: 10_000 });
  if (run.status !== 0) {
    throw new Error(`cannot read runner checkout HEAD (not authenticated; a marker file is not evidence): ${run.stderr || run.error}`);
  }
  const head = run.stdout.trim();
  if (!/^[a-f0-9]{40}$/.test(head)) throw new Error(`runner checkout HEAD ${head} is not a commit SHA`);
  const marker = join(runnerRoot, ".tsc-compa-runner-commit");
  if (existsSync(marker)) {
    const asserted = readFileSync(marker, "utf8").trim();
    if (asserted !== head) throw new Error(`runner commit marker ${marker} says ${asserted} but git HEAD is ${head}`);
  }
  return head;
}

function main(): void {
  const [command, versionArg, pathArg, outputArg] = process.argv.slice(2);
  const usage = "Usage: official-js-inventory.ts generate <version> <runner-root> [output] | verify <version> <inventory.json> | from-execution <version> <raw-execution.json> <inventory.json>";
  if ((command !== "generate" && command !== "verify" && command !== "from-execution") || pathArg === undefined) throw new Error(usage);
  const version = versionArg as OfficialJsVersion;
  if (!Object.hasOwn(OFFICIAL_JS_CORPORA, version)) throw new Error(`unknown version ${String(versionArg)}`);
  const pin = OFFICIAL_JS_CORPORA[version];
  if (command === "from-execution") {
    if (outputArg === undefined) throw new Error(usage);
    const raw = JSON.parse(readFileSync(resolve(pathArg), "utf8")) as RawOfficialJsRunner;
    if (raw.corpus !== version || raw.commit !== pin.commit) throw new Error(`execution does not use pinned version ${version}`);
    const inventory = generateOfficialJsInventory(raw);
    const output = resolve(outputArg);
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(output, `${JSON.stringify(inventory, null, 2)}\n`);
    return;
  }
  if (command === "verify") {
    if (outputArg !== undefined) throw new Error(usage);
    const inventory = verifyOfficialJsInventory(JSON.parse(readFileSync(resolve(pathArg), "utf8")));
    if (inventory.authority.corpus.version !== version) throw new Error(`inventory does not use requested version ${version}`);
    process.stdout.write(`${JSON.stringify({ verified: inventory.summary, authority: inventory.authority }, null, 2)}\n`);
    return;
  }
  const runnerRoot = resolve(pathArg);
  const output = resolve(outputArg ?? join(".cache", `official-js-inventory-${version}.json`));
  const commit = checkoutCommit(runnerRoot);
  if (commit !== pin.commit) throw new Error(`runner checkout HEAD ${commit} is not pinned ${pin.commit}`);
  const probe = runProbe(runnerRoot, output, version);
  const referenceRoot = join(runnerRoot, "tests", "baselines", "reference");
  if (!existsSync(referenceRoot)) throw new Error(`missing official reference baselines ${referenceRoot}`);
  const raw = buildRawEvidence(probe, runnerRoot, referenceRoot, version);
  const inventory = generateOfficialJsInventory({ ...raw, commit });
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, `${JSON.stringify(inventory, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify({ output, corpus: version, ...inventory.summary, categories: inventory.categories }, null, 2)}\n`);
}

if (import.meta.main) main();
