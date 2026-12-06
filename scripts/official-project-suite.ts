// Consume the pinned runner's configured inventory, never the local parser's
// idea of which files or configurations happen to be supported.
import { existsSync, readFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { createAdapter } from "../src/adapters/index.ts";
import { formatBlock, mapDiagnostic } from "../src/adapters/project-async.ts";
import type { ApiDiagnosticResponse } from "../src/adapters/ts7-api.ts";
import { restoreOfficialCompilerCase } from "../src/case.ts";
import type { RunMeta } from "../src/compare.ts";
import { decodeCaseText } from "../src/discover.ts";
import { formatDiagnostics } from "typescript-7-1/async";
import { readOfficialDiagnostics } from "../src/official-diagnostics.ts";
import { OFFICIAL_REFERENCE_ROOT, executableEntries, verifyOfficialInventory, type OfficialInventoryEntry } from "../src/official-inventory.ts";
import { OFFICIAL_PROGRAM_INVOCATION_GAP, officialCompilerProgramInput } from "../src/official-runner-boundary.ts";
import { assessOfficialCheckOrderExecution } from "../src/official-harness-conditions.ts";
import { verifyEmbeddedConfigFixture, applyOfficialRunnerReceipt } from "../src/official-runner-receipt.ts";
import type { ReferenceEvidence } from "../src/project-runner.ts";
import { identifyProjectAdapter, sha256 } from "../src/provenance.ts";
import { verifyProgramDelivery } from "../src/program-receipt.ts";
import { runProjectSuite, type PlannedProjectCase } from "../src/run-projects.ts";

function localPath(root: string, path: string): string {
  const full = resolve(root, path);
  const rel = relative(root, full);
  if (rel.length === 0 || rel === ".." || rel.startsWith(`..${sep}`)) throw new Error(`Inventory path escapes the checkout: ${path}`);
  return full;
}

/** Go preserves non-UTF-8 bytes unless it is decoding a UTF-16 BOM. */
function readOfficialSource(bytes: Buffer, expectedSha256: string):
  { status: "ok"; text: string; raw?: Uint8Array } | { status: "uncovered"; reason: string } {
  const utf16 = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  const officialBytes = bom ? bytes.subarray(3) : bytes;
  const decoded = decodeCaseText(bytes);
  if (sha256(utf16 ? decoded : officialBytes) !== expectedSha256) {
    return { status: "uncovered", reason: "用例源文件与官方运行器清单摘要不符" };
  }
  if (!utf16 && !Buffer.from(decoded, "utf8").equals(officialBytes)) {
    return { status: "ok", text: decoded, raw: new Uint8Array(officialBytes) };
  }
  return { status: "ok", text: decoded };
}

function readReference(checkout: string, entry: OfficialInventoryEntry, cwd: string, files: readonly { path: string }[]): ReferenceEvidence {
  const ref = entry.reference;
  if (ref.status === "official-run-zero") return { status: "ok", outcome: { diagnostics: [], fullText: "" } };
  const executed = ref.runnerDiagnostics;
  const structured = (): ReferenceEvidence | undefined => {
    if (executed === undefined) return undefined;
    if (executed.length !== ref.runnerDiagnosticCount) return { status: "uncovered", reason: "官方结构化诊断数量与运行记录不符" };
    if (executed.some((diagnostic) => diagnostic.code <= 0)) {
      return { status: "uncovered", reason: "固定运行器返回无标准诊断码的 Program 附加信息，当前不能做兼容判定" };
    }
    const bundled = new Set<string>();
    const collect = (d: ApiDiagnosticResponse) => {
      if (d.fileName !== undefined && /^bundled:\/\/\/libs\/lib(?:\.[a-z0-9._-]+)?\.d\.ts$/i.test(d.fileName)) bundled.add(d.fileName);
      for (const child of [...(d.messageChain ?? []), ...(d.relatedInformation ?? [])]) collect(child);
    };
    executed.forEach(collect);
    const libraryFiles = [...bundled];
    const host = { getCurrentDirectory: () => "/", getCanonicalFileName: (fileName: string) => fileName, getNewLine: () => "\n" };
    const diagnostics = executed.map((raw) => ({ ...mapDiagnostic(raw, "/", raw, libraryFiles),
      fullText: formatBlock(raw, "/", (items, h) => formatDiagnostics(items as Parameters<typeof formatDiagnostics>[0], h), host),
    }));
    return { status: "ok", outcome: { diagnostics, fullText: diagnostics.map((d) => d.fullText).join("\n") } };
  };
  if (ref.status === "official-run-diagnostics") return structured() ?? { status: "uncovered", reason: "官方执行诊断缺失" };
  if (ref.status !== "baseline-file" || ref.path === null || ref.sha256 === null) {
    return { status: "uncovered", reason: ref.reason ?? "官方运行结果未核实" };
  }
  const bytes = readFileSync(localPath(join(checkout, OFFICIAL_REFERENCE_ROOT), ref.path));
  if (sha256(bytes) !== ref.sha256) return { status: "uncovered", reason: "官方基线文件与清单摘要不符" };
  const filePaths = new Set(files.map(({ path }) => path));
  const result = readOfficialDiagnostics(decodeCaseText(bytes), (raw) => {
    const path = raw.replaceAll("\\", "/").replace(/^\.\//, "");
    if (path.startsWith("/")) return path.slice(1);
    if (filePaths.has(path) || cwd === ".") return path;
    const fromCwd = `${cwd}/${path}`;
    return filePaths.has(fromCwd) ? fromCwd : path;
  });
  if (result.status === "ok" && ref.runnerDiagnosticCount !== undefined && result.diagnostics.length !== ref.runnerDiagnosticCount) {
    return { status: "uncovered", reason: `基线解析得到 ${result.diagnostics.length} 条诊断；固定运行器实际返回 ${ref.runnerDiagnosticCount} 条` };
  }
  // Published baseline bytes authenticate the reference, but its rendered
  // summary omits spans, related diagnostics and nested message chains. When
  // both forms are usable, verify the summary's diagnostic identities before
  // comparing the richer official runner data. Do not synthesize absent spans.
  if (executed !== undefined) {
    if (result.status === "ok") {
      const identity = (d: { code: number; category?: number }) => `${d.code}:${d.category}`;
      if (JSON.stringify(result.diagnostics.map(identity).sort()) !== JSON.stringify(executed.map(identity).sort())) {
        return { status: "uncovered", reason: "基线诊断码或类别与官方运行器的结构化记录不一致" };
      }
    }
    return structured()!;
  }
  return result.status === "ok" ? { status: "ok", outcome: result } : { status: "uncovered", reason: result.reason };
}

/**
 * The official compiler harness mounts this exact directory as `/.lib` whenever
 * a directly compiled input contains that path. The evaluation checkout must
 * include it; if absent, related instances stay uncovered instead of being
 * compared against candidate TS6053 errors caused by missing test fixtures.
 */
export function officialTestLibDirOf(checkout: string): { path: string } | { reason: string } {
  const directory = join(checkout, "tsc/testdata/tests/lib");
  return existsSync(directory) ? { path: directory } : {
    reason: "固定检出的 tsc/testdata/tests/lib 缺失；输入引用 /.lib 的实例未覆盖，不据此推断候选缺文件",
  };
}

export function officialProjectCase(checkout: string, entry: OfficialInventoryEntry, options: { requireRunnerInput?: boolean } = {}): PlannedProjectCase {
  let project: import("../src/project-input.ts").ProjectInput | undefined;
  return { id: entry.id,
    restore() {
      if (entry.status !== "enumerated" || entry.configuration === null) return { status: "uncovered", reason: "官方运行器排除此源用例" };
      const rawCheckOrder = Object.entries(entry.configuration.settings).find(([name]) => name.toLowerCase() === "checkorder")?.[1] ?? null;
      const checkOrder = assessOfficialCheckOrderExecution(rawCheckOrder);
      if (checkOrder.status === "uncovered") return { status: "uncovered", reason: checkOrder.reason ?? "官方 checkOrder 尚未保真执行" };
      const corpus = join(checkout, "tsc/testdata/tests/cases");
      const source = readOfficialSource(readFileSync(localPath(corpus, entry.source)), entry.sourceSha256);
      if (source.status !== "ok") return source;
      const raw = source.text;
      if (options.requireRunnerInput === true && entry.configuration.runnerInput === undefined) {
        return { status: "uncovered", reason: "官方清单没有记录本案的实际 Program 输入" };
      }
      // The official compiler/conformance reference comes from Program, not CLI.
      const lib = officialTestLibDirOf(checkout);
      const libDir = "path" in lib ? lib.path : undefined;
      const result = restoreOfficialCompilerCase({ sourceId: entry.source, text: raw,
        ...(source.raw === undefined ? {} : { bytes: source.raw }),
        configuration: entry.configuration.name || null, configurationOptions: entry.configuration.settings,
        runnerProvidesProgramOptions: entry.configuration.runnerInput !== undefined,
        preserveVirtualRoot: entry.configuration.runnerInput !== undefined,
        restoreEmbeddedInput: entry.configuration.runnerInput !== undefined,
        ...(libDir === undefined ? {} : { libDir }) });
      if (result.status !== "ok") {
        if (libDir === undefined && /\/\.lib\//.test(raw)) {
          return { status: "uncovered", reason: "固定检出的 tsc/testdata/tests/lib 缺失，未交付官方 /.lib 挂载" };
        }
        const details = result.details.filter((detail) => detail !== result.reason);
        return { status: "uncovered", reason: details.length === 0 ? result.reason : `${result.reason}：${details.join("；")}` };
      }
      if (entry.configuration.runnerInput !== undefined) {
        const receipt = entry.configuration.runnerInput;
        if (result.runner.embeddedConfig !== null) {
          const problem = verifyEmbeddedConfigFixture(result.project, result.runner, receipt);
          if (problem !== undefined) return { status: "uncovered", reason: problem };
          project = result.project;
          return { status: "ok", input: project, blockedInvocation: {
            reason: receipt.compilerOptions.runExternalCode === true
              ? "已核实原始配置和文件树；发布版接口无法交付官方运行器的进程内内容映射宿主"
              : "已核实原始配置和文件树；发布版接口不能同时保留配置语法树与官方进程内编译条件",
            boundary: { kind: "official-config-program", baseDirectory: receipt.baseDirectory, observedRootFiles: receipt.rootFiles,
              observedCompilerOptions: receipt.compilerOptions, caseSensitive: receipt.caseSensitive, captureSuggestions: receipt.captureSuggestions,
              directives: result.runner.overlayOptions.map(({ rawName, value }) => ({ name: rawName, value })) },
          } };
        }
        const applied = applyOfficialRunnerReceipt(result.project, entry.configuration.runnerInput, result.runner);
        if (applied.status === "ok") project = applied.input;
        return applied;
      }
      const direct = officialCompilerProgramInput(result.project, entry.configuration.settings);
      if (direct.status !== "ok" || direct.input === null) {
        return { status: "uncovered", reason: direct.reason ?? "官方 Program 输入无法构造" };
      }
      project = direct.input;
      return { status: "ok", input: project };
    },
    reference: () => project === undefined ? { status: "uncovered", reason: "用例输入尚未还原" } :
      readReference(checkout, entry, project.cwd, project.files),
  };
}

async function main(args: string[]) {
  if (args.length < 4 || args.length > 5) throw new Error("用法：bun scripts/official-project-suite.ts <inventory.json> <TypeScript checkout> <adapter> <out> [shard/total]");
  const [inventoryPath, checkout, adapterName, out, shard] = args as [string, string, string, string, string?];
  const raw = readFileSync(inventoryPath, "utf8");
  const inventory = verifyOfficialInventory(JSON.parse(raw));
  if (!inventory.authority.verified) throw new Error("Official runner inventory was not verified");
  const all = executableEntries(inventory);
  const match = shard?.match(/^([1-9]\d*)\/([1-9]\d*)$/);
  if (shard !== undefined && !match) throw new Error(`Invalid shard: ${shard}`);
  const index = Number(match?.[1] ?? "1"), total = Number(match?.[2] ?? "1");
  if (index > total || total > all.length || total > 64) throw new Error(`Invalid shard: ${shard}`);
  const cases = all.filter((_, i) => i % total === index - 1)
    .map((entry) => officialProjectCase(resolve(checkout), entry, { requireRunnerInput: true }));
  const adapter = await createAdapter(adapterName, { officialProgram: true });
  const reference = { path: `official-runner:${inventory.authority.runnerCommit}`, version: inventory.authority.typescriptVersion, sha256: sha256(raw) };
  const candidate = identifyProjectAdapter(adapterName, adapter.toolIdentity);
  const corpus = `microsoft/TypeScript@${inventory.authority.runnerCommit}`;
  const meta: RunMeta = { suite: `官方 compiler/conformance（分片 ${index}/${total}）`, corpus, corpusRef: corpus,
    adapter: adapter.name, mode: "official", verdictEligible: adapter.checkProject !== undefined && adapter.supportsProgramInput === true,
    tscVersion: inventory.authority.typescriptVersion, tscBin: reference.path, generatedAt: new Date().toISOString(), selectedCases: cases.length,
    manifest: { path: resolve(inventoryPath), sha256: sha256(raw), selectedIdsSha256: sha256(JSON.stringify(cases.map(({ id }) => id))), parsedInputsSha256: sha256(raw) },
    tools: { runner: `Bun ${Bun.version} (${Bun.revision})`, platform: `${process.platform}/${process.arch}`, reference, candidate },
  };
  if (adapter.checkProject !== undefined && adapter.supportsProgramInput !== true) {
    console.log(OFFICIAL_PROGRAM_INVOCATION_GAP);
  }
  try {
    const check = adapter.checkProject;
    // compiler/conformance is a verified category count, not the complete
    // official type-check inventory (project and real CLI suites still absent).
    await runProjectSuite({ cases, enumeratedCategories: inventory.authority.categories.map(({ name, enumeratedInstances }) => ({ name, instances: enumeratedInstances })) },
      check === undefined ? undefined : async (id, input) => {
        const result = await check.call(adapter, id, input);
        if (result.status !== "ok" || input.program === undefined) return result;
        const reason = verifyProgramDelivery(input, result.programEvidence, true);
        return reason === undefined ? result : { ...result, status: "skip", executed: true, skipReason: reason };
      }, meta, { dir: out, report: true }, undefined,
      { supportsProgramInput: adapter.supportsProgramInput === true });
  } finally {
    await adapter.close?.();
  }
}

if (import.meta.main) await main(process.argv.slice(2));
