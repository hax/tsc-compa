import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runProjectCase } from "../src/project-runner.ts";
import { sha256 } from "../src/provenance.ts";
import { officialProjectCase, officialTestLibDirOf } from "../scripts/official-project-suite.ts";
import type { OfficialInventoryEntry } from "../src/official-inventory.ts";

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

test("pinned official Program input receives the mounted test library without falling back to CLI", async () => {
  const corpus = checkout();
  try {
    const planned = officialProjectCase(corpus.root, entry(sha256(SOURCE)));
    const restored = await planned.restore();
    expect(restored.status).toBe("ok");
    if (restored.status !== "ok") return;
    expect(restored.input.invocation).toEqual({ kind: "files", files: [".src/lib.tsx"], args: [] });
    expect(restored.input.program).toMatchObject({ programPasses: "independent-pre-post" });
    expect(restored.input.files.map((file) => file.path)).toContain(".lib/react16.d.ts");
    let invoked = false;
    const row = await runProjectCase("compiler/lib.tsx#default", restored, await planned.reference(), async (id) => {
      invoked = true;
      return { id, status: "ok", diagnostics: [] };
    });
    expect(invoked).toBe(false);
    expect(row.coverage).toMatchObject({ result: "uncovered", stage: "invocation", restored: true, executed: false });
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
