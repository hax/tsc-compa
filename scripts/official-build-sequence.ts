// Replay a Build sequence against its pinned upstream baseline, preserving
// previous candidate outputs (including its own .tsbuildinfo) between commands.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { sha256 } from "../src/provenance.ts";
import type { CliCaptureFile, CliInventoryRecord } from "./official-cli-inventory.ts";

export const BUILD_SEQUENCE_ID = "TestBuildClean/tsbuild/tsx_with_dts_emit";
export const NO_CHANGE_BUILD_SEQUENCE_ID = "TestBuildSolutionProject/tsbuild/verify_that_subsequent_builds_after_initial_build_doesnt_build_anything";

const cwd = "/home/src/workspaces/solution";
const firstArgs = ["--b", "project", "-v", "--explainFiles"] as const;
const cleanArgs = ["-b", "project", "--clean"] as const;
const solutionArgs = ["--b", "--v"] as const;
const statusTable = ["Success", "DiagnosticsPresent_OutputsSkipped", "DiagnosticsPresent_OutputsGenerated",
  "InvalidProject_OutputsSkipped", "ProjectReferenceCycle_OutputsSkipped", "NotImplemented", "Cancelled"];
const declaration = "/home/src/tslibs/TS/Lib/lib.es2026.full.d.ts";
const fxHeader = /^\/\/\/\/ \[([^\]\r\n]+)\] (\*new\* |\*Lib\*|\*deleted\*)\n/gm;
const testSourcePins = [
  { path: "tsc/internal/execute/tsctests/tscbuild_test.go", sha256: "715f8b7ee092c9158bf59c2229f714c55e636b16c4603a8db2d9f702257c1767" },
  { path: "tsc/internal/execute/tsctests/runner.go", sha256: "6ca6f7936e73ea5f22151416ceb9ce9105605387fac05770d53b3b456d3e1eef" },
] as const;
const rcTestSourcePins = [
  { path: "tsc/internal/execute/tsctests/tscbuild_test.go", sha256: "0f12cf32a9eadfd36cb66400b2c754f0550fbece7e3e4850da0d1f5b06aecba7" },
  { path: "tsc/internal/execute/tsctests/runner.go", sha256: "c1e42441d9acab02e9ce5dad8ac7cbeac9003c4fe903ba07202b3f0fe0975ff1" },
] as const;
export type BuildRelease = "beta" | "rc";

export interface BuildSequencePhaseDescriptor {
  /** Runner edit caption exactly as the Go baseline writes it. */
  header: string;
  argv: readonly string[];
  kind: "build" | "no-change" | "clean";
  /** Internal cache prose follows the filesystem diff for these projects. */
  cacheProjects?: readonly string[];
}

export interface BuildSequenceDescriptor {
  id: string;
  scenario: string;
  baselineId: string;
  baselinePath: string;
  baselineSha256: string;
  cwd: string;
  command: "tsgo" | "tsc";
  sourcePins: readonly { path: string; sha256: string }[];
  phases: readonly BuildSequencePhaseDescriptor[];
}

/**
 * These are the original runner's ordered invocations, not collections of
 * isolated builds. The source pins attest that every non-`build` edit has no
 * file mutation; `clean build` may only delete the captured outputs.
 */
export const BUILD_SEQUENCE_DESCRIPTORS: readonly BuildSequenceDescriptor[] = [
  {
    id: BUILD_SEQUENCE_ID,
    scenario: "clean",
    baselineId: "tsbuild/tsx with dts emit",
    baselinePath: "tsc/testdata/baselines/reference/tsbuild/clean/tsx-with-dts-emit.js",
    baselineSha256: "544e54cdfd28cf5bb6a82e2fc0200d3f7ada0be885a5eadb3cf4097e3a43ec3f",
    cwd,
    command: "tsgo",
    sourcePins: testSourcePins,
    phases: [
      { header: "", argv: firstArgs, kind: "build", cacheProjects: ["project/tsconfig.json"] },
      { header: "Edit [0]:: no change\n\n", argv: firstArgs, kind: "no-change" },
      { header: "Edit [1]:: clean build\n\n", argv: cleanArgs, kind: "clean" },
    ],
  },
  {
    id: NO_CHANGE_BUILD_SEQUENCE_ID,
    scenario: "solution",
    baselineId: "tsbuild/verify that subsequent builds after initial build doesnt build anything",
    baselinePath: "tsc/testdata/baselines/reference/tsbuild/solution/verify-that-subsequent-builds-after-initial-build-doesnt-build-anything.js",
    baselineSha256: "123aa78505f81c127ae3418160c776fab3b569480073d392b7203f958b42403f",
    cwd,
    command: "tsgo",
    sourcePins: testSourcePins,
    phases: [
      { header: "", argv: solutionArgs, kind: "build",
        cacheProjects: ["src/folder/tsconfig.json", "src/folder2/tsconfig.json", "tests/tsconfig.json"] },
      { header: "Edit [0]:: no change\n\n", argv: solutionArgs, kind: "no-change" },
    ],
  },
];

export const RC_BUILD_SEQUENCE_DESCRIPTORS: readonly BuildSequenceDescriptor[] = [
  {
    ...BUILD_SEQUENCE_DESCRIPTORS[0]!,
    command: "tsc",
    baselineSha256: "af9e36fa59d8288e7915aa8a34d00a57f7fb3194fcc8deb6e3e49453f991179b",
    sourcePins: rcTestSourcePins,
  },
  {
    ...BUILD_SEQUENCE_DESCRIPTORS[1]!,
    command: "tsc",
    baselineSha256: "d08efa3ac275094d45ca3573b9d57a726c8c339be2d71432ae1e9c120cf79b58",
    sourcePins: rcTestSourcePins,
  },
];

export function buildSequenceDescriptor(id: string, release: BuildRelease = "beta"): BuildSequenceDescriptor | undefined {
  return (release === "rc" ? RC_BUILD_SEQUENCE_DESCRIPTORS : BUILD_SEQUENCE_DESCRIPTORS).find((descriptor) => descriptor.id === id);
}

export interface Phase {
  argv: readonly string[];
  output: string;
  status: number;
  post: ReadonlyMap<string, string>;
  actions: readonly string[];
}

export interface BuildSequence {
  id: string;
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

/** Remove the runner's private cache prose after the filesystem diff. The
 * release CLI has no receipt for this state, so it never enters the verdict. */
function stripCacheSuffix(remainder: string, projects: readonly string[]): string {
  if (projects.length === 0) return remainder;
  const first = projects[0]!;
  const marker = `\n\n${first}::\nSemanticDiagnostics::\n`;
  const index = remainder.indexOf(marker);
  if (index < 0) throw new Error("Unrecognized official Build cache section");
  let rest = remainder.slice(index + 2);
  for (const [i, project] of projects.entries()) {
    const head = `${project}::\nSemanticDiagnostics::\n`;
    if (!rest.startsWith(head)) throw new Error("Unrecognized official Build cache project");
    rest = rest.slice(head.length);
    const signatures = rest.indexOf("Signatures::\n");
    if (signatures < 0) throw new Error("Unrecognized official Build cache signatures");
    const refresh = rest.slice(0, signatures);
    if (!/^(?:\*refresh\*    [^\n]+\n)+$/.test(refresh)) throw new Error("Unrecognized official Build cache refresh");
    rest = rest.slice(signatures + "Signatures::\n".length);
    if (rest.startsWith("(stored at emit) ")) {
      const eol = rest.indexOf("\n");
      if (eol < 0) throw new Error("Unrecognized official Build cache signature record");
      rest = rest.slice(eol + 1);
    }
    if (i < projects.length - 1) {
      if (!rest.startsWith("\n")) throw new Error("Unrecognized official Build cache separator");
      rest = rest.slice(1);
    }
  }
  if (!/^\n*$/.test(rest)) throw new Error("Unrecognized official Build cache trailer");
  return `${remainder.slice(0, index)}\n`;
}

export function recoverBuildSequence(record: CliInventoryRecord, corpus: string, release: BuildRelease = "beta"): BuildSequence {
  const descriptor = buildSequenceDescriptor(record.id, release);
  if (!descriptor || record.kind !== "build" || record.scenario !== descriptor.scenario || record.baseline !== "tsbuild" ||
      record.edits !== descriptor.phases.length - 1 || record.cwd !== descriptor.cwd ||
      JSON.stringify(record.args) !== JSON.stringify(descriptor.phases[0]!.argv) || record.ignoreCase ||
      record.outputIsTTY || record.windowsStyleRoot || record.envKeys.length || record.baselineId !== descriptor.baselineId) {
    throw new Error("Official build sequence identity or host controls differ");
  }
  const pinned = (path: string, hash: string) => {
    const bytes = readFileSync(join(corpus, path));
    const blob = spawnSync("git", ["-C", corpus, "show", `HEAD:${path}`], { timeout: 10_000 });
    if (sha256(bytes) !== hash || blob.status !== 0 || sha256(blob.stdout) !== hash) throw new Error(`Pinned build sequence source changed: ${path}`);
    return bytes.toString("utf8");
  };
  for (const source of descriptor.sourcePins) pinned(source.path, source.sha256);
  const baseline = pinned(descriptor.baselinePath, descriptor.baselineSha256);
  const prefix = `currentDirectory::${descriptor.cwd}\nuseCaseSensitiveFileNames::true\nInput::\n`;
  if (!baseline.startsWith(prefix)) throw new Error("Unrecognized initial Build tree framing");
  const command = (argv: readonly string[]) => `${descriptor.command} ${argv.join(" ")}\n`;
  const start = baseline.indexOf(`\n${command(descriptor.phases[0]!.argv)}`, prefix.length);
  const sections = baseline.slice(start + 1).split(/(?=^Edit \[\d+\]::)/m);
  if (start < 0 || sections.length !== descriptor.phases.length) throw new Error("Unrecognized Build edit framing");
  const tree = new Map<string, string>();
  const sequenceCwd = descriptor.cwd;
  let library: BuildSequence["fixtureLibrary"] | undefined;
  function delta(section: string, initial = false): void {
    const cells = [...section.matchAll(fxHeader)];
    if ((cells[0]?.index ?? section.length) !== 0 && section.trim()) throw new Error("Unrecognized filesystem record");
    for (const [i, cell] of cells.entries()) {
      const [, path, operation] = cell;
      const next = cells[i + 1]?.index ?? section.length;
      if (path === undefined || posix.normalize(path) !== path || !path.startsWith(`${sequenceCwd}/`) && path !== declaration) throw new Error("Unverified Build output path");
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
  if (files.some(({ path }) => !path.startsWith(`${descriptor.cwd}/`))) throw new Error("Build sequence inputs outside cwd are not supported");
  const phases = sections.map((section, i) => {
    const phase = descriptor.phases[i]!;
    const begin = phase.header + command(phase.argv);
    if (!section.startsWith(begin)) throw new Error("Build phase argv differs");
    const parsed = /^ExitStatus:: ([A-Za-z_]+)\nOutput::\n/.exec(section.slice(begin.length));
    const status = statusTable.indexOf(parsed?.[1] ?? "");
    if (!parsed || status < 0) throw new Error("Build phase exit framing differs");
    let remainder = section.slice(begin.length + parsed[0].length);
    if (phase.cacheProjects !== undefined) remainder = stripCacheSuffix(remainder, phase.cacheProjects);
    if (phase.kind === "clean") {
      // One trailing LF closes the full filesystem diff, separate from entries.
      if (!remainder.endsWith("\n\n")) throw new Error("Unrecognized clean diff trailer");
      remainder = remainder.slice(0, -1);
    }
    const firstChange = /^\/\/\/\/ \[/m.exec(remainder)?.index ?? remainder.length;
    const output = remainder.slice(0, firstChange);
    delta(remainder.slice(firstChange));
    return { argv: phase.argv, status, output, post: new Map([...tree].map(([path, text]) => [posix.relative(descriptor.cwd, path), sha256(text)])), actions: buildSequenceActions(output, descriptor.cwd) };
  });
  if (library === undefined) throw new Error("No official declaration-library bytes recorded");
  return { id: descriptor.id, cwd: descriptor.cwd, files, phases, baselineSha256: descriptor.baselineSha256, fixtureLibrary: library };
}
