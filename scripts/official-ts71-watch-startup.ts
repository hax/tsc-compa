// Reproduce the pinned Watch commands that exit before starting a watcher.
// Ongoing Watch tests require mock events/registrations and stay uncovered.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { sha256 } from "../src/provenance.ts";
import { loadFixtureLibDelivery, type FixtureLibDelivery } from "./fixture-lib-candidate.ts";
import { readPinnedWatchEvidence, type WatchRelease } from "./official-ts71-watch.ts";

const libraryDir = "/home/src/tslibs/TS/Lib/";
const safeName = (path: string) => path.split("/").every((part) => part !== "" && part !== "." && part !== ".." && /^[A-Za-z0-9_.@+-]+$/.test(part));
const helper = fileURLToPath(new URL("./fixtures/watch-pty.py", import.meta.url));
const order = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
type Reference = ReturnType<typeof readPinnedWatchEvidence>;
type ReferenceRow = Reference["records"][number];
type Plan = { args: readonly string[]; env: Record<string, string>; initial: Map<string, Buffer>;
  expected: { exitCode: number; terminal: string; files: { path: string; sha256: string }[] } };

export function planWatchStartup(row: ReferenceRow, contents: Reference["contents"], libs: ReadonlyMap<string, string>):
  { status: "ready"; plan: Plan } | { status: "uncovered"; reason: string } {
  const gap = (reason: string) => ({ status: "uncovered" as const, reason });
  if (row.observation === undefined) return gap("缺少经过核实的官方调用");
  const { cwd, watcherCreated, caseSensitive, tty, env, windowsRoot, phases } = row.observation;
  if (watcherCreated) return gap(`候选尚不能原样接收官方模拟文件事件并核对每轮执行及监听注册（官方 ${phases.length} 个阶段）`);
  const [phase] = phases;
  if (phases.length !== 1 || phase?.operation !== "initial-command" || phase.args === null || phase.exitStatus === null ||
      phase.registrations !== "" || !caseSensitive || !tty || windowsRoot || !posix.isAbsolute(cwd) || posix.normalize(cwd) !== cwd) {
    return gap("未核实该命令只有一个退出阶段，或宿主条件尚不能原样交付");
  }
  if (phase.args.some((token) => !/^[-a-zA-Z0-9]+$/.test(token))) return gap("参数依赖未核实的路径或额外输入");
  const initial = new Map<string, Buffer>();
  function files(snapshot: typeof phase.before, input: boolean) {
    const observedLibraries = new Map<string, string>();
    const observed: Plan["expected"]["files"] = [];
    const seen = new Set<string>();
    for (const file of snapshot) {
      if (file.kind !== "file") throw new Error("不能交付此文件节点");
      if (file.path.startsWith(libraryDir)) {
        const name = file.path.slice(libraryDir.length);
        if (observedLibraries.has(name) || libs.get(name) !== file.sha256) throw new Error("官方测试库与交付不符");
        observedLibraries.set(name, file.sha256);
        continue;
      }
      if (!file.path.startsWith(`${cwd}/`)) throw new Error("存在不能原样交付的项目外路径");
      const path = file.path.slice(cwd.length + 1);
      if (!safeName(path) || seen.has(path.toLowerCase())) throw new Error("项目路径不能跨文件系统保真还原");
      seen.add(path.toLowerCase());
      const encoded = contents[file.sha256];
      if (typeof encoded !== "string") throw new Error("官方文件缺少内容");
      const bytes = Buffer.from(encoded, "base64");
      if (sha256(bytes) !== file.sha256) throw new Error("官方文件字节与记录不符");
      if (input) initial.set(path, bytes);
      observed.push({ path, sha256: file.sha256 });
    }
    if (observedLibraries.size !== libs.size) throw new Error("库目录清单不符");
    return observed.sort((a, b) => order(a.path, b.path));
  }
  try {
    files(phase.before, true);
    return { status: "ready", plan: { args: phase.args, env: env ?? {}, initial,
      expected: { exitCode: phase.exitStatus, terminal: Buffer.from(phase.output).toString("base64"), files: files(phase.after, false) } } };
  } catch (error) { return gap(String(error)); }
}

function fileEffects(cwd: string, prefix = ""): Plan["expected"]["files"] {
  return readdirSync(join(cwd, prefix), { withFileTypes: true }).flatMap((entry) => {
    const path = posix.join(prefix, entry.name);
    if (entry.isDirectory()) return fileEffects(cwd, path);
    if (!entry.isFile()) throw new Error(`未核实候选产物种类：${path}`);
    return [{ path, sha256: sha256(readFileSync(join(cwd, path))) }];
  }).sort((a, b) => order(a.path, b.path));
}

function replay(plan: Plan, fixture: FixtureLibDelivery) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "tsc-watch-startup-")));
  let restored = false;
  let executed = false;
  const gap = (reason: string) => ({ status: "uncovered" as const, reason, restored, executed });
  try {
    for (const [path, bytes] of plan.initial) {
      const destination = join(cwd, path);
      mkdirSync(dirname(destination), { recursive: true });
      writeFileSync(destination, bytes, { flag: "wx" });
    }
    restored = true;
    const run = spawnSync("python3", [helper, cwd, fixture.bin, ...plan.args], {
      encoding: "utf8", input: JSON.stringify(plan.env), timeout: 10_000, maxBuffer: 512 * 1024,
    });
    if (run.status !== 0 || run.error) return gap(`无法核实候选进程：${run.error?.message ?? (run.stderr.trim() || run.status || "unknown")}`);
    const result = JSON.parse(run.stdout) as { state: "exit" | "timeout"; status: number | null; terminal: string };
    if ((result.state !== "exit" && result.state !== "timeout") || typeof result.terminal !== "string" ||
        Buffer.from(result.terminal, "base64").toString("base64") !== result.terminal ||
        (result.state === "exit" && !Number.isSafeInteger(result.status))) return gap("终端记录无效");
    executed = true;
    if (result.state === "timeout") return { status: "timeout" as const, restored, executed, reason: "候选未在 5 秒内退出", terminal: result.terminal };
    if (result.status === null || result.status < 0) return { status: "crash" as const, restored, executed, reason: "候选被信号终止", terminal: result.terminal };
    const candidate = { exitCode: result.status, terminal: result.terminal, files: fileEffects(cwd) };
    const sameExit = candidate.exitCode === plan.expected.exitCode;
    const sameTerminal = candidate.terminal === plan.expected.terminal;
    const sameFiles = JSON.stringify(candidate.files) === JSON.stringify(plan.expected.files);
    return { status: "compared" as const, restored, executed, equal: sameExit && sameTerminal && sameFiles, sameExit, sameTerminal, sameFiles, candidate };
  } catch (error) { return gap(String(error)); }
  finally { rmSync(cwd, { recursive: true, force: true }); }
}

export function runWatchStartup(fixture: FixtureLibDelivery, release: WatchRelease = "beta") {
  const reference = readPinnedWatchEvidence(release);
  const records = reference.records.map((row) => {
    const plan = planWatchStartup(row, reference.contents, fixture.libHashes);
    if (plan.status === "uncovered") return { id: row.id, reference: row.reference, status: plan.status, reason: plan.reason,
      restored: false, executed: false };
    const { args, env, initial, expected } = plan.plan;
    return { id: row.id, reference: row.reference, baselineSha256: row.observation!.baselineSha256,
      input: { args, env, cwd: row.observation!.cwd, outputIsTTY: true,
        files: [...initial].map(([path, bytes]) => ({ path, sha256: sha256(bytes) })) },
      expected, ...replay(plan.plan, fixture) };
  });
  return { schema: "tsc-compa-official-ts71-watch-startup", version: 1, release, runnerCommit: reference.runnerCommit,
    official: reference.officialInstances, referencePhases: reference.phases, referenceMatched: reference.referenceMatched,
    coverageComplete: false, lifecycleCompared: 0,
    scope: "exit, raw terminal output and file effects for commands that do not enter Watch; no lifecycle verification",
    restored: records.filter((row) => row.restored).length, executed: records.filter((row) => row.executed).length,
    compared: records.filter((row) => row.status === "compared").length,
    matched: records.filter((row) => row.status === "compared" && row.equal).length,
    crashed: records.filter((row) => row.status === "crash").length,
    timedOut: records.filter((row) => row.status === "timeout").length,
    uncovered: records.filter((row) => row.status === "uncovered").length,
    candidate: { version: fixture.wrapper.version, wrapperSha256: fixture.wrapper.sha256, nativeSha256: fixture.manifest.native.copiedSha256,
      fixtureSha256: fixture.manifest.manifestSha256 }, records };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  let release: WatchRelease = "beta";
  const releaseFlag = args.indexOf("--release");
  if (releaseFlag >= 0) {
    const value = args[releaseFlag + 1];
    if (value !== "beta" && value !== "rc") throw new Error("--release must be beta or rc");
    release = value;
    args.splice(releaseFlag, 2);
  }
  const [manifest, checkout, out, extra] = args;
  if (!manifest || !checkout || !out || extra !== undefined) throw new Error("Usage: official-ts71-watch-startup.ts <fixture-libs.json> <pinned checkout> <out.json> [--release beta|rc]");
  const report = runWatchStartup(loadFixtureLibDelivery(manifest, checkout), release);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`, { flag: "wx" });
  console.log(`覆盖不完整｜版本 ${release}｜官方 Watch 调用 ${report.official}｜已还原 ${report.restored}｜执行 ${report.executed}｜比较 ${report.compared}｜相符 ${report.matched}｜崩溃 ${report.crashed}｜超时 ${report.timedOut}｜测试器未覆盖 ${report.uncovered}｜已比较的仅为未进入监听的命令`);
}
