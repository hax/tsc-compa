// The historical CLI probe used POSIX mode bits to identify Go fs.ModeSymlink.
// The official runner's initial baseline uses the correct bit and records the
// complete list. Only these audited invocations are eligible for supplementation.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sha256 } from "../src/provenance.ts";
import type { CliCaptureCase, CliCaptureFile, CliInventoryRecord } from "./official-cli-inventory.ts";

const baselines = new Map([
  ["TestTscExtends/tsc/resolves_the_symlink_path", {
    path: "tsc/testdata/baselines/reference/tsc/extends/resolves-the-symlink-path.js",
    sha256: "7213c25b23df57af0f39408a142c1f1e12d833e6637e33abdf8e056b8a4364ae", links: 1,
  }],
  ["TestTscModuleResolution/tsc/pnpm_style_layout", {
    path: "tsc/testdata/baselines/reference/tsc/moduleResolution/pnpm-style-layout.js",
    sha256: "d3fd6d9e0f149f8d310ce7e8b4e8a27ac2c60d3783a531c32831c353432e8ac0", links: 7,
  }],
]);

/** Match every regular file byte, the runner cwd, and the original call before accepting any links. */
export function recoverHistoricalCliLinks(record: CliInventoryRecord, capture: CliCaptureCase, checkout?: string):
  { status: "ok"; files: readonly CliCaptureFile[] } | { status: "uncovered"; reason: string } {
  const spec = baselines.get(record.id);
  if (spec === undefined) return { status: "ok", files: capture.files };
  const gap = (detail: string) => ({ status: "uncovered" as const, reason: `historical capture omits required official symlink inputs: ${detail}` });
  if (checkout === undefined) return gap("no pinned TypeScript baseline checkout supplied");
  if (record.kind !== "check" || record.edits !== 0 || record.ignoreCase || capture.args === null) {
    return gap("invocation does not match the one-shot case-sensitive baseline");
  }
  let bytes: Buffer;
  try {
    bytes = readFileSync(join(checkout, spec.path));
  } catch {
    return gap(`cannot read ${spec.path}`);
  }
  if (sha256(bytes) !== spec.sha256) return gap(`pinned baseline SHA-256 differs: ${spec.path}`);
  const text = bytes.toString("utf8");
  const header = `currentDirectory::${capture.cwd}\nuseCaseSensitiveFileNames::true\nInput::\n`;
  const invocation = `\n\ntsgo ${capture.args.join(" ")}\n`;
  const end = text.indexOf(invocation, header.length);
  if (!text.startsWith(header) || end === -1) return gap("cwd or argv does not match the baseline");
  // Read only the first Input section. A later output or edit may contain
  // different links and must never be used to repair the initial tree.
  const links: { path: string; symlink: string }[] = [];
  const initial = text.slice(header.length, end + 1);
  const regular = initial.replace(/^\/\/\/\/ \[([^\]\r\n]+)\] -> ([^\r\n]+) \*new\*\n/gm, (_, path: string, symlink: string) => {
    links.push({ path, symlink });
    return "";
  });
  const added = new Map(links.map(({ path, symlink }) => [path, symlink]));
  if (links.length !== spec.links || added.size !== links.length) return gap("wrong baseline link count");
  const capturedRegular = capture.files.filter(({ symlink }) => symlink === undefined);
  const rendered = [...capturedRegular].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0)
    .map(({ path, content }) => `//// [${path}] *new* \n${content}\n`).join("");
  if (capturedRegular.some(({ content, path }) => content === undefined || added.has(path)) || rendered !== regular) {
    return gap("captured regular files do not exactly match the initial baseline");
  }
  if (capture.files.some(({ path, symlink }) => symlink !== undefined && added.get(path) !== symlink)) {
    return gap("capture has a link conflicting with the initial baseline");
  }
  return { status: "ok", files: [...capturedRegular, ...links] };
}
