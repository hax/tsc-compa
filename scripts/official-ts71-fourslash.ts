// Run the pinned Go FourSlash package and record actual document-diagnostic
// requests. A passing FourSlash test is not an external candidate result.
import { execFileSync, spawn } from "node:child_process";
import { createReadStream, createWriteStream, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { OFFICIAL_CLI_RUNNER_COMMIT } from "../src/official-cli-fixture.ts";
import { sha256 } from "../src/provenance.ts";

const suite = "./internal/fourslash/tests";
const packageImport = "github.com/microsoft/TypeScript/tsc/internal/fourslash/tests";
const clientFile = "tsc/internal/testutil/lsptestutil/lspclient.go";
const baselineFile = "tsc/internal/testutil/baseline/baseline.go";
const method = "textDocument/diagnostic";
const pinnedTopLevel = { count: 4562, sha256: "686d8d9321e084fee736b18538166774930c5a83dac4ea056c1972067c6cc6c7" };
const fail = (reason: string): never => { throw new Error(`Invalid official FourSlash evidence: ${reason}`); };
const replace = (text: string, anchor: string, value: string) => {
  if (!text.includes(anchor) || text.indexOf(anchor) !== text.lastIndexOf(anchor)) return fail(`pinned source anchor changed: ${anchor}`);
  return text.replace(anchor, value);
};

export function instrumentFourSlashClient(source: string) {
  let observed = replace(source, "import (", 'import (\n\t"os"\n\t"sync/atomic"');
  observed = replace(observed, "type LSPClient struct {", "var fourSlashObservationSession atomic.Uint64\n\ntype LSPClient struct {\n\tfourSlashSession uint64");
  observed = replace(observed, "client := &LSPClient{", "client := &LSPClient{\n\tfourSlashSession: fourSlashObservationSession.Add(1),");
  return replace(observed,
    "resp, ok := c.SendRequestWorker(t, req, reqID)", `resp, ok := c.SendRequestWorker(t, req, reqID)
    if req.Method == lsproto.MethodTextDocumentDiagnostic {
        path := os.Getenv("TSC_FOURSLASH_REQUESTS")
        row, err := json.Marshal(map[string]any{"test": t.Name(), "session": c.fourSlashSession, "method": req.Method, "request": req, "response": resp, "answered": ok})
        if err != nil { t.Fatalf("capture diagnostic request: %v", err) }
        f, err := os.OpenFile(path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0600)
        if err != nil { t.Fatalf("open diagnostic evidence: %v", err) }
        if _, err := f.Write(append(row, '\\n')); err != nil { t.Fatalf("write diagnostic evidence: %v", err) }
        if err := f.Close(); err != nil { t.Fatalf("close diagnostic evidence: %v", err) }
    }`);
}

function object(x: unknown): Record<string, unknown> {
  if (typeof x !== "object" || x === null || Array.isArray(x)) return fail("expected an object");
  return x as Record<string, unknown>;
}
function lines(text: string): unknown[] {
  return text.split("\n").filter(Boolean).map((s) => JSON.parse(s));
}

const nonnegativeInteger = (x: unknown): x is number => typeof x === "number" && Number.isSafeInteger(x) && x >= 0;
function validRange(value: unknown) {
  const range = object(value);
  const start = object(range.start), end = object(range.end);
  return nonnegativeInteger(start.line) && nonnegativeInteger(start.character) && nonnegativeInteger(end.line) && nonnegativeInteger(end.character) &&
    (end.line > start.line || (end.line === start.line && end.character >= start.character));
}
function validDiagnostic(value: unknown) {
  const item = object(value);
  const related = item.relatedInformation;
  return validRange(item.range) && typeof item.message === "string" &&
    (item.code === undefined || typeof item.code === "string" || Number.isSafeInteger(item.code)) &&
    (item.severity === undefined || (nonnegativeInteger(item.severity) && item.severity >= 1 && item.severity <= 4)) &&
    (related === undefined || (Array.isArray(related) && related.every((value) => {
      const entry = object(value);
      const location = object(entry.location);
      return typeof entry.message === "string" && typeof location.uri === "string" && validRange(location.range);
    })));
}

export function reconcileFourSlash(list: string, execution: string, captured: string, goExit: number,
  expected = pinnedTopLevel) {
  const top = list.trimEnd().split(/\r?\n/);
  const footer = top.pop();
  const fields = footer?.split(/\s+/);
  if (fields?.length !== 3 || fields[0] !== "ok" || fields[1] !== packageImport || !top.every((id) => /^Test\S+$/.test(id))) {
    return fail("unexpected Go registration output");
  }
  if (top.length !== expected.count || sha256([...top].sort().join("\n")) !== expected.sha256) return fail("pinned registration differs");
  const registeredNames = new Set(top);
  if (top.length === 0 || registeredNames.size !== top.length) return fail("empty or duplicate Go registration");
  type Terminal = "pass" | "skip" | "fail";
  const started = new Set<string>();
  const results = new Map<string, Terminal>();
  const openSubtests = new Map<string, number>();
  const output = new Map<string, string[]>();
  let packageStarted = false;
  let packageTerminal: Terminal | undefined;
  for (const value of lines(execution)) {
    const row = object(value);
    const { Test: id, Action: action } = row;
    if (row.Package !== packageImport) return fail("unexpected Go package");
    if (packageTerminal !== undefined) return fail("Go event after package result");
    if (id === undefined) {
      if (action === "start") {
        if (packageStarted) return fail("duplicate Go package start");
        packageStarted = true;
        continue;
      }
      if (!packageStarted) return fail("Go event before package start");
      if (action === "pass" || action === "skip" || action === "fail") {
        if (started.size !== results.size) return fail("package ended with incomplete tests");
        packageTerminal = action;
      }
      continue;
    }
    if (!packageStarted) return fail("test event before package start");
    if (typeof id !== "string" || !registeredNames.has(id.split("/", 1)[0]!)) return fail(`unregistered Go test ${String(id)}`);
    const owner = id.split("/", 1)[0]!;
    if (action === "run") {
      // Go subtest names can themselves contain a slash, so only the
      // independently registered top-level ancestor is required here.
      if (id !== owner) {
        if (!started.has(owner) || results.has(owner)) return fail(`subtest without a live top-level test: ${id}`);
        openSubtests.set(owner, (openSubtests.get(owner) ?? 0) + 1);
      }
      if (started.has(id)) return fail(`duplicate start for ${id}`);
      started.add(id);
    }
    if (action === "pass" || action === "skip" || action === "fail") {
      if (results.has(id) || !started.has(id)) return fail(`duplicate terminal event or no start for ${id}`);
      if (id === owner && (openSubtests.get(owner) ?? 0) > 0) return fail(`top-level test ended with live subtests: ${id}`);
      if (id !== owner) openSubtests.set(owner, (openSubtests.get(owner) ?? 0) - 1);
      results.set(id, action);
    }
    if (action === "output" && typeof row.Output === "string" && /^\s+\S.*\.go:\d+:/.test(row.Output)) {
      const list = output.get(id) ?? [];
      list.push(row.Output.trim());
      output.set(id, list);
    }
  }
  const requests = new Map<string, Record<string, unknown>[]>();
  const requestIdentities = new Set<string>();
  for (const value of lines(captured)) {
    const row = object(value);
    const request = object(row.request);
    const { test, session } = row;
    if (typeof test !== "string" || !started.has(test) || row.method !== method || request.method !== method ||
        request.jsonrpc !== "2.0" || typeof object(object(request.params).textDocument).uri !== "string" ||
        !nonnegativeInteger(session) || session === 0 || typeof row.answered !== "boolean") {
      return fail(`unexpected diagnostic call for ${String(test)}`);
    }
    const response = row.answered ? object(row.response) : null;
    if (!row.answered && row.response !== null) return fail(`unexpected response for unanswered request: ${test}`);
    if (!nonnegativeInteger(request.id) || (response !== null && (request.id !== response.id || response.jsonrpc !== "2.0"))) {
      return fail(`diagnostic response ID mismatch for ${test}`);
    }
    const identity = `${session}:${request.id}`;
    if (requestIdentities.has(identity)) return fail(`duplicate diagnostic request ${identity}`);
    requestIdentities.add(identity);
    if (response !== null) {
      const hasResult = Object.hasOwn(response, "result"), hasError = Object.hasOwn(response, "error");
      if (hasResult === hasError) return fail(`unrecognized diagnostic response for ${test}`);
      if (hasError) {
        const error = object(response.error);
        if (!Number.isSafeInteger(error.code) || typeof error.message !== "string") return fail(`malformed diagnostic error for ${test}`);
      } else {
        const result = object(response.result);
        if (result.kind !== "full" || !Array.isArray(result.items) || !result.items.every(validDiagnostic)) {
          return fail(`unrecognized diagnostic response for ${test}`);
        }
      }
    }
    const list = requests.get(test) ?? [];
    list.push(row);
    requests.set(test, list);
  }
  const ids = [...new Set([...top, ...started])].sort();
  const records = ids.map((id) => {
    const checks = requests.get(id) ?? [];
    const status = results.get(id) ?? "not-observed";
    const details = status === "pass" ? undefined : output.get(id);
    const candidateGap = checks.length > 0 ? "未还原语言服务会话、文件编辑与诊断请求，未运行候选。"
      : status === "pass" ? "未观察到 textDocument/diagnostic；其他语言服务操作的类型检查范围尚未核实。"
      : "官方执行未提供可确认的诊断请求；不能据此排除测试。";
    return { id, registration: registeredNames.has(id) ? "top-level" : "runtime-subtest", status,
      ...(status === "pass" ? {} : { reason: details?.join("\n") || (status === "skip" ? "官方运行器跳过，未给出具体原因。" : "未能核实官方测试完成。") }),
      checks, candidateGap };
  });
  const totals = {
    registered: top.length, subtests: ids.length - top.length,
    passed: records.filter((row) => row.status === "pass").length,
    skipped: records.filter((row) => row.status === "skip").length,
    failed: records.filter((row) => row.status === "fail").length,
    notObserved: records.filter((row) => row.status === "not-observed").length,
    diagnosticCases: requests.size,
    diagnosticRequests: [...requests.values()].reduce((count, rows) => count + rows.length, 0),
    candidateExecuted: 0, compared: 0,
  };
  return { schema: "tsc-compa-official-ts71-fourslash", version: 1,
    runnerCommit: OFFICIAL_CLI_RUNNER_COMMIT, scope: "internal/fourslash/tests and its textDocument/diagnostic calls",
    coverageComplete: false, success: goExit === 0 && packageTerminal === "pass" && totals.failed === 0 && totals.notObserved === 0 && totals.diagnosticRequests > 0,
    totals, records };
}

async function main(args: string[]) {
  if (args.length !== 2) throw new Error("Usage: official-ts71-fourslash.ts <pinned-checkout> <report.json>");
  const [checkout, out] = args.map((arg) => resolve(arg)) as [string, string];
  const git = (...args: string[]) => execFileSync("git", ["-C", checkout, ...args], { maxBuffer: 8 * 1024 * 1024 });
  if (git("rev-parse", "HEAD").toString().trim() !== OFFICIAL_CLI_RUNNER_COMMIT) return fail("wrong checkout");
  if (git("status", "--porcelain", "--untracked-files=normal", "--", "tsc").length !== 0) return fail("upstream checkout has changes");
  const tmp = mkdtempSync(join(tmpdir(), "tsc-fourslash-reference-"));
  try {
    const source = (file: string) => git("show", `${OFFICIAL_CLI_RUNNER_COMMIT}:${file}`).toString("utf8");
    const client = source(clientFile);
    const baseline = source(baselineFile);
    const probe = instrumentFourSlashClient(client);
    const map: Array<[string, string]> = [[clientFile, probe], [baselineFile, replace(baseline,
      'localRoot     = filepath.Join(repo.TestDataPath(), "baselines", "local")', 'localRoot = os.Getenv("TSC_FOURSLASH_LOCAL_BASELINES")')]];
    const overlay = join(tmp, "overlay.json");
    writeFileSync(overlay, JSON.stringify({ Replace: Object.fromEntries(map.map(([file, data]) => {
      const path = join(tmp, file.split("/").at(-1)!);
      writeFileSync(path, data);
      return [join(checkout, file), path];
    })) }));
    const capture = join(tmp, "requests.jsonl");
    writeFileSync(capture, "", { mode: 0o600 });
    const env: NodeJS.ProcessEnv = { ...process.env, GOWORK: "off", GOTOOLCHAIN: "local", GOPROXY: "off",
      TSC_FOURSLASH_REQUESTS: capture, TSC_FOURSLASH_LOCAL_BASELINES: join(tmp, "local") };
    delete env.GOFLAGS;
    delete env.TSGO_BASELINE_TRACKING_DIR;
    const executable = process.env.GO_BIN ?? "go";
    const cwd = join(checkout, "tsc");
    const toolVersion = execFileSync(executable, ["version"], { env, cwd, encoding: "utf8" }).trim();
    if (!/^go version go1\.27\.4 /.test(toolVersion)) return fail(`expected Go 1.27.4, got ${toolVersion}`);
    const list = execFileSync(executable, ["test", suite, "-list", "^Test"], { env, cwd, encoding: "utf8", timeout: 120_000 });
    const log = join(tmp, "execution.jsonl");
    const proc = spawn(executable, ["test", "-json", `-overlay=${overlay}`, suite, "-count=1", "-parallel=6", "-timeout=10m"],
      { env, cwd, stdio: ["ignore", "pipe", "inherit"] });
    const [exit] = await Promise.all([
      new Promise<number>((ok, reject) => { proc.once("error", reject); proc.once("exit", (code) => ok(code ?? 1)); }),
      pipeline(proc.stdout, createWriteStream(log)),
    ]);
    const execution = readFileSync(log, "utf8"), captured = readFileSync(capture, "utf8");
    const report = reconcileFourSlash(list, execution, captured, exit);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify({ ...report, authority: { toolVersion, clientSha256: sha256(client), baselineSha256: sha256(baseline),
      probeSha256: sha256(probe), registeredIdsListSha256: sha256(list), executionSha256: sha256(execution), requestsSha256: sha256(captured) } }));
    // Preserve the original Go events and captured messages alongside the report.
    await pipeline(createReadStream(log), createWriteStream(`${out}.go.jsonl`));
    writeFileSync(`${out}.requests.jsonl`, captured);
    writeFileSync(`${out}.registered.txt`, list);
    console.log(JSON.stringify(report.totals));
    if (!report.success) process.exitCode = 1;
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

if (import.meta.main) await main(process.argv.slice(2));
