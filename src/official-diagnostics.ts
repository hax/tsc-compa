import { parsePrettyDiagnostics } from "./adapters/pretty-diagnostics.ts";
import { formatDiagnosticHeader } from "./diagnostic.ts";
import type { Diagnostic } from "./types.ts";

const positioned = /^(.+?)\((\d+),(\d+)\):\s+(error|warning|suggestion|message)\s+TS(\d+):\s?(.*)$/;
// Old runner baselines deliberately replace built-in declaration coordinates
// with '--'. The independent structured record still carries the actual span.
const legacyLib = /^(lib[^()\r\n]*\.d\.ts)\(--,--\):\s+(error|warning|suggestion|message)\s+TS(\d+):\s?(.*)$/i;
const global = /^(error|warning|suggestion|message)\s+TS(\d+):\s?(.*)$/;
const legacyNote = /^(error) TS(-1): (Pre-emit \(\d+\) and post-emit \(\d+\) diagnostic counts do not match!.*)$/;
const categories = { warning: 0, error: 1, suggestion: 2, message: 3 } as const;

type ParseResult = { status: "ok"; diagnostics: Diagnostic[]; fullText: string } | { status: "unsupported"; reason: string };

/** The compiler runner's plaintext .errors.txt summary, before the annotated source body. */
export function readOfficialDiagnostics(text: string, mapFile: (path: string) => string = (path) => path.replaceAll("\\", "/"), options: { legacyJsPhaseNote?: boolean; legacyJsPretty?: boolean; legacyJsLibPosition?: boolean } = {}): ParseResult {
  const lines = text.replace(/^\ufeff/, "").split(/\r\n|\r|\n/);
  if (options.legacyJsPretty === true && lines[0]?.includes("\x1b[")) {
    const end = lines.findIndex((line) => line.startsWith("====") || /^!!! (?:error|warning|suggestion|message) TS\d+:/.test(line));
    if (end < 0) return { status: "unsupported", reason: "旧版带颜色的官方基线没有正文边界" };
    const parsed = parsePrettyDiagnostics(lines.slice(0, end).join("\n"), { legacyJsRelated: true });
    if (parsed.status !== "ok") return parsed;
    const diagnostics = parsed.diagnostics.map((d) => ({ ...d,
      ...(d.file === undefined ? {} : { file: mapFile(d.file) }),
      ...(d.related === undefined ? {} : { related: d.related.map((r) => ({ ...r, ...(r.file === undefined ? {} : { file: mapFile(r.file) }) })) }),
    }));
    return { status: "ok", diagnostics, fullText: parsed.rendered };
  }
  const diagnostics: Diagnostic[] = [];
  let current: Diagnostic | undefined;
  for (const line of lines) {
    if (line.startsWith("====") || /^!!! (?:error|warning|suggestion|message) TS\d+:/.test(line) ||
        (options.legacyJsPhaseNote === true && line.startsWith("!!! ") && legacyNote.test(line.slice(4)))) break;
    if (line.trim().length === 0) continue;
    const lib = options.legacyJsLibPosition === true ? legacyLib.exec(line) : null;
    const found = positioned.exec(line) ?? global.exec(line) ?? (options.legacyJsPhaseNote === true ? legacyNote.exec(line) : null);
    if (lib !== null) {
      const kind = lib[2] as keyof typeof categories;
      current = { file: mapFile(lib[1]!), code: Number(lib[3]), category: categories[kind],
        ...(kind === "error" || kind === "warning" ? { severity: kind } : {}), message: lib[4]!, raw: line, fullText: line };
      diagnostics.push(current);
    } else if (found !== null) {
      const hasPosition = found.length === 7;
      const kind = found[hasPosition ? 4 : 1] as keyof typeof categories;
      const code = Number(found[hasPosition ? 5 : 2]);
      const message = found[hasPosition ? 6 : 3]!;
      const at = hasPosition
        ? { file: mapFile(found[1]!), line: Number(found[2]) - 1, col: Number(found[3]) - 1 }
        : { location: null } as const;
      if ("line" in at && (at.line === undefined || at.col === undefined || at.line < 0 || at.col < 0)) {
        return { status: "unsupported", reason: "官方诊断的位置无效" };
      }
      current = { ...at, code, category: categories[kind],
        ...(kind === "error" || kind === "warning" ? { severity: kind } : {}), message, raw: line };
      current.fullText = formatDiagnosticHeader(current);
      diagnostics.push(current);
    } else if (/^[\t ]+\S/.test(line) && current !== undefined && !line.includes("\x1b")) {
      current.fullText += `\n${line}`;
    } else {
      return { status: "unsupported", reason: "官方诊断摘要不是可识别的纯文本格式" };
    }
  }
  // A present but unrecognized baseline isn't evidence for a clean case. Zero
  // diagnostics must come from the runner's recorded outcome, not this parser.
  if (diagnostics.length === 0) return { status: "unsupported", reason: "结果文件没有可核实的诊断摘要" };
  return { status: "ok", diagnostics, fullText: diagnostics.map((d) => d.fullText).join("\n") };
}
