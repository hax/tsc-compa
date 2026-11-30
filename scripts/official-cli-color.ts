// The historical capture excluded explicit environment/TTY cases. Recover the
// ones that deliberately use a pipe from the pinned test source and baseline;
// the TTY=true cases still require an actual terminal, not --pretty overrides.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sha256 } from "../src/provenance.ts";
import type { CliCaptureCase, CliInventoryRecord } from "./official-cli-inventory.ts";

const test = "TestTscCommandline";
const cwd = "/home/src/workspaces/project";
const argv = ["index.ts", "--noEmit"];
const contents = "const x: string = 1;";
const source = "tsc/internal/execute/tsctests/tsc_test.go";
const sourceHash = "e62df4ce4abc8c93281c4c58f4aafcb20be7876e1c04c3b843f9804c924dc831";
const baselineHash = "7e658eb191d75079296ee35e95abe7a61984ba7aa7d4c61c3991931bf1266ff4";
const rules = new Map<string, readonly [string, NodeJS.ProcessEnv]>([
  ...["empty", "one", "two", "three", "true"].map((name, index) => {
    const scenario = `adds color when FORCE_COLOR is ${name} and output is not a TTY`;
    return [scenario.replaceAll(" ", "_"), [scenario, { FORCE_COLOR: ["", "1", "2", "3", "true"][index]! }]] as const;
  }),
  ["FORCE_COLOR_overrides_NO_COLOR", ["FORCE_COLOR overrides NO_COLOR", { FORCE_COLOR: "true", NO_COLOR: "true" }]],
  ["FORCE_COLOR_overrides_dumb_TERM", ["FORCE_COLOR overrides dumb TERM", { FORCE_COLOR: "true", TERM: "dumb" }]],
]);

export interface CliColorEvidence {
  capture: CliCaptureCase;
  env: NodeJS.ProcessEnv;
  baselineSha256: string;
  sourceSha256: string;
  library: { path: string; sha256: string; bytes: number };
}

export function recoverPipedColorCase(record: CliInventoryRecord, checkout: string):
  { status: "ok"; evidence: CliColorEvidence } | { status: "uncovered"; reason: string } | undefined {
  const prefix = `${test}/tsc/`;
  const rule = record.id.startsWith(prefix) && rules.get(record.id.slice(prefix.length));
  if (!rule) return;
  const [scenario, env] = rule;
  const gap = (reason: string) => ({ status: "uncovered" as const, reason: `official CLI pipe/color: ${reason}` });
  if (record.test !== test || record.baseline !== "tsc" || record.scenario !== "commandLine" || record.kind !== "check" ||
      record.baselineId !== `tsc/${scenario}` || record.restoration !== "not-supported" || record.edits !== 0 ||
      // Historical outputIsTTY means an override was supplied, not its value.
      !record.outputIsTTY || record.ignoreCase || record.windowsStyleRoot !== "" || !["", cwd].includes(record.cwd) ||
      !record.argsPresent || JSON.stringify(record.args) !== JSON.stringify(argv) ||
      JSON.stringify([...record.envKeys].sort()) !== JSON.stringify(Object.keys(env).sort())) return gap("inventory does not match the pinned input");
  try {
    if (sha256(readFileSync(join(checkout, source))) !== sourceHash) return gap("official test source changed");
    const path = `tsc/testdata/baselines/reference/tsc/commandLine/${scenario.replaceAll(" ", "-")}.js`;
    const baseline = readFileSync(join(checkout, path));
    if (sha256(baseline) !== baselineHash) return gap("official output baseline changed");
    const inputPath = `${cwd}/index.ts`;
    const head = `currentDirectory::${cwd}\nuseCaseSensitiveFileNames::true\nInput::\n//// [${inputPath}] *new* \n${contents}\n\ntsgo ${argv.join(" ")}\nExitStatus:: DiagnosticsPresent_OutputsGenerated\nOutput::\n`;
    const lib = "/home/src/tslibs/TS/Lib/lib.es2026.full.d.ts";
    const marker = `//// [${lib}] *Lib*\n`;
    const text = baseline.toString("utf8");
    const boundary = text.indexOf(marker, head.length);
    if (!text.startsWith(head) || boundary < 0 || !text.endsWith("\n\n")) return gap("unrecognized official baseline structure");
    const library = text.slice(boundary + marker.length, -2);
    const output = text.slice(head.length, boundary);
    return { status: "ok", evidence: { env: { ...env }, baselineSha256: baselineHash, sourceSha256: sourceHash,
      library: { path: lib, sha256: sha256(library), bytes: Buffer.byteLength(library) },
      capture: { test, id: record.id, baselineId: record.baselineId, cwd, args: argv, files: [{ path: inputPath, content: contents }], output, status: 2 },
    } };
  } catch (error) {
    return gap(String(error));
  }
}
