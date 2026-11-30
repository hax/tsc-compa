// Replay requests and edits observed in two vetted native FourSlash cases.
// The reference test bodies are not executed against candidates.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { posix, dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { gunzipSync } from "node:zlib";
import type ts from "typescript-6-0";
import { OFFICIAL_JS_CORPORA, type OfficialJsVersion } from "../src/official-js-inventory.ts";
import { sha256 } from "../src/provenance.ts";

const cases = {
  static: { name: "squiggleIllegalInterfaceExtension", sourceHash: "d39d327e3f87aebedad99993a02aaa559a5b4a9c7a80210f3abe467929ce2bd4", queries: 4 },
  edit: { name: "unreachableStatementNodeReuse", sourceHash: "1cd4372c488995c19e0d7ce9ab667489e71f006857efdad5cabe22c20c27acc8", queries: 2 },
} as const;
const evidenceRoot = new URL("../config/evidence/js-fourslash/", import.meta.url);
const pin = {
  "5.9.3": { pkg: "typescript-5-9", runner: "92ae18d1f98e800faca8a79e13e257809b02258fe0495237dc33a309b04d61ca",
    compiler: "3ae902c92cc44dace175c0e69e13a4b0899f6983c6121d76b9ab8dd5795e7675", raw: "6cdcc365f2b4f0b375f95d6820c494f56593391b327dbdb34f3ca9074cd34895", edit: "fcc23321cc5b27c512334049701fdeefd9cc4a355022c4ef0c4540c6b85e81d4" },
  "6.0.3": { pkg: "typescript-6-0", runner: "5f599342d964cb22e339f12f0d5f6310f7eb819646d44ab9ddbeeadb6aa890a1",
    compiler: "569177652966bd528c319171c7dd22860dbf72bde116cbc4f644f1d02bb12e39", raw: "e2514849ee2ce0064b67bdf45405bd5a736fd8937ecf8c06a5759489a2366b96", edit: "290267ce4e5b389af03698af2fe7bbf59933b92074fba4779bc1e13c153f931e" },
} as const;

type Diagnostic = ReturnType<typeof projectDiagnostic>;
interface Query {
  fileName: string;
  includeSuggestions: boolean;
  hostCwd: string;
  caseSensitive: boolean;
  hostFiles: string[];
  scripts?: { fileName: string; text: string; version: string }[];
  options: ts.CompilerOptions;
  activeContent: string;
  libFile: string;
  libBytes: string;
  libNames: [string, string][];
  inputFiles: { fileName: string; sha256: string }[];
  activeFile: string;
  diagnostics: Diagnostic[];
}
type Event = { kind: "diagnostics"; index: number } | { kind: "edit"; fileName: string; start: number; end: number; text: string;
  before: string; after: string; version: number };
interface Reference { version: OfficialJsVersion; runnerSha256: string; passes: string[]; failures: unknown[]; records: Query[]; events?: Event[] }
function projectDiagnostic(d: ts.Diagnostic): { file?: string; start: number | null; length: number | null; category: number;
  code: number; messageText: string | ts.DiagnosticMessageChain; related: Diagnostic[] } {
  return { ...(d.file === undefined ? {} : { file: d.file.fileName }), start: d.start ?? null, length: d.length ?? null,
    category: d.category, code: d.code, messageText: d.messageText, related: (d.relatedInformation ?? []).map(projectDiagnostic) };
}

export function replayStaticJsFourSlash(version: OfficialJsVersion) {
  return replayJsFourSlash(version, "static");
}

export function replayJsFourSlash(version: OfficialJsVersion, mode: keyof typeof cases) {
  const fixture = cases[mode];
  const id = `tests/cases/fourslash/${fixture.name}.ts`, sourcePath = `/${id}`;
  const identity = pin[version];
  const evidenceHash = mode === "edit" ? identity.edit : identity.raw;
  const raw = gunzipSync(readFileSync(new URL(`${version}${mode === "edit" ? "-edit" : ""}.json.gz`, evidenceRoot)), { maxOutputLength: 128 * 1024 });
  if (sha256(raw) !== evidenceHash) throw new Error(`${version} FourSlash reference bytes differ`);
  const reference = JSON.parse(raw.toString("utf8")) as Reference;
  if (reference.version !== version || reference.runnerSha256 !== identity.runner || reference.failures.length ||
      !isDeepStrictEqual(reference.passes, [`fourslash tests ${id} fourslash test ${posix.basename(id)} runs correctly`]) ||
      reference.records.length !== fixture.queries || (mode === "edit") !== (reference.events !== undefined)) {
    throw new Error(`${version} reference never completed the pinned case`);
  }
  const source = gunzipSync(readFileSync(new URL(`${fixture.name}.ts.gz`, evidenceRoot)), { maxOutputLength: 1024 });
  if (sha256(source) !== fixture.sourceHash) throw new Error("Official FourSlash test source differs");
  // Only these two vetted source layouts are supported, not arbitrary FourSlash scripts.
  const units = source.toString("utf8").split(/\r?\n/).filter((line) => line.startsWith("////")).map((line) => line.slice(4));
  const content = (mode === "edit" ? units.map((line) => line.startsWith(" ") ? line.slice(1) : line) : units).join("\n")
    .replace(/\/\*(?:1|2|a)?\*\//g, "");
  const first = reference.records[0]!;
  const stable = (query: Query) => [query.hostCwd, query.caseSensitive, query.hostFiles, query.options, query.libFile, query.libBytes,
    query.libNames.filter(([name]) => name !== sourcePath), query.inputFiles];
  if (first.hostCwd !== "/" || first.caseSensitive || first.activeContent !== content ||
      !isDeepStrictEqual(first.hostFiles, [sourcePath]) || !isDeepStrictEqual(first.inputFiles, [{ fileName: sourcePath, sha256: sha256(content) }]) ||
      reference.records.some((query) => query.activeFile !== sourcePath || query.fileName !== sourcePath || !isDeepStrictEqual(stable(query), stable(first)))) {
    throw new Error("FourSlash probe did not observe the same verified project for each request");
  }
  const events: Event[] = reference.events ?? reference.records.map((_, index) => ({ kind: "diagnostics", index }));
  const require = createRequire(import.meta.url);
  const compilerPath = require.resolve(identity.pkg);
  if (sha256(readFileSync(compilerPath)) !== identity.compiler) throw new Error("Published FourSlash compiler differs");
  const compiler = require(compilerPath) as typeof ts;
  if (compiler.version !== version) throw new Error("Published FourSlash version differs");
  const canonical = (path: string) => posix.resolve(first.hostCwd, path).toLowerCase();
  const files = new Map<string, string>([[canonical(sourcePath), content]]);
  const libRoot = "/home/src/tslibs/TS/Lib/";
  for (const [name, hash] of first.libNames) {
    if (name === sourcePath) {
      if (sha256(content) !== hash) throw new Error("Loaded official source disagrees with input");
      continue;
    }
    const leaf = name === "lib.d.ts" && version === "5.9.3" ? "lib.es5.d.ts" : posix.basename(name);
    if (!/^lib(?:\.[a-z0-9]+)+\.d\.ts$/.test(leaf) || (version === "6.0.3" ? name !== libRoot + leaf : name !== posix.basename(name))) {
      throw new Error(`Unknown official FourSlash library path: ${name}`);
    }
    const text = readFileSync(join(dirname(compilerPath), leaf), "utf8");
    if (sha256(text) !== hash || files.has(canonical(name))) throw new Error(`Unverified official FourSlash library: ${name}`);
    files.set(canonical(name), text);
  }
  const lookup = (path: string) => files.get(canonical(path));
  const defaultLib = lookup(first.libFile);
  if (defaultLib === undefined || sha256(defaultLib) !== first.libBytes) throw new Error("Default library receipt differs");
  const directories = new Set(["/"]);
  for (const file of files.keys()) for (let path = posix.dirname(file); path !== "/"; path = posix.dirname(path)) directories.add(path);
  let scriptVersion = 1;
  const versions = new WeakMap<ts.IScriptSnapshot, number>();
  const changes: ts.TextChangeRange[] = [];
  const changeRangeRequests: { from: number; to: number; span: ts.TextSpan; newLength: number }[] = [];
  const sourceSnapshot = (text: string) => {
    const to = scriptVersion;
    const snapshot: ts.IScriptSnapshot = { getText: (start, end) => text.substring(start, end), getLength: () => text.length,
      getChangeRange: (old) => {
        const from = versions.get(old);
        if (from === undefined || from > to) return undefined;
        const range = compiler.collapseTextChangeRangesAcrossMultipleVersions(changes.slice(from - 1, to - 1));
        changeRangeRequests.push({ from, to, span: range.span, newLength: range.newLength });
        return range;
      } };
    versions.set(snapshot, to);
    return snapshot;
  };
  const host: ts.LanguageServiceHost = { getCompilationSettings: () => structuredClone(first.options), getScriptFileNames: () => [...first.hostFiles],
    getScriptVersion: (path) => canonical(path) === canonical(sourcePath) ? String(scriptVersion) : "1",
    getScriptSnapshot: (path) => {
      const text = lookup(path);
      if (text === undefined) return undefined;
      return mode === "edit" && canonical(path) === canonical(sourcePath) ? sourceSnapshot(text) : compiler.ScriptSnapshot.fromString(text);
    },
    getCurrentDirectory: () => first.hostCwd, useCaseSensitiveFileNames: () => first.caseSensitive,
    getDefaultLibFileName: () => first.libFile, fileExists: (path) => lookup(path) !== undefined, readFile: lookup,
    directoryExists: (path) => directories.has(canonical(path)),
    getDirectories: (path) => [...directories].filter((name) => name !== "/" && posix.dirname(name) === canonical(path)).map((name) => posix.basename(name)),
    realpath: (path) => posix.resolve(first.hostCwd, path) };
  const service = compiler.createLanguageService(host);
  try {
    const requests = [];
    const edits: { fileName: string; start: number; end: number; text: string; version: number; afterSha256: string }[] = [];
    for (const event of events) {
      if (event.kind === "edit") {
        const before = lookup(event.fileName);
        if (event.fileName !== sourcePath || before !== event.before || !Number.isSafeInteger(event.start) || !Number.isSafeInteger(event.end) ||
            event.start < 0 || event.start > event.end || event.end > before.length || event.version !== scriptVersion + 1) {
          throw new Error("Official FourSlash edit does not match its input state");
        }
        const after = before.slice(0, event.start) + event.text + before.slice(event.end);
        if (after !== event.after) throw new Error("Official FourSlash edit does not produce its recorded result");
        files.set(canonical(sourcePath), after);
        changes.push(compiler.createTextChangeRange(compiler.createTextSpan(event.start, event.end - event.start), event.text.length));
        scriptVersion = event.version;
        edits.push({ fileName: event.fileName, start: event.start, end: event.end, text: event.text, version: scriptVersion, afterSha256: sha256(after) });
        continue;
      }
      const query = reference.records[event.index];
      if (event.kind !== "diagnostics" || event.index !== requests.length || !query || query.activeContent !== lookup(sourcePath) ||
          (mode === "edit" && !isDeepStrictEqual(query.scripts, [{ fileName: sourcePath, text: lookup(sourcePath), version: String(scriptVersion) }]))) {
        throw new Error("Official FourSlash request order or input state differs");
      }
      const { fileName, includeSuggestions, diagnostics: expected } = query;
      const actual = [...service.getSyntacticDiagnostics(fileName), ...service.getSemanticDiagnostics(fileName),
        ...(includeSuggestions ? service.getSuggestionDiagnostics(fileName) : [])].map(projectDiagnostic);
      const filesLoaded = service.getProgram()?.getSourceFiles().map(({ fileName, text }) => [fileName, sha256(text)]);
      requests.push({ index: event.index, fileName, includeSuggestions, scriptVersion, expected, actual, matched: isDeepStrictEqual(expected, actual),
        filesLoaded, loadedSourcesMatch: isDeepStrictEqual(filesLoaded, query.libNames) });
    }
    if (requests.length !== fixture.queries || (mode === "edit" && edits.length !== 2)) throw new Error("Official FourSlash sequence is incomplete");
    const loadedSourcesMatch = requests.every((row) => row.loadedSourcesMatch);
    const changeRangeObserved = mode === "static" || changeRangeRequests.some(({ from, to, span, newLength }) =>
      from === 1 && to === 3 && span.start === 25 && span.length === 0 && newLength === 1);
    const filesLoaded = requests.at(-1)?.filesLoaded;
    return { id, version, mode, corpus: OFFICIAL_JS_CORPORA[version].commit, runnerSha256: identity.runner, compilerSha256: identity.compiler,
      evidenceSha256: evidenceHash, officialAssertion: reference.passes[0], sourceHash: fixture.sourceHash, loadedSourcesMatch, filesLoaded,
      requests, edits, changeRangeRequests, changeRangeObserved,
      verdict: !loadedSourcesMatch || !changeRangeObserved ? "uncovered" : requests.every(({ matched }) => matched) ? "pass" : "fail" } as const;
  } finally { service.dispose(); }
}

if (import.meta.main) {
  const [output, extra] = process.argv.slice(2);
  if (!output || extra !== undefined) throw new Error("用法：bun scripts/official-js-fourslash-replay.ts <report.json>");
  const rows = (["5.9.3", "6.0.3"] as const).flatMap((version) => (["static", "edit"] as const).map((mode) => replayJsFourSlash(version, mode)));
  writeFileSync(output, JSON.stringify({ scope: "two-native-fourslash-cases-per-version", coverageComplete: false, rows }, null, 2) + "\n", { flag: "wx" });
  console.log("覆盖不完整｜本报告只核对两个普通 FourSlash 用例在两版发布包上的诊断请求");
  if (rows.some(({ verdict }) => verdict !== "pass")) process.exitCode = 1;
}
