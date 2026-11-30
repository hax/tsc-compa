import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { gunzipSync } from "node:zlib";
import { prepareReference } from "../scripts/reuse-official-ts71-reference.ts";
import { verifyCliInventory } from "../scripts/official-cli-inventory.ts";
import { recoverHistoricalCliLinks } from "../scripts/official-cli-link-baselines.ts";
import { plannedOfficialCliCases } from "../scripts/official-cli-suite.ts";

const locked = gunzipSync(readFileSync(new URL("../config/evidence/ts71/cli.json.gz", import.meta.url)));
const inventory = verifyCliInventory(JSON.parse(prepareReference("cli", locked).output.toString()));
const cases = [
  { id: "TestTscDeclarationEmit/tsc/when_pkg_references_sibling_package_through_indirect_symlink",
    baseline: "declarationEmit/when-pkg-references-sibling-package-through-indirect-symlink.js", linkCount: 2, regularCount: 9 },
  { id: "TestTscDeclarationEmit/tsc/when_same_version_is_referenced_through_source_and_another_symlinked_package",
    baseline: "declarationEmit/when-same-version-is-referenced-through-source-and-another-symlinked-package.js", linkCount: 1, regularCount: 8 },
  { id: "TestTscDeclarationEmit/tsc/when_same_version_is_referenced_through_source_and_another_symlinked_package_with_indirect_link",
    baseline: "declarationEmit/when-same-version-is-referenced-through-source-and-another-symlinked-package-with-indirect-link.js", linkCount: 2, regularCount: 8, projectRootGap: true },
  { id: "TestTscExtends/tsc/resolves_the_symlink_path", baseline: "extends/resolves-the-symlink-path.js", linkCount: 1, regularCount: 4 },
  { id: "TestTscModuleResolution/tsc/pnpm_style_layout", baseline: "moduleResolution/pnpm-style-layout.js", linkCount: 7, regularCount: 13 },
];
const corpus = process.env.TSC_PINNED_CORPUS;

test.each(cases)("rejects missing or substituted initial baseline for $id", ({ id, baseline }) => {
  const record = inventory.records.find((row) => row.id === id)!;
  const capture = inventory.captured.find((row) => row.id === id)!;
  expect(recoverHistoricalCliLinks(record, capture)).toMatchObject({ status: "uncovered", reason: expect.stringContaining("checkout") });
  const root = mkdtempSync(join(tmpdir(), "tsc-link-baseline-test-"));
  try {
    const dest = join(root, "tsc/testdata/baselines/reference/tsc", baseline);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, `currentDirectory::${capture.cwd}\nuseCaseSensitiveFileNames::true\nInput::\n//// [/guessed] -> /guessed-target *new*\n\ntsgo ${capture.args!.join(" ")}\n`);
    expect(recoverHistoricalCliLinks(record, capture, root)).toMatchObject({ status: "uncovered", reason: expect.stringContaining("SHA-256") });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test.skipIf(corpus === undefined).each(cases)("reconciles initial input files and links for $id", async ({ id, linkCount, regularCount, projectRootGap }) => {
  const record = inventory.records.find((row) => row.id === id)!;
  const capture = inventory.captured.find((row) => row.id === id)!;
  const recovered = recoverHistoricalCliLinks(record, capture, corpus);
  expect(recovered.status).toBe("ok");
  if (recovered.status !== "ok") throw new Error(recovered.reason);
  expect(recovered.files.filter(({ content }) => content !== undefined)).toEqual([...capture.files]);
  const links = recovered.files.filter(({ symlink }) => symlink !== undefined);
  expect(links).toHaveLength(linkCount);
  expect(capture.files).toHaveLength(regularCount);
  const entry = plannedOfficialCliCases(inventory, { checkout: corpus }).find((row) => row.id === id)!;
  const restored = await entry.restore();
  if (projectRootGap) {
    expect(restored).toMatchObject({ status: "uncovered", reason: expect.stringContaining("common root /") });
  } else {
    if (restored.status !== "ok") throw new Error(restored.reason);
    expect(restored.input.files.filter(({ kind }) => kind === "symlink")).toHaveLength(linkCount);
    expect(restored.input.invocation).toEqual({ kind: "cli", args: capture.args! });
  }
  expect(recoverHistoricalCliLinks(record, { ...capture, args: ["--pretty"] }, corpus)).toMatchObject({ status: "uncovered" });
  expect(recoverHistoricalCliLinks(record, { ...capture, cwd: "/other" }, corpus)).toMatchObject({ status: "uncovered" });
  expect(recoverHistoricalCliLinks(record, { ...capture, files: capture.files.slice(1) }, corpus)).toMatchObject({ status: "uncovered" });
  expect(recoverHistoricalCliLinks({ ...record, baselineId: "tsc/other" }, { ...capture, baselineId: "tsc/other" }, corpus)).toMatchObject({ status: "uncovered" });
  if (capture.args!.length > 2) {
    const joined = [capture.args![0]!, capture.args!.slice(1).join(" ")];
    expect(recoverHistoricalCliLinks({ ...record, args: joined }, { ...capture, args: joined }, corpus)).toMatchObject({ status: "uncovered" });
  }
  const sorted = [...capture.files].sort((a, b) => a.path < b.path ? -1 : 1);
  const target = sorted.at(-2)!, removed = sorted.at(-1)!;
  const disguised = [...sorted.slice(0, -2), { ...target, content: `${target.content}\n//// [${removed.path}] *new* \n${removed.content}` }];
  expect(recoverHistoricalCliLinks(record, { ...capture, files: disguised }, corpus)).toMatchObject({ status: "uncovered" });
  const [first, ...remaining] = capture.files;
  expect(recoverHistoricalCliLinks(record, { ...capture, files: [{ ...first!, content: first!.content + "\n" }, ...remaining] }, corpus)).toMatchObject({ status: "uncovered" });
  expect(recoverHistoricalCliLinks(record, { ...capture, files: [...capture.files, { ...links[0]!, symlink: "/wrong" }] }, corpus)).toMatchObject({ status: "uncovered" });
});
