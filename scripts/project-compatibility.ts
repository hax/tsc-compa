// Run a trusted project plan produced by a test-suite importer. Each entry carries
// the exact project and its separate reference evidence. Never infer a clean
// reference from an absent file or an absent entry in the plan.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createAdapter } from "../src/adapters/index.ts";
import type { RunMeta } from "../src/compare.ts";
import { isValidCaseId } from "../src/discover.ts";
import { readOfficialDiagnostics } from "../src/official-diagnostics.ts";
import { validateProjectInput, type ProjectInput } from "../src/project-input.ts";
import { identifyTool, sha256 } from "../src/provenance.ts";
import { runProjectSuite, type PlannedProjectCase } from "../src/run-projects.ts";

type Reference =
  | { kind: "baseline"; text: string }
  | { kind: "zero"; evidence: string }
  | { kind: "uncovered"; reason: string };

export interface ProjectPlan {
  version: 1;
  referenceVersion: string;
  corpus: string;
  cases: readonly ({ id: string; reference: Reference } & (
    { input: ProjectInput } | { unavailable: string }
  ))[];
}

function stringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string" && !item.includes("\0"));
}
function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function nonempty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && !value.includes("\0");
}
function validProject(value: unknown): value is ProjectInput {
  if (!object(value) || typeof value.cwd !== "string" || !Array.isArray(value.files) || !object(value.invocation)) return false;
  const op = value.invocation;
  return value.files.every((f) => object(f) && typeof f.path === "string" && (f.kind === "symlink"
    ? typeof f.target === "string" : (f.kind === "file" || f.kind === undefined) && typeof f.text === "string")) &&
    (op.kind === "project" && typeof op.configPath === "string" || op.kind === "cli" && stringList(op.args) ||
      op.kind === "files" && stringList(op.files) && stringList(op.args));
}
function validReference(value: unknown): value is Reference {
  return object(value) && (
    value.kind === "baseline" && typeof value.text === "string" || value.kind === "zero" && nonempty(value.evidence) ||
    value.kind === "uncovered" && nonempty(value.reason)
  );
}

export function readProjectPlan(text: string): ProjectPlan {
  const value: unknown = JSON.parse(text);
  if (!object(value) || value.version !== 1 || !nonempty(value.referenceVersion) || !nonempty(value.corpus) ||
      !Array.isArray(value.cases) || value.cases.length === 0) throw new Error("Invalid project plan envelope");
  const seen = new Set<string>();
  for (const row of value.cases) {
    if (!object(row) || !nonempty(row.id) || !isValidCaseId(row.id) || seen.has(row.id) || !validReference(row.reference) ||
        !(validProject(row.input) && row.unavailable === undefined || row.input === undefined && nonempty(row.unavailable))) {
      throw new Error(`Invalid or duplicate project plan case: ${object(row) ? JSON.stringify(row.id) : "missing ID"}`);
    }
    seen.add(row.id);
  }
  return value as unknown as ProjectPlan;
}

export function plannedProjects(plan: ProjectPlan): PlannedProjectCase[] {
  return plan.cases.map((row) => ({
    id: row.id,
    restore() {
      if ("unavailable" in row) return { status: "uncovered", reason: row.unavailable };
      const result = validateProjectInput(row.input);
      return result.ok ? { status: "ok", input: row.input } : { status: "uncovered", reason: result.issues.map(({ message }) => message).join("；") };
    },
    reference() {
      if (row.reference.kind === "uncovered") return { status: "uncovered", reason: row.reference.reason };
      if (row.reference.kind === "zero") return { status: "ok", outcome: { diagnostics: [], fullText: "" } };
      const result = readOfficialDiagnostics(row.reference.text);
      return result.status === "ok" ? { status: "ok", outcome: result } : { status: "uncovered", reason: result.reason };
    },
  }));
}

async function main(args: string[]) {
  if (args.length !== 3) throw new Error("用法：bun scripts/project-compatibility.ts <plan.json> <adapter> <out>");
  const [path, adapterName, out] = args as [string, string, string];
  const text = readFileSync(path, "utf8");
  const plan = readProjectPlan(text);
  const adapter = await createAdapter(adapterName);
  const checkProject = adapter.checkProject?.bind(adapter);
  const colon = adapterName.indexOf(":");
  const requestedBin = colon >= 0 ? adapterName.slice(colon + 1) : ({
    "tsc-cli": process.env.TSC_COMPA_ADAPTER_TSC ?? process.env.TSC_BIN,
    "ts7-api": new URL("../node_modules/typescript-7-1/bin/tsc", import.meta.url).pathname,
    "bun-check": process.env.BUN_CHECK_BIN,
    "checker-cli": process.env.CHECKER_BIN,
  } as Record<string, string | undefined>)[adapterName];
  const candidate = adapter.toolIdentity ?? identifyTool(requestedBin);
  const reference = { path: `project-plan:${plan.corpus}`, version: plan.referenceVersion, sha256: null };
  const meta: RunMeta = { suite: "project-plan", corpus: plan.corpus, adapter: adapter.name, mode: "official",
    verdictEligible: checkProject !== undefined, tscVersion: plan.referenceVersion, tscBin: reference.path,
    generatedAt: new Date().toISOString(), selectedCases: plan.cases.length,
    manifest: { path: resolve(path), sha256: sha256(text), selectedIdsSha256: sha256(JSON.stringify(plan.cases.map(({ id }) => id))), parsedInputsSha256: sha256(JSON.stringify(plan.cases)) },
    tools: { runner: `Bun ${Bun.version} (${Bun.revision})`, platform: `${process.platform}/${process.arch}`, reference, candidate },
  };
  try {
    // Adapters are initialized lazily so a launch failure still produces the planned per-case report.
    await runProjectSuite({ cases: plannedProjects(plan) }, checkProject, meta, { dir: out, report: true });
  } finally {
    await adapter.close?.();
  }
}

if (import.meta.main) await main(process.argv.slice(2));
