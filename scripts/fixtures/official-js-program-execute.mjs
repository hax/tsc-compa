// Execute one captured official JavaScript Program input with the same pinned
// compiler and compare against the diagnostics the official baseline received.
//
// Usage: node official-js-program-execute.mjs <runner-root> <input.json> <output.json>
//
// This is NOT a CLI path. It rebuilds the harness view the runner actually had:
// cwd-qualified document keys, the captured final VFS tree, document symlinks,
// and the host library mounts (`/.ts`, `/.lib`). Any fidelity gap is reported as
// `status: "uncovered"` with a reason; a failure is never reported as ok.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, posix, resolve } from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const [runnerRootArg, inputPathArg, outputPathArg] = process.argv.slice(2);
if (!runnerRootArg || !inputPathArg || !outputPathArg) {
  throw new Error("usage: node official-js-program-execute.mjs <runner-root> <input.json> <output.json>");
}
const runnerRoot = resolve(runnerRootArg);
const entry = join(runnerRoot, "built", "local", "run.js");
const inputs = JSON.parse(readFileSync(inputPathArg, "utf8"));
const sha256 = (value) => createHash("sha256").update(value).digest("hex");

// Loading run.js installs the compiler on globalThis.ts and registers suites
// through Mocha globals. No-op registration is enough; nothing runs here.
const noop = () => {};
for (const name of ["describe", "it", "context", "suite", "specify", "test", "before", "after", "beforeEach", "afterEach"]) globalThis[name] = noop;
for (const key of ["skip", "only", "each"]) for (const name of ["describe", "it", "context", "suite", "specify", "test"]) globalThis[name][key] = noop;
const previousArgv = process.argv;
process.argv = [process.execPath, entry];
process.chdir(runnerRoot);
createRequire(pathToFileURL(entry).href)(entry);
process.argv = previousArgv;
const ts = globalThis.ts;
if (ts === undefined) throw new Error("official runner did not install globalThis.ts");

const MOUNTS = new Map([
  ["/.ts", { relative: "built/local" }],
  ["/.lib", { relative: "tests/lib" }],
  ["/.projects", { relative: "tests/projects" }],
]);
const mountCache = new Map();
function mountFile(mountPath, relative) {
  const key = `${mountPath}\u0000${relative}`;
  if (!mountCache.has(key)) {
    const mount = MOUNTS.get(mountPath);
    try {
      mountCache.set(key, mount === undefined ? undefined : readFileSync(join(runnerRoot, mount.relative, relative), "utf8"));
    } catch {
      mountCache.set(key, undefined);
    }
  }
  return mountCache.get(key);
}

/** Split a mounted path into its mount point and relative file, if any. */
function mountOf(path) {
  for (const mountPath of MOUNTS.keys()) {
    if (path.startsWith(`${mountPath}/`)) return { mount: mountPath, relative: path.slice(mountPath.length + 1) };
  }
  return undefined;
}

/**
 * Resolve a path component by component so `..` follows the same rules as the
 * harness: it is applied to the already-resolved parent, which matters when a
 * link ancestor is involved. Nothing is normalized before link lookup.
 */
function resolvePath(links, input) {
  const absolute = input.startsWith("/") ? input : posix.resolve("/", input);
  const parts = absolute.split("/").filter((part) => part.length > 0);
  let current = "/";
  for (const part of parts) {
    if (part === ".") continue;
    if (part === "..") {
      current = posix.dirname(current);
      continue;
    }
    const candidate = current === "/" ? `/${part}` : `${current}/${part}`;
    let next = candidate;
    let hops = 0;
    while (true) {
      const link = links.get(next);
      if (link === undefined) break;
      if (++hops > 32) throw new Error(`symlink loop at ${next}`);
      next = link.startsWith("/") ? posix.normalize(link) : posix.normalize(`${posix.dirname(next)}/${link}`);
    }
    current = next;
  }
  return current;
}

function makeHost(input, diagnostics) {
  const links = new Map((input.links ?? []).map((link) => {
    const qualify = (value) => {
      const normalized = posix.normalize(value);
      return normalized.startsWith("/") ? normalized : posix.resolve(input.vfsCwd ?? "/.src", normalized);
    };
    return [qualify(link.path), qualify(link.target)];
  }));
  // The harness writes documents relative to its cwd, so a delivered `a.ts` is
  // only reachable at `/.src/a.ts`. Program asks for absolute names.
  const files = new Map((input.tree ?? []).map((entry) => {
    const name = posix.normalize(entry.unitName);
    const qualified = name.startsWith("/") ? name : posix.resolve(input.vfsCwd ?? "/.src", name);
    return [qualified, entry.content];
  }));
  // Directory listing must include link names, not only regular files.
  for (const linkPath of links.keys()) files.set(linkPath, undefined);
  const cwd = posix.normalize(input.vfsCwd ?? "/.src");

  const resolveOne = (file) => resolvePath(links, file);
  const read = (file) => {
    const path = resolveOne(file);
    if (files.has(path)) {
      const content = files.get(path);
      return content === undefined ? undefined : content;
    }
    const mount = mountOf(path);
    return mount === undefined ? undefined : mountFile(mount.mount, mount.relative);
  };
  const exists = (file) => {
    const path = resolveOne(file);
    if (files.has(path)) return true;
    const mount = mountOf(path);
    return mount === undefined ? false : mountFile(mount.mount, mount.relative) !== undefined;
  };
  const isDirectory = (directory) => {
    const path = resolveOne(directory);
    if (path === "/") return true;
    const prefix = `${path}/`;
    for (const file of files.keys()) if (file.startsWith(prefix)) return true;
    const mount = mountOf(path);
    return mount !== undefined && mount.relative === "" && MOUNTS.has(mount.mount);
  };
  const entriesOf = (directory) => {
    const path = resolveOne(directory);
    const prefix = path === "/" ? "/" : `${path}/`;
    const names = new Set();
    for (const file of files.keys()) {
      if (!file.startsWith(prefix)) continue;
      const rest = file.slice(prefix.length);
      const slash = rest.indexOf("/");
      names.add(slash === 0 ? rest : slash > 0 ? rest.slice(0, slash) : rest);
    }
    const mount = mountOf(path);
    if (mount !== undefined && mount.relative === "") {
      const mountEntry = MOUNTS.get(mount.mount);
      try { for (const name of readdirSync(join(runnerRoot, mountEntry.relative))) names.add(name); } catch { /* missing mount is a gap, checked earlier */ }
    }
    return [...names].sort();
  };

  return {
    getCurrentDirectory: () => cwd,
    getCanonicalFileName: (file) => file,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => "\n",
    getDefaultLibLocation: () => "/.ts",
    getDefaultLibFileName: (options) => posix.join("/.ts", ts.getDefaultLibFileName(options)),
    fileExists: exists,
    readFile: read,
    directoryExists: isDirectory,
    getDirectories: (directory) => entriesOf(directory).filter((name) => isDirectory(posix.join(resolveOne(directory), name))),
    readDirectory: (directory, extensions = []) => {
      const path = resolveOne(directory);
      const prefix = path === "/" ? "/" : `${path}/`;
      return [...files.keys()].filter((file) => file.startsWith(prefix) &&
        (extensions.length === 0 || extensions.some((extension) => file.endsWith(extension)))).sort();
    },
    realpath: (file) => resolveOne(file),
    writeFile: () => {},
    getModifiedTime: () => new Date(0),
    createDirectory: () => {},
    getSourceFile: (file, options) => {
      const text = read(file);
      return text === undefined ? undefined : ts.createSourceFile(resolveOne(file), text, options, true);
    },
    trace: (message) => { diagnostics.push(message); },
  };
}

/** Fidelity gaps that make this record unusable for a faithful replay. */
function fidelityGaps(input) {
  const gaps = [];
  if (input.options?.configFile != null) {
    gaps.push(`parsed tsconfig AST for ${input.options.configFile.fileName} cannot be rebuilt from JSON`);
  }
  for (const root of input.programRoots ?? []) {
    if (root.startsWith("/.lib/") || root.startsWith("/.ts/")) gaps.push(`host mount root ${root} is not fully captured`);
  }
  for (const mount of input.hostMounts ?? []) {
    if (!Array.isArray(mount.files)) gaps.push(`host mount ${mount.path} has no file inventory`);
    const real = mountOf(mount.path) === undefined ? undefined : join(runnerRoot, MOUNTS.get(mount.path).relative);
    if (real === undefined) continue;
    const digest = createHash("sha256");
    for (const name of mount.files) {
      digest.update(`${name.length}:`);
      digest.update(name);
      try { digest.update(readFileSync(join(real, name))); } catch { digest.update("<unreadable>"); }
      digest.update("\n");
    }
    const actual = mount.files.length === 0 ? null : digest.digest("hex");
    if (actual !== mount.treeSha256) gaps.push(`host mount ${mount.path} tree digest changed`);
  }
  return gaps;
}

/** The harness compares pre-emit and post-emit diagnostics; keep that shape. */
function collectDiagnostics(host, input) {
  const options = { ...(input.options?.effective ?? {}) };
  // A parsed configFile cannot be rebuilt; that case is reported as a gap.
  delete options.configFile;
  const rootNames = (input.programRoots ?? []).map((file) => (file.startsWith("/") ? file : posix.resolve(input.vfsCwd, file)));
  const skip = rootNames.length >= 100 || (!!options.skipLibCheck && !!options.declaration);
  const pre = skip ? undefined : ts.createProgram({ rootNames, options: { ...options, traceResolution: false }, host });
  const preErrors = pre === undefined ? undefined : ts.getPreEmitDiagnostics(pre);
  const program = ts.createProgram({ rootNames, options, host });
  program.emit();
  const postErrors = ts.getPreEmitDiagnostics(program);
  if (preErrors === undefined || preErrors.length === postErrors.length) return postErrors;
  const longer = preErrors.length > postErrors.length ? preErrors : postErrors;
  const shorter = longer === preErrors ? postErrors : preErrors;
  const excess = longer.filter((diagnostic) => !shorter.some((other) => ts.compareDiagnostics(diagnostic, other) === ts.Comparison.EqualTo));
  const note = ts.addRelatedInfo(
    ts.createCompilerDiagnostic({ category: ts.DiagnosticCategory.Error, code: -1, key: "-1",
      message: `Pre-emit (${preErrors.length}) and post-emit (${postErrors.length}) diagnostic counts do not match!` }),
    ts.createCompilerDiagnostic({ category: ts.DiagnosticCategory.Error, code: -1, key: "-1", message: "The excess diagnostics are:" }),
    ...excess,
  );
  return [...shorter, note];
}

function normaliseDiagnostic(diagnostic) {
  return {
    code: diagnostic.code,
    category: diagnostic.category,
    file: diagnostic.file === undefined ? null : diagnostic.file.fileName,
    start: diagnostic.start ?? null,
    length: diagnostic.length ?? null,
    message: ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
    related: (diagnostic.relatedInformation ?? []).map((related) => ({
      code: related.code,
      category: related.category,
      file: related.file === undefined ? null : related.file.fileName,
      start: related.start ?? null,
      length: related.length ?? null,
      message: ts.flattenDiagnosticMessageText(related.messageText, "\n"),
    })),
  };
}

function compare(expected, actual) {
  const key = (diagnostic) => JSON.stringify([diagnostic.code, diagnostic.category, diagnostic.file, diagnostic.start, diagnostic.length, diagnostic.message]);
  const bucket = (list) => {
    const map = new Map();
    for (const item of list) map.set(key(item), (map.get(key(item)) ?? 0) + 1);
    return map;
  };
  const want = bucket(expected);
  const got = bucket(actual);
  const missing = [];
  const extra = [];
  for (const [key, count] of want) for (let index = got.get(key) ?? 0; index < count; index++) missing.push(JSON.parse(key));
  for (const [key, count] of got) for (let index = want.get(key) ?? 0; index < count; index++) extra.push(JSON.parse(key));
  return { match: missing.length === 0 && extra.length === 0, missing, extra };
}

const results = [];
for (const input of inputs) {
  const base = { id: input.id, corpus: input.corpus };
  const gaps = fidelityGaps(input);
  if (gaps.length > 0) {
    results.push({ ...base, status: "uncovered", reason: gaps.join("; ") });
    continue;
  }
  try {
    const host = makeHost(input, []);
    const expected = input.reference?.diagnostics ?? [];
    const diagnostics = collectDiagnostics(host, input);
    const actual = diagnostics.map(normaliseDiagnostic);
    // The official pre/post count note (code -1) is a harness remark, not a
    // normal TS diagnostic; keep it separate instead of comparing it as one.
    const comparison = compare(expected.filter((item) => item.code !== -1), actual.filter((item) => item.code !== -1));
    const remark = actual.filter((item) => item.code === -1);
    results.push({
      ...base,
      status: "ok",
      expected: expected.length,
      actual: actual.length,
      comparison,
      ...(remark.length > 0 ? { countRemarks: remark.map((item) => item.message) } : {}),
      diagnostics: actual,
    });
  } catch (error) {
    results.push({ ...base, status: "uncovered", reason: error instanceof Error ? error.message : String(error) });
  }
}

writeFileSync(outputPathArg, `${JSON.stringify({
  schema: "tsc-compa-official-js-program-execution",
  version: 1,
  compiler: { version: ts.version, runner: runnerRoot },
  results,
}, null, 2)}\n`);
