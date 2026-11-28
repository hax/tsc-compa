// Consume the pinned runner's configured inventory, never the local parser's
// idea of which files or configurations happen to be supported.
import { existsSync, readFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { createAdapter } from "../src/adapters/index.ts";
import { restoreOfficialCompilerCase } from "../src/case.ts";
import type { RunMeta } from "../src/compare.ts";
import { decodeCaseText } from "../src/discover.ts";
import { readOfficialDiagnostics } from "../src/official-diagnostics.ts";
import { OFFICIAL_REFERENCE_ROOT, executableEntries, verifyOfficialInventory, type OfficialInventoryEntry } from "../src/official-inventory.ts";
import { assessOfficialCompilerConditions } from "../src/official-harness-conditions.ts";
import type { ReferenceEvidence } from "../src/project-runner.ts";
import { identifyTool, sha256 } from "../src/provenance.ts";
import { runProjectSuite, type PlannedProjectCase } from "../src/run-projects.ts";

function localPath(root: string, path: string): string {
  const full = resolve(root, path);
  const rel = relative(root, full);
  if (rel.length === 0 || rel === ".." || rel.startsWith(`..${sep}`)) throw new Error(`Inventory path escapes the checkout: ${path}`);
  return full;
}

function readReference(checkout: string, entry: OfficialInventoryEntry, cwd: string, files: readonly { path: string }[]): ReferenceEvidence {
  const ref = entry.reference;
  if (ref.status === "official-run-zero") return { status: "ok", outcome: { diagnostics: [], fullText: "" } };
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

export function officialProjectCase(checkout: string, entry: OfficialInventoryEntry): PlannedProjectCase {
  let project: import("../src/project-input.ts").ProjectInput | undefined;
  return { id: entry.id,
    restore() {
      if (entry.status !== "enumerated" || entry.configuration === null) return { status: "uncovered", reason: "官方运行器排除此源用例" };
      const corpus = join(checkout, "tsc/testdata/tests/cases");
      const raw = decodeCaseText(readFileSync(localPath(corpus, entry.source)));
      if (sha256(raw) !== entry.sourceSha256) return { status: "uncovered", reason: "用例源文件与官方运行器清单摘要不符" };
      // The compiler runner applies TestConfiguration in-process after its fixed
      // defaults. Options such as suppressOutputPathCheck have no equivalent
      // real-CLI argv; encoding them as argv makes the fixed tsc reject the
      // input with TS5023 and misclassifies the harness as a candidate failure.
      const conditions = assessOfficialCompilerConditions(entry.configuration.settings);
      if (conditions.status !== "ok") return { status: "uncovered", reason: conditions.reason! };
      const lib = officialTestLibDirOf(checkout);
      const libDir = "path" in lib ? lib.path : undefined;
      const result = restoreOfficialCompilerCase({ sourceId: entry.source, text: raw,
        configuration: entry.configuration.name || null, configurationOptions: entry.configuration.settings,
        ...(libDir === undefined ? {} : { libDir }) });
      if (result.status !== "ok") {
        if (libDir === undefined && /\/\.lib\//.test(raw)) {
          return { status: "uncovered", reason: "固定检出的 tsc/testdata/tests/lib 缺失，未交付官方 /.lib 挂载" };
        }
        return { status: "uncovered", reason: result.details.length > 0 ? result.details.join("；") : result.reason };
      }
      // The compiler runner sets these before constructing a program. For direct
      // file inputs the CLI can express them without touching a project config.
      // Opening a raw project has no equivalent override via the snapshot API.
      // Until that distinction is supported, don't compare the different call.
      if (result.project.invocation.kind !== "files") {
        return { status: "uncovered", reason: "原项目配置与官方运行器的固定设置尚不能同时交付" };
      }
      const explicit = new Set(result.project.invocation.args.filter((arg) => arg.startsWith("--")).map((arg) => arg.toLowerCase()));
      const before = [["--newLine", "crlf"], ["--skipDefaultLibCheck", "true"], ["--noErrorTruncation", "true"]]
        .filter(([flag]) => !explicit.has(flag!.toLowerCase())).flat();
      project = { ...result.project, invocation: { ...result.project.invocation, args: [...before, ...result.project.invocation.args] } };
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
  const cases = all.filter((_, i) => i % total === index - 1).map((entry) => officialProjectCase(resolve(checkout), entry));
  const adapter = await createAdapter(adapterName);
  const reference = { path: `official-runner:${inventory.authority.runnerCommit}`, version: inventory.authority.typescriptVersion, sha256: sha256(raw) };
  const candidate = adapter.toolIdentity ?? identifyTool(adapterName.includes(":") ? adapterName.split(":", 2)[1] : undefined);
  const corpus = `microsoft/TypeScript@${inventory.authority.runnerCommit}`;
  const meta: RunMeta = { suite: `官方 compiler/conformance（分片 ${index}/${total}）`, corpus, corpusRef: corpus,
    adapter: adapter.name, mode: "official", verdictEligible: adapter.checkProject !== undefined,
    tscVersion: inventory.authority.typescriptVersion, tscBin: reference.path, generatedAt: new Date().toISOString(), selectedCases: cases.length,
    manifest: { path: resolve(inventoryPath), sha256: sha256(raw), selectedIdsSha256: sha256(JSON.stringify(cases.map(({ id }) => id))), parsedInputsSha256: sha256(raw) },
    tools: { runner: `Bun ${Bun.version} (${Bun.revision})`, platform: `${process.platform}/${process.arch}`, reference, candidate },
  };
  try {
    // compiler/conformance is a verified category count, not the complete
    // official type-check inventory (project and real CLI suites still absent).
    await runProjectSuite({ cases, enumeratedCategories: inventory.authority.categories.map(({ name, enumeratedInstances }) => ({ name, instances: enumeratedInstances })) },
      adapter.checkProject?.bind(adapter), meta, { dir: out, report: true });
  } finally {
    await adapter.close?.();
  }
}

if (import.meta.main) await main(process.argv.slice(2));
