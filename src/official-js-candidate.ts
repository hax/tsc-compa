import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, posix } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type ts from "typescript-6-0";
import { diagnosticOf, phaseObserver } from "./official-js-phase-observer.mjs";
import { normalizedAbsolutePath, type OfficialJsProgramInput } from "./official-js-program.ts";
import { validateJsPhaseTrace, type JsPhaseDiagnostic, type JsPhasesObserved } from "./official-js-phases.ts";
import { sha256 } from "./provenance.ts";
import type { Diagnostic, RelatedDiagnostic } from "./types.ts";

export type JsCompiler = typeof ts & {
  compareDiagnostics(a: ts.Diagnostic, b: ts.Diagnostic): number;
  getEmitDeclarations(options: ts.CompilerOptions): boolean;
  getNewLineCharacter(options: ts.CompilerOptions): string;
  convertToOptionsWithAbsolutePaths(options: ts.CompilerOptions, normalize: (path: string) => string): ts.CompilerOptions;
};

export const jsCandidates = { "5.9.3": "typescript-5-9", "6.0.3": "typescript-6-0" } as const;

// These settings are either already represented in the captured input or do
// not affect this diagnostic operation. Unrecognized settings go to the
// candidate parser, never to a permissive conversion/ignore list.
const harnessMetadata = new Set(["filename", "baselinefile", "noimplicitreferences", "notypesandsymbols", "fullemitpaths", "reportdiagnostics", "capturesuggestions", "currentdirectory", "usecasesensitivefilenames"]);
const specialSettings = new Set(["libfiles", "includebuiltfile", "typescriptversion", "project", "link", "symlink"]);

export function jsCandidateArgv(input: OfficialJsProgramInput) {
  return ["--noResolve", "false", "--newLine", "crlf", "--skipDefaultLibCheck", "true", "--noErrorTruncation", "true",
    ...Object.entries(input.options.harness).flatMap(([name, value]) => harnessMetadata.has(name.toLowerCase()) ? [] : [`--${name}`, value])];
}

export function jsCandidateInputGap(input: OfficialJsProgramInput): string | undefined {
  if (input.options.configFile !== null || input.options.configDocument !== undefined || input.options.raw !== null ||
      input.tree.some(({ unitName }) => /(?:^|\/)(?:ts|js)config\.json$/i.test(unitName))) {
    return "config-project: needs native parsing of the original config, project entry selection and harness overlays";
  }
  if (input.programRoots.length === 0) return "empty-roots: the runner may discover a project";
  if (!input.caseSensitive) return "case-folded-vfs: not supported in this replay";
  if (input.links.length !== 0) return "symlink-vfs: not supported in this replay";
  const unsupported = Object.keys(input.options.harness).filter((key) => specialSettings.has(key.toLowerCase()));
  if (unsupported.length !== 0) return `unsupported-invocation: ${unsupported.join(", ")}`;
  const mounts = ["/.ts", "/.lib", "/.projects"];
  const ordinary = (path: string) => path.startsWith("/") && !path.startsWith("//") && !path.includes("\\") && !path.includes("\0") && posix.normalize(path) === path;
  const mounted = (path: string) => mounts.some((root) => path === root || path.startsWith(`${root}/`));
  if (!ordinary(input.vfsCwd) || mounted(input.vfsCwd) || input.tree.some(({ unitName }) => !ordinary(unitName) || mounted(unitName)) ||
      input.programRoots.some((path) => path.includes("\\") || /^[A-Za-z]:|^\/\//.test(path) || mounted(normalizedAbsolutePath(path, input.vfsCwd)))) {
    return "unrestored-path: unsupported virtual path or explicit host-mount entry";
  }
}

/** Use the reference harness mounts, not the npm candidate's default library bytes. */
export function restoreJsMounts(input: OfficialJsProgramInput, checkout: string): Map<string, string> {
  const files = new Map<string, string>();
  function walk(directory: string, prefix = ""): string[] {
    if (prefix === "" && !existsSync(directory)) return [];
    return readdirSync(join(directory, prefix), { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
      .flatMap((entry) => {
        const name = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) return walk(directory, name);
        if (!entry.isFile()) throw new Error(`mount is not a plain file: ${name}`);
        return [name];
      });
  }
  const expected = [["/.ts", "built/local"], ["/.lib", "tests/lib"], ["/.projects", "tests/projects"]] as const;
  if (input.hostMounts.length !== expected.length) throw new Error("missing official mount identity");
  for (const [path, source] of expected) {
    const mount = input.hostMounts.find((m) => m.path === path && m.source === source);
    if (!mount) throw new Error(`missing official mount ${path}`);
    const directory = join(checkout, source);
    const names = walk(directory);
    // The verifier normalizes membership order; the digest retains the capture's traversal order.
    if (!isDeepStrictEqual([...names].sort(), [...mount.files].sort())) throw new Error(`official mount membership changed: ${path}`);
    const digest = createHash("sha256");
    for (const name of names) {
      const bytes = readFileSync(join(directory, name));
      digest.update(`${name.length}:`).update(name).update(bytes).update("\n");
      files.set(`${path}/${name}`, bytes.toString("utf8"));
    }
    if ((names.length ? digest.digest("hex") : null) !== mount.treeSha256) throw new Error(`official mount bytes changed: ${path}`);
  }
  return files;
}

export type JsCandidateRun =
  | { status: "uncovered"; stage: "input" | "invocation"; reason: string; parseErrors?: JsPhaseDiagnostic[] }
  | { status: "executed"; reason: string }
  | { status: "executed"; phases: JsPhasesObserved; actual: Diagnostic[]; options: ts.CompilerOptions; argv: string[] };

function normalizedDiagnostic(d: JsPhaseDiagnostic, cwd: string, read: (file: string) => string | undefined) {
  const path = d.file === null ? null : normalizedAbsolutePath(d.file, cwd);
  const source = path === null ? undefined : read(path);
  const position = (offset: number) => {
    if (source === undefined || offset > source.length) throw new Error(`unavailable diagnostic source at ${path}:${offset}`);
    const lines = source.slice(0, offset).split(/\r\n|[\n\r\u2028\u2029]/);
    // Offset on the LF byte of CRLF is still on the preceding line.
    if (source[offset] === "\n" && source[offset - 1] === "\r") {
      return { line: lines.length - 2, col: lines.at(-2)!.length + 1 };
    }
    return { line: lines.length - 1, col: lines.at(-1)!.length };
  };
  return { code: d.code, category: d.category, ...(path === null ? { location: null } : { file: posix.relative(cwd, path) }),
    ...(d.start === null ? { location: null } : { ...position(d.start),
      ...(d.length === null ? {} : { width: d.length, end: position(d.start + d.length) }) }),
    message: d.message, messageChain: d.messageChain, attributes: d.attributes } as const;
}

export function jsPhaseDiagnostics(trace: JsPhasesObserved, cwd: string, files: Map<string, string>): Diagnostic[] {
  const read = (path: string) => files.get(path)?.replace(/^\uFEFF/, "");
  return trace.diagnostics.filter(({ code }) => code !== -1).map((d) => ({ ...normalizedDiagnostic(d, cwd, read),
    related: d.related.map((item): RelatedDiagnostic => normalizedDiagnostic(item, cwd, read)), raw: d }));
}

export function jsInputFiles(input: OfficialJsProgramInput, mounted: Map<string, string>) {
  return new Map([...mounted, ...input.tree.map(({ unitName, content }) => [unitName, content] as const)]);
}

/** The parser must faithfully represent the reference-side harness settings.
 * Never send this old version's parsed numbers to a different compiler. */
export function jsReferenceProjectionGap(ts: JsCompiler, input: OfficialJsProgramInput): string | undefined {
  const parsed = ts.parseCommandLine(jsCandidateArgv(input), () => undefined);
  if (parsed.errors.length || parsed.fileNames.length) return "reference settings have no faithful parser projection";
  const options = ts.convertToOptionsWithAbsolutePaths(parsed.options, (path) => normalizedAbsolutePath(path, input.vfsCwd));
  const seen = Object.fromEntries(Object.entries(input.options.effective).filter(([key]) => !harnessMetadata.has(key.toLowerCase())));
  if (!isDeepStrictEqual(seen, options)) return "parser projection changed the reference runner's in-process options";
}

/** Separate Programs with the *same* compiler host, as in compilerImpl.ts. */
export function executeJsCandidate(ts: JsCompiler, input: OfficialJsProgramInput, files: Map<string, string>): JsCandidateRun {
  const reason = jsCandidateInputGap(input);
  if (reason !== undefined) return { status: "uncovered", stage: "input", reason };
  const argv = jsCandidateArgv(input);
  const originalFiles = new Map(files);
  const parsed = ts.parseCommandLine(argv, () => undefined);
  if (parsed.errors.length || parsed.fileNames.length) {
    return { status: "uncovered", stage: "invocation", reason: "candidate parser rejected the in-process settings projection; no Program created",
      parseErrors: parsed.errors.map((d) => diagnosticOf(ts, d)) };
  }
  const cwd = input.vfsCwd;
  const absolute = (path: string) => normalizedAbsolutePath(path, cwd);
  const options = ts.convertToOptionsWithAbsolutePaths(parsed.options, absolute);
  if (options.project !== undefined || options.build !== undefined) return { status: "uncovered", stage: "invocation", reason: "candidate parser selected a different invocation" };
  const roots = [...input.programRoots];
  const defaultLibLocation = "/.ts";
  const read = (path: string) => files.get(absolute(path))?.replace(/^\uFEFF/, "");
  const directories = new Map<string, Set<string>>();
  function noteDirectory(path: string) {
    if (directories.has(path)) return;
    directories.set(path, new Set());
    if (path !== "/") {
      const parent = posix.dirname(path);
      noteDirectory(parent);
      directories.get(parent)!.add(posix.basename(path));
    }
  }
  for (const mount of input.hostMounts) noteDirectory(mount.path);
  noteDirectory("/.src");
  noteDirectory(cwd);
  for (const path of files.keys()) noteDirectory(posix.dirname(path));
  const outputs = new Map<string, string>();
  const sources = new Map<string, ts.SourceFile>();
  const host: ts.CompilerHost = {
    getSourceFile(file, language) {
      const path = absolute(file);
      const found = sources.get(path);
      if (found) return found;
      const text = read(path);
      if (text === undefined) return undefined;
      const result = ts.createSourceFile(file, text, { ...(typeof language === "number" ? { languageVersion: language } : language),
        jsDocParsingMode: ts.JSDocParsingMode.ParseForTypeErrors }, false);
      sources.set(path, result);
      return result;
    },
    getDefaultLibLocation: () => defaultLibLocation,
    getDefaultLibFileName: (o) => posix.join(defaultLibLocation, ts.getDefaultLibFileName(o)),
    writeFile(file, text, bom) {
      const path = absolute(file);
      const bytes = bom ? `\uFEFF${text}` : text;
      noteDirectory(posix.dirname(path));
      files.set(path, bytes);
      outputs.set(file, bytes);
    },
    getCurrentDirectory: () => cwd,
    getCanonicalFileName: (file) => file,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => ts.getNewLineCharacter(options),
    fileExists: (file) => files.has(absolute(file)),
    directoryExists: (path) => directories.has(absolute(path)),
    getDirectories: (path) => [...(directories.get(absolute(path)) ?? [])].sort(),
    realpath: (path) => files.has(absolute(path)) || directories.has(absolute(path)) ? absolute(path) : path,
    readFile: read,
    trace: () => {},
  };
  const observe = phaseObserver(ts);
  const suggestions = input.options.harness.captureSuggestions === "true";
  observe.start(suggestions);
  function collect(program: ts.Program) {
    // Observe candidate's own native getPreEmitDiagnostics; do not reimplement
    // TS7's collection or call diagnostics a second time just for the receipt.
    const methods = { config: "getConfigFileParsingDiagnostics", options: "getOptionsDiagnostics", syntactic: "getSyntacticDiagnostics",
      global: "getGlobalDiagnostics", semantic: "getSemanticDiagnostics", declaration: "getDeclarationDiagnostics" } as const;
    const methodsByKey = new Map<string, string>(Object.entries(methods).map(([name, key]) => [key, name]));
    const surface = new Proxy(program, { get(target, key, receiver) {
      const original = Reflect.get(target, key, receiver);
      const name = typeof key === "string" ? methodsByKey.get(key) : undefined;
      return name === undefined ? original : (...args: unknown[]) => observe.group(program, name, original.apply(target, args));
    } });
    const sorted = observe.sorted(program, ts.getPreEmitDiagnostics(surface));
    const withSuggestions = program as ts.Program & { getSuggestionDiagnostics(file: ts.SourceFile): readonly ts.Diagnostic[] };
    const list = suggestions ? [...sorted, ...program.getSourceFiles().flatMap((source) => withSuggestions.getSuggestionDiagnostics(source))] : sorted;
    observe.end(program, list);
    return list;
  }
  let pre: readonly ts.Diagnostic[] | undefined;
  // This condition uses the *explicit* declaration property, not the getter
  // (composite may request declaration diagnostics without omitting pre).
  if (!(roots.length >= 100 || !!options.skipLibCheck && !!options.declaration)) {
    const program = ts.createProgram({ rootNames: roots, options: { ...options, traceResolution: false }, host });
    observe.program("pre", program, host);
    pre = collect(program);
  }
  const program = ts.createProgram({ rootNames: roots, options, host });
  observe.program("post", program, host);
  const emit = program.emit();
  observe.emit(program, emit, [...outputs].map(([file, text]) => ({ file, text })));
  const post = collect(program);
  // The note is a harness result, never a compiler diagnostic in the comparator.
  const shorter = pre !== undefined && pre.length < post.length ? pre : post;
  const different = pre !== undefined && pre.length !== post.length;
  const longer = shorter === post ? pre : post;
  const selected = different ? [...shorter, { code: -1, category: 1, file: undefined,
    start: undefined, length: undefined,
    messageText: `Pre-emit (${pre!.length}) and post-emit (${post.length}) diagnostic counts do not match! ` +
      "This can indicate that a semantic _error_ was added by the emit resolver - such an error may not be reflected on the command line or in the editor, but may be captured in a baseline here!",
    relatedInformation: [{ code: -1, category: 1, file: undefined, start: undefined, length: undefined, messageText: "The excess diagnostics are:" },
      ...longer!.filter((d) => !shorter.some((other) => ts.compareDiagnostics(d, other) === 0))] }] : post;
  try {
    const phases = validateJsPhaseTrace(observe.finish(pre, post, selected));
    return { status: "executed", phases, actual: jsPhaseDiagnostics(phases, cwd, originalFiles), options, argv };
  } catch (error) { return { status: "executed", reason: `candidate diagnostic evidence incomplete: ${String(error)}` }; }
}

/** Verify the old-runner phase and input boundary without using diagnostic equality as a gate. */
export function jsReplayGap(input: OfficialJsProgramInput, reference: JsPhasesObserved, candidate: JsPhasesObserved, files: Map<string, string>): string | undefined {
  if (reference.captureSuggestions !== candidate.captureSuggestions || !isDeepStrictEqual(reference.events, candidate.events)) {
    return "different Program/emit/diagnostic sequence";
  }
  // The legacy note is retained as evidence, but not scored as a TS diagnostic.
  if (reference.selection !== "post" || candidate.selection !== "post") return "legacy TS-1 count mismatch is not a compiler diagnostic";
  for (const key of ["pre", "post"] as const) {
    const wanted = reference[key], actual = candidate[key];
    if ((wanted === null) !== (actual === null)) return `${key}: Program presence disagrees`;
    if (wanted === null || actual === null) continue;
    if (wanted.cwd !== actual.cwd || wanted.cwd !== input.vfsCwd || !isDeepStrictEqual(wanted.roots, actual.roots) ||
        wanted.defaultLib !== "/.ts" || actual.defaultLib !== wanted.defaultLib || wanted.traceResolution !== actual.traceResolution) {
      return `${key}: Program cwd, roots, trace setting or default-library mount disagree`;
    }
    if (!isDeepStrictEqual(wanted.groups.map(({ name }) => name), actual.groups.map(({ name }) => name))) {
      return `${key}: legacy diagnostic groups disagree`;
    }
    const addresses = (pass: typeof actual) => pass.sources.map(({ file, sha256: hash }) => {
      const path = normalizedAbsolutePath(file, input.vfsCwd);
      const bytes = files.get(path)?.replace(/^\uFEFF/, "");
      if (bytes === undefined || sha256(bytes) !== hash) throw new Error(`${key}: unverified source bytes for ${file}`);
      return `${path}:${hash}`;
    }).sort();
    try {
      if (!isDeepStrictEqual(addresses(wanted), addresses(actual))) return `${key}: loaded source set differs (including libraries)`;
    } catch (error) { return String(error); }
  }
}
