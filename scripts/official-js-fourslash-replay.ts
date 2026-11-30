// Replay the diagnostic requests observed from one vetted, static native
// FourSlash case. The reference test body is not executed against candidates.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { posix, dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { gunzipSync } from "node:zlib";
import type ts from "typescript-6-0";
import { OFFICIAL_JS_CORPORA, type OfficialJsVersion } from "../src/official-js-inventory.ts";
import { sha256 } from "../src/provenance.ts";

const id = "tests/cases/fourslash/squiggleIllegalInterfaceExtension.ts";
const sourcePath = `/${id}`;
const sourceHash = "d39d327e3f87aebedad99993a02aaa559a5b4a9c7a80210f3abe467929ce2bd4";
const expectedQueryCount = 4;
const evidenceRoot = new URL("../config/evidence/js-fourslash/", import.meta.url);
const pin = {
  "5.9.3": { pkg: "typescript-5-9", runner: "92ae18d1f98e800faca8a79e13e257809b02258fe0495237dc33a309b04d61ca",
    compiler: "3ae902c92cc44dace175c0e69e13a4b0899f6983c6121d76b9ab8dd5795e7675", raw: "6cdcc365f2b4f0b375f95d6820c494f56593391b327dbdb34f3ca9074cd34895" },
  "6.0.3": { pkg: "typescript-6-0", runner: "5f599342d964cb22e339f12f0d5f6310f7eb819646d44ab9ddbeeadb6aa890a1",
    compiler: "569177652966bd528c319171c7dd22860dbf72bde116cbc4f644f1d02bb12e39", raw: "e2514849ee2ce0064b67bdf45405bd5a736fd8937ecf8c06a5759489a2366b96" },
} as const;

type Diagnostic = ReturnType<typeof projectDiagnostic>;
interface Query {
  fileName: string;
  includeSuggestions: boolean;
  hostCwd: string;
  caseSensitive: boolean;
  hostFiles: string[];
  options: ts.CompilerOptions;
  activeContent: string;
  libFile: string;
  libBytes: string;
  libNames: [string, string][];
  inputFiles: { fileName: string; sha256: string }[];
  activeFile: string;
  diagnostics: Diagnostic[];
}
interface Reference { version: OfficialJsVersion; runnerSha256: string; passes: string[]; failures: unknown[]; records: Query[] }
function projectDiagnostic(d: ts.Diagnostic): { file?: string; start: number | null; length: number | null; category: number;
  code: number; messageText: string | ts.DiagnosticMessageChain; related: Diagnostic[] } {
  return { ...(d.file === undefined ? {} : { file: d.file.fileName }), start: d.start ?? null, length: d.length ?? null,
    category: d.category, code: d.code, messageText: d.messageText, related: (d.relatedInformation ?? []).map(projectDiagnostic) };
}

export function replayStaticJsFourSlash(version: OfficialJsVersion) {
  const identity = pin[version];
  const raw = gunzipSync(readFileSync(new URL(`${version}.json.gz`, evidenceRoot)), { maxOutputLength: 128 * 1024 });
  if (sha256(raw) !== identity.raw) throw new Error(`${version} FourSlash reference bytes differ`);
  const reference = JSON.parse(raw.toString("utf8")) as Reference;
  if (reference.version !== version || reference.runnerSha256 !== identity.runner || reference.failures.length ||
      !isDeepStrictEqual(reference.passes, [`fourslash tests ${id} fourslash test ${posix.basename(id)} runs correctly`]) ||
      reference.records.length !== expectedQueryCount) throw new Error(`${version} reference never completed the pinned case`);
  const source = gunzipSync(readFileSync(new URL("squiggleIllegalInterfaceExtension.ts.gz", evidenceRoot)), { maxOutputLength: 1024 });
  if (sha256(source) !== sourceHash) throw new Error("Official FourSlash test source differs");
  // This one source uses only static //// lines and three known markers, not
  // edits, @filename, compiler directives, or executable candidate commands.
  const content = source.toString("utf8").split(/\r?\n/).filter((line) => line.startsWith("////"))
    .map((line) => line.slice(4)).join("\n").replace(/\/\*(?:1|2)?\*\//g, "");
  const first = reference.records[0]!;
  const state = (query: Query) => [query.hostCwd, query.caseSensitive, query.hostFiles, query.options, query.activeContent,
    query.libFile, query.libBytes, query.libNames, query.inputFiles];
  if (first.hostCwd !== "/" || first.caseSensitive || first.activeContent !== content ||
      !isDeepStrictEqual(first.hostFiles, [sourcePath]) || !isDeepStrictEqual(first.inputFiles, [{ fileName: sourcePath, sha256: sha256(content) }]) ||
      reference.records.some((query) => query.activeFile !== sourcePath || query.fileName !== sourcePath || !isDeepStrictEqual(state(query), state(first)))) {
    throw new Error("FourSlash probe did not observe the same verified static input for each request");
  }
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
  const host: ts.LanguageServiceHost = { getCompilationSettings: () => structuredClone(first.options), getScriptFileNames: () => [...first.hostFiles],
    getScriptVersion: () => "1", getScriptSnapshot: (path) => { const text = lookup(path); return text === undefined ? undefined : compiler.ScriptSnapshot.fromString(text); },
    getCurrentDirectory: () => first.hostCwd, useCaseSensitiveFileNames: () => first.caseSensitive,
    getDefaultLibFileName: () => first.libFile, fileExists: (path) => lookup(path) !== undefined, readFile: lookup,
    directoryExists: (path) => directories.has(canonical(path)),
    getDirectories: (path) => [...directories].filter((name) => name !== "/" && posix.dirname(name) === canonical(path)).map((name) => posix.basename(name)),
    realpath: (path) => posix.resolve(first.hostCwd, path) };
  const service = compiler.createLanguageService(host);
  try {
    const requests = reference.records.map(({ fileName, includeSuggestions, diagnostics: expected }, index) => {
      const actual = [...service.getSyntacticDiagnostics(fileName), ...service.getSemanticDiagnostics(fileName),
        ...(includeSuggestions ? service.getSuggestionDiagnostics(fileName) : [])].map(projectDiagnostic);
      return { index, fileName, includeSuggestions, expected, actual, matched: isDeepStrictEqual(expected, actual) };
    });
    const filesLoaded = service.getProgram()?.getSourceFiles().map(({ fileName, text }) => [fileName, sha256(text)]);
    const loadedSourcesMatch = isDeepStrictEqual(filesLoaded, first.libNames);
    return { id, version, corpus: OFFICIAL_JS_CORPORA[version].commit, runnerSha256: identity.runner, compilerSha256: identity.compiler,
      evidenceSha256: identity.raw, officialAssertion: reference.passes[0], sourceHash, loadedSourcesMatch, filesLoaded, requests,
      verdict: !loadedSourcesMatch ? "uncovered" : requests.every(({ matched }) => matched) ? "pass" : "fail" } as const;
  } finally { service.dispose(); }
}

if (import.meta.main) {
  const [output, extra] = process.argv.slice(2);
  if (!output || extra !== undefined) throw new Error("用法：bun scripts/official-js-fourslash-replay.ts <report.json>");
  const rows = (["5.9.3", "6.0.3"] as const).map(replayStaticJsFourSlash);
  writeFileSync(output, JSON.stringify({ scope: "one-static-native-fourslash-case-per-version", coverageComplete: false, rows }, null, 2) + "\n", { flag: "wx" });
  if (rows.some(({ verdict }) => verdict !== "pass")) process.exitCode = 1;
}
