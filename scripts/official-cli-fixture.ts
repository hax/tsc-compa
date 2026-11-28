// Run one transcribed official real-CLI calibration case.
//
// This is deliberately a one-case command, not an official CLI inventory:
// the pinned runner's tsctests cases live in Go literals with no enumeration
// endpoint. The run metadata states that scope.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createAdapter } from "../src/adapters/index.ts";
import type { RunMeta } from "../src/compare.ts";
import { calibrationCaseId, officialCliProject, officialCliReference, verifyOfficialCliCalibration } from "../src/official-cli-fixture.ts";
import { identifyTool, sha256 } from "../src/provenance.ts";
import { runProjectSuite } from "../src/run-projects.ts";

export function officialCliMeta(calibration: ReturnType<typeof verifyOfficialCliCalibration>, fixturePath: string, raw: string,
  adapter: Awaited<ReturnType<typeof createAdapter>>): RunMeta {
  const id = calibrationCaseId(calibration);
  const reference = { path: `${calibration.authority.source}#${calibration.authority.test}`, version: calibration.authority.runnerCommit, sha256: calibration.authority.sourceSha256 };
  const candidate = adapter.toolIdentity ?? identifyTool(adapter.name.includes(":") ? adapter.name.split(":", 2)[1] : undefined);
  return { suite: "官方真实 CLI 单例校准（非清单）", corpus: `microsoft/TypeScript@${calibration.authority.runnerCommit}`,
    corpusRef: `microsoft/TypeScript@${calibration.authority.runnerCommit}`, adapter: adapter.name, mode: "official",
    verdictEligible: adapter.checkProject !== undefined, tscVersion: calibration.authority.runnerCommit, tscBin: reference.path,
    generatedAt: new Date().toISOString(), selectedCases: 1,
    manifest: { path: resolve(fixturePath), sha256: sha256(raw), selectedIdsSha256: sha256(JSON.stringify([id])), parsedInputsSha256: sha256(raw) },
    tools: { runner: `Bun ${Bun.version} (${Bun.revision})`, platform: `${process.platform}/${process.arch}`, reference, candidate } };
}

async function main(args: string[]): Promise<void> {
  if (args.length !== 3) throw new Error("用法：bun scripts/official-cli-fixture.ts <fixture.json> <adapter> <out>");
  const [fixturePath, adapterName, out] = args as [string, string, string];
  const raw = readFileSync(fixturePath, "utf8");
  const calibration = verifyOfficialCliCalibration(JSON.parse(raw));
  const id = calibrationCaseId(calibration);
  const adapter = await createAdapter(adapterName);
  try {
    await runProjectSuite({ cases: [{ id, restore: () => ({ status: "ok", input: officialCliProject(calibration) }), reference: () => officialCliReference(calibration) }] },
      adapter.checkProject?.bind(adapter), officialCliMeta(calibration, fixturePath, raw, adapter), { dir: out, report: true });
  } finally {
    await adapter.close?.();
  }
}

if (import.meta.main) await main(process.argv.slice(2));
