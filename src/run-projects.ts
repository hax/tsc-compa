import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { countCoverage } from "./coverage.ts";
import { formatDiagnosticLocation } from "./diagnostic.ts";
import { formatSummary, summarize, type RunMeta } from "./compare.ts";
import { runProjectCase, type ProjectCaseRecord, type ProjectChecker, type ProjectRestoration, type ReferenceEvidence } from "./project-runner.ts";
import { REPORT_HTML_FILENAME, REPORT_MD_FILENAME, writeReport } from "./report.ts";

export interface PlannedProjectCase {
  id: string;
  restore: () => ProjectRestoration | Promise<ProjectRestoration>;
  reference: () => ReferenceEvidence | Promise<ReferenceEvidence>;
}

export interface ProjectSuite {
  cases: readonly PlannedProjectCase[];
  /** Present only for the official runner's verified, exhaustive instance set. */
  verifiedOfficialIds?: readonly string[];
  enumeratedCategories?: readonly { name: string; instances: number }[];
}

async function recover<T>(read: () => T | Promise<T>, label: string): Promise<T | { status: "uncovered"; reason: string }> {
  try {
    return await read();
  } catch (error) {
    return { status: "uncovered", reason: `${label}：${error instanceof Error ? error.message : String(error)}` };
  }
}

/** Run each planned instance exactly once. Reports describe gaps even if no case could be compared. */
export async function runProjectSuite(suite: ProjectSuite, check: ProjectChecker | undefined, meta: RunMeta,
  output: { dir: string; report?: boolean }, equivalentCodes?: readonly (readonly number[])[], options: { supportsProgramInput?: boolean;
    /** Compare any extra assertions before calculating coverage and report totals. */
    assess?: (record: ProjectCaseRecord) => ProjectCaseRecord;
  } = {}) {
  const ids = new Set(suite.cases.map((entry) => entry.id));
  if (ids.size !== suite.cases.length || ids.has("")) throw new Error("Project plan has invalid or duplicate case IDs");
  const official = suite.verifiedOfficialIds;
  if (official !== undefined && (official.length !== ids.size || new Set(official).size !== ids.size || official.some((id) => !ids.has(id)))) {
    throw new Error("Project plan does not reconcile with the official runner IDs");
  }
  const records = [];
  for (const entry of suite.cases) {
    const restoration = await recover(entry.restore, "无法还原项目");
    const reference = restoration.status === "ok" ? await recover(entry.reference, "无法验证参考结果")
      : { status: "uncovered" as const, reason: restoration.reason };
    const record = await runProjectCase(entry.id, restoration, reference, check, equivalentCodes, options.supportsProgramInput === true);
    records.push(options.assess?.(record) ?? record);
  }
  meta.coverage = countCoverage(records.map(({ coverage }) => coverage), official?.length ?? null);
  if (suite.enumeratedCategories !== undefined) meta.coverage.enumeratedCategories = suite.enumeratedCategories;
  meta.executionFailures = records.flatMap((record) => record.coverage.result === "crash" || record.coverage.result === "timeout"
    ? [{ id: record.id, side: "candidate", status: record.coverage.result, reason: record.skipReason ?? record.coverage.result }] : []);
  const metrics = summarize(records, meta);
  // Non-diagnostic candidate outcomes belong in verdict totals, not in diagnostic precision/recall.
  const failed = meta.coverage.rejected + meta.coverage.crashed + meta.coverage.timedOut;
  for (const profile of ["compatibility", "strict"] as const) metrics.comparison[profile].fail += failed;
  const formatted = (d: Parameters<typeof formatDiagnosticLocation>[0]) => [formatDiagnosticLocation(d), `TS${d.code}`].filter(Boolean).join(" ");
  const details = records.map(({ fp, missed, ...record }) => ({ ...record, fp: fp.map(formatted), missed: missed.map(formatted) }));
  mkdirSync(output.dir, { recursive: true });
  for (const [filename, data] of [["metrics.json", metrics], ["details.json", details]] as const)
    writeFileSync(join(output.dir, filename), `${JSON.stringify(data, null, 2)}\n`);
  if (output.report) writeReport({ md: join(output.dir, REPORT_MD_FILENAME), html: join(output.dir, REPORT_HTML_FILENAME) },
    { metrics, details, source: output.dir }, {}, output.dir);
  console.log(formatSummary(metrics));
  return { metrics, details };
}
