// Replay a Build sequence against its pinned upstream baseline, preserving
// previous candidate outputs (including its own .tsbuildinfo) between commands.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { sha256 } from "../src/provenance.ts";
import type { CliCaptureFile, CliInventoryRecord } from "./official-cli-inventory.ts";

export const BUILD_SEQUENCE_ID = "TestBuildClean/tsbuild/tsx_with_dts_emit";
const baselinePath = "tsc/testdata/baselines/reference/tsbuild/clean/tsx-with-dts-emit.js";
const cwd = "/home/src/workspaces/solution";
const firstArgs = ["--b", "project", "-v", "--explainFiles"] as const;
const cleanArgs = ["-b", "project", "--clean"] as const;
const phaseHeaders = ["", "Edit [0]:: no change\n\n", "Edit [1]:: clean build\n\n"];
const statusTable = ["Success", "DiagnosticsPresent_OutputsSkipped", "DiagnosticsPresent_OutputsGenerated",
  "InvalidProject_OutputsSkipped", "ProjectReferenceCycle_OutputsSkipped", "NotImplemented"];
const baselineHash = "544e54cdfd28cf5bb6a82e2fc0200d3f7ada0be885a5eadb3cf4097e3a43ec3f";
const declaration = "/home/src/tslibs/TS/Lib/lib.es2026.full.d.ts";
const fxHeader = /^\/\/\/\/ \[([^\]\r\n]+)\] (\*new\* |\*Lib\*|\*deleted\*)\n/gm;

interface Phase {
  argv: readonly string[];
  output: string;
  status: number;
  post: ReadonlyMap<string, string>;
  actions: readonly string[];
}

export interface BuildSequence {
  id: typeof BUILD_SEQUENCE_ID;
  cwd: string;
  files: readonly CliCaptureFile[];
  phases: readonly Phase[];
  baselineSha256: string;
  fixtureLibrary: { name: string; sha256: string; bytes: number };
}

/** Only report observable orchestrator transitions, not status wording or clock. */
export function buildSequenceActions(text: string, root: string): string[] {
  return text.replace(/\x1b\[[0-9;]*m/g, "").split(/\r?\n/).flatMap((line) => {
    const status = /^(?:\[(?:HH:MM:SS|\d{2}:\d{2}:\d{2})(?: [AP]M)?\]|\d{1,2}:\d{2}:\d{2}(?: [AP]M)? -) (?:Building project '([^']+)'\.\.\.|Project '([^']+)' is up to date because .+)$/.exec(line);
    if (!status) return [];
    const location = posix.resolve(root, status[1] ?? status[2]!);
    if (!location.startsWith(`${root}/`)) return [`outside:${location}`];
    return [`${status[1] ? "build" : "up-to-date"}:${posix.relative(root, location)}`];
  });
}

/** This baseline is the original runner's order, not a collection of three
 * isolated builds. The source pin additionally attests that the command
 * transitions have no file mutations (the `noChange` and `clean build` edits). */
export function recoverBuildSequence(record: CliInventoryRecord, corpus: string): BuildSequence {
  if (record.id !== BUILD_SEQUENCE_ID || record.kind !== "build" || record.scenario !== "clean" || record.baseline !== "tsbuild" ||
      record.edits !== 2 || record.cwd !== cwd || JSON.stringify(record.args) !== JSON.stringify(firstArgs) || record.ignoreCase ||
      record.outputIsTTY || record.windowsStyleRoot || record.envKeys.length || record.baselineId !== "tsbuild/tsx with dts emit") {
    throw new Error("Official build sequence identity or host controls differ");
  }
  const pinned = (path: string, hash: string) => {
    const bytes = readFileSync(join(corpus, path));
    const blob = spawnSync("git", ["-C", corpus, "show", `HEAD:${path}`], { timeout: 10_000 });
    if (sha256(bytes) !== hash || blob.status !== 0 || sha256(blob.stdout) !== hash) throw new Error(`Pinned build sequence source changed: ${path}`);
    return bytes.toString("utf8");
  };
  // Source also pins that these phases do not perform a hidden touch or write.
  pinned("tsc/internal/execute/tsctests/tscbuild_test.go", "715f8b7ee092c9158bf59c2229f714c55e636b16c4603a8db2d9f702257c1767");
  pinned("tsc/internal/execute/tsctests/runner.go", "6ca6f7936e73ea5f22151416ceb9ce9105605387fac05770d53b3b456d3e1eef");
  const baseline = pinned(baselinePath, baselineHash);
  const prefix = `currentDirectory::${cwd}\nuseCaseSensitiveFileNames::true\nInput::\n`;
  if (!baseline.startsWith(prefix)) throw new Error("Unrecognized initial Build tree framing");
  const command = (argv: readonly string[]) => `tsgo ${argv.join(" ")}\n`;
  const start = baseline.indexOf(`\n${command(firstArgs)}`, prefix.length);
  const sections = baseline.slice(start + 1).split(/(?=^Edit \[\d+\]::)/m);
  if (start < 0 || sections.length !== 3) throw new Error("Unrecognized Build edit framing");
  const tree = new Map<string, string>();
  let library: BuildSequence["fixtureLibrary"] | undefined;
  function delta(section: string, initial = false): void {
    const cells = [...section.matchAll(fxHeader)];
    if ((cells[0]?.index ?? section.length) !== 0 && section.trim()) throw new Error("Unrecognized filesystem record");
    for (const [i, cell] of cells.entries()) {
      const [, path, operation] = cell;
      const next = cells[i + 1]?.index ?? section.length;
      if (path === undefined || posix.normalize(path) !== path || !path.startsWith(`${cwd}/`) && path !== declaration) throw new Error("Unverified Build output path");
      const body = section.slice(cell.index! + cell[0].length, next);
      if (operation === "*deleted*") {
        if (initial || body.trim() || !tree.delete(path)) throw new Error("Unverified Build deletion");
      } else {
        if (!body.endsWith("\n") || tree.has(path)) throw new Error("Unverified new Build file");
        const content = body.slice(0, -1); // FSDiffer appends exactly one LF to each entry.
        if (operation === "*Lib*") {
          if (initial || path !== declaration || library !== undefined) throw new Error("Unexpected Build library observation");
          library = { name: posix.basename(path), sha256: sha256(content), bytes: Buffer.byteLength(content) };
        } else {
          if (path === declaration) throw new Error("Synthetic declaration cannot become a project file");
          tree.set(path, content);
        }
      }
    }
  }
  delta(baseline.slice(prefix.length, start), true);
  const files = [...tree].map(([path, content]) => ({ path, content }));
  const phases = sections.map((section, i) => {
    const argv = i < 2 ? firstArgs : cleanArgs;
    const begin = phaseHeaders[i]! + command(argv);
    if (!section.startsWith(begin)) throw new Error("Build phase argv differs");
    const parsed = /^ExitStatus:: ([A-Za-z_]+)\nOutput::\n/.exec(section.slice(begin.length));
    const status = statusTable.indexOf(parsed?.[1] ?? "");
    if (!parsed || status < 0) throw new Error("Build phase exit framing differs");
    // Only this pinned case uses the exact cache-prose shape below. It has no
    // role in the verdict; the release CLI does not expose internal refreshes.
    let remainder = section.slice(begin.length + parsed[0].length);
    if (i === 0) {
      const cache = remainder.indexOf("\n\nproject/tsconfig.json::\nSemanticDiagnostics::\n");
      if (cache < 0 || !/^\n\nproject\/tsconfig\.json::\nSemanticDiagnostics::\n(?:\*refresh\*    [^\n]+\n)+Signatures::\n\s*$/.test(remainder.slice(cache))) {
        throw new Error("Unrecognized official Build cache section");
      }
      remainder = `${remainder.slice(0, cache)}\n`;
    } else if (i === 2) {
      // One trailing LF closes the full filesystem diff, separate from entries.
      if (!remainder.endsWith("\n\n")) throw new Error("Unrecognized clean diff trailer");
      remainder = remainder.slice(0, -1);
    }
    const firstChange = /^\/\/\/\/ \[/m.exec(remainder)?.index ?? remainder.length;
    const output = remainder.slice(0, firstChange);
    delta(remainder.slice(firstChange));
    return { argv, status, output, post: new Map([...tree].map(([path, text]) => [posix.relative(cwd, path), sha256(text)])), actions: buildSequenceActions(output, cwd) };
  });
  if (library === undefined) throw new Error("No official declaration-library bytes recorded");
  return { id: BUILD_SEQUENCE_ID, cwd, files, phases, baselineSha256: baselineHash, fixtureLibrary: library };
}
