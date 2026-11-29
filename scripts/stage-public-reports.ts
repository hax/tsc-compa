// The data branch is an input, never a publish root. Use the same strict
// validation as the public writer, then stage only the indexed resources.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { publicCatalog, readIndex, reportHtml, verifyPublic, type Report } from "./public-evaluation.ts";
import { stagePublicOfficialCoverage } from "./stage-public-reports-official.ts";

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
  stagePublicReports(data, output, siteRoot);
}
