// The published CLI prints these sections from listFiles in emit.go. A path
// is only evidence if it names a captured input, an observed output or a
// declaration library in an official Program receipt.
import { posix } from "node:path";

export interface BuildOutputPaths {
  root: string;
  cwd: string;
  files: ReadonlySet<string>;
  emitted: ReadonlySet<string>;
  libraryRoot: string;
  libraries: ReadonlySet<string>;
  bundledNames?: ReadonlySet<string>;
  links?: ReadonlyMap<string, string>;
}

export interface BuildFileObservation {
  kind: "source" | "emitted" | "explain";
  file: string;
  reasons?: string[];
}

const explanation = [
  /^Library '[^']+' specified in compilerOptions$/,
  /^Library referenced via '[^']+' from file '[^']+'$/,
  /^File redirects to file '[^']+'$/,
  /^Default library for target '[^']+'$/,
  /^Imported via (?:'[^']+'|"[^"]+") from file '[^']+'(?: with packageId '[^']+')?$/,
  /^Matched by default include pattern '\*\*\/\*'$/,
  /^Matched by include pattern '[^']+' in '[^']+'$/,
  /^Part of 'files' list in tsconfig\.json$/,
  /^File is output of project reference source '[^']+'$/,
  /^File is ECMAScript module because '[^']+' has field "type" with value "module"$/,
];
const diagnosticMarker = /\b(?:error|warning|suggestion|message) TS\d+:/i;

export function buildFileIdentity(raw: string, paths: BuildOutputPaths, emitted = false): string | undefined {
  if (!raw || raw.trim() !== raw || /[\\\x00-\x1f\x7f]/.test(raw) || diagnosticMarker.test(raw)) return;
  const absolute = posix.resolve(paths.cwd, raw);
  const relative = posix.relative(paths.root, absolute);
  if ((emitted ? paths.emitted : paths.files).has(relative)) return relative;
  // A preserveSymlinks trace names the alias, not the destination. Recover
  // identity only through known links and known file bytes. Preserve that
  // alias in the result; it must not compare equal to a realpath outcome.
  if (!emitted && paths.links) {
    const seen = new Set<string>();
    let target = relative;
    for (;;) {
      if (target === ".." || target.startsWith("../") || seen.has(target)) break;
      seen.add(target);
      const parts = target.split("/");
      let i = 1;
      while (i <= parts.length && !paths.links.has(parts.slice(0, i).join("/"))) i++;
      if (i > parts.length) break;
      const alias = parts.slice(0, i).join("/");
      target = posix.normalize(posix.join(posix.dirname(alias), paths.links.get(alias)!, ...parts.slice(i)));
      if (paths.files.has(target)) return relative;
      if (seen.size > paths.links.size) break;
    }
  }
  const lib = posix.relative(paths.libraryRoot, absolute);
  if (!emitted && paths.libraries.has(lib)) return `@official-lib/${lib}`;
}

/** Library replacements resolve from a synthetic filename derived by the
 * compiler, not an actual source. Check the bundled name, requested package
 * and project directory (fileloader.go), not just the synthetic prefix. */
export function buildTraceIdentity(absolute: string, role: "from" | "resolved", module: string, paths: BuildOutputPaths): boolean {
  if (buildFileIdentity(absolute, paths) !== undefined) return true;
  if (role !== "from") return false;
  const synthetic = /^__lib_node_modules_lookup_(lib(?:\.[a-z0-9-]+)+\.d\.ts)__\.ts$/.exec(posix.basename(absolute));
  if (!synthetic || !paths.bundledNames?.has(synthetic[1]!)) return false;
  const [name, ...parts] = synthetic[1]!.slice(4, -5).split(".");
  if (module !== `@typescript/lib-${name}${parts.length === 0 ? "" : `/${parts.join("-")}`}`) return false;
  return paths.files.has(posix.relative(paths.root, posix.join(posix.dirname(absolute), "tsconfig.json")));
}

// Explain rows are file names followed by exact, three-space reasons. A
// diagnostic continuation uses indentation too: require a real, unindented
// file row as well, and never consume a TS diagnostic inside a file block.
export function readBuildFileOutput(lines: readonly string[], at: number, paths: BuildOutputPaths):
  { next: number; observation: BuildFileObservation } | { gap: string } | undefined {
  const raw = lines[at]!;
  const emitted = raw.startsWith("TSFILE: ");
  const file = buildFileIdentity(emitted ? raw.slice("TSFILE: ".length) : raw, paths, emitted);
  if (file === undefined) return emitted ? { gap: `unverified emitted file at line ${at + 1}` } : undefined;
  if (emitted) return { next: at + 1, observation: { kind: "emitted", file } };
  if (!lines[at + 1]?.startsWith("   ")) {
    // ListFiles prints an absolute path; ExplainFiles prints a relative path.
    return raw.startsWith("/") ? { next: at + 1, observation: { kind: "source", file } } : undefined;
  }
  const reasons: string[] = [];
  let cursor = at + 1;
  while (lines[cursor]?.startsWith("   ")) {
    const reason = lines[cursor++]!.slice(3);
    if (diagnosticMarker.test(reason) || !explanation.some((pattern) => pattern.test(reason))) {
      return { gap: `unrecognized file explanation at line ${cursor}` };
    }
    reasons.push(reason);
  }
  return { next: cursor, observation: { kind: "explain", file, reasons } };
}
