// Record the Go runner's actual transpile modes and their original baseline outcomes.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix, resolve } from "node:path";
import { sha256 } from "../src/provenance.ts";

const commit = "3e9236361fa97a9e6c685f4833ac457ae2d8c50a";
const sourcePath = "tsc/internal/testrunner/transpile_runner.go";
const sourceSha = "d273f976c9a84a7796d227ba98f75745ce71530a0262dc6885ea442cfafdaae2";
const prefix = "TSC_COMPA_TRANSPILE ";
const parent = "TestTranspile";

export function overlayTranspileSource(source: string): string {
  if (sha256(source) !== sourceSha) throw new Error("The TranspileBaselineRunner source is not the pinned version");
  // The overlay adds evidence only. It leaves test selection, transpile calls and
  // the baseline comparator intact. Source is associated before the mode runs.
  return source.replace('t.Run(configuredName, func(t *testing.T) {', `t.Run(configuredName, func(t *testing.T) {
        t.Logf(${JSON.stringify(`${prefix}source %q`)}, fileName)`)
    .replace('baseline.Run(t, "transpile/"+baselineName, result.String(), baseline.Options{})',
      `t.Logf(${JSON.stringify(`${prefix}baseline %q %t`)}, baselineName, declaration)
       baseline.Run(t, "transpile/"+baselineName, result.String(), baseline.Options{})`);
}

export function reconcileTs71Transpile(log: string, corpusRoot: string) {
  type Event = { Action?: string; Test?: string; Output?: string };
  type Case = { source?: string; final?: "pass" | "fail" | "skip"; modes: { baseline: string; declaration: boolean }[] };
  const observed = new Map<string, Case>();
  const base = `${posix.join(corpusRoot, "tsc/testdata/tests/cases")}/`;
  let end: string | undefined;
  for (const line of log.trim().split("\n")) {
    const event = JSON.parse(line) as Event;
    const { Action: action, Test: test, Output: output } = event;
    if (test === parent && (action === "pass" || action === "fail" || action === "skip")) {
      if (end !== undefined) throw new Error("Duplicate TranspileRunner outcome");
      end = action;
    }
    if (!test?.startsWith(`${parent}/`)) continue;
    if (action === "run") {
      if (observed.has(test)) throw new Error(`Duplicate Go test ${test}`);
      observed.set(test, { modes: [] });
      continue;
    }
    const state = observed.get(test);
    if (state === undefined) throw new Error(`Unexpected event for ${test}`);
    if (action === "pass" || action === "fail" || action === "skip") {
      if (state.final !== undefined) throw new Error(`Duplicate Go outcome ${test}`);
      state.final = action;
    }
    if (action !== "output" || !output?.includes(prefix)) continue;
    const message = output.slice(output.indexOf(prefix) + prefix.length).trim();
    const source = /^source ("[^"\\]+")$/.exec(message);
    if (source !== null) {
      const path = String(JSON.parse(source[1]!));
      if (state.source !== undefined || !path.startsWith(`${base}transpile/`) || posix.normalize(path) !== path ||
          /[\u0000-\u001f#]/.test(path) || !/\.[cm]?[tj]sx?$/.test(path)) throw new Error(`Invalid source evidence for ${test}`);
      state.source = path.slice(base.length);
      continue;
    }
    const mode = /^baseline ("[^"\\]+") (true|false)$/.exec(message);
    if (mode === null) throw new Error(`Invalid mode evidence for ${test}`);
    const name = String(JSON.parse(mode[1]!));
    const declaration = mode[2] === "true";
    if (posix.basename(name) !== name || !/\.(?:[cm]?js|jsx|d\.[cm]?ts)$/.test(name) ||
        state.modes.some((value) => value.declaration === declaration)) throw new Error(`Invalid or duplicate baseline evidence for ${test}`);
    state.modes.push({ baseline: `transpile/${name}`, declaration });
  }
  if (observed.size === 0 || end === undefined) throw new Error("Missing official TranspileRunner completion");
  const baselineNames = new Set<string>();
  const records = [...observed].flatMap(([test, row]) => {
    if (row.source === undefined || row.modes.length === 0 || row.final === undefined) {
      throw new Error(`Missing official source, mode or completion for ${test}`);
    }
    return row.modes.map(({ baseline, declaration }) => {
      if (baselineNames.has(baseline)) throw new Error(`Duplicate official baseline ${baseline}`);
      baselineNames.add(baseline);
      return { id: `${row.source}#${test.slice(parent.length + 1)}:${declaration ? "declaration" : "js"}`, source: row.source!,
        officialTest: test, baseline, kind: declaration ? "declaration" : "js",
        referenceCheck: row.final === "pass" ? "passed" : "not-verified",
        coverage: { result: "uncovered", stage: "input", restored: false, executed: false,
          reason: "候选侧尚未还原官方逐文件转译调用，未比较输出或诊断。" } };
    });
  });
  if (new Set(records.map(({ id }) => id)).size !== records.length) throw new Error("Duplicate official transpile ID");
  return { officialResult: end, configuredTests: observed.size, records };
}

function main(args: string[]) {
  if (args.length !== 2) throw new Error("Usage: official-ts71-transpile.ts <pinned checkout> <output.json>");
  const root = realpathSync.native(resolve(args[0]!)), output = resolve(args[1]!);
  const pin = spawnSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8", timeout: 10_000 });
  if (pin.status !== 0 || pin.stdout.trim() !== commit) throw new Error(`Expected pinned runner checkout ${commit}`);
  const scratch = mkdtempSync(join(tmpdir(), "tsc-ts71-transpile-"));
  try {
    const source = join(root, sourcePath), patched = join(scratch, "transpile_runner.go"), overlay = join(scratch, "overlay.json");
    writeFileSync(patched, overlayTranspileSource(readFileSync(source, "utf8")));
    writeFileSync(overlay, JSON.stringify({ Replace: { [source]: patched } }));
    const go = spawnSync(process.env.GO_BIN ?? "go", ["test", "-json", "-count=1", `-overlay=${overlay}`, "-run", `^${parent}$`, "./internal/testrunner"], {
      cwd: join(root, "tsc"), encoding: "utf8", timeout: 15 * 60_000, maxBuffer: 12 * 1024 * 1024,
      env: { ...process.env, GOWORK: "off", GOTOOLCHAIN: "local" },
    });
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(`${output}.go.jsonl`, go.stdout ?? "");
    if (go.error !== undefined || go.status === null) throw new Error(`Official TranspileRunner did not finish: ${go.error ?? go.signal}`);
    const result = reconcileTs71Transpile(go.stdout, root);
    const records = result.records.map((record) => ({ ...record,
      sourceSha256: sha256(readFileSync(join(root, "tsc/testdata/tests/cases", record.source))),
      baselineSha256: record.referenceCheck === "passed" ? sha256(readFileSync(join(root, "tsc/testdata/baselines/reference", record.baseline))) : null,
    }));
    writeFileSync(output, `${JSON.stringify({ schema: "tsc-compa-official-ts71-transpile", version: 1,
      authority: { category: "transpile", version: "7.1.0-beta", commit, sourceSha },
      coverage: { sources: new Set(records.map(({ source }) => source)).size, official: records.length,
        restored: 0, executed: 0, compared: 0, uncovered: records.length }, ...result, records,
    }, null, 2)}\n`);
    if (go.status !== 0 || result.officialResult !== "pass") process.exitCode = 1;
  } finally { rmSync(scratch, { recursive: true, force: true }); }
}

if (import.meta.main) main(process.argv.slice(2));
