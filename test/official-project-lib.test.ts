import { expect, test } from "bun:test";
import { lstatSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TscCliAdapter } from "../src/adapters/tsc-cli.ts";
import { runProjectCase } from "../src/project-runner.ts";
import { sha256 } from "../src/provenance.ts";
import { officialProjectCase, officialTestLibDirOf } from "../scripts/official-project-suite.ts";
import type { OfficialInventoryEntry } from "../src/official-inventory.ts";

const TSC = join(import.meta.dir, "..", "node_modules/typescript-7-1/bin/tsc");
const hasRealTsc = lstatSync(TSC, { throwIfNoEntry: false }) !== undefined;

const SOURCE = [
  "/// <reference path=\"/.lib/react16.d.ts\" />",
  "import { value } from \"react\";",
  "export const bad: string = value;",
].join("\n");

function checkout(): { root: string; cleanup: () => void } {
  const root = mkdtempSync(join(tmpdir(), "tsc-official-lib-"));
  mkdirSync(join(root, "tsc/testdata/tests/cases/compiler"), { recursive: true });
  mkdirSync(join(root, "tsc/testdata/tests/lib"), { recursive: true });
  writeFileSync(join(root, "tsc/testdata/tests/cases/compiler/lib.tsx"), SOURCE);
  writeFileSync(join(root, "tsc/testdata/tests/lib/react16.d.ts"), "declare module \"react\" { export const value: number; }\n");
  return { root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

function entry(sourceSha256: string): OfficialInventoryEntry {
  return {
    id: "compiler/lib.tsx#default", suite: "compiler", source: "compiler/lib.tsx",
    sourceSha256, status: "enumerated", runnerSkipReason: null,
    configuration: { settings: { jsx: "react", strict: "true", target: "es2015" }, name: "",
      configuredName: "lib.tsx", executionGate: "runs", executionGateReason: null },
    reference: { status: "inferred-unsupported", path: null, sha256: null, reason: "fixture has no recorded baseline" },
  };
}

test("pinned official project case receives the mounted test library and reports a real source diagnostic", async () => {
  const corpus = checkout();
  try {
    const planned = officialProjectCase(corpus.root, entry(sha256(SOURCE)));
    const restored = await planned.restore();
    expect(restored.status).toBe("ok");
    if (restored.status !== "ok") return;
    expect(restored.input.invocation).toMatchObject({ kind: "files", files: [".src/lib.tsx"] });
    expect(restored.input.files.map((file) => file.path)).toContain(".lib/react16.d.ts");

    if (!hasRealTsc) return;
    const adapter = new TscCliAdapter({ bin: TSC });
    const row = await runProjectCase("compiler/lib.tsx#default", restored, await planned.reference(), adapter.checkProject.bind(adapter));
    expect(row.coverage).toMatchObject({ result: "uncovered", stage: "reference", restored: true, executed: true });
    expect(row.actual?.some((diagnostic) => diagnostic.code === 6053)).toBe(false);
    expect(row.actual).toContainEqual(expect.objectContaining({ file: ".src/lib.tsx", line: 2, code: 2322, severity: "error" }));
  } finally { corpus.cleanup(); }
});

test("missing pinned test-library checkout stays uncovered before any candidate input is produced", async () => {
  const corpus = checkout();
  try {
    rmSync(join(corpus.root, "tsc/testdata/tests/lib"), { recursive: true, force: true });
    expect(officialTestLibDirOf(corpus.root)).toMatchObject({ reason: expect.stringContaining("tsc/testdata/tests/lib") });
    const restored = await officialProjectCase(corpus.root, entry(sha256(SOURCE))).restore();
    expect(restored.status).toBe("uncovered");
    if (restored.status !== "uncovered") return;
    expect(restored.reason).toContain("未交付官方 /.lib 挂载");
  } finally { corpus.cleanup(); }
});
