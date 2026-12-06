// The Beta build capture omitted fs.ModeSymlink entries in BOTH snapshots.
// The pinned official initial baseline exposes those links and exact targets;
// the post-build diff can't prove an unchanged link target. Do not copy the
// initial targets into the post-build tree and claim exact emit evidence.
// RC captures retain links in both snapshots and use that direct evidence.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import pins from "../config/official-ts71-build-links.json";
import { sha256 } from "../src/provenance.ts";
import type { CliCaptureCase, CliCaptureFile } from "./official-cli-inventory.ts";
import type { BuildRelease } from "./official-build-sequence.ts";

export function recoverHistoricalBuildLinks(capture: CliCaptureCase, corpus?: string, release: BuildRelease = "beta"):
  { status: "ok"; files: readonly CliCaptureFile[]; missingPostLinks: readonly string[] } | { status: "uncovered"; reason: string } {
  if (release === "rc") return { status: "ok", files: capture.files, missingPostLinks: [] };
  const pin = Object.hasOwn(pins, capture.id) ? pins[capture.id as keyof typeof pins] : undefined;
  if (!pin) return { status: "ok", files: capture.files, missingPostLinks: [] };
  const gap = (reason: string) => ({ status: "uncovered" as const, reason: `official build symlinks: ${reason}` });
  if (!corpus || capture.build !== true || capture.args === null || !capture.postFiles) return gap("missing pinned checkout or initial/final capture");
  const order = (files: readonly CliCaptureFile[]) => [...files].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const tape = (files: readonly CliCaptureFile[]) => order(files).map(({ path, content, symlink }) =>
    [path, content === undefined ? null : sha256(content), symlink ?? null]);
  const inputHash = sha256(JSON.stringify([capture.id, capture.baselineId, capture.cwd, capture.args, capture.status, sha256(capture.output),
    tape(capture.files), tape(capture.postFiles)]));
  if (inputHash !== pin.captureSha256) return gap("structured capture differs from the locked historical data");
  try {
    const bytes = readFileSync(join(corpus, "tsc/testdata/baselines/reference/tsbuild", pin.path));
    if (sha256(bytes) !== pin.sha256) return gap("initial baseline hash differs");
    const text = bytes.toString("utf8");
    const prefix = `currentDirectory::${capture.cwd}\nuseCaseSensitiveFileNames::true\nInput::\n`;
    const end = text.indexOf(`\n\ntsgo ${capture.args.join(" ")}\n`, prefix.length);
    if (!text.startsWith(prefix) || end < 0) return gap("initial baseline cwd or argv differs");
    const links: { path: string; symlink: string }[] = [];
    const regular = text.slice(prefix.length, end + 1).replace(/^\/\/\/\/ \[([^\]\r\n]+)\] -> ([^\r\n]+) \*new\*\n/gm,
      (_line: string, path: string, symlink: string) => { links.push({ path, symlink }); return ""; });
    const existing = new Set(capture.files.map(({ path }) => path));
    if (links.length !== pin.links || new Set(links.map(({ path }) => path)).size !== pin.links || links.some(({ path }) => existing.has(path)) ||
        regular !== order(capture.files).map(({ path, content }) => `//// [${path}] *new* \n${content}\n`).join("")) {
      return gap("initial file tree or link inventory did not match");
    }
    return { status: "ok", files: [...capture.files, ...links], missingPostLinks: links.map(({ path }) => path) };
  } catch (error) { return gap(String(error)); }
}
