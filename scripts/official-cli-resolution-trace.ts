import { posix } from "node:path";

export interface ResolutionTrace {
  module: string;
  from: string;
  resolved: string | null;
  packageId?: string;
  lines: readonly string[];
}

const begin = /^======== Resolving module '([^'\r\n]+)' from '([^'\r\n]+)'\. ========$/;
const success = /^======== Module name '([^'\r\n]+)' was successfully resolved to '([^'\r\n]+)'(?: with Package ID '([^'\r\n]+)')?\. ========$/;
const unresolved = /^======== Module name '([^'\r\n]+)' was not resolved\. ========$/;
const effects = [
  /^Module resolution kind is not specified, using '[^']+'\.$/,
  /^Explicitly specified module resolution kind: '[^']+'\.$/,
  /^Resolving in (?:CJS|ESM) mode with conditions '[^']+'(?:, '[^']+')*\.$/,
  /^'paths' option is specified, looking for a pattern to match module name '[^']+'\.$/,
  /^Module name '[^']+', matched pattern '[^']+'\.$/,
  /^Trying substitution '[^']+', candidate module location: '[^']+'\.$/,
  /^Loading module (?:as file \/ folder, candidate module location '[^']+'|'[^']+' from '[^']+' folder), target file types: (?:TypeScript|JavaScript|Declaration|JSON)(?:, (?:TypeScript|JavaScript|Declaration|JSON))*\.$/,
  /^Searching all ancestor node_modules directories for (?:preferred|fallback) extensions: (?:TypeScript|JavaScript|Declaration|JSON)(?:, (?:TypeScript|JavaScript|Declaration|JSON))*\.$/,
  /^File '[^']+' (?:does not exist(?: according to earlier cached lookups)?|exists according to earlier cached lookups|exists - use it as a name resolution result)\.$/,
  /^Found 'package\.json' at '[^']+'\.$/,
  /^Directory '[^']+' does not exist, skipping all lookups in it\.$/,
  /^'package\.json' (?:does not have a '[^']+' field|has a '[^']+' field|has '[^']+' field '[^']+' that references '[^']+')\.$/,
  /^Found peerDependency '[^']+' with '[^']+' version\.$/,
  /^Resolving real path for '[^']+', result '[^']+'\.$/,
  /^Using compiler options of project reference redirect '[^']+'\.$/,
  /^File name '[^']+' has a '[^']+' extension - stripping it\.$/,
  /^(?:Entering|Exiting) conditional exports\.$/,
  /^Matched 'exports' condition '[^']+'\.$/,
  /^Using 'exports' subpath '[^']+' with target '[^']+'\.$/,
  /^Resolved under condition '[^']+'\.$/,
];

/** Read complete module-resolution blocks from the supplied cursor.
 * Keep diagnostics and unknown output untouched. */
export function separateCliResolutionTrace(lines: readonly string[], root: string, knownFile?: (absolute: string, role: "from" | "resolved", module: string) => boolean):
  { status: "ok"; next: number; traces: ResolutionTrace[] } | { status: "uncovered"; reason: string } {
  const traces: ResolutionTrace[] = [];
  const within = (path: string, role: "from" | "resolved", module: string) =>
    path.startsWith(`${root}/`) && posix.normalize(path) === path && (knownFile?.(path, role, module) ?? true);
  const safe = (line: string) => !/[\x00-\x1f\x7f]/.test(line) && !/\b(?:error|warning|suggestion|message) TS\d+:/i.test(line);
  const gap = (reason: string) => ({ status: "uncovered" as const, reason: `traceResolution: ${reason}` });
  let cursor = 0;
  while (lines[cursor]?.startsWith("======== Resolving module")) {
    const start = cursor;
    const open = begin.exec(lines[cursor++]!);
    if (!open || !safe(open[0]) || !within(open[2]!, "from", open[1]!)) return gap(`invalid opening frame at line ${start + 1}`);
    while (cursor < lines.length && !lines[cursor]!.startsWith("========")) {
      const line = lines[cursor++]!;
      if (!safe(line) || !effects.some((pattern) => pattern.test(line))) return gap(`unclassified line ${cursor} in trace`);
    }
    const line = lines[cursor] ?? "";
    const closed = success.exec(line);
    const notFound = unresolved.exec(line);
    if ((closed ?? notFound)?.[1] !== open[1] || !safe(line) || (closed && !within(closed[2]!, "resolved", open[1]!))) {
      return gap(`invalid or missing closing frame for line ${start + 1}`);
    }
    cursor++;
    traces.push({ module: open[1]!, from: posix.relative(root, open[2]!), resolved: closed ? posix.relative(root, closed[2]!) : null,
      ...(closed?.[3] === undefined ? {} : { packageId: closed[3] }), lines: lines.slice(start, cursor) });
  }
  return { status: "ok", next: cursor, traces };
}
