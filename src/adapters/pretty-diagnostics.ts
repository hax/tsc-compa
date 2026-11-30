// Faithful parser for the pinned TypeScript CLI's pretty (ANSI) diagnostic
// output. Pretty output is the CLI's default when stdout is not a terminal; a
// caller that preserves the captured argv cannot force `--pretty false`.
//
// The parser is deliberately strict. It recognizes exactly the structural
// pieces emitted by the pinned runner's diagnostic writer:
// - primary and unpositioned diagnostic headers;
// - message-chain continuation lines;
// - source snippets (gutter + squiggle pairs);
// - related-information headers and their snippets;
// - the error summary and its per-file table.
//
// Any other non-empty line is a rejection. In particular, trace/explain
// output is not silently discarded, and a non-empty output containing only
// summary lines is not evidence of zero diagnostics. Raw stdout bytes are
// never normalized or rewritten here; callers keep them as `rawOutput`.

import type { Diagnostic, Severity } from "../types.ts";
import { isAbsolute, resolve } from "node:path";
import { caseRelativePath } from "./plain-diagnostics.ts";

const SGR = /\x1b\[[0-9;]*m/g;
const ESCAPE = /\x1b/;
const PRIMARY = /^(.+?):(\d+):(\d+) - (error|warning|suggestion|message) TS(\d+): ?(.*)$/;
const UNPOSITIONED = /^(error|warning|suggestion|message) TS(\d+): ?(.*)$/;
const RELATED = /^ {2}(.+?):(\d+):(\d+) - (.*)$/;
const RELATED_RAW = /^ {2}\x1b\[96m(.+?)\x1b\[0m:\x1b\[93m(\d+)\x1b\[0m:\x1b\[93m(\d+)\x1b\[0m - (.*)$/;
const JS_RELATED_RAW = /^ {2}\x1b\[96m(.+?)\x1b\[0m:\x1b\[93m(\d+)\x1b\[0m:\x1b\[93m(\d+)\x1b\[0m$/;
const ELIDED_GUTTER = /^( *)\x1b\[7m *\.\.\.\x1b\[0m $/;
const GUTTER = /^( *)\x1b\[7m( *)(\d+)\x1b\[0m .*$/;
const SQUIGGLE = /^( *)\x1b\[7m( +)\x1b\[0m \x1b\[(?:9[0-7])m *~*\x1b\[0m$/;
const FOUND_BARE = /^Found (1 error|[2-9]\d* errors|1\d+ errors)\.$/;
const FOUND_SINGLE = /^Found 1 error in (.+)\x1b\[90m:(\d+)\x1b\[0m$/;
const FOUND_SAME = /^Found (\d+) errors in the same file, starting at: (.+)\x1b\[90m:(\d+)\x1b\[0m$/;
const FOUND_MULTI = /^Found (\d+) errors in (\d+) files\.$/;
const TABLE_HEADER = /^ *Errors {2}Files$/;
const TABLE_ROW = /^ +(\d+) {2}(.+)\x1b\[90m:(\d+)\x1b\[0m$/;

const CATEGORY: Record<string, number> = { warning: 0, error: 1, suggestion: 2, message: 3 };

export interface PrettyParseResult {
  status: "ok";
  /** Primary diagnostics in output order; related information is attached, not counted. */
  diagnostics: Diagnostic[];
  /** Diagnostic summary stream: primary headers + continuations + related lines. */
  rendered: string;
  /** Primary + unpositioned headers. */
  headers: number;
  /** Related-information entries attached to primary diagnostics. */
  related: number;
  /** Error-category diagnostics, used to cross-check the summary count. */
  errors: number;
}

export type PrettyParseOutcome = PrettyParseResult | { status: "unsupported"; reason: string };

function fail(reason: string): { status: "unsupported"; reason: string } {
  return { status: "unsupported", reason };
}

function stripSgr(raw: string): string {
  return raw.replace(SGR, "");
}

function categoryOf(kind: string): number {
  return CATEGORY[kind]!;
}

function severityOf(kind: string): Severity | undefined {
  return kind === "error" || kind === "warning" ? kind : undefined;
}

function preview(line: string): string {
  return JSON.stringify(line.length > 120 ? `${line.slice(0, 117)}...` : line);
}

interface Current {
  diagnostic: Diagnostic;
  lines: string[];
  /** Structural phase; unrelated indented output must not pass as a continuation. */
  phase: "message" | "snippet" | "related-message" | "related-snippet";
  snippet?: { first: number; last?: number; elided?: boolean };
  legacyRelatedPending?: boolean;
}

type ErrorSummary = { count: number; files: number; first?: { file: string; line: number } };

function errorSummary(raw: string): ErrorSummary | undefined {
  const bare = FOUND_BARE.exec(raw);
  if (bare !== null) return { count: Number(bare[1]!.split(" ")[0]), files: 0 };
  const single = FOUND_SINGLE.exec(raw);
  if (single !== null) return { count: 1, files: 1, first: { file: single[1]!, line: Number(single[2]) } };
  const same = FOUND_SAME.exec(raw);
  if (same !== null && Number(same[1]) > 1) return { count: Number(same[1]), files: 1, first: { file: same[2]!, line: Number(same[3]) } };
  const multi = FOUND_MULTI.exec(raw);
  if (multi !== null && Number(multi[2]) > 1) return { count: Number(multi[1]), files: Number(multi[2]) };
  return undefined;
}

/**
 * Parse one complete pretty diagnostic stream. `text` is the exact captured
 * or candidate stdout+stderr; SGR codes are used only for structural
 * recognition and are not returned in any field.
 */
export function parsePrettyDiagnostics(text: string, options: { legacyJsRelated?: boolean } = {}): PrettyParseOutcome {
  if (text.length === 0) return fail("empty output is not a pretty diagnostic stream");
  if (text.includes("\r")) return fail("output contains carriage returns; exact line semantics are not established");
  if (ESCAPE.test(stripSgr(text))) return fail("output contains a non-SGR escape sequence");

  const rawLines = text.split("\n");
  const stripped = rawLines.map(stripSgr);
  const diagnostics: Diagnostic[] = [];
  const blocks: string[] = [];
  let current: Current | null = null;
  let headers = 0;
  let relatedCount = 0;
  let errors = 0;
  let summary: ErrorSummary | undefined;
  let sawTableHeader = false;
  const tableRows = new Map<string, { count: number; line: number }>();

  const incompleteSnippet = (): boolean => current?.legacyRelatedPending === true || (current?.snippet !== undefined && current.snippet.last === undefined);
  const flush = (): void => {
    if (current === null) return;
    current.diagnostic.fullText = current.lines.join("\n");
    diagnostics.push(current.diagnostic);
    blocks.push(current.diagnostic.fullText);
    current = null;
  };

  for (let index = 0; index < stripped.length; index++) {
    const line = stripped[index]!;
    if (line.length === 0) continue;

    if (summary !== undefined) {
      if (TABLE_HEADER.test(line)) {
        if (sawTableHeader) return fail("duplicate error table header");
        sawTableHeader = true;
        continue;
      }
      if (sawTableHeader) {
        const row = TABLE_ROW.exec(rawLines[index]!);
        if (row !== null) {
          if (tableRows.has(row[2]!)) return fail(`duplicate error table row for ${row[2]}`);
          tableRows.set(row[2]!, { count: Number(row[1]), line: Number(row[3]) });
          continue;
        }
      }
      return fail(`unclassified line after error summary at line ${index + 1}: ${preview(line)}`);
    }

    const primary = PRIMARY.exec(line);
    if (primary !== null) {
      if (incompleteSnippet()) return fail(`missing source snippet before line ${index + 1}`);
      flush();
      headers++;
      const kind = primary[4]!;
      if (kind === "error") errors++;
      const message = primary[6]!.length > 0 ? primary[6]! : undefined;
      const diagnostic: Diagnostic = {
        file: primary[1]!,
        line: Number(primary[2]) - 1,
        col: Number(primary[3]) - 1,
        code: Number(primary[5]),
        category: categoryOf(kind),
        ...(severityOf(kind) === undefined ? {} : { severity: severityOf(kind) }),
        ...(message === undefined ? {} : { message }),
      };
      current = {
        diagnostic,
        lines: [`${primary[1]}(${primary[2]},${primary[3]}): ${kind} TS${primary[5]}:${message === undefined ? "" : ` ${message}`}`],
        phase: "message",
        // The pinned writer intentionally omits source context for TS1490.
        ...(Number(primary[5]) === 1490 ? {} : { snippet: { first: Number(primary[2]) } }),
      };
      continue;
    }

    const bare = UNPOSITIONED.exec(line);
    if (bare !== null) {
      if (incompleteSnippet()) return fail(`missing source snippet before line ${index + 1}`);
      flush();
      headers++;
      const kind = bare[1]!;
      if (kind === "error") errors++;
      const message = bare[3]!.length > 0 ? bare[3]! : undefined;
      const diagnostic: Diagnostic = {
        location: null,
        code: Number(bare[2]),
        category: categoryOf(kind),
        ...(severityOf(kind) === undefined ? {} : { severity: severityOf(kind) }),
        ...(message === undefined ? {} : { message }),
      };
      current = { diagnostic, lines: [line], phase: "message" };
      continue;
    }

    const found = errorSummary(rawLines[index]!);
    if (found !== undefined) {
      if (incompleteSnippet()) return fail(`missing source snippet before line ${index + 1}`);
      flush();
      summary = found;
      continue;
    }

    if (current !== null) {
      // A related location is recognized only through its cyan SGR styling.
      // Otherwise message-chain lines may look identical after an
      // unpositioned diagnostic.
      const jsRelation = options.legacyJsRelated === true ? JS_RELATED_RAW.exec(rawLines[index]!) : null;
      const relation = jsRelation ?? (RELATED_RAW.test(rawLines[index]!) ? RELATED.exec(line) : null);
      if (relation !== null) {
        if (incompleteSnippet()) return fail(`missing source snippet before related line ${index + 1}`);
        const message = relation[4] ?? "";
        current.diagnostic.related = [
          ...(current.diagnostic.related ?? []),
          { file: relation[1]!, line: Number(relation[2]) - 1, col: Number(relation[3]) - 1, message },
        ];
        current.lines.push(`  ${relation[1]}:${relation[2]}:${relation[3]}${jsRelation === null ? ` - ${message}` : ""}`);
        current.legacyRelatedPending = jsRelation !== null;
        relatedCount++;
        current.phase = "related-message";
        current.snippet = { first: Number(relation[2]) };
        continue;
      }
      const gutter = GUTTER.exec(rawLines[index]!);
      if (gutter !== null) {
        const marker = SQUIGGLE.exec(rawLines[index + 1] ?? "");
        const snippet = current.snippet;
        const lineNumber = Number(gutter[3]);
        const indent = current.phase.startsWith("related-") ? "    " : "";
        if (marker === null || snippet === undefined || gutter[1] !== indent || marker[1] !== indent ||
            marker[2]!.length !== gutter[2]!.length + gutter[3]!.length ||
            (snippet.last === undefined ? lineNumber !== snippet.first : snippet.elided ? lineNumber <= snippet.last + 1 : lineNumber !== snippet.last + 1)) {
          return fail(`invalid source gutter or squiggle at line ${index + 1}`);
        }
        snippet.last = lineNumber;
        snippet.elided = false;
        // The source snippet is presentation context, not a diagnostic line.
        // Consume the gutter and its squiggle; multi-line spans repeat this pair.
        if (current.phase === "message") current.phase = "snippet";
        else if (current.phase === "related-message") current.phase = "related-snippet";
        else if (current.phase !== "snippet" && current.phase !== "related-snippet") {
          return fail(`source snippet after a previous snippet at line ${index + 1}`);
        }
        index++;
        continue;
      }
      if (ELIDED_GUTTER.test(rawLines[index]!)) {
        if (current.snippet?.last === undefined || current.snippet.elided ||
            (current.phase !== "snippet" && current.phase !== "related-snippet") || !GUTTER.test(rawLines[index + 1] ?? "")) {
          return fail(`elided source line outside a snippet at line ${index + 1}`);
        }
        current.snippet.elided = true;
        continue;
      }
      if (current.legacyRelatedPending && current.phase === "related-snippet" && /^ {4}\S/.test(line) && !/\bTS\d+:/.test(line)) {
        current.diagnostic.related!.at(-1)!.message = line.slice(4);
        current.legacyRelatedPending = false;
        current.lines.push(line);
        continue;
      }
      if (/^\s+/.test(line)) {
        // Flattened message-chain/explanation continuation is legal only before
        // the source snippet. Indented trace/log noise after a snippet is not.
        if (current.phase !== "message" && current.phase !== "related-message") {
          return fail(`indented output after a source snippet at line ${index + 1}: ${preview(line)}`);
        }
        // Preserve exact indentation and text, but not ANSI styling.
        current.lines.push(line);
        continue;
      }
    }

    return fail(`unclassified output at line ${index + 1}: ${preview(line)}`);
  }
  if (incompleteSnippet()) return fail("output ends before the diagnostic source snippet");
  flush();

  if (headers === 0) return fail("output contains no positioned or unpositioned diagnostic header");
  if (diagnostics.length !== headers) return fail("parser did not preserve every diagnostic header");
  if (summary !== undefined) {
    if (summary.count !== errors) return fail(`error summary count ${summary.count} does not match ${errors} parsed error diagnostics`);
    const parsedByFile = new Map<string, { count: number; line: number }>();
    for (const diagnostic of diagnostics) {
      if (diagnostic.category !== 1 || diagnostic.file === undefined) continue;
      const prior = parsedByFile.get(diagnostic.file);
      parsedByFile.set(diagnostic.file, { count: (prior?.count ?? 0) + 1, line: prior?.line ?? diagnostic.line! + 1 });
    }
    if (parsedByFile.size !== summary.files || (summary.files > 1) !== sawTableHeader) return fail("error summary does not describe the parsed files");
    if (summary.first !== undefined && parsedByFile.get(summary.first.file)?.line !== summary.first.line) {
      return fail("error summary location does not match the first diagnostic in its file");
    }
    if (sawTableHeader) {
      if (tableRows.size !== parsedByFile.size) return fail("error table does not cover exactly the files with errors");
      for (const [file, row] of tableRows) {
        const expected = parsedByFile.get(file);
        if (expected?.count !== row.count || expected.line !== row.line) return fail(`error table row for ${file} does not match parsed diagnostics`);
      }
    }
  }

  return { status: "ok", diagnostics, rendered: blocks.join("\n"), headers, related: relatedCount, errors };
}

// Both sides normalize exactly the same path fields/text. A path mentioned in
// prose can be unrelated to the project, and is preserved rather than guessed.
const ABSOLUTE_POSIX_TOKEN = /(?<![\p{L}\p{N}_.@+~\-/\\:])\/(?:[\p{L}\p{N}_.@+~-]+\/)*[\p{L}\p{N}_.@+~-]+/gu;
export function normalizeProjectDiagnosticText(root: string, value: string): string {
  return value.replace(ABSOLUTE_POSIX_TOKEN, (token) => {
    const path = token.replace(/\.+$/, "");
    return path === root ? `.${token.slice(path.length)}` : `${caseRelativePath(root, path) ?? path}${token.slice(path.length)}`;
  });
}

export function parseProjectPrettyDiagnostics(root: string, cwd: string, text: string): PrettyParseOutcome {
  const parsed = parsePrettyDiagnostics(text);
  if (parsed.status !== "ok") return parsed;
  const mapLocation = (file: string) => caseRelativePath(root, isAbsolute(file) ? file : resolve(cwd, file));
  const mapText = (value: string) => normalizeProjectDiagnosticText(root, value);
  const diagnostics: Diagnostic[] = [];
  for (const diagnostic of parsed.diagnostics) {
    const file = diagnostic.file === undefined ? undefined : mapLocation(diagnostic.file);
    if (diagnostic.file !== undefined && file === undefined) return fail(`diagnostic header is outside the project: ${diagnostic.file}`);
    const related = diagnostic.related?.map((entry) => ({ ...entry, message: mapText(entry.message),
      ...(entry.file === undefined ? {} : { file: mapLocation(entry.file) ?? entry.file }) }));
    const lines = diagnostic.fullText!.split("\n").map((line) => {
      const loc = RELATED.exec(line);
      return loc === null ? mapText(line) : `  ${mapLocation(loc[1]!) ?? loc[1]}:${loc[2]}:${loc[3]} - ${mapText(loc[4]!)}`;
    });
    if (file !== undefined) lines[0] = `${file}${mapText(diagnostic.fullText!.slice(diagnostic.file!.length).split("\n", 1)[0]!)}`;
    diagnostics.push({ ...diagnostic, ...(file === undefined ? {} : { file }), ...(related === undefined ? {} : { related }),
      ...(diagnostic.message === undefined ? {} : { message: mapText(diagnostic.message) }), fullText: lines.join("\n") });
  }
  return { ...parsed, diagnostics, rendered: diagnostics.map((diagnostic) => diagnostic.fullText).join("\n") };
}
