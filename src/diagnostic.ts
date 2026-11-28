import type { Diagnostic } from "./types.ts";

export function formatDiagnosticLocation(d: Diagnostic): string {
  if (d.file === undefined) return "";
  return d.line === undefined || d.col === undefined ? d.file : `${d.file}:${d.line + 1}:${d.col + 1}`;
}

export function formatDiagnosticHeader(d: Diagnostic): string {
  const where = d.file === undefined ? "" : d.line === undefined || d.col === undefined
    ? `${d.file}: ` : `${d.file}(${d.line + 1},${d.col + 1}): `;
  const category = d.severity ?? (d.category === 2 ? "suggestion" : d.category === 3 ? "message" :
    d.category === 0 ? "warning" : d.category === 1 ? "error" : "diagnostic");
  return `${where}${category} TS${d.code}:${d.message === undefined ? "" : ` ${d.message}`}`;
}
