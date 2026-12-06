import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { API } from "typescript-7-1/async";
import { createFileSystemWithLib } from "typescript-7-1/fs";
import type { ProjectApiClientLike } from "../src/adapters/project-async.ts";
import { replayOriginalConfigPrograms, type OriginalConfigProgramReplayResult } from "../src/program-config-replay.ts";
import { sha256 } from "../src/provenance.ts";
import { ORIGINAL_CONFIG_REPLAY_PILOT_ID } from "../scripts/official-ts71-program-replay.ts";
import lock from "../config/official-ts71-reference.json" with { type: "json" };

async function withReplay(
  request: Parameters<typeof replayOriginalConfigPrograms>[1],
  check: (replay: OriginalConfigProgramReplayResult) => Promise<void>,
) {
  const api = new API({ cwd: "/" });
  let replay: OriginalConfigProgramReplayResult | undefined;
  try {
    replay = await replayOriginalConfigPrograms(api as unknown as ProjectApiClientLike, request);
    await check(replay);
  } finally {
    await replay?.dispose();
    await api.close();
  }
}

test("original config replay preserves parse diagnostics, runner options, root order, and independent passes", async () => {
  const configPath = "/tsconfig.json";
  const configText = `{\n  "compilerOptions": {\n    "strictNullChecks": true\n  },\n  "files": ["a.ts", "b.ts"]\n}`;
  const fileSystem = createFileSystemWithLib([
    [configPath, configText],
    ["/a.ts", "const a: string = 1;\n"],
    ["/b.ts", "export {};\n"],
  ]);
  await withReplay({
    fileSystem,
    configPath,
    configSha256: sha256(configText),
    rootFiles: ["/b.ts", "/a.ts"],
    compilerOptions: {
      configFilePath: configPath,
      strictNullChecks: false,
      noEmit: true,
      newLine: 1,
      noErrorTruncation: true,
      skipDefaultLibCheck: true,
      traceResolution: true,
    },
    captureSuggestions: false,
  }, async (replay) => {
    expect(replay.original.roots).toEqual(["/a.ts", "/b.ts"]);
    expect(replay.original.options.strictNullChecks).toBe(true);
    expect(replay.original.diagnostics).toEqual([]);
    expect(replay.pre.roots).toEqual(["/b.ts", "/a.ts"]);
    expect(replay.post.roots).toEqual(["/b.ts", "/a.ts"]);
    expect(replay.pre.options).toMatchObject({ strictNullChecks: false, traceResolution: false, configFilePath: configPath });
    expect(replay.post.options).toMatchObject({ strictNullChecks: false, traceResolution: true, configFilePath: configPath });
    expect(replay.pre.configDiagnosticsMatched).toBe(true);
    expect(replay.post.configDiagnosticsMatched).toBe(true);
    expect(replay.pre.snapshotId).not.toBe(replay.post.snapshotId);
    expect(replay.parserSnapshotDisposedBeforePrograms).toBe(true);
    expect(replay.configurationSyntaxTree).toBe("not-transported");
    expect(replay.diagnostics.selected.map(({ code }) => code)).toEqual([2322]);
    expect(fileSystem.files[configPath]).toBe(configText);
  });
});

test("non-empty original config diagnostics stay an explicit invocation gap", async () => {
  const configPath = "/tsconfig.json";
  const configText = `{\n  "compilerOptions": {\n    "notARealOption": true\n  },\n  "files": ["a.ts"]\n}`;
  const api = new API({ cwd: "/" });
  try {
    await expect(replayOriginalConfigPrograms(api as unknown as ProjectApiClientLike, {
      fileSystem: createFileSystemWithLib([[configPath, configText], ["/a.ts", ""]]),
      configPath,
      configSha256: sha256(configText),
      rootFiles: ["/a.ts"],
      compilerOptions: { configFilePath: configPath, noEmit: true },
      captureSuggestions: false,
    })).rejects.toThrow("非空原配置诊断的文件名和起止位置");
  } finally {
    await api.close();
  }
}, 15_000);

test("synthetic replay does not retain the config AST used by program-option diagnostics", async () => {
  const configPath = "/tsconfig.json";
  const configText = `{\n  "compilerOptions": {\n    "module": "nodenext",\n    "moduleResolution": "bundler",\n    "noEmit": true\n  }\n}`;
  await withReplay({
    fileSystem: createFileSystemWithLib([[configPath, configText], ["/index.ts", ""]]),
    configPath,
    configSha256: sha256(configText),
    rootFiles: ["/index.ts"],
    compilerOptions: {
      module: 199,
      moduleResolution: 100,
      newLine: 1,
      noEmit: true,
      noErrorTruncation: true,
      skipDefaultLibCheck: true,
      target: 2,
      configFilePath: configPath,
    },
    captureSuggestions: false,
  }, async (replay) => {
    expect(replay.original.diagnostics).toEqual([]);
    expect(replay.diagnostics.selected.map(({ code }) => code)).toEqual([5095, 5109]);
    expect(replay.diagnostics.selected.every((diagnostic) => diagnostic.fileName === undefined && diagnostic.startPosition === undefined)).toBe(true);
    expect(replay.configurationSyntaxTree).toBe("not-transported");
    const program = replay.postProject.program as unknown as { getConfigFileNames(): Promise<readonly string[]> };
    expect(await program.getConfigFileNames()).toEqual([]);
  });
});

test("altered original config bytes are rejected before an API request", async () => {
  const configPath = "/tsconfig.json";
  await expect(replayOriginalConfigPrograms({} as ProjectApiClientLike, {
    fileSystem: { kind: "full", files: { [configPath]: "{}" } },
    configPath,
    configSha256: sha256("different"),
    rootFiles: [],
    compilerOptions: { configFilePath: configPath },
    captureSuggestions: false,
  })).rejects.toThrow("字节摘要");
});

const pinnedCheckout = process.env.TSC_TS71_REPLAY_CHECKOUT;
test.skipIf(!pinnedCheckout)("pinned tsconfigSimpleTest pilot checks every applicable official assertion without changing totals", async () => {
  const root = mkdtempSync(join(tmpdir(), "tsc-original-config-replay-"));
  const output = join(root, "report.json");
  try {
    const script = fileURLToPath(new URL("../scripts/official-ts71-program-replay.ts", import.meta.url));
    execFileSync(process.execPath, [script, pinnedCheckout!, output]);
    const report = JSON.parse(readFileSync(output, "utf8"));
    expect(report).toMatchObject({
      mode: "original-config-program-replay",
      runnerCommit: "3e9236361fa97a9e6c685f4833ac457ae2d8c50a",
      originalConfigBytes: true,
      virtualInheritedConfig: false,
      configurationSyntaxTreeReplay: false,
      nonEmptyConfigDiagnosticsReplay: false,
      officialInstances: 97,
      uncoveredRecordsRetained: 97,
      officialSuiteDenominatorChanged: false,
      officialSuiteComparisonsAdded: 0,
      selected: 1,
      verified: 1,
      coverageComplete: false,
    });
    expect(report.rows).toHaveLength(1);
    expect(report.rows[0]).toMatchObject({
      id: ORIGINAL_CONFIG_REPLAY_PILOT_ID,
      status: "verified-original-config-replay",
      original: {
        configPath: "/.src/tsconfig.json",
        configSha256: "7b5a816e0d37c58ea856a4e79d346c9b7a266552c77a8219073ca0852c5bd2b7",
        diagnostics: [],
      },
      parserSnapshotDisposedBeforePrograms: true,
      configurationSyntaxTree: "not-transported",
      configDiagnosticsMatched: { pre: true, post: true },
      roots: { expected: ["/.src/foo.ts"], actual: ["/.src/foo.ts"] },
      selectedPass: "post-emit",
      preDistinct: 1,
      postDistinct: 1,
      checks: { assertion: "types-symbols-js-exact", emit: { path: "/.src/foo.js" } },
    });
    expect(report.rows[0].options.actual).toEqual(report.rows[0].options.expected);
    expect(report.rows[0].actualDiagnostics).toEqual(report.rows[0].expectedDiagnostics);
    expect(report.rows[0].pre.snapshotId).not.toBe(report.rows[0].post.snapshotId);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});


test("published RC original-config replay is bound to the RC inventory and adds no comparisons", () => {
  const evidence = readFileSync(new URL("../config/evidence/ts71rc/original-config-program-replay-darwin-arm64.json", import.meta.url));
  expect(sha256(evidence)).toBe(lock.rc.replay.rawSha256);
  expect(sha256(readFileSync(new URL("../scripts/official-ts71-program-replay.ts", import.meta.url)))).toBe(lock.rc.replay.scriptSha256);
  const report = JSON.parse(evidence.toString("utf8"));
  expect(report).toMatchObject({ mode: "original-config-program-replay",
    release: { version: "7.1.1-rc", adapter: "typescript-7-1/async" }, runnerCommit: lock.rc.typescriptCommit,
    inventorySha256: lock.rc.program.inventorySha256, originalConfigBytes: true, virtualInheritedConfig: false,
    configurationSyntaxTreeReplay: false, nonEmptyConfigDiagnosticsReplay: false,
    officialInstances: 100, uncoveredRecordsRetained: 100, officialSuiteDenominatorChanged: false,
    officialSuiteComparisonsAdded: 0, selected: 1, verified: 1, coverageComplete: false });
  expect(report.rows).toHaveLength(1);
  expect(report.rows[0]).toMatchObject({ id: ORIGINAL_CONFIG_REPLAY_PILOT_ID, status: "verified-original-config-replay",
    original: { configPath: "/.src/tsconfig.json", configSha256: "7b5a816e0d37c58ea856a4e79d346c9b7a266552c77a8219073ca0852c5bd2b7", diagnostics: [] },
    parserSnapshotDisposedBeforePrograms: true, configurationSyntaxTree: "not-transported",
    configDiagnosticsMatched: { pre: true, post: true }, selectedPass: "post-emit",
    checks: { assertion: "types-symbols-js-exact", emit: { path: "/.src/foo.js" } } });
  expect(report.rows[0].options.actual).toEqual(report.rows[0].options.expected);
  expect(report.rows[0].roots.actual).toEqual(report.rows[0].roots.expected);
  expect(report.rows[0].actualDiagnostics).toEqual(report.rows[0].expectedDiagnostics);
});

const rcReplayCheckout = process.env.TSC_TS71_RC_REPLAY_CHECKOUT;
test.skipIf(!rcReplayCheckout)("reproduces the exact RC replay from the pinned RC checkout", () => {
  const root = mkdtempSync(join(tmpdir(), "tsc-rc-original-config-replay-"));
  const output = join(root, "report.json");
  try {
    const script = fileURLToPath(new URL("../scripts/official-ts71-program-replay.ts", import.meta.url));
    execFileSync(process.execPath, [script, rcReplayCheckout!, output, "--release=rc"]);
    expect(readFileSync(output)).toEqual(readFileSync(new URL("../config/evidence/ts71rc/original-config-program-replay-darwin-arm64.json", import.meta.url)));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
