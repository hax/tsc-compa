import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { join, posix } from "node:path";
import betaPins from "../config/official-ts71-cli-cold-incremental.json";
import rcPins from "../config/official-ts71-cli-rc-cold-incremental.json";
import { sha256 } from "../src/provenance.ts";
import type { OfficialCliRelease } from "../src/official-cli-fixture.ts";
import type { CliCaptureCase, CliCaptureFile, CliInventoryRecord } from "./official-cli-inventory.ts";

interface ColdIncrementalPin {
  baseline: string;
  sha256: string;
  buildInfoPath: string;
  captureSha256: string;
}
const pins: Record<OfficialCliRelease, Readonly<Record<string, ColdIncrementalPin>>> = { beta: betaPins, rc: rcPins };

/** True when `path` is lexically inside `root` and is not the root itself. */
function insideRoot(root: string, path: string): boolean {
  const normalizedRoot = root.endsWith("/") ? root : `${root}/`;
  return path.startsWith(normalizedRoot) && path.length > normalizedRoot.length;
}

/** Validate the selected project-relative state path before touching the host. */
function coldIncrementalPath(root: string, path: string): { physicalRoot: string; relative: string; file: string } {
  if (path.startsWith("/") || path === ".." || path.startsWith("../") || path.length === 0) {
    throw new Error("build-info path is not project-relative");
  }
  const relative = posix.normalize(path);
  if (relative === "." || relative.startsWith("../") || relative.includes("\\")) {
    throw new Error("build-info path is not a safe project-relative path");
  }
  const physicalRoot = realpathSync(root);
  const file = join(physicalRoot, ...relative.split("/"));
  if (!insideRoot(physicalRoot, file)) throw new Error("build-info path is outside the temporary project root");
  return { physicalRoot, relative, file };
}

function symlinkAncestor(root: string, relative: string): boolean {
  let current = root;
  for (const part of relative.split("/")) {
    current = join(current, part);
    const stat = lstatSync(current, { throwIfNoEntry: false });
    if (stat === undefined) return false;
    if (stat.isSymbolicLink()) return true;
  }
  return false;
}

/** The selected build-info path must be absent before the candidate starts. */
export function verifyColdIncrementalInitiallyAbsent(root: string, path: string): { path: string } {
  const { physicalRoot, relative, file } = coldIncrementalPath(root, path);
  if (symlinkAncestor(physicalRoot, relative)) throw new Error("build-info path has a symbolic link before execution");
  if (lstatSync(file, { throwIfNoEntry: false }) !== undefined) throw new Error("build-info already exists before execution");
  return { path: relative };
}

/**
 * Verify the candidate actually wrote a new, plain state file at the pinned
 * path. Atomic rename is valid compiler I/O, so this does not require observing
 * the intermediate file. It does require:
 * - the selected path was absent before execution (caller's prepare hook);
 * - the selected path is inside the temporary root and has no symlink ancestor
 *   or final component, so the realized file cannot escape the root;
 * - the realized file has no external hard links;
 * - the bytes identify the released compiler.
 */
export function verifyColdIncrementalReceipt(root: string, path: string, expectedVersion: string):
  { path: string; sha256: string; version: string; resolvedPath: string } {
  const { physicalRoot, relative, file } = coldIncrementalPath(root, path);
  if (symlinkAncestor(physicalRoot, relative)) {
    throw new Error("build-info path has a symbolic link in its realized path");
  }
  const stat = lstatSync(file);
  if (!stat.isFile()) throw new Error("build-info is not a new plain file at the expected path");
  if (stat.nlink !== 1) throw new Error("build-info has external hard links, so its realized identity is not confined to the temporary root");
  const resolved = realpathSync(file);
  if (!insideRoot(physicalRoot, resolved)) throw new Error("build-info resolves outside the temporary project root");
  const bytes = readFileSync(resolved);
  const content = JSON.parse(bytes.toString("utf8"));
  if (content?.version !== expectedVersion) throw new Error("new build-info does not identify the released compiler");
  return { path: relative, sha256: sha256(bytes), version: content.version, resolvedPath: resolved };
}

export function coldIncrementalCaptureSha256(capture: CliCaptureCase): string {
  const capturedRegular = [...capture.files].filter(({ symlink }) => symlink === undefined).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  if (capturedRegular.some(({ content }) => content === undefined)) throw new Error("invalid captured regular file");
  return sha256(JSON.stringify([capture.baselineId, capture.cwd, capture.args, capture.status, sha256(capture.output),
    capturedRegular.map(({ path, content }) => [path, sha256(content!)])]));
}

export function coldIncrementalBaselinePath(record: CliInventoryRecord): string {
  const prefix = `${record.baseline}/`;
  if (!record.baselineId.startsWith(prefix) || record.scenario.length === 0) throw new Error("invocation has no official baseline path");
  return `${record.scenario}/${record.baselineId.slice(prefix.length).replaceAll(" ", "-")}.js`;
}

/** A released CLI uses the incremental path itself when the original config calls
 * for it. A new build-info file in the initial official run proves that the same
 * path wasn't populated by a previous invocation. No flags or config are changed. */
export function coldIncrementalBuildInfo(record: CliInventoryRecord, capture: CliCaptureCase, files: readonly CliCaptureFile[],
  virtualRoot: string, checkout?: string, release: OfficialCliRelease = "beta"): { path: string } | { reason: string } {
  const gap = (detail: string) => ({ reason: `incremental Program: ${detail}` });
  const pin = pins[release][record.id];
  if (!pin || !checkout) return gap(`no pinned ${release} initial-run baseline`);
  if (record.kind !== "check" || record.edits !== 0 || record.ignoreCase || record.outputIsTTY || record.envKeys.length ||
      record.windowsStyleRoot || record.id !== capture.id || record.baselineId !== capture.baselineId ||
      JSON.stringify(record.args) !== JSON.stringify(capture.args)) return gap("not the pinned one-shot call");
  let captureSha256: string;
  try {
    captureSha256 = coldIncrementalCaptureSha256(capture);
  } catch {
    return gap("invalid captured regular file");
  }
  if (captureSha256 !== pin.captureSha256) return gap("structured invocation, tree or diagnostics differ from the pinned capture");
  try {
    const bytes = readFileSync(join(checkout, "tsc/testdata/baselines/reference/tsc", pin.baseline));
    if (sha256(bytes) !== pin.sha256) return gap("pinned initial-run baseline SHA-256 differs");
    const text = bytes.toString("utf8");
    const header = `currentDirectory::${capture.cwd}\nuseCaseSensitiveFileNames::true\nInput::\n`;
    const command = `\n\n${release === "rc" ? "tsc" : "tsgo"} ${(capture.args ?? []).join(" ")}\n`;
    const end = text.indexOf(command, header.length);
    if (!text.startsWith(header) || end < 0) return gap("cwd or argv differs from the baseline");
    const links: string[] = [];
    const regular = text.slice(header.length, end + 1).replace(/^\/\/\/\/ \[([^\]\r\n]+)\] -> ([^\r\n]+) \*new\*\n/gm, (_line: string, path: string, target: string) => {
      links.push(JSON.stringify([path, target]));
      return "";
    });
    const sorted = [...files].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
    const tree = sorted.filter((f) => f.symlink === undefined).map(({ path, content }) => `//// [${path}] *new* \n${content}\n`).join("");
    const actualLinks = sorted.filter((f) => f.symlink !== undefined).map(({ path, symlink }) => JSON.stringify([path, symlink]));
    if (tree !== regular || JSON.stringify(links.sort()) !== JSON.stringify(actualLinks.sort())) return gap("initial file tree differs from the baseline");
    const output = text.indexOf("\nOutput::\n", end + command.length);
    if (output < 0 || text.includes("\n\nEdit [") || !text.slice(output).includes(`\n//// [${pin.buildInfoPath}] *new* \n`) ||
        files.some(({ path, symlink }) => path === pin.buildInfoPath || (symlink !== undefined && pin.buildInfoPath.startsWith(`${path}/`)))) {
      return gap("official initial run does not prove a new build-info file");
    }
    const path = posix.relative(virtualRoot, pin.buildInfoPath);
    if (!path || path.startsWith("../") || path === ".." || path.startsWith("/")) return gap("build-info path is outside the delivered tree");
    return { path };
  } catch (error) { return gap(String(error)); }
}
