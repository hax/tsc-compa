// 官方测试类别的调用边界。
//
// compiler/conformance 的 reference 是官方 in-process Program 的诊断，
// 不是真实 tsc CLI 的诊断。ordinary files 用例、带 @suppressOutputPathCheck 的
// 用例、以及所有其它 TestConfiguration 都必须走 Program；不能因为某个选项
// 恰好能编码成 argv 就把整类测试降级成 CLI。
//
// tsctests（真实 CLI）用例则相反：它们验证 argv、项目解析和 CLI 诊断格式，
// 必须保留 cli 调用，不能改写成 synthetic Program。

import type { ProjectInput } from "./project-input.ts";
import { officialProgramProject, type OfficialProgramRestoration } from "./official-program.ts";
import type { OfficialOverlayOption } from "./case-model.ts";

export type OfficialRunnerBoundary = "compiler-program" | "real-cli";

/** The pinned compiler runner's suites are Program tests, not tsctests. */
export function officialRunnerBoundary(suite: "compiler" | "conformance" | "tsctests"): OfficialRunnerBoundary {
  return suite === "tsctests" ? "real-cli" : "compiler-program";
}

/** Reason used when a CLI-only adapter is asked to run a Program-backed case. */
export const OFFICIAL_PROGRAM_INVOCATION_GAP =
  "官方 compiler/conformance 的参考是 Program 诊断；该适配器没有可核实的 direct-program 入口，不能用真实 CLI 诊断代替";

/**
 * Build the Program input for one compiler/conformance case.
 *
 * `restored` comes from restoreOfficialCompilerCase with the complete file tree
 * and TestConfiguration already applied. Its CLI args are only a lossy
 * representation of that configuration; they are dropped here so the Program
 * options are the sole compiler-option source.
 */
export function officialCompilerProgramInput(
  restored: ProjectInput,
  settings: Readonly<Record<string, string>> | ReadonlyMap<string, string>,
  sourceOverlay: readonly OfficialOverlayOption[] = [],
): OfficialProgramRestoration {
  if (restored.invocation.kind !== "files") {
    return { status: "unsupported", input: null,
      reason: "官方 compiler/conformance Program 调用需要 files 入口；嵌入 tsconfig 的 project 还原尚未取得等价 Program 入口" };
  }
  return officialProgramProject({
    ...restored,
    invocation: { ...restored.invocation, args: [] },
  }, effectiveProgramSettings(settings, sourceOverlay));
}

/**
 * Inventory settings are authoritative. Source directives are cross-checked
 * only; they never fill or override a missing inventory key. A variant-less
 * case with source compiler directives but empty probe settings must wait for
 * runnerInput authority instead of silently rebuilding different options.
 */
export function effectiveProgramSettings(
  settings: Readonly<Record<string, string>> | ReadonlyMap<string, string>,
  _sourceOverlay: readonly OfficialOverlayOption[] = [],
): ReadonlyMap<string, string> {
  const entries = settings instanceof Map ? [...settings.entries()] : Object.entries(settings);
  return new Map(entries.map(([name, value]) => [name.toLowerCase(), value]));
}

/** Report source directives that disagree with an authoritative inventory key. */
export function officialSettingsCrossCheck(
  settings: Readonly<Record<string, string>> | ReadonlyMap<string, string>,
  sourceOverlay: readonly OfficialOverlayOption[],
): readonly string[] {
  const entries = settings instanceof Map ? [...settings.entries()] : Object.entries(settings);
  const authoritative = new Map(entries.map(([name, value]) => [name.toLowerCase(), value]));
  const differences: string[] = [];
  for (const option of sourceOverlay) {
    const value = authoritative.get(option.name);
    if (value === undefined) {
      differences.push(`${option.name}: inventory missing source=${option.value}`);
    } else if (value !== option.value) {
      differences.push(`${option.name}: inventory=${value} source=${option.value}`);
    }
  }
  return differences;
}

/** Real tsctests keep their CLI invocation; synthetic Program is never substituted. */
export function officialCliInput(restored: ProjectInput): ProjectInput {
  if (restored.invocation.kind !== "cli") {
    throw new Error(`真实 CLI 用例必须保留 cli 调用，收到 ${restored.invocation.kind}`);
  }
  if (restored.program !== undefined) {
    throw new Error("真实 CLI 用例不能携带 synthetic Program 选项");
  }
  return restored;
}
