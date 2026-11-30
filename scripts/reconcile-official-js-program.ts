// Reconcile a full input capture with the IDs from the independently executed
// official inventory. This does not run a candidate or certify delivery.
import { readFileSync, writeFileSync } from "node:fs";
import { verifyOfficialJsInventory, type OfficialJsInventory, type RawOfficialJsExecutionEvidence } from "../src/official-js-inventory.ts";
import { normalizedAbsolutePath, verifyOfficialJsProgramInput, type OfficialJsProgramInput } from "../src/official-js-program.ts";
import { sha256 } from "../src/provenance.ts";

function array(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error("Expected a Program capture array");
  return value;
}

function identifier(row: unknown): string {
  if (typeof row !== "object" || row === null || !("id" in row) || typeof row.id !== "string" || !row.id) {
    throw new Error("Program capture row lacks an instance ID");
  }
  return row.id;
}

/** CompilerTest prepends the first parsed config to the diagnostics units,
 * but the runner removes it from the Program files before compiling. Derive
 * this role from the independent runner observation, not the capture. */
export function verifyDocumentsAgainstExecution(record: OfficialJsProgramInput, execution: RawOfficialJsExecutionEvidence) {
  const first = execution.inputFiles[0];
  const configUnit = first !== undefined && /(?:^|[\\/])(?:tsconfig|jsconfig)\.json$/i.test(first.name) ? first : undefined;
  const config = record.options.configFile;
  if ((configUnit === undefined) !== (config === null)) {
    throw new Error("Capture config role does not match the independently executed reference");
  }
  if (configUnit !== undefined && config !== null) {
    // Both pinned JS runners resolve config paths against vfs.srcFolder,
    // independently of the compile call's possibly overridden working directory.
    if (config.fileName !== normalizedAbsolutePath(configUnit.name, "/.src") || config.sha256 !== configUnit.sha256) {
      throw new Error("Capture config identity does not match the independently executed reference");
    }
    if (record.options.configDocument !== undefined && configUnit.name !== record.options.configDocument.unitName) {
      throw new Error("Capture config document spelling does not match the independently executed reference");
    }
  }
  const expected = configUnit === undefined ? execution.inputFiles : execution.inputFiles.slice(1);
  if (expected.length !== record.documents.length || expected.some(({ name, sha256 }, index) => {
    const document = record.documents[index];
    return name !== document?.unitName || sha256 !== document.sha256;
  })) {
    throw new Error("Capture write sequence does not match the independently executed reference documents");
  }
}

export function reconcileOfficialJsProgram(inventory: OfficialJsInventory, input: unknown, gaps: unknown, errors: unknown, selected?: ReadonlySet<string>) {
  const { corpus, execution, runnerSha256 } = inventory.authority;
  if (execution !== "complete" || runnerSha256 === null) throw new Error("Expected an independently executed official inventory");
  if (selected !== undefined && (selected.size === 0 || inventory.entries.filter(({ id }) => selected.has(id)).length !== selected.size)) {
    throw new Error("Program capture selection does not match official inventory IDs");
  }
  const entries = selected === undefined ? inventory.entries : inventory.entries.filter(({ id }) => selected.has(id));
  const planned = new Map(entries.map((entry) => [entry.id, entry]));
  const incoming = new Map<string, { input?: unknown; reason?: string }>();
  const issues = array(errors).map((error) => {
    if (typeof error !== "string" || !error.trim()) throw new Error("Expected a nonempty capture error");
    return error;
  });
  const claim = (row: unknown, data: { input?: unknown; reason?: string }) => {
    let id: string;
    try { id = identifier(row); }
    catch (error) { issues.push(String(error)); return; }
    if (!planned.has(id)) { issues.push(`Unexpected capture ID: ${id}`); return; }
    if (incoming.has(id)) {
      const reason = `Duplicate capture or gap for ${id}`;
      issues.push(reason);
      incoming.set(id, { reason });
    } else incoming.set(id, data);
  };
  for (const row of array(input)) claim(row, { input: row });
  for (const row of array(gaps)) {
    const reason = typeof row === "object" && row !== null && "reason" in row ? row.reason : undefined;
    if (typeof reason !== "string" || !reason.trim()) {
      issues.push("Capture gap lacks a nonempty reason");
      claim(row, { reason: "Invalid gap evidence" });
    } else claim(row, { reason });
  }
  const records = entries.map((entry) => {
    const { id } = entry;
    const observed = incoming.get(id);
    const uncovered = (reason: string) => ({ id, inputCapture: "uncovered", reason } as const);
    if (observed === undefined) {
      issues.push(`Missing capture or gap for ${id}`);
      return uncovered("Missing capture or gap");
    }
    if (observed.reason !== undefined) return uncovered(observed.reason);
    try {
      const record = verifyOfficialJsProgramInput(observed.input);
      const execution = entry.configuration.execution;
      if (execution === null || record.id !== id || record.corpus !== corpus.version || record.commit !== corpus.commit || record.runnerSha256 !== runnerSha256 ||
          record.source !== entry.source || record.label !== entry.configuration.label ||
          record.reference.path !== entry.reference.path || record.reference.sha256 !== entry.reference.sha256 ||
          record.reference.diagnostics.length !== execution.diagnosticCount) {
        throw new Error("Capture identity does not match the independently executed reference");
      }
      verifyDocumentsAgainstExecution(record, execution);
      return { id, inputCapture: "recorded" } as const;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      issues.push(`${id}: ${reason}`);
      return uncovered(reason);
    }
  });
  const captured = records.filter(({ inputCapture }) => inputCapture === "recorded").length;
  return { corpus, runnerSha256, scope: ["compiler", "conformance"], officialInstances: inventory.entries.length,
    inputCaptures: captured, inputGaps: records.length - captured,
    candidateExecuted: 0, compared: 0, coverageComplete: false, issues, records };
}

if (import.meta.main) {
  const [inventoryPath, capturesPath, output, extra] = process.argv.slice(2);
  if (!inventoryPath || !capturesPath || !output || extra !== undefined) {
    throw new Error("Usage: reconcile-official-js-program.ts <executed-inventory.json> <capture.json> <report.json>");
  }
  const inventory = readFileSync(inventoryPath);
  const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));
  // Missing sidecars mean there were no such events. A missing main capture is
  // different: reconcile its empty ID set to explicit gaps and fail the gate.
  const optional = (path: string) => {
    let bytes: string;
    try { bytes = readFileSync(path, "utf8"); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw error; }
    return JSON.parse(bytes);
  };
  let captures: unknown;
  try { captures = read(capturesPath); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; captures = []; }
  const report = reconcileOfficialJsProgram(verifyOfficialJsInventory(JSON.parse(inventory.toString("utf8"))), captures,
    optional(`${capturesPath}.gaps.json`), optional(`${capturesPath}.errors.json`));
  const evidence = { ...report, inventorySha256: sha256(inventory) };
  writeFileSync(output, `${JSON.stringify(evidence, null, 2)}\n`);
  const { records: _records, issues, ...summary } = evidence;
  console.log(JSON.stringify({ ...summary, issueCount: issues.length }, null, 2));
  if (issues.length > 0) process.exitCode = 1;
}
