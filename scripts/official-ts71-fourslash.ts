// Verify existing observations from the pinned official FourSlash runner.
// This path does not compile Go or execute a candidate.
import { isDeepStrictEqual } from "node:util";
import { gunzipSync } from "node:zlib";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { OFFICIAL_CLI_RUNNER_COMMIT } from "../src/official-cli-fixture.ts";
import { sha256 } from "../src/provenance.ts";
import lock from "../config/official-ts71-fourslash-reference.json" with { type: "json" };

const packageImport = "github.com/microsoft/TypeScript/tsc/internal/fourslash/tests";
const method = "textDocument/diagnostic";
const pinnedTopLevel = { count: 4562, sha256: "686d8d9321e084fee736b18538166774930c5a83dac4ea056c1972067c6cc6c7" };
export const TS71RC_FOURSLASH_RUNNER_COMMIT = "75280642094620aaa7fa01077be1f456d0178655";
export type FourSlashRelease = "beta" | "rc";
const fail = (reason: string): never => { throw new Error(`Invalid official FourSlash evidence: ${reason}`); };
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
  expected = pinnedTopLevel, rcObservation?: { methods: string }) {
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
  const methodCalls = new Map<string, Record<string, unknown>>();
  const methodCallsByTest = new Map<string, Record<string, unknown>[]>();
  if (rcObservation) {
    for (const value of lines(rcObservation.methods)) {
      const row = object(value);
      const { test, session, method: kind, requestId, answered } = row;
      if (typeof test !== "string" || !started.has(test) || typeof kind !== "string" || kind.length === 0 ||
          !nonnegativeInteger(session) || session === 0 || !nonnegativeInteger(requestId) || typeof answered !== "boolean") {
        return fail(`unexpected LSP method observation for ${String(test)}`);
      }
      const identity = `${session}:${requestId}`;
      if (methodCalls.has(identity)) return fail(`duplicate LSP method observation ${identity}`);
      methodCalls.set(identity, row);
      const list = methodCallsByTest.get(test) ?? [];
      list.push(row);
      methodCallsByTest.set(test, list);
    }
  }
  const requests = new Map<string, Record<string, unknown>[]>();
  const requestIdentities = new Set<string>();
  const matchedDiagnosticMethods = new Set<string>();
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
    if (rcObservation) {
      const observed = methodCalls.get(identity);
      if (!observed || observed.test !== test || observed.method !== method || observed.answered !== row.answered) {
        return fail(`diagnostic request is missing from the LSP method observations: ${identity}`);
      }
      matchedDiagnosticMethods.add(identity);
    }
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
  if (rcObservation) {
    const observedDiagnostics = [...methodCalls.values()].filter((row) => row.method === method);
    if (observedDiagnostics.length !== matchedDiagnosticMethods.size) return fail("LSP method observations contain an uncaptured diagnostic request");
  }
  const methodCounts = (rows: readonly Record<string, unknown>[]) => {
    const counts = new Map<string, number>();
    for (const row of rows) counts.set(row.method as string, (counts.get(row.method as string) ?? 0) + 1);
    return Object.fromEntries([...counts].sort(([a], [b]) => a.localeCompare(b)));
  };
  const requestMethods = rcObservation === undefined ? undefined : [...new Set([...methodCalls.values()].map((row) => row.method as string))].sort().map((kind) => {
    const rows = [...methodCalls.values()].filter((row) => row.method === kind);
    return { method: kind, cases: new Set(rows.map((row) => row.test as string)).size, requests: rows.length,
      unanswered: rows.filter((row) => row.answered === false).length };
  });
  const ids = [...new Set([...top, ...started])].sort();
  const records = ids.map((id) => {
    const checks = requests.get(id) ?? [];
    const status = results.get(id) ?? "not-observed";
    const details = status === "pass" ? undefined : output.get(id);
    const candidateGap = status === "skip" ? null
      : checks.length > 0 ? "未还原语言服务会话、文件编辑与诊断请求，未运行候选。"
      : status === "pass" ? "未观察到 textDocument/diagnostic；其他语言服务操作的类型检查范围尚未核实。"
      : "未核实官方执行，不计为官方排除。";
    const disposition = status === "skip" ? "officially-skipped" : checks.length > 0 ? "uncovered-diagnostic-replay"
      : "diagnostic-scope-unverified";
    return { id, registration: registeredNames.has(id) ? "top-level" : "runtime-subtest", status,
      ...(status === "pass" ? {} : { reason: details?.join("\n") || (status === "skip" ? "官方运行器跳过，未给出具体原因。" : "未能核实官方测试完成。") }),
      ...(rcObservation ? { requestMethods: methodCounts(methodCallsByTest.get(id) ?? []) } : {}),
      checks, disposition, candidateGap };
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
    runnerCommit: rcObservation ? TS71RC_FOURSLASH_RUNNER_COMMIT : OFFICIAL_CLI_RUNNER_COMMIT,
    scope: "internal/fourslash/tests and its textDocument/diagnostic calls",
    coverageComplete: false, success: goExit === 0 && packageTerminal === "pass" && totals.failed === 0 && totals.notObserved === 0 && totals.diagnosticRequests > 0,
    totals, ...(requestMethods ? { requestMethods } : {}), records };
}

export type FourSlashSidecar = keyof typeof lock.sidecars;

export function verifyHistoricalFourSlash(read: (sidecar: FourSlashSidecar) => Uint8Array) {
  if (lock.typescriptCommit !== OFFICIAL_CLI_RUNNER_COMMIT) return fail("the FourSlash lock uses a different corpus");
  const load = (key: FourSlashSidecar): string => {
    const entry = lock.sidecars[key];
    const bytes = gunzipSync(read(key), { maxOutputLength: entry.bytes });
    if (bytes.length !== entry.bytes || sha256(bytes) !== entry.sha256) return fail(`${key}: historical sidecar bytes differ`);
    return bytes.toString("utf8");
  };
  const report = reconcileFourSlash(load("registration"), load("execution"), load("requests"), lock.exitCode);
  if (!report.success || !isDeepStrictEqual(report.totals, lock.totals)) return fail("replayed evidence does not reconcile with the pinned scope");
  return { ...report, authority: {
    kind: "historical-local-official-runner" as const,
    toolVersion: lock.toolVersion,
    clientSha256: lock.clientSha256,
    baselineSha256: lock.baselineSha256,
    probeSha256: lock.probeSha256,
    registeredIdsListSha256: lock.sidecars.registration.sha256,
    executionSha256: lock.sidecars.execution.sha256,
    requestsSha256: lock.sidecars.requests.sha256,
  }, headline: "覆盖不完整｜FourSlash 文档诊断：仅官方参考，候选执行与比较均为 0" };
}

export type FourSlashRcSidecar = keyof typeof lock.rc.sidecars;

export function verifyHistoricalRcFourSlash(read: (sidecar: FourSlashRcSidecar) => Uint8Array) {
  if (lock.rc.typescriptCommit !== TS71RC_FOURSLASH_RUNNER_COMMIT) return fail("the RC FourSlash lock uses a different corpus");
  const load = (key: FourSlashRcSidecar): string => {
    const entry = lock.rc.sidecars[key];
    const bytes = gunzipSync(read(key), { maxOutputLength: entry.bytes });
    if (bytes.length !== entry.bytes || sha256(bytes) !== entry.sha256) return fail(`${key}: historical RC sidecar bytes differ`);
    return bytes.toString("utf8");
  };
  const report = reconcileFourSlash(load("registration"), load("execution"), load("requests"), lock.rc.exitCode,
    { count: lock.rc.totals.registered, sha256: lock.rc.registrationIdsSha256 }, { methods: load("methods") });
  const diagnostic = report.requestMethods?.find((row) => row.method === method);
  if (!report.success || !isDeepStrictEqual(report.totals, lock.rc.totals) || report.requestMethods === undefined ||
      diagnostic?.cases !== lock.rc.totals.diagnosticCases || diagnostic.requests !== lock.rc.totals.diagnosticRequests) {
    return fail("replayed RC evidence does not reconcile with the pinned scope and assertion kinds");
  }
  return { ...report, requestMethods: report.requestMethods, authority: {
    kind: "historical-local-official-runner" as const,
    release: "rc" as const,
    toolVersion: lock.rc.toolVersion,
    clientSha256: lock.rc.clientSha256,
    instrumentedClientSha256: lock.rc.instrumentedClientSha256,
    probeSha256: lock.rc.probeSha256,
    registeredIdsListSha256: lock.rc.sidecars.registration.sha256,
    executionSha256: lock.rc.sidecars.execution.sha256,
    requestsSha256: lock.rc.sidecars.requests.sha256,
    methodsSha256: lock.rc.sidecars.methods.sha256,
  }, headline: "覆盖不完整｜RC FourSlash 文档诊断：仅官方参考，候选执行与比较均为 0" };
}

export function readPinnedFourSlashReference(release: "rc"): ReturnType<typeof verifyHistoricalRcFourSlash>;
export function readPinnedFourSlashReference(release?: "beta"): ReturnType<typeof verifyHistoricalFourSlash>;
export function readPinnedFourSlashReference(release: FourSlashRelease): ReturnType<typeof verifyHistoricalFourSlash> | ReturnType<typeof verifyHistoricalRcFourSlash>;
export function readPinnedFourSlashReference(release: FourSlashRelease = "beta") {
  if (release === "rc") {
    return verifyHistoricalRcFourSlash((sidecar) => readFileSync(new URL(`../config/evidence/ts71rc/fourslash/${lock.rc.sidecars[sidecar].member}`, import.meta.url)));
  }
  return verifyHistoricalFourSlash((sidecar) => readFileSync(new URL(`../config/evidence/ts71/${lock.sidecars[sidecar].member}`, import.meta.url)));
}

if (import.meta.main) {
  const [out, option, extra] = process.argv.slice(2);
  const release = option === undefined ? "beta" : option === "--release=rc" ? "rc" : option === "--release=beta" ? "beta" : undefined;
  if (!out || release === undefined || extra !== undefined) throw new Error("Usage: official-ts71-fourslash.ts <report.json> [--release=beta|rc]");
  const report = readPinnedFourSlashReference(release);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  console.log(report.headline);
  console.log(JSON.stringify(report.totals));
}
