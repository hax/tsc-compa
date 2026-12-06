// Record the Go runner's actual transpile modes and their original baseline outcomes.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix, resolve } from "node:path";
import { sha256 } from "../src/provenance.ts";
import { TS71_RELEASES } from "../src/ts71-release.ts";

const sourcePath = "tsc/internal/testrunner/transpile_runner.go";
const sourceSha = "d273f976c9a84a7796d227ba98f75745ce71530a0262dc6885ea442cfafdaae2";
const prefix = "TSC_COMPA_TRANSPILE ";
const parent = "TestTranspile";

export function overlayTranspileSource(source: string): string {
  if (sha256(source) !== sourceSha) throw new Error("The TranspileBaselineRunner source is not the pinned version");
  // Plan mode runs the upstream registrations and option parsing first. It
  // calls the same runKind and filename logic but stops before transpilation.
  const baselineName = `
    baselineExtension := outputpaths.GetOutputExtension(configuredName+extension, options.Jsx)
    if declaration {
        baselineExtension = tspath.GetDeclarationEmitExtensionForPath(configuredName + extension)
    }
    baselineName := configuredName + baselineExtension
  `;
  const originalTail = /\tbaselineExtension := outputpaths\.GetOutputExtension[\s\S]*?\tbaselineName := configuredName \+ baselineExtension\n/;
  const plan = JSON.stringify(`${prefix}plan %q %t`);
  const began = JSON.stringify(`${prefix}begin %q %t`);
  const finished = JSON.stringify(`${prefix}finish %q %t %s`);
  const baselineCall = 'baseline.Run(t, "transpile/"+baselineName, result.String(), baseline.Options{})';
  return source.replace('t.Run(configuredName, func(t *testing.T) {', `t.Run(configuredName, func(t *testing.T) {
        t.Logf(${JSON.stringify(`${prefix}source %q`)}, fileName)`)
    .replace(originalTail, "")
    .replace('var result strings.Builder', `${baselineName}
        if os.Getenv("TSC_COMPA_TRANSPILE_PLAN") == "1" {
            t.Logf(${plan}, baselineName, declaration)
            return
        }
        t.Logf(${began}, baselineName, declaration)
        alreadyFailed := t.Failed()
        completedBaseline := false
        defer func() {
            if !completedBaseline {
                if t.Skipped() {
                    t.Logf(${finished}, baselineName, declaration, "not-verified")
                } else if !alreadyFailed && t.Failed() {
                    t.Logf(${finished}, baselineName, declaration, "fail")
                }
                return
            }
            status := "pass"
            if alreadyFailed { status = "not-verified" } else if t.Failed() { status = "fail" }
            t.Logf(${finished}, baselineName, declaration, status)
        }()
        var result strings.Builder`)
    .replace(baselineCall, `${baselineCall}
       completedBaseline = true`);
}

type Outcome = "pass" | "fail" | "skip";
type Mode = { baseline: string; declaration: boolean; finished?: "pass" | "fail" | "not-verified" };
type Case = { source?: string; final?: Outcome; modes: Map<string, Mode> };

function parseLog(log: string, corpusRoot: string, plan: boolean) {
  type Event = { Action?: string; Test?: string; Output?: string };
  const observed = new Map<string, Case>();
  const base = `${posix.join(corpusRoot, "tsc/testdata/tests/cases")}/`;
  let end: Outcome | undefined;
  for (const line of log.trim().split("\n").filter(Boolean)) {
    const event = JSON.parse(line) as Event;
    const { Action: action, Test: test, Output: output } = event;
    if (test === parent && (action === "pass" || action === "fail" || action === "skip")) {
      if (end !== undefined) throw new Error("Duplicate TranspileRunner outcome");
      end = action;
    }
    if (!test?.startsWith(`${parent}/`)) continue;
    if (end !== undefined) throw new Error(`Late Go event for ${test}`);
    if (action === "run") {
      if (observed.has(test)) throw new Error(`Duplicate Go test ${test}`);
      observed.set(test, { modes: new Map() });
      continue;
    }
    const state = observed.get(test);
    if (state === undefined) throw new Error(`Unexpected event for ${test}`);
    if (action === "pass" || action === "fail" || action === "skip") {
      if (state.final !== undefined) throw new Error(`Duplicate Go outcome ${test}`);
      state.final = action;
    }
    if (action !== "output" || !output?.includes(prefix)) continue;
    if (state.final !== undefined) throw new Error(`Late receipt for ${test}`);
    const message = output.slice(output.indexOf(prefix) + prefix.length).trim();
    const source = /^source ("[^"\\]+")$/.exec(message);
    if (source !== null) {
      const path = String(JSON.parse(source[1]!));
      const stem = posix.basename(path, posix.extname(path));
      const label = test.slice(parent.length + 1);
      if (state.source !== undefined || !path.startsWith(`${base}transpile/`) || posix.normalize(path) !== path ||
          /[\u0000-\u001f#]/.test(path) || !/\.[cm]?[tj]sx?$/.test(path) ||
          (label !== stem && !(label.startsWith(`${stem}(`) && label.endsWith(")")))) {
        throw new Error(`Invalid source evidence for ${test}`);
      }
      state.source = path.slice(base.length);
      continue;
    }
    const mode = /^(plan|begin|finish) ("[^"\\]+") (true|false)(?: (pass|fail|not-verified))?$/.exec(message);
    if (mode === null || state.source === undefined || (mode[1] === "plan") !== plan) throw new Error(`Invalid mode evidence for ${test}`);
    const name = String(JSON.parse(mode[2]!)), declaration = mode[3] === "true";
    const extension = (declaration ? /\.d\.[cm]?ts$/ : /\.(?:[cm]?js|jsx)$/).exec(name)?.[0];
    const label = test.slice(parent.length + 1);
    if (extension === undefined || name.slice(0, -extension.length) !== label) throw new Error(`Invalid baseline or mode for ${test}`);
    const baseline = `transpile/${name}`, prior = state.modes.get(baseline);
    const finished = mode[4] as Mode["finished"];
    if (mode[1] === "finish") {
      if (finished === undefined || prior === undefined || prior.finished !== undefined || prior.declaration !== declaration) {
        throw new Error(`Unbound or duplicate completion for ${test}/${name}`);
      }
      prior.finished = finished;
    } else {
      if (finished !== undefined || [...state.modes.values()].some((entry) => entry.declaration === declaration)) throw new Error(`Duplicate mode for ${test}`);
      state.modes.set(baseline, { baseline, declaration });
    }
  }
  return { observed, end };
}

export function reconcileTs71Transpile(planLog: string, runLog: string, corpusRoot: string) {
  const planned = parseLog(planLog, corpusRoot, true), actual = parseLog(runLog, corpusRoot, false);
  if (planned.end !== "pass" || planned.observed.size === 0) throw new Error("Missing official TranspileRunner plan");
  for (const [test, row] of actual.observed) {
    const expected = planned.observed.get(test);
    if (expected === undefined || (row.source !== undefined && row.source !== expected.source) ||
        [...row.modes].some(([name, mode]) => expected.modes.get(name)?.declaration !== mode.declaration)) {
      throw new Error(`Execution does not match the official transpile plan: ${test}`);
    }
  }
  const baselines = new Set<string>();
  const records = [...planned.observed].flatMap(([test, expected]) => {
    if (expected.source === undefined || expected.final !== "pass" || expected.modes.size === 0) throw new Error(`Unverified official plan: ${test}`);
    const observed = actual.observed.get(test);
    if ((actual.end === "pass" && observed?.final === "fail") ||
        (observed?.final === "pass" && [...observed.modes.values()].some((mode) => mode.finished === "fail"))) {
      throw new Error(`Contradictory Go completion: ${test}`);
    }
    return [...expected.modes.values()].map(({ baseline, declaration }) => {
      if (baselines.has(baseline)) throw new Error(`Duplicate official baseline ${baseline}`);
      baselines.add(baseline);
      const finished = observed?.modes.get(baseline)?.finished;
      // A mode receipt alone cannot establish that its owning Go test ended.
      // If a later mode failed, an earlier normal baseline return may still be
      // verified. A missing owner/parent end means there is no such proof.
      const owningTestEnded = (observed?.final === "pass" || observed?.final === "fail") && actual.end !== undefined && actual.end !== "skip";
      const referenceCheck = finished === "fail" ? "failed" : finished === "pass" && owningTestEnded ? "passed" : "not-verified";
      const referenceReason = referenceCheck === "passed" ? null : referenceCheck === "failed" ? "官方转译或输出基线检查失败"
        : observed?.final === "skip" ? "官方测试跳过" : finished === "pass" ? "官方 Go 测试缺少完整结束记录" : finished === "not-verified" ? "同一官方配置已失败，本模式结果无法独立核实" : "未收到该模式完成的证据";
      return { id: `${expected.source}#${test.slice(parent.length + 1)}:${declaration ? "declaration" : "js"}`,
        source: expected.source!, officialTest: test, baseline, kind: declaration ? "declaration" : "js", referenceCheck, referenceReason,
        coverage: { result: "uncovered", stage: "input", restored: false, executed: false,
          reason: "候选侧尚未还原官方逐文件转译调用，未比较输出或诊断。" } };
    });
  });
  return { officialResult: actual.end ?? "not-verified", configuredTests: planned.observed.size, records };
}

function main(args: string[]) {
  let release: keyof typeof TS71_RELEASES = "beta";
  const positional: string[] = [];
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!;
    if (arg === "--release") {
      const value = args[++index] ?? "";
      if (value !== "beta" && value !== "rc") throw new Error(`Unknown TS7 release: ${value}`);
      release = value;
    } else if (arg.startsWith("--")) throw new Error(`Unknown option: ${arg}`);
    else positional.push(arg);
  }
  if (positional.length !== 2) throw new Error("Usage: official-ts71-transpile.ts <pinned checkout> <output.json> [--release beta|rc]");
  const pinned = TS71_RELEASES[release], commit = pinned.officialCorpusCommit;
  const root = realpathSync.native(resolve(positional[0]!)), output = resolve(positional[1]!);
  const pin = spawnSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8", timeout: 10_000 });
  if (pin.status !== 0 || pin.stdout.trim() !== commit) throw new Error(`Expected pinned ${release} runner checkout ${commit}`);
  const scratch = mkdtempSync(join(tmpdir(), "tsc-ts71-transpile-"));
  try {
    const source = join(root, sourcePath), patched = join(scratch, "transpile_runner.go"), overlay = join(scratch, "overlay.json");
    writeFileSync(patched, overlayTranspileSource(readFileSync(source, "utf8")));
    writeFileSync(overlay, JSON.stringify({ Replace: { [source]: patched } }));
    const invoke = (plan: boolean) => spawnSync(process.env.GO_BIN ?? "go",
      ["test", "-json", "-count=1", `-overlay=${overlay}`, "-run", `^${parent}$`, "./internal/testrunner"], {
        cwd: join(root, "tsc"), encoding: "utf8", timeout: 15 * 60_000, maxBuffer: 12 * 1024 * 1024,
        env: { ...process.env, GOWORK: "off", GOTOOLCHAIN: "local", TSC_COMPA_TRANSPILE_PLAN: plan ? "1" : "0" },
      });
    mkdirSync(dirname(output), { recursive: true });
    const plan = invoke(true);
    writeFileSync(`${output}.plan.jsonl`, plan.stdout ?? "");
    if (plan.status !== 0 || plan.error !== undefined) throw new Error(`Official TranspileRunner could not enumerate: ${plan.error ?? plan.stderr}`);
    const go = invoke(false);
    // A process error can leave the final NDJSON record truncated. Keep its raw
    // bytes for audit and reconcile complete records against the fixed plan.
    const raw = go.stdout ?? "";
    writeFileSync(`${output}.go.jsonl`, raw);
    const executed = go.error !== undefined && !raw.endsWith("\n") ? raw.slice(0, raw.lastIndexOf("\n") + 1) : raw;
    const result = reconcileTs71Transpile(plan.stdout, executed, root);
    const records = result.records.map((record) => ({ ...record,
      sourceSha256: sha256(readFileSync(join(root, "tsc/testdata/tests/cases", record.source))),
      baselineSha256: record.referenceCheck === "passed" ? sha256(readFileSync(join(root, "tsc/testdata/baselines/reference", record.baseline))) : null,
    }));
    writeFileSync(output, `${JSON.stringify({ schema: "tsc-compa-official-ts71-transpile", version: 1,
      authority: { category: "transpile", version: pinned.npmVersion, commit, sourceSha },
      coverage: { sources: new Set(records.map(({ source }) => source)).size, official: records.length,
        restored: 0, executed: 0, compared: 0, uncovered: records.length }, ...result, records,
    }, null, 2)}\n`);
    if (go.status !== 0 || result.officialResult !== "pass" || records.some(({ referenceCheck }) => referenceCheck !== "passed")) process.exitCode = 1;
  } finally { rmSync(scratch, { recursive: true, force: true }); }
}

if (import.meta.main) main(process.argv.slice(2));
