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

const SGR = /\x1b\[[0-9;]*m/g;
const ESCAPE = /\x1b/;
const PRIMARY = /^(.+?):(\d+):(\d+) - (error|warning|suggestion|message) TS(\d+): ?(.*)$/;
const UNPOSITIONED = /^(error|warning|suggestion|message) TS(\d+): ?(.*)$/;
const RELATED = /^ {2}(.+?):(\d+):(\d+) - (.*)$/;
const RELATED_RAW = /^ {2}\x1b\[96m(.+?)\x1b\[0m:\x1b\[93m(\d+)\x1b\[0m:\x1b\[93m(\d+)\x1b\[0m - (.*)$/;
const ELIDED_GUTTER = /^\s*\.\.\.$/;
const GUTTER = /^(\s*)(\d+) (.*)$/;
const SQUIGGLE = /^\s*[~^]+\s*$/;
const FOUND = /^Found (\d+) errors?\b.*$/;
const TABLE_HEADER = /^Errors {2}Files$/;
const TABLE_ROW = /^\s+(\d+) {2}(.+)$/;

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
}

/**
 * Parse one complete pretty diagnostic stream. `text` is the exact captured
 * or candidate stdout+stderr; SGR codes are used only for structural
 * recognition and are not returned in any field.
 */
export function parsePrettyDiagnostics(text: string): PrettyParseOutcome {
  if (text.length === 0) return fail("empty output is not a pretty diagnostic stream");
  if (text.includes("\r")) return fail("output contains carriage returns; exact line semantics are not established");
  if (ESCAPE.test(text) && !/\x1b\[[0-9;]*m/.test(text)) return fail("output contains a non-SGR escape sequence");

  const rawLines = text.split("\n");
  const stripped = rawLines.map(stripSgr);
  const diagnostics: Diagnostic[] = [];
  const blocks: string[] = [];
  let current: Current | null = null;
  let headers = 0;
  let relatedCount = 0;
  let errors = 0;
  let summaryCount: number | undefined;
  let inSummary = false;
  let sawTableHeader = false;
  const tableRows: { count: number; file: string }[] = [];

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

    if (inSummary) {
      if (TABLE_HEADER.test(line)) {
        if (sawTableHeader) return fail("duplicate error table header");
        sawTableHeader = true;
        continue;
      }
      if (sawTableHeader) {
        const row = TABLE_ROW.exec(line);
        if (row !== null) {
          tableRows.push({ count: Number(row[1]), file: row[2]!.replace(/:\d+$/, "") });
          continue;
        }
      }
      return fail(`unclassified line after error summary at line ${index + 1}: ${preview(line)}`);
    }

    const primary = PRIMARY.exec(line);
    if (primary !== null) {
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
      };
      continue;
    }

    const bare = UNPOSITIONED.exec(line);
    if (bare !== null) {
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

    const found = FOUND.exec(line);
    if (found !== null) {
      if (summaryCount !== undefined) return fail("duplicate error summary");
      flush();
      summaryCount = Number(found[1]);
      inSummary = true;
      continue;
    }

    if (current !== null) {
      // A related location is recognized only through its cyan SGR styling.
      // Otherwise message-chain lines may look identical after an
      // unpositioned diagnostic.
      const relation = RELATED_RAW.test(rawLines[index]!) ? RELATED.exec(line) : null;
      if (relation !== null) {
        const message = relation[4]!;
        current.diagnostic.related = [
          ...(current.diagnostic.related ?? []),
          { file: relation[1]!, line: Number(relation[2]) - 1, col: Number(relation[3]) - 1, message },
        ];
        current.lines.push(`  ${relation[1]}:${relation[2]}:${relation[3]} - ${message}`);
        relatedCount++;
        current.phase = "related-message";
        continue;
      }
      const gutter = GUTTER.exec(line);
      if (gutter !== null && index + 1 < stripped.length && SQUIGGLE.test(stripped[index + 1]!)) {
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
      if (ELIDED_GUTTER.test(line)) {
        if (current.phase !== "snippet" && current.phase !== "related-snippet") {
          return fail(`elided source line outside a snippet at line ${index + 1}`);
        }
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
  flush();

  if (headers === 0) return fail("output contains no positioned or unpositioned diagnostic header");
  if (diagnostics.length !== headers) return fail("parser did not preserve every diagnostic header");
  if (summaryCount !== undefined && summaryCount !== errors) {
    return fail(`error summary count ${summaryCount} does not match ${errors} parsed error diagnostics`);
  }
  if (sawTableHeader) {
    if (summaryCount === undefined) return fail("error table appears without an error summary");
    // The table lists file-specific errors only; global/unpositioned errors
    // are counted in the summary but intentionally have no row.
    const parsedByFile = new Map<string, number>();
    for (const diagnostic of diagnostics) {
      if (diagnostic.category !== 1 || diagnostic.file === undefined) continue;
      parsedByFile.set(diagnostic.file, (parsedByFile.get(diagnostic.file) ?? 0) + 1);
    }
    const tableTotal = tableRows.reduce((sum, row) => sum + row.count, 0);
    const positionedErrors = [...parsedByFile.values()].reduce((sum, count) => sum + count, 0);
    if (tableTotal !== positionedErrors) return fail(`error table total ${tableTotal} does not match ${positionedErrors} positioned errors`);
    if (tableRows.length !== parsedByFile.size) return fail("error table does not cover exactly the files with errors");
    for (const row of tableRows) {
      if (parsedByFile.get(row.file) !== row.count) return fail(`error table count for ${row.file} does not match parsed diagnostics`);
    }
  }

  return { status: "ok", diagnostics, rendered: blocks.join("\n"), headers, related: relatedCount, errors };
}
