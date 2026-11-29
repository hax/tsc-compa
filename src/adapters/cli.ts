// 逐案 CLI 适配器：每个用例起一次实现的命令行，解析 JSON 诊断。
//
// v0 用它驱动输出 JSON 诊断数组的检查器 CLI（固定参数 `--json`）。这种方式每案
// 付一次进程启动成本，只适合做冒烟与协议验证；正式批量口径见 adapters/batch.ts。

import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { materializeCase } from "../case.ts";
import { formatDiagnosticHeader } from "../diagnostic.ts";
import type { Adapter, CaseInput, CaseOutcome, CompilerOptions, Diagnostic } from "../types.ts";
import type { ProjectInput } from "../project-input.ts";
import { caseRelativePath } from "./plain-diagnostics.ts";
import { projectInvocationArgv, runProjectCli, type ProjectCliParse } from "./project-cli.ts";

/** 已解析诊断的摘要流；空数组给出明确空串。 */
export function renderDiagnostics(diagnostics: Diagnostic[]): string {
  return diagnostics.map((d) => d.fullText ?? formatDiagnosticHeader(d)).join("\n");
}

/** `--json` 诊断数组里单条诊断的形状。 */
interface JsonDiagnostic {
  file: string;
  start: number;
  end: number;
  line: number;
  col: number;
  end_line?: number;
  end_col?: number;
  severity: string;
  code: number;
  message: string;
}

/**
 * JSON 接口的 `line/col/end_line/end_col` 是 1-based UTF-16 列；
 * `start/end` 可能是字节偏移，不能直接相减得到 UTF-16 width。
 * 跨行时没有单一列宽，留 undefined。
 */
export function utf16Width(item: JsonDiagnostic): number | undefined {
  if (typeof item.end_line !== "number" || typeof item.end_col !== "number") return undefined;
  if (!Number.isSafeInteger(item.line) || !Number.isSafeInteger(item.col) ||
      !Number.isSafeInteger(item.end_line) || !Number.isSafeInteger(item.end_col)) return undefined;
  if (item.line !== item.end_line || item.end_col < item.col) return undefined;
  return item.end_col - item.col;
}

/** Parse the JSON CLI's diagnostics without dropping unclassified output. */
export function parseJsonProjectOutput(root: string, cwd: string, stdout: string, stderr: string, exitCode: number): ProjectCliParse {
  const diagnostics: Diagnostic[] = [];
  const gap = (reason: string): ProjectCliParse => ({ status: "skip", diagnostics, reason });
  let raw: unknown;
  try { raw = JSON.parse(stdout); }
  catch { return gap("实现 stdout 不是 JSON 诊断数组"); }
  if (!Array.isArray(raw)) return gap("实现 stdout 不是 JSON 诊断数组");
  const positive = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n > 0;
  let unclassified = 0;
  for (const entry of raw as unknown[]) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) { unclassified++; continue; }
    const row = entry as Record<string, unknown>;
    const { code, severity, message, file, line, col, end_line: endLine, end_col: endCol } = row;
    if (!positive(code) || (severity !== "error" && severity !== "warning") || typeof message !== "string") {
      unclassified++;
      continue;
    }
    if (file === null && line === null && col === null && endLine == null && endCol == null) {
      diagnostics.push({ code, severity, message, location: null, raw: entry });
      continue;
    }
    const hasEnd = endLine !== undefined || endCol !== undefined;
    if (typeof file !== "string" || file.length === 0 || /[\u0000-\u001f\\]/u.test(file) ||
        /^[a-z]:/i.test(file) || !positive(line) || !positive(col) ||
        (hasEnd && (!positive(endLine) || !positive(endCol) || endLine < line || (endLine === line && endCol < col)))) {
      unclassified++;
      continue;
    }
    const path = caseRelativePath(root, resolve(cwd, file));
    if (path === undefined) { unclassified++; continue; }
    const end = positive(endLine) && positive(endCol) ? { line: endLine - 1, col: endCol - 1 } : undefined;
    diagnostics.push({ file: path, line: line - 1, col: col - 1, code, severity, message, raw: entry,
      ...(end === undefined ? {} : { end, ...(end.line === line - 1 ? { width: end.col - col + 1 } : {}) }) });
  }
  if (unclassified > 0) return gap(`实现 JSON 输出有 ${unclassified} 项诊断无法完整解析或位于项目目录外`);
  if (stderr.trim() !== "") return gap("实现 stderr 包含未分类输出");
  if (diagnostics.length === 0 && exitCode !== 0) return gap(`实现退出状态 ${exitCode} 且没有可比较诊断`);
  return { status: "ok", diagnostics, fullText: renderDiagnostics(diagnostics) };
}

export interface CliAdapterOptions {
  name: string;
  bin: string;
  /** 传给实现的固定参数，例如 ["--json"]。 */
  args?: string[];
  timeoutMs?: number;
  fixedOptions?: CompilerOptions;
  supportsOptions?: boolean;
}

export class CliAdapter implements Adapter {
  readonly name: string;
  readonly kind = "per-case" as const;
  readonly supportsOptions: boolean;
  readonly fixedOptions?: CompilerOptions;
  private readonly bin: string;
  private readonly args: string[];
  private readonly timeoutMs: number;

  constructor(options: CliAdapterOptions) {
    this.name = options.name;
    this.bin = options.bin;
    this.args = options.args ?? [];
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.fixedOptions = options.fixedOptions;
    this.supportsOptions = options.supportsOptions ?? false;
  }

  /** Shared project executor; the checker-specific --json contract stays here. */
  async checkProject(id: string, input: ProjectInput): Promise<CaseOutcome> {
    const extra = [...this.args];
    return runProjectCli(id, input, {
      invocation: (materialized) => ({
        args: [this.bin, ...extra, ...projectInvocationArgv(materialized)],
        timeoutMs: this.timeoutMs,
        lastNormalExit: 1,
      }),
      parse: parseJsonProjectOutput,
    });
  }

  async check(input: CaseInput): Promise<CaseOutcome> {
    const tmp = mkdtempSync(join(tmpdir(), "tsc-compa-cli-"));
    try {
      const paths = materializeCase(tmp, input.files);
      const r = spawnSync(this.bin, [...this.args, ...paths], {
        cwd: tmp,
        encoding: "utf8",
        maxBuffer: 1 << 28,
        timeout: this.timeoutMs,
      });
      const rawOutput = { stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
      const exitCode = r.error === undefined ? r.status : null;
      if (r.error !== undefined) {
        const timeout = /ETIMEDOUT|timed out/i.test(String(r.error));
        return {
          id: input.id,
          status: timeout ? "timeout" : "crash",
          diagnostics: [],
          skipReason: timeout ? "实现超时（30s）" : "实现崩溃",
          message: String(r.error),
          exitCode,
          rawOutput,
        };
      }
      if (r.status === null || r.status > 1) {
        return {
          id: input.id,
          status: "crash",
          diagnostics: [],
          skipReason: `实现异常退出（status=${r.status}）`,
          message: (r.stderr ?? "").slice(0, 200),
          exitCode,
          rawOutput,
        };
      }
      const parsed = this.parseDiagnostics(tmp, r.stdout ?? "");
      if (parsed === null) {
        return {
          id: input.id,
          status: "crash",
          diagnostics: [],
          skipReason: "实现输出不是 JSON",
          message: (r.stdout ?? "").slice(0, 200),
          exitCode,
          rawOutput,
        };
      }
      if (parsed.length === 0 && r.status !== 0) {
        return {
          id: input.id,
          status: "crash",
          diagnostics: [],
          skipReason: `实现退出状态 ${r.status} 且没有诊断`,
          message: `stdout=${(r.stdout ?? "").slice(0, 200)} stderr=${(r.stderr ?? "").slice(0, 200)}`,
          exitCode,
          rawOutput,
        };
      }
      return { id: input.id, status: "ok", diagnostics: parsed, fullText: renderDiagnostics(parsed), exitCode, rawOutput };
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }

  /** 解析实现输出；形状不对返回 null。 */
  private parseDiagnostics(tmp: string, stdout: string): Diagnostic[] | null {
    let raw: unknown;
    try {
      raw = JSON.parse(stdout);
    } catch {
      return null;
    }
    if (!Array.isArray(raw)) return null;
    const out: Diagnostic[] = [];
    for (const item of raw as JsonDiagnostic[]) {
      if (typeof item.file !== "string" || typeof item.code !== "number") continue;
      if (item.code === 0) continue; // 实现自己的 early error，无对应 tsc 错误码
      const rel = item.file.startsWith(`${tmp}/`) ? item.file.slice(tmp.length + 1) : item.file;
      out.push({
        file: rel,
        line: item.line - 1,
        col: item.col - 1,
        code: item.code,
        severity: item.severity === "error" ? "error" : "warning",
        width: utf16Width(item),
        message: item.message,
        raw: item,
      });
    }
    return out;
  }
}
