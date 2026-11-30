import { posix } from "node:path";
import { createHash } from "node:crypto";
import { separateCliResolutionTrace, type ResolutionTrace } from "./official-cli-resolution-trace.ts";
const sha256 = (value: string): string => createHash("sha256").update(value).digest("hex");

interface ExplainFilesOptions {
  cwd: string;
  root: string;
  files: readonly string[];
  libraryDirectory: string;
  libraries: readonly string[];
}

export interface ExplainFilesEvidence {
  diagnosticText: string;
  traces: readonly ResolutionTrace[];
  /** Stable file identities, with the actual reason text kept separately. */
  files: readonly { file: string; reasons: readonly string[] }[];
  sha256: string;
}

// Exact English output families observed in these pinned public CLI cases.
// Do not classify arbitrary indented prose as explain output.
const reasons = [
  /^Library '[^'\r\n]+' specified in compilerOptions$/,
  /^File redirects to file '[^'\r\n]+'$/,
  /^Default library for target '[^'\r\n]+'$/,
  /^Imported via (?:'[^'\r\n]+'|"[^"\r\n]+") from file '[^'\r\n]+'(?: with packageId '[^'\r\n]+')?$/,
  /^Matched by default include pattern '\*\*\/\*'$/,
  /^Matched by include pattern '[^'\r\n]+' in '[^'\r\n]+'$/,
  /^Part of 'files' list in tsconfig\.json$/,
  /^File is output of project reference source '[^'\r\n]+'$/,
];
const summary = /^Found \d+ errors?(?:\.| in )/;
const diagnostic = /(?:\berror|\bwarning|\bmessage|\bsuggestion)\s+TS\d+:/i;
const sgr = /\x1b\[[0-9;]*m/g;

/** Separate only a contiguous verified file list, after diagnostics and before
 * the summary. Any unknown trace, file or reason stays visible to the caller. */
export function separateExplainFiles(output: string, options: ExplainFilesOptions):
  { status: "ok"; evidence: ExplainFilesEvidence } | { status: "uncovered"; reason: string } {
  const gap = (reason: string) => ({ status: "uncovered" as const, reason: `explainFiles: ${reason}` });
  const rawLines = output.split(/\r?\n/);
  const trace = separateCliResolutionTrace(rawLines, options.root);
  if (trace.status !== "ok") return trace;
  const lines = rawLines.slice(trace.next);
  const project = new Set(options.files.map((file) => posix.join(options.root, file)));
  const libraries = new Set(options.libraries.map((file) => posix.join(options.libraryDirectory, file)));
  function classifyPath(raw: string): string | undefined {
    if (!raw || raw.trim() !== raw || /[\x00-\x1f\x7f]/.test(raw)) return;
    const absolute = posix.resolve(options.cwd, raw);
    if (project.has(absolute)) return posix.relative(options.root, absolute);
    if (libraries.has(absolute)) return `@official-lib/${posix.basename(absolute)}`;
  }
  const first = lines.findIndex((line, index) => classifyPath(line) !== undefined && lines[index + 1]?.startsWith("   "));
  if (first < 0) return gap("no verified file explanation section");
  const seen = new Set<string>();
  const files: { file: string; reasons: string[] }[] = [];
  let cursor = first;
  while (cursor < lines.length && lines[cursor]!.trim() && !summary.test(lines[cursor]!.replace(sgr, ""))) {
    const file = classifyPath(lines[cursor++]!);
    if (!file || seen.has(file)) return gap("unknown or repeated path in the file explanation section");
    seen.add(file);
    const explanation: string[] = [];
    while (lines[cursor]?.startsWith("   ")) {
      const line = lines[cursor++]!.slice(3);
      if (diagnostic.test(line) || !reasons.some((pattern) => pattern.test(line))) return gap("unrecognized file explanation reason");
      explanation.push(line);
    }
    if (explanation.length === 0) return gap("file without an inclusion reason");
    files.push({ file, reasons: explanation });
  }
  // Keep the summary intact for the diagnostic parser's independent count check.
  const diagnosticText = [...lines.slice(0, first), ...lines.slice(cursor)].join("\n");
  const canonical = JSON.stringify(files.map(({ file, reasons }) => [file, reasons]));
  return { status: "ok", evidence: { diagnosticText, files, traces: trace.traces, sha256: sha256(canonical) } };
}

export { compareFileExplanation as compareExplainFilesEvidence } from "../src/file-explanation.ts";
