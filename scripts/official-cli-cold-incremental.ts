import { lstatSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import pins from "../config/official-ts71-cli-cold-incremental.json";
import { sha256 } from "../src/provenance.ts";
import type { CliCaptureCase, CliCaptureFile, CliInventoryRecord } from "./official-cli-inventory.ts";

/** Verify the candidate actually wrote a new, plain state file at the pinned path. */
export function verifyColdIncrementalReceipt(root: string, path: string, expectedVersion: string):
  { path: string; sha256: string; version: string } {
  const file = posix.join(root, path);
  if (!lstatSync(file).isFile()) throw new Error("build-info is not a new plain file at the expected path");
  const bytes = readFileSync(file);
  const content = JSON.parse(bytes.toString("utf8"));
  if (content?.version !== expectedVersion) throw new Error("new build-info does not identify the released compiler");
  return { path, sha256: sha256(bytes), version: content.version };
}

/** A released CLI uses the incremental path itself when the original config calls
 * for it. A new build-info file in the initial official run proves that the same
 * path wasn't populated by a previous invocation. No flags or config are changed. */
export function coldIncrementalBuildInfo(record: CliInventoryRecord, capture: CliCaptureCase, files: readonly CliCaptureFile[],
  virtualRoot: string, checkout?: string): { path: string } | { reason: string } {
  const gap = (detail: string) => ({ reason: `incremental Program: ${detail}` });
  const pin = Object.hasOwn(pins, record.id) ? pins[record.id as keyof typeof pins] : undefined;
  if (!pin || !checkout) return gap("no pinned initial-run baseline");
  if (record.kind !== "check" || record.edits !== 0 || record.ignoreCase || record.outputIsTTY || record.envKeys.length ||
      record.windowsStyleRoot || record.id !== capture.id || record.baselineId !== capture.baselineId ||
      JSON.stringify(record.args) !== JSON.stringify(capture.args)) return gap("not the pinned one-shot call");
  const capturedRegular = [...capture.files].filter(({ symlink }) => symlink === undefined).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  if (capturedRegular.some(({ content }) => content === undefined)) return gap("invalid captured regular file");
  const captureSha256 = sha256(JSON.stringify([capture.baselineId, capture.cwd, capture.args, capture.status, sha256(capture.output),
    capturedRegular.map(({ path, content }) => [path, sha256(content!)])]));
  if (captureSha256 !== pin.captureSha256) return gap("structured invocation, tree or diagnostics differ from the pinned capture");
  try {
    const bytes = readFileSync(join(checkout, "tsc/testdata/baselines/reference/tsc", pin.baseline));
    if (sha256(bytes) !== pin.sha256) return gap("pinned initial-run baseline SHA-256 differs");
    const text = bytes.toString("utf8");
    const header = `currentDirectory::${capture.cwd}\nuseCaseSensitiveFileNames::true\nInput::\n`;
    const command = `\n\ntsgo ${(capture.args ?? []).join(" ")}\n`;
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
