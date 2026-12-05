// Exact original-config replay pilot. This ledger is separate from both the
// official suite's comparison totals and the virtual-inherited-config probes.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, posix } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { gunzipSync } from "node:zlib";
import { API, type Project } from "typescript-7-1/async";
import { createFileSystemWithLib } from "typescript-7-1/fs";
import pin from "../config/official-ts71-reference.json" with { type: "json" };
import embeddedScope from "../config/evidence/ts71/embedded-config-gaps.json" with { type: "json" };
import {
  executableEntries,
  OFFICIAL_REFERENCE_ROOT,
  verifyOfficialInventory,
} from "../src/official-inventory.ts";
import { sortApiDiagnostics } from "../src/official-program.ts";
import type { ProjectApiClientLike } from "../src/adapters/project-async.ts";
import { replayOriginalConfigPrograms } from "../src/program-config-replay.ts";
import { virtualProgramPath } from "../src/program-receipt.ts";
import { sha256 } from "../src/provenance.ts";
import { officialProjectCase } from "./official-project-suite.ts";
import { checkTypedBaseline, diagnosticProjection } from "./official-ts71-config-overlay.ts";

export const ORIGINAL_CONFIG_REPLAY_PILOT_ID = "compiler/tsconfigSimpleTest.ts#default";
const ERRORS_BASELINE_SHA256 = "f0573b9819a85901e22e2ac166e4adcbb1f57d6e1d145b72ec50b576c7a0854a";
const release = { version: "7.1.0-beta", adapter: "typescript-7-1/async" } as const;

async function main([checkout, output, extra]: string[]) {
  if (!checkout || !output || extra !== undefined) {
    throw new Error("用法：bun scripts/official-ts71-program-replay.ts <固定 TypeScript 检出> <report.json>");
  }
  if (execFileSync("git", ["-C", checkout, "rev-parse", "HEAD"], { encoding: "utf8" }).trim() !== pin.typescriptCommit) {
    throw new Error("TypeScript 检出不是锁定提交");
  }
  const raw = gunzipSync(readFileSync(new URL("../config/evidence/ts71/program.json.gz", import.meta.url)), {
    maxOutputLength: 64 * 1024 * 1024,
  });
  if (sha256(raw) !== pin.program.inventorySha256) throw new Error("官方清单摘要不同");
  const entries = executableEntries(verifyOfficialInventory(JSON.parse(raw.toString("utf8"))));
  const entry = entries.find(({ id }) => id === ORIGINAL_CONFIG_REPLAY_PILOT_ID);
  if (entry === undefined || !embeddedScope.cases.some(({ id }) => id === ORIGINAL_CONFIG_REPLAY_PILOT_ID)) {
    throw new Error("固定官方清单或原配置缺口记录缺少 pilot ID");
  }
  const receipt = entry.configuration?.runnerInput;
  if (receipt === undefined || receipt.compilerOptions.runExternalCode === true) {
    throw new Error("pilot 缺少可核实的官方 Program 输入");
  }
  const restored = await officialProjectCase(checkout, entry, { requireRunnerInput: true }).restore();
  if (restored.status !== "ok" || restored.blockedInvocation === undefined) {
    throw new Error("pilot 没有通过既有原配置与文件树校验");
  }
  const input = restored.input;
  const invocation = input.invocation;
  if (invocation.kind !== "project") throw new Error("pilot 输入不是原配置项目");
  const configPath = virtualProgramPath(invocation.configPath);
  const configFile = input.files.find(({ path }) => path === invocation.configPath);
  if (configFile === undefined || configFile.kind === "symlink") throw new Error("pilot 原配置不是普通文件");
  const configSha256 = sha256(configFile.text);
  if (receipt.fixtureFiles?.[configPath] !== configSha256) throw new Error("pilot 原配置字节与官方运行器不同");

  const files: [string, string][] = [];
  const symlinks: Record<string, { target: string }> = {};
  for (const file of input.files) {
    const path = virtualProgramPath(file.path);
    if (file.kind === "symlink") symlinks[path] = { target: posix.resolve(posix.dirname(path), file.target) };
    else files.push([path, file.text]);
  }
  const api = new API({ cwd: receipt.cwd, useCaseSensitiveFileNames: receipt.caseSensitive });
  try {
    const replay = await replayOriginalConfigPrograms(api as unknown as ProjectApiClientLike, {
      fileSystem: createFileSystemWithLib(files, { symlinks }),
      configPath,
      configSha256,
      rootFiles: receipt.rootFiles,
      compilerOptions: receipt.compilerOptions,
      captureSuggestions: receipt.captureSuggestions,
    });
    try {
      const reference = entry.reference;
      const expected = reference.runnerDiagnostics ?? [];
      const referencePresent = expected.length === reference.runnerDiagnosticCount &&
        reference.status === "baseline-file" && reference.path === "compiler/tsconfigSimpleTest.errors.txt" &&
        reference.sha256 === ERRORS_BASELINE_SHA256;
      const expectedDiagnostics = sortApiDiagnostics(expected).map((diagnostic) => diagnosticProjection(diagnostic, new Map()));
      const actualDiagnostics = replay.diagnostics.selected.map((diagnostic) => diagnosticProjection(diagnostic, new Map()));
      if (!referencePresent || replay.diagnostics.countMismatch !== null ||
          !isDeepStrictEqual(actualDiagnostics, expectedDiagnostics)) {
        throw new Error("pilot 诊断与固定官方运行器不一致");
      }
      if (reference.path === null || sha256(readFileSync(join(checkout, OFFICIAL_REFERENCE_ROOT, reference.path))) !== ERRORS_BASELINE_SHA256) {
        throw new Error("pilot 官方诊断基线摘要不同");
      }
      const emitted = replay.diagnostics.post.emitResult as Awaited<ReturnType<Project["program"]["emitToString"]>>;
      if (emitted === null || typeof emitted !== "object" || !(emitted.outputFiles instanceof Map)) {
        throw new Error("pilot 没有取得 post Program 的生成结果");
      }
      const checks = await checkTypedBaseline(checkout, replay.postProject as unknown as Project, emitted.outputFiles);
      const row = {
        id: entry.id,
        status: "verified-original-config-replay",
        original: replay.original,
        parserSnapshotDisposedBeforePrograms: replay.parserSnapshotDisposedBeforePrograms,
        configurationSyntaxTree: replay.configurationSyntaxTree,
        configDiagnosticsMatched: {
          pre: replay.pre.configDiagnosticsMatched,
          post: replay.post.configDiagnosticsMatched,
        },
        roots: { expected: receipt.rootFiles, actual: replay.post.roots },
        options: { expected: receipt.compilerOptions, actual: replay.post.options },
        pre: replay.pre,
        post: replay.post,
        selectedPass: replay.diagnostics.selectedPass,
        preDistinct: replay.diagnostics.pre.sortedDeduplicatedCount,
        postDistinct: replay.diagnostics.post.sortedDeduplicatedCount,
        expectedDiagnostics,
        actualDiagnostics,
        checks,
      };
      const report = {
        mode: "original-config-program-replay",
        release,
        runnerCommit: pin.typescriptCommit,
        inventorySha256: pin.program.inventorySha256,
        platform: `${process.platform}/${process.arch}`,
        originalConfigBytes: true,
        virtualInheritedConfig: false,
        configurationSyntaxTreeReplay: false,
        nonEmptyConfigDiagnosticsReplay: false,
        officialInstances: embeddedScope.cases.length,
        uncoveredRecordsRetained: embeddedScope.cases.length,
        officialSuiteDenominatorChanged: false,
        officialSuiteComparisonsAdded: 0,
        selected: 1,
        verified: 1,
        coverageComplete: false,
        rows: [row],
      };
      writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`, { flag: "wx" });
      console.log(`原配置回放 pilot 已核对 ${entry.id}；97 条原记录与官方比较分母均未改变；配置 AST 仍未传输`);
    } finally {
      await replay.dispose();
    }
  } finally {
    await api.close();
  }
}

if (import.meta.main) await main(process.argv.slice(2));
