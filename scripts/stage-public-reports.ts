// The data branch is an input, never a publish root. Use the same strict
// validation as the public writer, then stage only the indexed resources.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { publicCatalog, readIndex, reportHtml, verifyPublic, type Report } from "./public-evaluation.ts";
import { officialCoverageOutcomeLines, stagePublicOfficialCoverage, type OfficialCoverageIndex } from "./stage-public-reports-official.ts";

export function stagePublicReports(data: string, output: string, siteRoot?: string) {
  verifyPublic(data);
  const index = readIndex(data);
  const writeJson = (name: string, value: unknown) => writeFileSync(join(output, name), `${JSON.stringify(value, null, 2)}\n`);
  const read = (name: string) => readFileSync(join(data, "reports", name), "utf8");
  mkdirSync(output);
  // Emit JSON from the parsed values so unvalidated bytes (e.g. shadowed
  // duplicate keys) cannot ride along in an otherwise valid resource.
  writeJson("catalog.json", publicCatalog());
  writeJson("index.json", index);
  for (const { id } of index.reports) {
    const report = JSON.parse(read(`${id}.json`)) as Report;
    writeJson(`${id}.json`, report);
    writeFileSync(join(output, `${id}.html`), reportHtml(report, { showCoverage: true }));
  }
  if (siteRoot !== undefined) return stagePublicOfficialCoverage(data, siteRoot);
}

if (import.meta.main) {
  const [data, output, siteRoot, ...extra] = process.argv.slice(2);
  if (!data || !output || siteRoot === "" || extra.length !== 0) {
    throw new Error("Expected stage-public-reports <data-checkout> <output-reports> [site-root]");
  }
  const result = stagePublicReports(data, output, siteRoot);
  if (siteRoot !== undefined && result !== undefined) {
    const reportIndex = readIndex(data);
    const references = new Map<string, number>();
    for (const report of reportIndex.reports) references.set(report.reference.id, (references.get(report.reference.id) ?? 0) + 1);
    const officialIndex = JSON.parse(readFileSync(join(siteRoot, "official-coverage", "index.json"), "utf8")) as OfficialCoverageIndex;
    const summary = [
      "### 公开报告与官方覆盖 staging",
      "",
      `- 候选报告 ${reportIndex.reports.length} 份。`,
      ...[...references].map(([reference, total]) => `- reference ${reference}：${total} 份历史报告，按各自 reference 重新生成 HTML。`),
      `- 官方快照 ${result.snapshots} 个、逐案证据 ${result.records} 条；Beta 历史与 RC publication 加法合并。`,
      ...officialCoverageOutcomeLines(officialIndex),
      "",
    ].join("\n");
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
    console.log(summary);
  }
}
