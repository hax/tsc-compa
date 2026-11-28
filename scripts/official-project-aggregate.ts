import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { countCoverage, coverageHeadline, uncoveredStageLabels, type CaseCoverage } from "../src/coverage.ts";
import { executableEntries, type OfficialInventory, verifyOfficialInventory } from "../src/official-inventory.ts";
import { sha256 } from "../src/provenance.ts";

const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function rowCoverage(value: unknown): CaseCoverage {
  if (!isObject(value) || typeof value.restored !== "boolean" || typeof value.executed !== "boolean") throw new Error("Invalid instance evidence");
  const { restored, executed, result, stage, reason } = value;
  if (result === "compared" || result === "configuration-rejected" || result === "crash" || result === "timeout") return { restored, executed, result };
  if (result !== "uncovered" || typeof stage !== "string" || !Object.hasOwn(uncoveredStageLabels, stage) || typeof reason !== "string" || !reason) {
    throw new Error("Uncovered case lacks stage or reason");
  }
  return { restored, executed, result, reason, stage: stage as keyof typeof uncoveredStageLabels };
}

export function aggregateOfficialProjects(inventory: OfficialInventory, inventoryHash: string, root: string, shards: number) {
  if (!inventory.authority.verified) throw new Error("Official runner inventory was not verified");
  const cases = executableEntries(inventory);
  if (!Number.isInteger(shards) || shards < 1 || shards > Math.min(64, cases.length)) throw new Error("Invalid shard count");
  const rows = new Map<string, CaseCoverage>();
  const errors: string[] = [];
  let candidate: string | undefined;
  const verdicts = { pass: 0, fail: 0 };
  for (let index = 1; index <= shards; index++) {
    const expected = cases.filter((_, i) => i % shards === index - 1).map(({ id }) => id);
    const dir = join(root, `official-project-${index}`);
    try {
      const details = readJson(join(dir, "details.json"));
      const metrics = readJson(join(dir, "metrics.json"));
      const meta = isObject(metrics) && isObject(metrics.meta) ? metrics.meta : null;
      const manifest = meta && isObject(meta.manifest) ? meta.manifest : null;
      if (!manifest || !meta || typeof meta.adapter !== "string" || manifest.sha256 !== inventoryHash ||
          manifest.selectedIdsSha256 !== sha256(JSON.stringify(expected)) || !Array.isArray(details) || details.length !== expected.length) {
        throw new Error("Shard does not match the pinned instance list");
      }
      // Adapter names may contain ephemeral paths; compare the actual binary/SDK
      // identity and platform instead of treating two spellings as different tools.
      const tools = isObject(meta.tools) ? meta.tools : {};
      const identity = isObject(tools.candidate) ? tools.candidate : {};
      const sdk = isObject(identity.sdk) ? identity.sdk : {};
      const key = JSON.stringify([meta.adapter.split(":", 1)[0], tools.runner, tools.platform, identity.version, identity.sha256, sdk.sha256]);
      if (candidate !== undefined && candidate !== key) throw new Error("Shard used a different platform or checker");
      const shardRows = details.map((row, i) => {
        if (!isObject(row) || row.id !== expected[i]) throw new Error("Missing, duplicate or reordered instance ID");
        const coverage = rowCoverage(row.coverage);
        const comparison = isObject(row.comparison) ? row.comparison.compatibility : null;
        if (coverage.result === "compared" && comparison !== "pass" && comparison !== "fail") throw new Error("Compared case lacks a compatibility verdict");
        const verdict = coverage.result === "compared" ? comparison as "pass" | "fail" : coverage.result === "uncovered" ? null : "fail";
        return [expected[i]!, coverage, verdict] as const;
      });
      countCoverage(shardRows.map(([, row]) => row), null);
      candidate = key;
      for (const [id, row, verdict] of shardRows) {
        rows.set(id, row);
        if (verdict !== null) verdicts[verdict]++;
      }
    } catch (error) {
      errors.push(`分片 ${index}：${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const records = cases.map(({ id }, index) => ({ id, coverage: rows.get(id) ?? {
    result: "uncovered", stage: "invocation", reason: `分片 ${index % shards + 1} 缺少可核实记录`, restored: false, executed: false,
  } as const }));
  // Even a flawless compiler/conformance run is not the complete TS type-check suite.
  const coverage = countCoverage(records.map((row) => row.coverage), null);
  coverage.enumeratedCategories = inventory.authority.categories.map(({ name, enumeratedInstances }) => ({ name, instances: enumeratedInstances }));
  return { inventoryHash, shards, matchedIds: rows.size, summary: inventory.summary, coverage, verdicts, errors, records };
}

function main(args: string[]) {
  if (args.length !== 4) throw new Error("用法：bun scripts/official-project-aggregate.ts <inventory.json> <artifact-root> <out> <shards>");
  const [path, root, out, shards] = args as [string, string, string, string];
  const bytes = readFileSync(path);
  const summary = aggregateOfficialProjects(verifyOfficialInventory(JSON.parse(bytes.toString("utf8"))), sha256(bytes), root, Number(shards));
  const { coverage, errors } = summary;
  const lines = ["# TypeScript 官方项目评测", "", `**${coverageHeadline(coverage)}**`, "",
    `按官方清单核对 ${summary.matchedIds}/${coverage.records} 个可执行实例；官方预先排除 ${summary.summary.runnerSkippedSources} 个源用例，另有 ${summary.summary.executionGatedInstances} 个配置由运行器选项限制排除。`, "",
    `兼容通过 ${summary.verdicts.pass}，失败 ${summary.verdicts.fail}（含候选崩溃、超时和配置拒绝）。`, "",
    ...Object.entries(coverage.byStage).map(([stage, n]) => `- ${uncoveredStageLabels[stage as keyof typeof uncoveredStageLabels]}：${n}`),
    ...(errors.length ? ["", "## 分片问题", ...errors.map((e) => `- ${e.replaceAll("\n", " ")}`)] : []), ""];
  const markdown = lines.join("\n");
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
  writeFileSync(join(out, "summary.md"), markdown);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);
  console.log(markdown);
  if (errors.length > 0) process.exitCode = 1;
}

if (import.meta.main) main(process.argv.slice(2));
