import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { join, posix } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type ts from "typescript-6-0";
import { diagnosticOf, phaseObserver } from "./official-js-phase-observer.mjs";
import { jsProgramDirname, jsProgramDiskRoot, normalizedAbsolutePath, type OfficialJsProgramInput } from "./official-js-program.ts";
import { validateJsPhaseTrace, type JsPhaseDiagnostic, type JsPhasesObserved } from "./official-js-phases.ts";
import { sha256 } from "./provenance.ts";
import { officialJsVfs, type JsVirtualMountFiles } from "./official-js-vfs.ts";
import type { Diagnostic, RelatedDiagnostic } from "./types.ts";

export type JsCompiler = typeof ts & {
  compareDiagnostics(a: ts.Diagnostic, b: ts.Diagnostic): number;
  getEmitDeclarations(options: ts.CompilerOptions): boolean;
  getNewLineCharacter(options: ts.CompilerOptions): string;
  matchFiles(path: string, extensions: readonly string[] | undefined, excludes: readonly string[] | undefined,
    includes: readonly string[] | undefined, caseSensitive: boolean, cwd: string, depth: number | undefined,
    entries: (path: string) => { files: readonly string[]; directories: readonly string[] }, realpath: (path: string) => string): string[];
  convertToOptionsWithAbsolutePaths(options: ts.CompilerOptions, normalize: (path: string) => string): ts.CompilerOptions;
  optionDeclarations: readonly JsHarnessOption[];
  parseListTypeOption(option: JsHarnessOption, value: string, errors: ts.Diagnostic[]): ts.CompilerOptionsValue;
  parseCustomTypeOption(option: JsHarnessOption, value: string, errors: ts.Diagnostic[]): ts.CompilerOptionsValue;
};

type JsHarnessOption = { name: string; type: string | ReadonlyMap<string, number | string> };

export const jsCandidates = { "5.9.3": "typescript-5-9", "6.0.3": "typescript-6-0" } as const;

// These harness settings control the captured file tree, diagnostic phases,
// or presentation rather than the candidate compiler's option object.
const harnessMetadata = new Set(["filename", "baselinefile", "noimplicitreferences", "notypesandsymbols", "fullemitpaths", "reportdiagnostics", "capturesuggestions", "currentdirectory", "usecasesensitivefilenames", "link", "symlink"]);
const portableVirtualPath = (path: string) => !path.includes("\0") && !/^[\\/]{2}|^[A-Za-z]:(?![\\/])/.test(path);
const isCanonicalVirtualPath = (path: string) => /^(?:[A-Za-z]:)?\/(?!\/)/.test(path) && !path.includes("\\") && !path.includes("\0") &&
  normalizedAbsolutePath(path, undefined) === path;
const legacyMountedRoots = new Map([["libfiles", "libFiles"], ["includebuiltfile", "includeBuiltFile"]]);
const legacyExtraDeclarations: JsHarnessOption[] = [...legacyMountedRoots.values()].map((name) => ({ name, type: "string" }));
const specialSettings = new Set(["project"]);

function mountedRootNames(input: OfficialJsProgramInput, options: Readonly<ts.CompilerOptions>): string[] {
  if (input.corpus !== "5.9.3") return [];
  const names = (path: "/.ts" | "/.lib", entries: readonly string[]) => entries.map((entry) => {
    const mount = input.hostMounts.find((m) => m.path === path);
    if (!entry || /[\\\0]/.test(entry) || entry.split("/").some((part) => !part || part === "." || part === "..") || !mount?.files.includes(entry)) {
      throw new Error(`explicit root ${path}/${entry} is not in the verified official mount`);
    }
    return `${path}/${entry}`;
  });
  return [
    ...names("/.ts", typeof options.includeBuiltFile === "string" && options.includeBuiltFile ? [options.includeBuiltFile] : []),
    ...names("/.lib", typeof options.libFiles === "string" && options.libFiles ? options.libFiles.split(",") : []),
  ];
}

// harnessIO.ts sets in-process options from @ directives. This is not the
// command-line parser: for example `composite: true` is valid here, and the
// runner interprets a boolean directive as true only for the string "true".
// Enum/list conversion still uses the release compiler's own declarations
// and functions; we do not copy resolved numeric values from the capture.
function parseHarnessSettings(ts: JsCompiler, input: OfficialJsProgramInput) {
  const harnessOptions: JsHarnessOption[] = ["allowNonTsExtensions", "suppressOutputPathCheck", "noErrorTruncation"]
    .map((name) => ({ name, type: "boolean" }));
  if (input.corpus === "5.9.3") harnessOptions.push(...legacyExtraDeclarations);
  const declarations = new Map([...harnessOptions, ...ts.optionDeclarations].map((option) => [option.name.toLowerCase(), option]));
  const settings = Object.entries(input.options.harness).filter(([key]) => key !== "typeScriptVersion" && !harnessMetadata.has(key.toLowerCase()));
  const options: ts.CompilerOptions = input.options.configFile === null ? { noResolve: false } : {};
  const errors: ts.Diagnostic[] = [];
  for (const [key, raw] of settings) {
    const option = declarations.get(key.toLowerCase());
    if (option === undefined) return { problem: `the release compiler has no option declaration for ${key}`, errors } as const;
    const { type } = option;
    let value: ts.CompilerOptionsValue;
    switch (type) {
      case "boolean": value = raw.toLowerCase() === "true"; break;
      case "string": value = raw; break;
      case "number":
        value = Number.parseInt(raw, 10);
        if (Number.isNaN(value)) return { problem: `expected a number for ${key}`, errors } as const;
        break;
      case "list": case "listOrElement": value = ts.parseListTypeOption(option, raw, errors); break;
      default:
        if (typeof type === "string") return { problem: `unverified option type ${type} for ${key}`, errors } as const;
        value = ts.parseCustomTypeOption(option, raw, errors);
    }
    if (errors.length !== 0) return { problem: `the release compiler rejected ${key}`, errors } as const;
    options[option.name] = value;
  }
  return { options, settings } as const;
}

export function jsCandidateInputGap(input: OfficialJsProgramInput): string | undefined {
  const { configFile, configDocument, configInput, raw } = input.options;
  if (configFile === null ? configDocument !== undefined || configInput !== undefined || raw !== null : configDocument === undefined || configInput === undefined || raw === null) {
    return "config-project: missing original config document or parsed config identity";
  }
  if (configDocument !== undefined) {
    const names = configInput!.units.map(({ name }) => name);
    const keys = names.map((name) => normalizedAbsolutePath(name, "/.src").toLowerCase());
    if (new Set(keys).size !== keys.length ||
        names.some((name) => !portableVirtualPath(name)) ||
        input.tree.some(({ unitName }) => /(?:^|\/)(?:ts|js)config\.json$/i.test(unitName))) {
      return "config-project: case-folded collisions or unsupported config parser paths are not supported";
    }
  }
  if (input.programRoots.length === 0) return "empty-roots: the runner may discover a project";
  const unsupported = Object.keys(input.options.harness).filter((key) => specialSettings.has(key.toLowerCase()) ||
    (input.corpus !== "5.9.3" && legacyMountedRoots.has(key.toLowerCase())));
  if (unsupported.length !== 0) return `unsupported-invocation: ${unsupported.join(", ")}`;
  const mounts = ["/.ts", "/.lib", "/.projects"];
  const mounted = (path: string) => {
    const lookup = input.caseSensitive ? path : path.toLowerCase();
    return mounts.some((root) => lookup === root || lookup.startsWith(`${root}/`));
  };
  if (Object.keys(input.options.harness).some((name) => ["link", "symlink"].includes(name.toLowerCase())) && input.links.length === 0) {
    return "unrestored-path: runner link directive has no captured virtual link";
  }
  if (input.links.length > 0 && input.observedLinks === undefined) return "unrestored-path: missing observation of the official virtual symlinks";
  if (!input.caseSensitive && [input.vfsCwd, ...input.tree.map(({ unitName }) => unitName),
    ...input.links.flatMap(({ path, target }) => [path, target])].some((path) => /[^\x20-\x7e]/.test(path))) {
    return "unrestored-path: non-ASCII paths require the official VFS case folding";
  }
  const absolute = (path: string) => normalizedAbsolutePath(path, input.vfsCwd);
  const validPath = (path: string) => portableVirtualPath(path) && isCanonicalVirtualPath(absolute(path));
  if (input.links.some(({ path, target }) => {
    const link = absolute(path);
    return !validPath(path) || !validPath(target) || jsProgramDiskRoot(link) === link || mounted(link);
  })) {
    return "unrestored-path: unsupported virtual link or link overriding a host mount";
  }
  const deliveredRootSteps = input.rootTransform.filter(({ kind }) => kind !== "json-filtered");
  if (!isCanonicalVirtualPath(input.vfsCwd) || mounted(input.vfsCwd) ||
      input.tree.some(({ unitName }) => !isCanonicalVirtualPath(unitName) || mounted(unitName)) ||
      input.rootFiles.some((path) => !validPath(path) || mounted(absolute(path))) ||
      input.programRoots.some((path, index) => !validPath(path) || mounted(absolute(path)) &&
        !(input.corpus === "5.9.3" && ["built-file", "test-lib"].includes(deliveredRootSteps[index]?.kind ?? "")))) {
    return "unrestored-path: unsupported virtual path or explicit host-mount entry";
  }
}

export class OfficialJsMountError extends Error {}

const runnerMounts = [["/.ts", "built/local"], ["/.lib", "tests/lib"], ["/.projects", "tests/projects"]] as const;
export type JsMountFile = { virtualPath: string; hostPath: string; sha256: string };

function readMountFile(path: string): Buffer {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    if (!fstatSync(fd).isFile()) throw new Error("mount entry is not a plain file");
    return readFileSync(fd);
  } finally { closeSync(fd); }
}

/** Verify the entire shared mount tree once in the shard parent. Workers see
 * only these names and verify the bytes of every file they actually read. */
export function verifyJsMounts(mounts: OfficialJsProgramInput["hostMounts"], checkout: string): JsMountFile[] {
  const files: JsMountFile[] = [];
  function walk(directory: string, prefix = ""): string[] {
    if (prefix === "") {
      const stat = lstatSync(directory, { throwIfNoEntry: false });
      if (stat === undefined) return [];
      if (!stat.isDirectory() || realpathSync(directory) !== directory) throw new Error(`mount root is not a plain directory: ${directory}`);
    }
    return readdirSync(join(directory, prefix), { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
      .flatMap((entry) => {
        const name = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) return walk(directory, name);
        if (!entry.isFile()) throw new Error(`mount is not a plain file: ${name}`);
        return [name];
      });
  }
  if (mounts.length !== runnerMounts.length) throw new Error("missing official mount identity");
  for (const [path, source] of runnerMounts) {
    const mount = mounts.find((m) => m.path === path && m.source === source);
    if (!mount) throw new Error(`missing official mount ${path}`);
    const directory = join(checkout, source);
    const names = walk(directory);
    if (!isDeepStrictEqual([...names].sort(), [...mount.files].sort())) throw new Error(`official mount membership changed: ${path}`);
    const digest = createHash("sha256");
    for (const name of names) {
      const hostPath = join(directory, name);
      const bytes = readMountFile(hostPath);
      digest.update(`${name.length}:`).update(name).update(bytes).update("\n");
      files.push({ virtualPath: `${path}/${name}`, hostPath, sha256: sha256(bytes) });
    }
    if ((names.length ? digest.digest("hex") : null) !== mount.treeSha256) throw new Error(`official mount bytes changed: ${path}`);
  }
  return files;
}

/** Per worker, cache content only after its digest matches the parent receipt. */
export function lazyJsMounts(files: readonly JsMountFile[]): JsVirtualMountFiles {
  const entries = new Map(files.map((file) => [file.virtualPath, file]));
  if (entries.size !== files.length) throw new Error("duplicate virtual mount file");
  const loaded = new Map<string, string>();
  return {
    paths: [...entries.keys()],
    read(path) {
      const file = entries.get(path);
      if (!file) throw new OfficialJsMountError(`unverified mount entry: ${path}`);
      let text = loaded.get(path);
      if (text !== undefined) return text;
      let bytes: Buffer;
      try {
        if (realpathSync(file.hostPath) !== file.hostPath) {
          throw new Error("no longer a plain file at the verified location");
        }
        bytes = readMountFile(file.hostPath);
        if (sha256(bytes) !== file.sha256) throw new Error("byte digest differs");
      } catch (error) {
        throw new OfficialJsMountError(`official mount changed after validation: ${path}: ${String(error)}`);
      }
      text = bytes.toString("utf8");
      loaded.set(path, text);
      return text;
    },
  };
}

export type JsCandidateRun =
  | { status: "uncovered"; stage: "input" | "invocation"; reason: string; parseErrors?: JsPhaseDiagnostic[] }
  | { status: "executed"; reason: string }
  | { status: "executed"; phases: JsPhasesObserved; actual: Diagnostic[]; options: ts.CompilerOptions; settings: readonly (readonly [string, string])[]; typeScriptVersion?: string; config?: ConfigEvidence };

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
  const relative = (path: string) => {
    const root = jsProgramDiskRoot(path), cwdRoot = jsProgramDiskRoot(cwd);
    return root.toLowerCase() === cwdRoot.toLowerCase() ? posix.relative(`/${cwd.slice(cwdRoot.length)}`, `/${path.slice(root.length)}`) : path;
  };
  return { code: d.code, category: d.category, ...(path === null ? { location: null } : { file: relative(path) }),
    // Some native related diagnostics carry an offset but no source file.
    // Preserve the raw offset, but don't attach it to the parent's file.
    ...(path === null || d.start === null ? { location: null } : { ...position(d.start),
      ...(d.length === null ? {} : { width: d.length, end: position(d.start + d.length) }) }),
    message: d.message, messageChain: d.messageChain, attributes: d.attributes } as const;
}

export function jsPhaseDiagnostics(trace: { diagnostics: readonly JsPhaseDiagnostic[]; sources?: JsPhasesObserved["post"]["sources"] },
  cwd: string, files: Map<string, string>, config?: { path: string; text: string }, readVirtual?: (path: string) => string | undefined): Diagnostic[] {
  const raw = (path: string) => readVirtual === undefined ? files.get(path)?.replace(/^\uFEFF/, "") : readVirtual(path);
  const redirects = new Map((trace.sources ?? []).flatMap(({ file, sha256: digest, redirect }) => redirect === undefined ? [] :
    [[normalizedAbsolutePath(file, cwd), { target: normalizedAbsolutePath(redirect.target, cwd), digest }] as const]));
  const read = (path: string) => {
    if (config?.path === path) return config.text;
    const redirect = redirects.get(path);
    if (redirect === undefined) return raw(path);
    const text = raw(redirect.target);
    if (text === undefined || sha256(text) !== redirect.digest) throw new Error(`unverified diagnostic redirection for ${path}`);
    return text;
  };
  return trace.diagnostics.filter(({ code }) => code !== -1).map((d) => ({ ...normalizedDiagnostic(d, cwd, read),
    related: d.related.map((item): RelatedDiagnostic => ({ ...normalizedDiagnostic(item, cwd, read), raw: item })), raw: d }));
}

export function jsInputFiles(input: OfficialJsProgramInput, mounted: Map<string, string>) {
  return new Map([...mounted, ...input.tree.map(({ unitName, content }) => [unitName, content] as const)]);
}

type ConfigOptions = ts.CompilerOptions & { configFile?: ts.TsConfigSourceFile; configFilePath?: string };
type ConfigEvidence = {
  /** The absolute `configFileName` argument passed to the config parser. */
  path: string;
  /** The exact test-unit name passed to `parseJsonText` (may be relative). */
  astFileName: string;
  /** The AST name after the pinned CompilerTest applies `configFilePath`. */
  programFileName: string;
  parserDiagnostics: JsPhaseDiagnostic[];
  sha256: string;
  fileNames: string[];
};

/** Replay the two input stages of the pinned JS test runner. Only the
 * candidate compiler interprets the JSON and computes the files it includes. */
function candidateProgram(ts: JsCompiler, input: OfficialJsProgramInput, files: ReadonlyMap<string, string>):
  { parseProblem: string; parseErrors: JsPhaseDiagnostic[] } | { settings: readonly (readonly [string, string])[]; roots: readonly string[]; options: ConfigOptions; config?: ConfigEvidence } {
  const parsed = parseHarnessSettings(ts, input);
  if (parsed.problem !== undefined) return { parseProblem: parsed.problem, parseErrors: parsed.errors.map((d) => diagnosticOf(ts, d)) };
  const cwd = input.vfsCwd;
  const absolute = (path: string) => normalizedAbsolutePath(path, cwd);
  let options: ConfigOptions = { newLine: ts.NewLineKind.CarriageReturnLineFeed, skipDefaultLibCheck: true, noErrorTruncation: true };
  let roots = input.rootFiles.filter((name) => !/\.json$/i.test(name));
  let config: ConfigEvidence | undefined;
  const document = input.options.configDocument;
  if (document !== undefined) {
    const parserPath = (path: string) => normalizedAbsolutePath(path, "/.src");
    const configPath = parserPath(document.unitName);
    const units = input.options.configInput!.units.map(({ name, sha256: digest }) => {
      const text = name === document.unitName ? document.text : files.get(absolute(name));
      if (text === undefined || sha256(text) !== digest) throw new Error(`missing config-parse unit ${name}`);
      return { name, text };
    });
    // The pinned runner's config parse host compares the *raw* unit names in
    // fileExists/readFile, even though parseJsonSourceFileConfigFileContent
    // receives an absolute configFileName. Keep that asymmetry: normalizing
    // these lookup keys would let relative-name `extends` resolve when the
    // official runner reports TS5083.
    const unitByName = new Map(units.map(({ name, text }) => [name.toLowerCase(), text]));
    const paths = units.map(({ name }) => parserPath(name));
    const parseHost: ts.ParseConfigHost = {
      useCaseSensitiveFileNames: false,
      fileExists: (name) => unitByName.has(name.toLowerCase()),
      readFile: (name) => unitByName.get(name.toLowerCase()),
      readDirectory: (dir, extensions, excludes, includes, depth) =>
        ts.matchFiles(dir, extensions, excludes, includes, false, "", depth, (directory) => {
          const files: string[] = [];
          const directories = new Set<string>();
          for (const path of paths) {
            if (!path.toLowerCase().startsWith(directory.toLowerCase())) continue;
            const relative = path.slice(directory.length).replace(/^\//, "");
            const slash = relative.indexOf("/");
            if (slash < 0) files.push(relative);
            else directories.add(relative.slice(0, slash));
          }
          return { files, directories: [...directories] };
        }, (path) => path),
    };
    // The pinned runner preserves the test unit's spelling for the JSON AST:
    // parseJsonText(data.name, data.content). It separately passes the
    // normalized absolute path as parseJsonSourceFileConfigFileContent's
    // `configFileName`. These are intentionally different identities; do not
    // rebase the AST name just because the parser path is absolute.
    const json = ts.parseJsonText(document.unitName, document.text);
    if (json.fileName !== document.unitName) throw new Error("candidate changed the official AST source fileName");
    const configResult = ts.parseJsonSourceFileConfigFileContent(json as ts.TsConfigSourceFile, parseHost,
      jsProgramDirname(configPath), undefined, configPath);
    const configOptions: ConfigOptions = configResult.options;
    const attached = configOptions.configFile;
    if (attached !== json || configOptions.configFilePath !== configPath) throw new Error("candidate did not attach the original config to its options");
    if (attached.fileName !== document.unitName) throw new Error("candidate changed the config parser's AST source fileName");
    // Snapshot parser diagnostics before CompilerTest's later AST-name
    // mutation, so their fileName records the spelling the parser saw.
    const parserDiagnostics = configResult.errors.map((d) => diagnosticOf(ts, d));
    // Legacy CompilerTest selects test units from configResult.fileNames. That
    // runner forwards the parsed options (including the AST), not parse errors
    // or configResult.projectReferences, into compileFiles.
    const selected = new Set(configResult.fileNames);
    roots = units.filter(({ name }) => name !== document.unitName && selected.has(parserPath(name)))
      .map(({ name }) => absolute(name)).filter((name) => !name.endsWith(".json"));
    // The pinned CompilerTest assigns `tsConfigOptions.configFile.fileName =
    // tsConfigOptions.configFilePath` after parsing and before Program. The
    // parser leaves the AST spelling alone when `parseJsonText` received a
    // relative unit name, so this mutation is observable and must stay.
    attached.fileName = configPath;
    if (attached.fileName !== configPath) throw new Error("candidate did not bind the Program config fileName");
    options = { ...configOptions, newLine: configOptions.newLine || ts.NewLineKind.CarriageReturnLineFeed,
      skipDefaultLibCheck: configOptions.skipDefaultLibCheck ?? true, noErrorTruncation: true };
    config = { path: configPath, astFileName: document.unitName, programFileName: attached.fileName,
      sha256: sha256(attached.text), fileNames: [...configResult.fileNames], parserDiagnostics };
    Object.defineProperty(options, "configFile", { value: attached, enumerable: false });
  }
  Object.assign(options, ts.convertToOptionsWithAbsolutePaths({ ...options, ...parsed.options }, absolute));
  roots = [...roots, ...mountedRootNames(input, options)];
  return { settings: parsed.settings, roots, options, config };
}

/** Validate the input projection against the reference runner, never using its
 * parsed options or selected config roots to set up the candidate. */
export function jsReferenceProjectionGap(ts: JsCompiler, input: OfficialJsProgramInput): string | undefined {
  try {
    const prepared = candidateProgram(ts, input, jsInputFiles(input, new Map()));
    if (!("options" in prepared)) return `reference settings have no faithful parser projection: ${prepared.parseProblem}`;
    const { options, roots, config } = prepared;
    const seen = Object.fromEntries(Object.entries(input.options.effective).filter(([key]) => !harnessMetadata.has(key.toLowerCase())));
    if (!isDeepStrictEqual(seen, options)) return "parser projection changed the reference runner's in-process options";
    if (!isDeepStrictEqual(roots, input.programRoots)) return "native config parsing did not reproduce the reference runner's root selection";
    if (config && (config.path !== input.options.configFile?.fileName ||
        config.astFileName !== input.options.configDocument?.unitName ||
        config.programFileName !== input.options.configFile?.fileName ||
        config.sha256 !== input.options.configFile?.sha256 ||
        !isDeepStrictEqual(config.fileNames, input.options.configInput?.fileNames))) {
      return "native config parsing did not preserve the reference runner's config source";
    }
  } catch (error) { return `unverified reference input: ${String(error)}`; }
}

/** Separate Programs with the *same* compiler host, as in compilerImpl.ts. */
export function executeJsCandidate(ts: JsCompiler, input: OfficialJsProgramInput, files: Map<string, string>,
  onCandidateStart?: () => void, mounts?: JsVirtualMountFiles, onCandidateReturn?: () => void): JsCandidateRun {
  const reason = jsCandidateInputGap(input);
  if (reason !== undefined) return { status: "uncovered", stage: "input", reason };
  let vfs;
  try { vfs = officialJsVfs(input, files, mounts); }
  catch (error) { return { status: "uncovered", stage: "input", reason: String(error) }; }
  const originalFiles = new Map(files);
  let prepared;
  try { prepared = candidateProgram(ts, input, files); }
  catch (error) { return { status: "uncovered", stage: "input", reason: String(error) }; }
  if (!("options" in prepared)) {
    return { status: "uncovered", stage: "invocation", reason: `${prepared.parseProblem}; no Program created`,
      parseErrors: prepared.parseErrors };
  }
  const { settings, roots, options, config } = prepared;
  const mounted = mountedRootNames(input, options);
  if (mounted.some((path) => !mounts?.paths.includes(path) || vfs.read(path) === undefined)) return { status: "uncovered", stage: "input", reason: "explicit official library root was not delivered" };
  if (roots.length === 0 || options.project !== undefined || options.build !== undefined) {
    return { status: "uncovered", stage: "invocation", reason: "candidate parser selected an empty-root or different invocation" };
  }
  const cwd = input.vfsCwd;
  const absolute = (path: string) => normalizedAbsolutePath(path, cwd);
  const defaultLibLocation = "/.ts";
  let emitWrites: Map<string, string> | undefined;
  const sources = new Map<string, ts.SourceFile>();
  const host: ts.CompilerHost = {
    getSourceFile(file, language) {
      const path = vfs.key(absolute(file));
      const found = sources.get(path);
      if (found) return found;
      const text = vfs.read(path);
      if (text === undefined) return undefined;
      const result = ts.createSourceFile(file, text, { ...(typeof language === "number" ? { languageVersion: language } : language),
        jsDocParsingMode: ts.JSDocParsingMode.ParseForTypeErrors }, false);
      sources.set(path, result);
      return result;
    },
    getDefaultLibLocation: () => defaultLibLocation,
    getDefaultLibFileName: (o) => posix.join(defaultLibLocation, ts.getDefaultLibFileName(o)),
    writeFile(file, text, bom) {
      const bytes = bom ? `\uFEFF${text}` : text;
      if (emitWrites === undefined) throw new Error("unexpected write outside the post Program emit");
      vfs.write(file, bytes);
      emitWrites.set(file, bytes);
    },
    getCurrentDirectory: () => cwd,
    getCanonicalFileName: vfs.key,
    useCaseSensitiveFileNames: () => input.caseSensitive,
    getNewLine: () => ts.getNewLineCharacter(options),
    fileExists: vfs.isFile,
    directoryExists: vfs.isDirectory,
    getDirectories: (path) => vfs.children(path).directories,
    readDirectory: (path, extensions, exclude, include, depth) =>
      ts.matchFiles(path, extensions, exclude, include, input.caseSensitive, cwd, depth, vfs.children, vfs.realpath),
    realpath: vfs.realpath,
    readFile: vfs.read,
    trace: () => {},
  };
  onCandidateStart?.();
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
  // The runner passes this test-only version into Program, to exercise
  // deprecation checks. It neither selects another binary nor edits tsconfig.
  const typeScriptVersion = input.options.harness.typeScriptVersion || undefined;
  const mode: { typeScriptVersion?: string } = typeScriptVersion === undefined ? {} : { typeScriptVersion };
  let pre: readonly ts.Diagnostic[] | undefined;
  // This condition uses the *explicit* declaration property, not the getter
  // (composite may request declaration diagnostics without omitting pre).
  if (!(roots.length >= 100 || !!options.skipLibCheck && !!options.declaration)) {
    const program = ts.createProgram({ rootNames: roots, ...mode, options: { ...options, ...(options.configFile === undefined ? {} : { configFile: options.configFile }), traceResolution: false }, host });
    observe.program("pre", program, host);
    pre = collect(program);
  }
  const program = ts.createProgram({ rootNames: roots, ...mode, options, host });
  observe.program("post", program, host);
  // Count only writes made during this Program's emit. The pre pass and
  // diagnostics collection may neither write nor contribute stale output.
  const outputs = new Map<string, string>();
  emitWrites = outputs;
  try {
    const emit = program.emit();
    observe.emit(program, emit, [...outputs].map(([file, text]) => ({ file, text })));
  } finally { emitWrites = undefined; }
  const post = collect(program);
  onCandidateReturn?.();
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
    return { status: "executed", phases, actual: jsPhaseDiagnostics(phases.selection === "pre-plus-note" ? phases.pre! : phases.post, cwd, originalFiles,
      config && input.options.configDocument ? { path: config.path, text: input.options.configDocument.text } : undefined,
      officialJsVfs(input, originalFiles, mounts).read),
      options, settings, ...mode, ...(config === undefined ? {} : { config }) };
  } catch (error) { return { status: "executed", reason: `candidate diagnostic evidence incomplete: ${String(error)}` }; }
}

/** Verify the old-runner phase and input boundary without using diagnostic equality as a gate. */
export function jsReplayGap(input: OfficialJsProgramInput, reference: JsPhasesObserved, candidate: JsPhasesObserved, files: Map<string, string>, mounts?: JsVirtualMountFiles): string | undefined {
  if (reference.captureSuggestions !== candidate.captureSuggestions || !isDeepStrictEqual(reference.events, candidate.events)) {
    return "different Program/emit/diagnostic sequence";
  }
  const vfs = officialJsVfs(input, files, mounts);
  for (const key of ["pre", "post"] as const) {
    const wanted = reference[key], actual = candidate[key];
    if ((wanted === null) !== (actual === null)) return `${key}: Program presence disagrees`;
    if (wanted === null || actual === null) continue;
    if (wanted.cwd !== actual.cwd || wanted.cwd !== input.vfsCwd || !isDeepStrictEqual(wanted.roots, actual.roots) ||
        wanted.defaultLib !== "/.ts" || actual.defaultLib !== wanted.defaultLib || wanted.traceResolution !== actual.traceResolution) {
      return `${key}: Program cwd, roots, trace setting or default-library mount disagree`;
    }
    if (!isDeepStrictEqual(wanted.configSource, actual.configSource) ||
        (input.options.configFile !== null && actual.configSource === undefined)) {
      return `${key}: Program did not retain the original configuration source`;
    }
    if (!isDeepStrictEqual(wanted.groups.map(({ name }) => name), actual.groups.map(({ name }) => name))) {
      return `${key}: legacy diagnostic groups disagree`;
    }
    const verifyBytes = (path: string, hash: string) => {
      const bytes = vfs.read(path);
      if (bytes === undefined || sha256(bytes) !== hash) throw new Error(`${key}: unverified source bytes for ${path}`);
    };
    const addresses = (pass: typeof actual) => pass.sources.map(({ file, sha256: hash, redirect }) => {
      const path = normalizedAbsolutePath(file, input.vfsCwd);
      if (redirect === undefined) {
        verifyBytes(path, hash);
        return JSON.stringify([path, hash]);
      }
      const target = normalizedAbsolutePath(redirect.target, input.vfsCwd);
      const ownFile = normalizedAbsolutePath(redirect.ownFile, input.vfsCwd);
      if (vfs.key(ownFile) !== vfs.key(path) || vfs.key(target) === vfs.key(path)) {
        throw new Error(`${key}: invalid package redirection for ${file}`);
      }
      verifyBytes(ownFile, redirect.ownSha256);
      verifyBytes(target, hash);
      return JSON.stringify([path, hash, target, redirect.ownSha256]);
    }).sort();
    try {
      if (!isDeepStrictEqual(addresses(wanted), addresses(actual))) return `${key}: loaded source set differs (including libraries)`;
    } catch (error) { return String(error); }
  }
}
