// Execute the exact one-shot calls we can restore from the fixed CLI runner's
// pre-execution VFS. Every enumerated ID gets one result, including build,
// watch, and inputs whose original invocation cannot yet be reproduced.
import { readFileSync } from "node:fs";
import { posix, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createAdapter } from "../src/adapters/index.ts";
import type { RunMeta } from "../src/compare.ts";
import { OFFICIAL_TS_VERSION } from "../src/official-inventory.ts";
import { capturedDiagnosticProject, capturedDiagnosticReference, verifyCapturedDiagnosticFixture,
  type CapturedDiagnosticCase } from "../src/official-cli-diagnostics.ts";
import { validateProjectInput, type ProjectInput } from "../src/project-input.ts";
import { identifyProjectAdapter, sha256 } from "../src/provenance.ts";
import { runProjectSuite, type PlannedProjectCase } from "../src/run-projects.ts";
import { capturePolicy, verifyCliInventory, type CliCaptureCase, type CliInventoryEvidence } from "./official-cli-inventory.ts";

function restoreCapture(capture: CliCaptureCase): ReturnType<PlannedProjectCase["restore"]> {
  const decision = capturePolicy(capture);
  if (decision.policy !== "restorable-now") return { status: "uncovered", reason: decision.reason ?? decision.policy };
  const prefix = capture.cwd.replace(/\/$/, "") + "/";
  const input: ProjectInput = {
    cwd: ".", invocation: { kind: "cli", args: capture.args! },
    files: capture.files.map((file) => {
      const path = file.path.slice(prefix.length);
      if (file.symlink === undefined) return { path, text: file.content! };
      if (!file.symlink.startsWith("/")) return { path, kind: "symlink", target: file.symlink };
      if (!file.symlink.startsWith(prefix) || posix.normalize(file.symlink) !== file.symlink) {
        throw new Error(`官方 CLI 符号链接不能重基到已还原根：${file.path}`);
      }
      return { path, kind: "symlink", target: posix.relative(posix.dirname(file.path), file.symlink) };
    }),
  };
  const validation = validateProjectInput(input);
  return validation.ok ? { status: "ok", input } : { status: "uncovered", reason: validation.issues.map(({ message }) => message).join("；") };
}

export function plannedOfficialCliCases(inventory: CliInventoryEvidence, diagnosticCases: readonly CapturedDiagnosticCase[] = []): PlannedProjectCase[] {
  const captures = new Map(inventory.captured.map((capture) => [capture.id, capture]));
  const diagnostics = new Map(diagnosticCases.map((fixture) => [fixture.id, fixture]));
  return inventory.records.map((record) => {
    const capture = captures.get(record.id);
    const diagnostic = diagnostics.get(record.id);
    if (diagnostic !== undefined) {
      const matches = capture !== undefined && capture.baselineId === diagnostic.baselineId && capture.cwd === diagnostic.sourceCwd &&
        capture.status === diagnostic.expected.status && capture.output === diagnostic.expected.stdout && isDeepStrictEqual(capture.args, diagnostic.args) &&
        isDeepStrictEqual(Object.fromEntries(capture.files.map((file) => [file.path, file.content])),
          Object.fromEntries(diagnostic.files.map((file) => [`${diagnostic.sourceCwd}/${file.path}`, file.text])));
      if (matches) return { id: record.id, restore: () => ({ status: "ok", input: capturedDiagnosticProject(diagnostic) }),
        reference: () => capturedDiagnosticReference(diagnostic) };
      return { id: record.id, restore: () => ({ status: "uncovered", reason: "当前官方采集的文件、调用或输出与已校准的 CLI 用例不一致" }),
        reference: () => ({ status: "uncovered", reason: "当前官方结果未通过校准核对" }) };
    }
    return { id: record.id,
      restore: () => capture === undefined
        ? { status: "uncovered", reason: record.reason ?? "官方运行器未记录可核实的调用前文件树和结果" }
        : restoreCapture(capture),
      reference: () => capture?.diagnostics === 0 && capture.status === 0 && capture.output === ""
        ? { status: "ok", outcome: { diagnostics: [], fullText: "", exitCode: 0 } }
        : { status: "uncovered", reason: "该调用的官方诊断尚不能核实" },
    };
  });
}

async function main(args: string[]): Promise<void> {
  if (args.length !== 3) throw new Error("用法：bun scripts/official-cli-suite.ts <inventory.json> <adapter> <out>");
  const [path, adapterName, out] = args as [string, string, string];
  const raw = readFileSync(path, "utf8");
  const inventory = verifyCliInventory(JSON.parse(raw));
  if (inventory.records.length === 0) throw new Error("官方 CLI 清单为空");
  const fixture = verifyCapturedDiagnosticFixture(JSON.parse(readFileSync(
    new URL("../test/fixtures/official-cli-diagnostics.json", import.meta.url), "utf8")));
  const cases = plannedOfficialCliCases(inventory, fixture.cases);
  const baselineCount = new Set(inventory.records.map((record) => record.baselineId)).size;
  const adapter = await createAdapter(adapterName);
  const reference = { path: `official-tsctests:${inventory.runnerCommit}`, version: OFFICIAL_TS_VERSION, sha256: sha256(raw) };
  try {
    const candidate = identifyProjectAdapter(adapterName, adapter.toolIdentity);
    const meta: RunMeta = { suite: `官方 TS7 真实 CLI（${cases.length} 次独立调用，${baselineCount} 个结果文件 ID）`, corpus: `microsoft/TypeScript@${inventory.runnerCommit}`,
      adapter: adapter.name, mode: "official", verdictEligible: adapter.checkProject !== undefined,
      tscVersion: OFFICIAL_TS_VERSION, tscBin: reference.path, generatedAt: new Date().toISOString(), selectedCases: cases.length,
      manifest: { path: resolve(path), sha256: sha256(raw), selectedIdsSha256: sha256(JSON.stringify(cases.map(({ id }) => id))), parsedInputsSha256: sha256(raw) },
      tools: { runner: `Bun ${Bun.version} (${Bun.revision})`, platform: `${process.platform}/${process.arch}`, reference, candidate },
    };
    const categories = (["check", "build", "watch"] as const).map((kind) => ({ name: `tsctests/${kind}`,
      instances: inventory.records.filter((record) => record.kind === kind).length }));
    await runProjectSuite({ cases, enumeratedCategories: categories }, adapter.checkProject?.bind(adapter), meta, { dir: out, report: true });
  } finally {
    await adapter.close?.();
  }
}

if (import.meta.main) await main(process.argv.slice(2));
