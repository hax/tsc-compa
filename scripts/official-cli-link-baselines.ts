// The historical CLI probe used POSIX mode bits to identify Go fs.ModeSymlink.
// The official runner's initial baseline uses the correct bit and records the
// complete list. Only these audited invocations are eligible for supplementation.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sha256 } from "../src/provenance.ts";
import type { OfficialCliRelease } from "../src/official-cli-fixture.ts";
import type { CliCaptureCase, CliCaptureFile, CliInventoryRecord } from "./official-cli-inventory.ts";

const baselines = new Map([
  ["TestTscDeclarationEmit/tsc/when_pkg_references_sibling_package_through_indirect_symlink", {
    path: "tsc/testdata/baselines/reference/tsc/declarationEmit/when-pkg-references-sibling-package-through-indirect-symlink.js",
    sha256: "37a8e0c66f954c8afe1f8885c2cfb023ed5bbe80a9975a23c3d88a2e5fd0cdb1", links: 2,
    captureInputSha256: "e30cae228cd44d58a37c8f0449e4d3599f0aeaac9c1107da75ce6a90b99c2d90",
  }],
  ["TestTscDeclarationEmit/tsc/when_same_version_is_referenced_through_source_and_another_symlinked_package", {
    path: "tsc/testdata/baselines/reference/tsc/declarationEmit/when-same-version-is-referenced-through-source-and-another-symlinked-package.js",
    sha256: "7013773ed60950f7f5fbfdc9f650d0a8a8c5567424103767dba6c1d9765340a9", links: 1,
    captureInputSha256: "5387457c54aae5c4e0a9831e296128c7fc5c19a4af4e5da8853d9c61a1bd5f03",
  }],
  ["TestTscDeclarationEmit/tsc/when_same_version_is_referenced_through_source_and_another_symlinked_package_with_indirect_link", {
    path: "tsc/testdata/baselines/reference/tsc/declarationEmit/when-same-version-is-referenced-through-source-and-another-symlinked-package-with-indirect-link.js",
    sha256: "63fa6738d5c33981502f4a0eb20ad70518f3c8030b2f97ac4d455eee40790ce8", links: 2,
    captureInputSha256: "b5638e53360eb3d88e66b35bcf5138d0852b0117bc3ab108f4082bd286989118",
  }],
  ["TestTscExtends/tsc/resolves_the_symlink_path", {
    path: "tsc/testdata/baselines/reference/tsc/extends/resolves-the-symlink-path.js",
    sha256: "7213c25b23df57af0f39408a142c1f1e12d833e6637e33abdf8e056b8a4364ae", links: 1,
    captureInputSha256: "1630c06e4da25f6e5675dd02b6f127f6ebb05e4d5123a8f55b1fb88af1a18b93",
  }],
  ["TestTscModuleResolution/tsc/pnpm_style_layout", {
    path: "tsc/testdata/baselines/reference/tsc/moduleResolution/pnpm-style-layout.js",
    sha256: "d3fd6d9e0f149f8d310ce7e8b4e8a27ac2c60d3783a531c32831c353432e8ac0", links: 7,
    captureInputSha256: "8e77786f0c92165b80e3fb9e1cf8e3e5eab0db7500dffd9311081e43ce517aec",
  }],
]);

/** Match every regular file byte, the runner cwd, and the original call before accepting any links. */
export function recoverHistoricalCliLinks(record: CliInventoryRecord, capture: CliCaptureCase, checkout?: string,
  release: OfficialCliRelease = "beta"):
  { status: "ok"; files: readonly CliCaptureFile[] } | { status: "uncovered"; reason: string } {
  if (release !== "beta") return { status: "ok", files: capture.files };
  const spec = baselines.get(record.id);
  if (spec === undefined) return { status: "ok", files: capture.files };
  const gap = (detail: string) => ({ status: "uncovered" as const, reason: `historical capture omits required official symlink inputs: ${detail}` });
  if (checkout === undefined) return gap("no pinned TypeScript baseline checkout supplied");
  if (record.id !== capture.id || record.baselineId !== capture.baselineId || record.cwd !== capture.cwd ||
      record.kind !== "check" || record.edits !== 0 || record.ignoreCase || capture.args === null ||
      JSON.stringify(record.args) !== JSON.stringify(capture.args)) {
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
  const ordered = [...capturedRegular].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  // A rendered command loses tokens, and baseline headers are legal source
  // text. Lock the exact tuple from the historical capture, not its rendering.
  // Bind path and bytes separately for every regular file.
  const structured = sha256(JSON.stringify([capture.id, capture.baselineId, capture.cwd, capture.args,
    ordered.map(({ path, content }) => [path, content === undefined ? null : sha256(content)])]));
  if (structured !== spec.captureInputSha256) return gap("structured argv or regular file evidence differs from the locked capture");
  const rendered = ordered
    .map(({ path, content }) => `//// [${path}] *new* \n${content}\n`).join("");
  if (capturedRegular.some(({ content, path }) => content === undefined || added.has(path)) || rendered !== regular) {
    return gap("captured regular files do not exactly match the initial baseline");
  }
  if (capture.files.some(({ path, symlink }) => symlink !== undefined && added.get(path) !== symlink)) {
    return gap("capture has a link conflicting with the initial baseline");
  }
  return { status: "ok", files: [...capturedRegular, ...links] };
}
