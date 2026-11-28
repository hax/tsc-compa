// Enumerate the pinned runner's real CLI cases from its shared execution entry,
// then classify what this prototype is allowed to call restored.
//
// This is a Go overlay probe, not source regex parsing. `runner.go` is replaced
// in-memory (Go -overlay) with the pinned text plus one `recordCliInventory`
// hook; `testmain_test.go` writes the evidence after all tests finish. The
// checkout on disk is never modified.
//
// Prototype scope: ordinary one-shot check cases. Watch/build cases are
// enumerated with their original argv/cwd, but remain explicitly unsupported;
// neither is presented as a restored invocation. Cases with edits, env, TTY or
// case-sensitivity controls are also held back until the fixture can express
// them.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { OFFICIAL_CLI_RUNNER_COMMIT } from "../src/official-cli-fixture.ts";
import { sha256 } from "../src/provenance.ts";

const fixtures = new URL("./fixtures/", import.meta.url).pathname;
export const PROBE_SOURCE = join(fixtures, "official-cli-inventory-probe_test.go.txt");
export const DEFAULT_OUTPUT = ".cache/official-cli-inventory.json";

export const CLI_INVENTORY_KINDS = ["check", "build", "watch"] as const;
export type CliInventoryKind = typeof CLI_INVENTORY_KINDS[number];
export const CLI_RESTORATIONS = ["one-shot-check-candidate", "not-supported"] as const;
export type CliRestoration = typeof CLI_RESTORATIONS[number];

export interface CliInventoryRecord {
  /** Top-level Go test function that constructed this tscInput. */
  test: string;
  /** Third argument to tscInput.run (baseline folder group). */
  scenario: string;
  /** The runner's own baseline folder, e.g. tsc / tsbuild / tscWatch. */
  baseline: string;
  /** Stable ID: test + runner subtest path. */
  id: string;
  kind: CliInventoryKind;
  /** Pristine argv; `null` means the runner field was nil (let the runner choose). */
  args: readonly string[] | null;
  /** Whether the runner supplied commandLineArgs at all; false keeps nil distinct from []. */
  argsPresent: boolean;
  /** Pristine tscInput.cwd; "" means the runner default was used. */
  cwd: string;
  edits: number;
  envKeys: readonly string[];
  outputIsTTY: boolean;
  ignoreCase: boolean;
  windowsStyleRoot: string;
  restoration: CliRestoration;
  reason?: string;
  /** Times this ID was observed; >1 remains one record. */
  occurrences: number;
}

export interface CliInventoryEvidence {
  runnerCommit: typeof OFFICIAL_CLI_RUNNER_COMMIT;
  records: readonly CliInventoryRecord[];
}

const fail = (message: string): never => { throw new Error(`Invalid official CLI inventory: ${message}`); };
const object = (value: unknown, field: string): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return fail(`${field} must be an object`);
  return value as Record<string, unknown>;
};
const string = (value: unknown, field: string): string => typeof value === "string" ? value : fail(`${field} must be a string`);
const count = (value: unknown, field: string): number =>
  Number.isSafeInteger(value) && (value as number) >= 0 ? value as number : fail(`${field} must be a non-negative integer`);
const boolean = (value: unknown, field: string): boolean => typeof value === "boolean" ? value : fail(`${field} must be a boolean`);
const stringArray = (value: unknown, field: string): string[] => {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) fail(`${field} must be a string array`);
  return [...value as string[]];
};

function recordOf(value: unknown, index: number): CliInventoryRecord {
  const item = object(value, `records[${index}]`);
  const kind = string(item.kind, `records[${index}].kind`) as CliInventoryKind;
  if (!(CLI_INVENTORY_KINDS as readonly string[]).includes(kind)) fail(`records[${index}].kind is unknown`);
  const restoration = string(item.restoration, `records[${index}].restoration`) as CliRestoration;
  if (!(CLI_RESTORATIONS as readonly string[]).includes(restoration)) fail(`records[${index}].restoration is unknown`);
  const edits = count(item.edits, `records[${index}].edits`);
  const envKeys = stringArray(item.envKeys, `records[${index}].envKeys`);
  const outputIsTTY = boolean(item.outputIsTTY, `records[${index}].outputIsTTY`);
  const ignoreCase = boolean(item.ignoreCase, `records[${index}].ignoreCase`);
  const windowsStyleRoot = string(item.windowsStyleRoot, `records[${index}].windowsStyleRoot`);
  if (restoration === "one-shot-check-candidate") {
    if (kind !== "check") fail(`records[${index}] claims restoration for ${kind}`);
    if (edits !== 0 || envKeys.length !== 0 || outputIsTTY || ignoreCase || windowsStyleRoot !== "") {
      fail(`records[${index}] claims restoration without a plain one-shot check environment`);
    }
  }
  const reason = item.reason === undefined ? undefined : string(item.reason, `records[${index}].reason`);
  if (restoration === "not-supported" && reason === undefined) fail(`records[${index}].reason is required when not supported`);
  const argsPresent = boolean(item.argsPresent, `records[${index}].argsPresent`);
  if (!argsPresent && item.args !== null) fail(`records[${index}] says args absent but carries args`);
  if (argsPresent && item.args === null) fail(`records[${index}] says args present but args are null`);
  return {
    test: string(item.test, `records[${index}].test`),
    scenario: string(item.scenario, `records[${index}].scenario`),
    baseline: string(item.baseline, `records[${index}].baseline`),
    id: string(item.id, `records[${index}].id`),
    kind,
    args: argsPresent ? stringArray(item.args, `records[${index}].args`) : null,
    argsPresent,
    cwd: string(item.cwd, `records[${index}].cwd`),
    edits, envKeys, outputIsTTY, ignoreCase, windowsStyleRoot, restoration,
    ...(reason === undefined ? {} : { reason }),
    occurrences: count(item.occurrences, `records[${index}].occurrences`),
  };
}

export function verifyCliInventory(value: unknown): CliInventoryEvidence {
  const root = object(value, "evidence");
  if (root.runnerCommit !== OFFICIAL_CLI_RUNNER_COMMIT) fail("runnerCommit is not the pinned commit");
  if (!Array.isArray(root.records)) fail("records must be an array");
  const records = (root.records as unknown[]).map(recordOf);
  const ids = new Set<string>();
  for (const record of records) {
    if (record.id.length === 0) fail("record ID is empty");
    if (ids.has(record.id)) fail(`duplicate ID ${record.id}`);
    ids.add(record.id);
    if (record.occurrences < 1) fail(`${record.id} must have at least one occurrence`);
  }
  return { runnerCommit: OFFICIAL_CLI_RUNNER_COMMIT, records };
}

export interface CliInventorySummary {
  records: number;
  restorable: number;
  byKind: Record<CliInventoryKind, number>;
  byRestoration: Record<CliRestoration, number>;
  byUnrestoredReason: Record<string, number>;
  notable: { test: string; id: string; kind: CliInventoryKind; reason: string }[];
}

export function summarizeCliInventory(evidence: CliInventoryEvidence): CliInventorySummary {
  const byKind: Record<CliInventoryKind, number> = { check: 0, build: 0, watch: 0 };
  const byRestoration: Record<CliRestoration, number> = { "one-shot-check-candidate": 0, "not-supported": 0 };
  const byUnrestoredReason: Record<string, number> = {};
  const notable: CliInventorySummary["notable"] = [];
  for (const record of evidence.records) {
    byKind[record.kind]++;
    byRestoration[record.restoration]++;
    if (record.restoration === "not-supported") {
      const reason = record.reason ?? "unspecified";
      byUnrestoredReason[reason] = (byUnrestoredReason[reason] ?? 0) + 1;
      if (notable.length < 12) notable.push({ test: record.test, id: record.id, kind: record.kind, reason });
    }
  }
  return {
    records: evidence.records.length,
    restorable: byRestoration["one-shot-check-candidate"],
    byKind, byRestoration, byUnrestoredReason, notable,
  };
}

/** Child environment: deterministic pinned checkout cwd and no network modules. */
export function probeEnv(corpusRoot: string, output: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    GOTOOLCHAIN: "local",
    GOWORK: "off",
    GOCACHE: process.env.GOCACHE ?? join(tmpdir(), "tsc-compa-go-build"),
    GOPATH: process.env.GOPATH ?? join(tmpdir(), "tsc-compa-go-path"),
    PWD: join(corpusRoot, "tsc"),
    TSC_CLI_INVENTORY_OUT: output,
  };
}

/**
 * Instrument the pinned tsctests package through Go -overlay. The hook is a
 * single line in the shared `tscInput.run` method; scenario construction and
 * filtering remain official runner code. Watch/build classification uses the
 * runner's own baseline-folder logic, not a guessed test name pattern.
 */
export async function runCliProbe(
  corpusRoot: string,
  output = join(tmpdir(), `tsc-cli-inventory-${process.pid}.json`),
  goBinary = process.env.GO_BIN ?? "go",
): Promise<CliInventoryEvidence> {
  const outputPath = resolve(output);
  mkdirSync(dirname(outputPath), { recursive: true });
  const head = spawnSync("git", ["-C", corpusRoot, "rev-parse", "HEAD"], { encoding: "utf8", timeout: 10_000 });
  if (head.status !== 0 || head.stdout.trim() !== OFFICIAL_CLI_RUNNER_COMMIT) {
    throw new Error(`corpus checkout HEAD ${head.stdout.trim()} is not pinned ${OFFICIAL_CLI_RUNNER_COMMIT}`);
  }
  const tsctests = join(corpusRoot, "tsc/internal/execute/tsctests");
  const probe = join(tsctests, "zz_official_cli_inventory_probe_test.go");
  const overlayDir = mkdtempSync(join(tmpdir(), "tsc-cli-inventory-overlay-"));
  const overlayPath = join(overlayDir, "overlay.json");
  const runnerSource = join(overlayDir, "runner.go");
  const testmainSource = join(overlayDir, "testmain_test.go");
  const probeSource = join(overlayDir, "official_cli_inventory_probe_test.go");
  try {
    const runner = readFileSync(join(tsctests, "runner.go"), "utf8");
    const testmain = readFileSync(join(tsctests, "testmain_test.go"), "utf8");
    if ((runner.match(/func \(test \*tscInput\) run\(t \*testing\.T, scenario string\) \{/g) ?? []).length !== 1) {
      throw new Error("pinned runner.go entry point changed");
    }
    if ((testmain.match(/\bm\.Run\(\)/g) ?? []).length !== 1) throw new Error("pinned testmain_test.go entry point changed");
    const hookedRunner = runner.replace(
      "func (test *tscInput) run(t *testing.T, scenario string) {\n\tt.Helper()\n",
      "func (test *tscInput) run(t *testing.T, scenario string) {\n\tt.Helper()\n\trecordCliInventory(t, test, scenario)\n",
    );
    if (hookedRunner === runner) throw new Error("runner.go hook insertion failed");
    const hookedTestmain = testmain
      .replace("import (\n", "import (\n\t\"os\"\n")
      .replace(/\bm\.Run\(\)/, "code := m.Run()\n\twriteCliInventory()\n\tos.Exit(code)");
    if (!hookedTestmain.includes("writeCliInventory()")) throw new Error("testmain_test.go hook insertion failed");
    writeFileSync(runnerSource, hookedRunner);
    writeFileSync(testmainSource, hookedTestmain);
    writeFileSync(probeSource, readFileSync(PROBE_SOURCE, "utf8"));
    writeFileSync(overlayPath, JSON.stringify({ Replace: {
      [join(tsctests, "runner.go")]: runnerSource,
      [join(tsctests, "testmain_test.go")]: testmainSource,
      [probe]: probeSource,
    } }));
    const result = await new Promise<{ code: number | null; stdout: string; stderr: string }>((done) => {
      const child = spawn(goBinary, ["test", `-overlay=${overlayPath}`, "./internal/execute/tsctests", "-count=1", "-timeout=30m"], {
        cwd: join(corpusRoot, "tsc"), env: probeEnv(corpusRoot, outputPath),
      });
      let stdout = "", stderr = "";
      child.stdout?.on("data", (chunk: Buffer) => { stdout += chunk.toString(); });
      child.stderr?.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });
      child.on("error", (error: Error) => done({ code: null, stdout, stderr: `${stderr}${String(error)}` }));
      child.on("close", (code: number | null) => done({ code, stdout, stderr }));
    });
    if (result.code !== 0) throw new Error(`tsctests inventory probe failed: ${result.stderr || result.code}`);
    if (!existsSync(outputPath)) throw new Error(`tsctests inventory probe produced no output: ${result.stdout}${result.stderr}`);
    return verifyCliInventory(JSON.parse(readFileSync(outputPath, "utf8")));
  } finally {
    if (process.env.TSC_CLI_KEEP_OVERLAY === undefined) {
      rmSync(overlayDir, { recursive: true, force: true });
      rmSync(join(tmpdir(), `tsc-cli-inventory-${process.pid}.json`), { force: true });
    } else console.error(`overlay kept at ${overlayDir}`);
  }
}

async function main(): Promise<void> {
  const [command = "generate", corpus = "reference/corpus", output = DEFAULT_OUTPUT] = process.argv.slice(2);
  if (command !== "generate" && command !== "verify") throw new Error("Usage: official-cli-inventory.ts generate|verify [corpus] [output]");
  if (command === "verify") {
    const evidence = verifyCliInventory(JSON.parse(readFileSync(resolve(output), "utf8")));
    process.stdout.write(`${JSON.stringify(summarizeCliInventory(evidence), null, 2)}\n`);
    return;
  }
  const rawOutput = join(tmpdir(), `tsc-cli-inventory-raw-${process.pid}.json`);
  const evidence = await runCliProbe(resolve(corpus), rawOutput);
  try {
    mkdirSync(dirname(resolve(output)), { recursive: true });
    writeFileSync(resolve(output), `${JSON.stringify(evidence, null, 2)}\n`);
    process.stdout.write(`${JSON.stringify({ output: resolve(output), sha256: sha256(JSON.stringify(evidence)), ...summarizeCliInventory(evidence) }, null, 2)}\n`);
  } finally {
    rmSync(rawOutput, { force: true });
  }
}

if (import.meta.main) await main();
