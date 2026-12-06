// Compare diagnostic/RPC observations for fixed cases using the released LSP.
// It uses relocated files, not the upstream in-process virtual host.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { identifyProjectAdapter, identifyTool, sha256 } from "../src/provenance.ts";
import lock from "../config/official-ts71-fourslash-reference.json" with { type: "json" };
import { readPinnedFourSlashReference, type FourSlashRelease } from "./official-ts71-fourslash.ts";
import { TS71_LOCAL_PROGRAM, TS71RC_PROGRAM_CANDIDATE } from "./official-ts71-local-program-pins.ts";

type JsonObject = Record<string, unknown>;
type Request = { id: number; method: string; params: JsonObject };
type Action = Request | { method: string; params: JsonObject };
type Official = ReturnType<typeof readPinnedFourSlashReference>["records"][number];
const helper = fileURLToPath(new URL("./fixtures/fourslash-lsp-stdio.py", import.meta.url));
const audited = {
  TestHoverThenDiagnosticsJsxIntrinsic: { name: "hoverThenDiagnosticsJsxIntrinsic", sha256: "37d86bf71c2e0a1eda29f2405b1f7ada681a12e3e7b0dda8d47c14f6f522db32" },
  TestErrorConsistency: { name: "errorConsistency", sha256: "672d0efc42ecd955f1bdbfb0c3856c01063f55e4d970d066ea53eb33587fb4cc" },
} as const;
type CaseId = keyof typeof audited;

function object(value: unknown): JsonObject {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("Expected a JSON object");
  return value as JsonObject;
}

export function fixtureFromOfficialSource(id: CaseId, bytes: Uint8Array) {
  if (sha256(bytes) !== audited[id].sha256) throw new Error("Official FourSlash source SHA-256 differs");
  const content = Buffer.from(bytes).toString("utf8").match(/\bconst content = `([^`]+)`/u)?.[1];
  if (!content || !/^[\t\n\r\x20-\x7e]+$/.test(content)) throw new Error("Expected fixed ASCII FourSlash input");
  const files = new Map<string, string>();
  const markers: Record<string, { file: string; line: number; character: number }> = {};
  const names = [...content.matchAll(/^\/\/ @Filename: \/([\w.]+)\r?\n/gm)];
  const chunks = names.length === 0 ? [{ name: `${audited[id].name}.ts`, text: content }] : names.map((match, index) => ({
    name: match[1]!, text: index + 1 < names.length
      ? content.slice(match.index + match[0].length, names[index + 1]!.index).replace(/\r?\n$/, "")
      : content.slice(match.index + match[0].length),
  }));
  if (names.length && names[0]?.index !== 0) throw new Error("Unexpected FourSlash input before the first file");
  for (const { name, text } of chunks) {
    if (!/^[A-Za-z0-9._]+\.(?:ts|tsx|json)$/.test(name) || files.has(name)) throw new Error("Unsafe or duplicate FourSlash file");
    const cleaned = text.replace(/\/\*(\d+)\*\//g, (_, marker: string, offset: number) => {
      if (Object.hasOwn(markers, marker)) throw new Error("Duplicate FourSlash marker");
      const prefix = text.slice(0, offset).replace(/\/\*\d+\*\//g, "").split("\n");
      markers[marker] = { file: name, line: prefix.length - 1, character: prefix.at(-1)!.length };
      return "";
    });
    files.set(name, cleaned);
  }
  return { files, markers };
}

type Fixture = ReturnType<typeof fixtureFromOfficialSource>;

export function planReleasedFourSlash(id: CaseId, fixture: Fixture, official: Official, root: string) {
  if (official.id !== id || official.status !== "pass") throw new Error("Official FourSlash case did not pass");
  const uri = (name: string) => pathToFileURL(join(root, name)).href;
  const languageId = (file: string) => file.endsWith(".json") ? "json" : file.endsWith(".tsx") ? "typescriptreact" : "typescript";
  const actions: Action[] = [...fixture.files].map(([name, text]) => ({ method: "textDocument/didOpen", params: {
    textDocument: { uri: uri(name), languageId: languageId(name), version: 0, text },
  } }));
  const expected: { id: number; method: string; result: unknown; assertion?: "hover-markdown" }[] = [];
  const diagnostic = (index: number, name: string) => {
    const check = official.checks[index];
    if (!check || check.session !== official.checks[0]?.session || check.answered !== true) throw new Error("Official request is not bound to this session");
    const request = object(check.request), response = object(check.response);
    if (object(object(request.params).textDocument).uri !== `file:///${name}` || request.method !== "textDocument/diagnostic" ||
        request.id !== response.id || typeof request.id !== "number" || !Object.hasOwn(response, "result")) {
      throw new Error("Official diagnostic request or response differs from the audited sequence");
    }
    actions.push({ id: request.id, method: request.method, params: { ...object(request.params), textDocument: { uri: uri(name) } } });
    expected.push({ id: request.id, method: request.method, result: response.result });
  };
  if (id === "TestHoverThenDiagnosticsJsxIntrinsic") {
    const marker = fixture.markers["1"];
    if (official.checks.length !== 3 || !marker || marker.file !== "file.tsx") throw new Error("Invalid audited hover sequence");
    actions.push({ id: 1, method: "textDocument/hover", params: { textDocument: { uri: uri(marker.file) },
      position: { line: marker.line, character: marker.character } } });
    // The Go assertion checks the markdown value, not the response range.
    expected.push({ id: 1, method: "textDocument/hover", assertion: "hover-markdown",
      result: "```typescript\n(property) JSX.IntrinsicElements.div: any\n```\n" });
    ["tsconfig.json", "jsx.d.ts", "file.tsx"].forEach((name, index) => diagnostic(index, name));
  } else {
    const file = "errorConsistency.ts", source = fixture.files.get(file);
    if (official.checks.length !== 4 || !source?.endsWith("v1;")) throw new Error("Invalid audited edit sequence");
    diagnostic(0, file);
    diagnostic(1, file);
    const lines = source.split("\n"), line = lines.length - 1, character = lines[line]!.length;
    actions.push({ method: "textDocument/didChange", params: { textDocument: { uri: uri(file), version: 1 },
      contentChanges: [{ range: { start: { line, character: character - 1 }, end: { line, character } }, text: "" }] } });
    diagnostic(2, file);
    diagnostic(3, file);
  }
  if (new Set(expected.map(({ id }) => id)).size !== expected.length) throw new Error("Duplicate audited JSON-RPC ID");
  return { actions, expected };
}

export function compareReleasedLspObservations(expected: readonly { id: number; method: string; result: unknown; assertion?: "hover-markdown" }[], observed: JsonObject) {
  if (!Array.isArray(observed.responses) || !Number.isSafeInteger(observed.exitCode) || typeof observed.stderr !== "string" ||
      !["returned", "timeout", "ended-early", "protocol-error"].includes(String(observed.status))) throw new Error("Missing candidate RPC or process evidence");
  const responses: unknown[] = observed.responses;
  const checks = expected.map(({ id, method, result, assertion }, index) => {
    const row = index < responses.length ? object(responses[index]) : null;
    const actual = row?.id === id && row?.method === method ? row.response ?? null : null;
    const comparable = assertion === "hover-markdown" && typeof actual === "object" && actual !== null
      ? { result: (actual as { result?: { contents?: { value?: unknown } } }).result?.contents?.value } : actual;
    return { id, method, ...(assertion ? { assertion } : {}), expected: result, actual,
      matched: actual !== null && isDeepStrictEqual(comparable, { result }) };
  });
  const locallyCompared = expected.length > 0 && checks.length === responses.length && checks.every(({ actual }) => actual !== null);
  const candidateExecution = observed.status === "timeout" ? "timeout" : observed.exitCode !== 0 || observed.status === "ended-early" ? "crash" : observed.status;
  return { checks, locallyCompared, observations: !locallyCompared ? "incomplete" : checks.every(({ matched }) => matched) ? "match" : "different",
    candidateExecution, candidateReason: observed.reason, exitCode: observed.exitCode, stderr: observed.stderr };
}

function releasedBinary(release: FourSlashRelease) {
  const tool = release === "rc" ? identifyProjectAdapter("ts7-api")
    : identifyTool(fileURLToPath(new URL("../node_modules/typescript-7-1-beta/bin/tsc", import.meta.url)), "7.1.0-beta");
  const native = tool?.native;
  const pin = release === "rc" ? {
    version: "7.1.1-rc", darwinArm64: TS71RC_PROGRAM_CANDIDATE.nativeSha256,
    linuxX64: "b34bea8d87f300167c81ea51a689e2dba95ffd2a381fbc7b6c4c0f187514eaea",
  } : {
    version: "7.1.0-beta", darwinArm64: TS71_LOCAL_PROGRAM.candidate.nativeSha256,
    linuxX64: "a183b1956edbe7e7d98f2249858eedf2d8a9790809cc4909db1276e202faaa70",
  };
  const digest = process.platform === "darwin" && process.arch === "arm64" ? pin.darwinArm64 :
    process.platform === "linux" && process.arch === "x64" ? pin.linuxX64 : null;
  if (!digest || !native || tool?.version !== pin.version || native.sha256 !== digest) throw new Error(`Unverified TS 7.1 ${release} LSP binary`);
  return { path: native.path, nativeSha256: native.sha256, version: pin.version };
}

function runCase(checkout: string, id: CaseId, official: Official, binary: string) {
  const name = audited[id].name;
  const fixture = fixtureFromOfficialSource(id, readFileSync(join(checkout, "tsc/internal/fourslash/tests", `${name}_test.go`)));
  const root = realpathSync(mkdtempSync(join(tmpdir(), "tsc-fixed-fourslash-")));
  try {
    // These two projects must not inherit configuration from the local host.
    for (let path = dirname(root); ; path = dirname(path)) {
      if (["tsconfig.json", "jsconfig.json", "package.json", "node_modules"].some((name) => existsSync(join(path, name)))) {
        throw new Error("Host ancestor can change workspace discovery");
      }
      if (dirname(path) === path) break;
    }
    for (const [file, text] of fixture.files) writeFileSync(join(root, file), text, { flag: "wx" });
    const plan = planReleasedFourSlash(id, fixture, official, root);
    const response = spawnSync("python3", [helper, binary, root], { encoding: "utf8", timeout: 10_000, maxBuffer: 1024 * 1024,
      input: JSON.stringify({ actions: plan.actions, initialize: { locale: "en-US", processId: null, rootUri: null,
        initializationOptions: { codeLensShowLocationsCommandName: "typescript.showCodeLensLocations" }, capabilities: {
          general: { positionEncodings: ["utf-8"] }, experimental: { hoverVerbosityLevel: true },
          textDocument: { hover: { contentFormat: ["markdown", "plaintext"] }, diagnostic: { relatedInformation: true, tagSupport: { valueSet: [1, 2] } } },
          workspace: { configuration: true },
        } } }) });
    if (response.error || response.status !== 0) throw new Error(`LSP driver failed: ${response.error?.message ?? response.stderr.trim()}`);
    const rawObserved = object(JSON.parse(response.stdout));
    if (!rawObserved.initialization || !Array.isArray(rawObserved.serverRequests) ||
        !rawObserved.serverRequests.every((value) => typeof value === "string")) throw new Error("Missing LSP initialization or lifecycle evidence");
    const observed = compareReleasedLspObservations(plan.expected, rawObserved);
    return { id, input: [...fixture.files].map(([name, text]) => ({ name, sha256: sha256(text) })),
      sourceSha256: audited[id].sha256, requestCount: plan.expected.length, ...observed,
      actionOrder: plan.actions.map(({ method }) => method),
      initialization: rawObserved.initialization, serverRequests: rawObserved.serverRequests,
      originalSession: false, fullCaseCompared: false,
      gap: "工作区已重定位；使用发布版 LSP 和精简客户端，未还原官方进程内虚拟宿主、完整能力、推断项目设置与会话关闭。" };
  } finally { rmSync(root, { recursive: true, force: true }); }
}

export function runReleasedFourSlashObservations(checkout: string, release: FourSlashRelease = "beta") {
  const reference = readPinnedFourSlashReference(release);
  if (execFileSync("git", ["-C", checkout, "rev-parse", "HEAD"], { encoding: "utf8" }).trim() !== reference.runnerCommit) {
    throw new Error(`Expected the pinned TS 7.1 ${release} source checkout`);
  }
  const binary = releasedBinary(release);
  const byId = new Map(reference.records.map((row) => [row.id, row]));
  const rows = (Object.keys(audited) as CaseId[]).map((id) => {
    try { return runCase(checkout, id, byId.get(id)!, binary.path); }
    catch (error) { return { id, originalSession: false, fullCaseCompared: false, observations: "incomplete",
      gap: error instanceof Error ? error.message : String(error) }; }
  });
  return { schema: "tsc-compa-ts71-fourslash-lsp-observations", version: 1, candidateVersion: binary.version, platform: `${process.platform}/${process.arch}`,
    nativeSha256: binary.nativeSha256, runnerCommit: reference.runnerCommit, coverageComplete: false,
    officialInstances: reference.records.length, fullCasesCompared: 0, rows };
}

export function readPinnedRcFourSlashLspObservations(): ReturnType<typeof runReleasedFourSlashObservations> {
  const pin = lock.rc.lspObservations;
  const bytes = readFileSync(new URL(`../config/evidence/ts71rc/fourslash/${pin.member}`, import.meta.url));
  if (bytes.length !== pin.bytes || sha256(bytes) !== pin.sha256) throw new Error("RC FourSlash LSP observation bytes differ");
  const report = object(JSON.parse(bytes.toString("utf8")));
  const rows = report.rows;
  if (report.schema !== "tsc-compa-ts71-fourslash-lsp-observations" || report.version !== 1 ||
      report.candidateVersion !== "7.1.1-rc" || report.platform !== "darwin/arm64" ||
      report.nativeSha256 !== TS71RC_PROGRAM_CANDIDATE.nativeSha256 || report.runnerCommit !== lock.rc.typescriptCommit ||
      report.officialInstances !== lock.rc.totals.registered + lock.rc.totals.subtests || report.coverageComplete !== false ||
      report.fullCasesCompared !== 0 || !Array.isArray(rows) || rows.length !== 2 ||
      !rows.every((value) => {
        const row = object(value);
        return row.originalSession === false && row.fullCaseCompared === false && row.observations === "match" &&
          row.locallyCompared === true && row.candidateExecution === "returned" && row.exitCode === 0 && row.requestCount === 4 &&
          Array.isArray(row.checks) && row.checks.length === 4 && row.checks.every((check) => object(check).matched === true) &&
          Array.isArray(row.serverRequests) && typeof object(object(row.initialization).result).capabilities === "object";
      })) throw new Error("Invalid RC FourSlash LSP observation scope or lifecycle evidence");
  return report as ReturnType<typeof runReleasedFourSlashObservations>;
}

if (import.meta.main) {
  const [checkout, output, option, extra] = process.argv.slice(2);
  const release = option === undefined ? "beta" : option === "--release=rc" ? "rc" : option === "--release=beta" ? "beta" : undefined;
  if (!checkout || !output || release === undefined || extra !== undefined) {
    throw new Error("用法：bun scripts/official-ts71-fourslash-lsp.ts <固定源码检出> <报告.json> [--release=beta|rc]");
  }
  const report = runReleasedFourSlashObservations(checkout, release);
  writeFileSync(output, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  console.log(`覆盖不完整｜官方 FourSlash 实例 ${report.officialInstances}；局部会话观察 ${report.rows.length}；整案比较 0`);
  if (report.rows.some((row) => row.observations !== "match" || !("candidateExecution" in row) || row.candidateExecution !== "returned")) process.exitCode = 1;
}
