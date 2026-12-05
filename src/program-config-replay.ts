import { isDeepStrictEqual } from "node:util";
import type {
  ProjectApiClientLike,
  ProjectApiProjectLike,
  ProjectApiProjectReference,
  ProjectApiSnapshotLike,
  RequestFileSystemLike,
} from "./adapters/project-async.ts";
import type { ApiDiagnosticResponse } from "./adapters/ts7-api.ts";
import {
  collectOfficialProgramDiagnostics,
  officialPostProgramSource,
  officialProgramSource,
  sortApiDiagnostics,
  type OfficialProgramDiagnosticResult,
  type OfficialProgramDiagnosticSource,
} from "./official-program.ts";
import { sha256 } from "./provenance.ts";

export interface OriginalConfigProgramReplayRequest {
  fileSystem: RequestFileSystemLike;
  configPath: string;
  configSha256: string;
  rootFiles: readonly string[];
  compilerOptions: Readonly<Record<string, unknown>>;
  captureSuggestions: boolean;
}

export interface OriginalConfigProgramPassReceipt {
  snapshotId: number;
  roots: readonly string[];
  options: Readonly<Record<string, unknown>>;
  configDiagnosticsMatched: boolean;
}

interface ReplayPass {
  snapshot: ProjectApiSnapshotLike;
  project: ProjectApiProjectLike;
  receipt: OriginalConfigProgramPassReceipt;
}

export interface OriginalConfigProgramReplayResult {
  original: {
    configPath: string;
    configSha256: string;
    roots: readonly string[];
    options: Readonly<Record<string, unknown>>;
    diagnostics: readonly ApiDiagnosticResponse[];
  };
  parserSnapshotDisposedBeforePrograms: true;
  configurationSyntaxTree: "not-transported";
  pre: OriginalConfigProgramPassReceipt;
  post: OriginalConfigProgramPassReceipt;
  diagnostics: OfficialProgramDiagnosticResult<ApiDiagnosticResponse>;
  postProject: ProjectApiProjectLike;
  dispose(): Promise<void>;
}

/**
 * Replay a parsed original config through the release API's two synthetic
 * Programs. The API does not transport TsConfigSourceFile; callers must still
 * compare the official diagnostics and assertions for each admitted case.
 */
export async function replayOriginalConfigPrograms(
  api: ProjectApiClientLike,
  request: OriginalConfigProgramReplayRequest,
): Promise<OriginalConfigProgramReplayResult> {
  if (request.fileSystem.kind !== "full") throw new Error("原配置 Program 回放需要完整虚拟文件树");
  const configText = request.fileSystem.files[request.configPath];
  if (typeof configText !== "string" || sha256(configText) !== request.configSha256) {
    throw new Error("原配置路径或字节摘要与回放输入不符");
  }
  if (request.compilerOptions.configFilePath !== request.configPath) {
    throw new Error("运行器 compilerOptions.configFilePath 没有指向原配置");
  }

  let originalSnapshot: ProjectApiSnapshotLike | undefined;
  let originalRoots: readonly string[];
  let originalOptions: Readonly<Record<string, unknown>>;
  let originalDiagnostics: readonly ApiDiagnosticResponse[];
  let originalReferences: readonly ProjectApiProjectReference[];
  try {
    originalSnapshot = await api.createSnapshot({
      fileSystem: request.fileSystem,
      openProjects: [request.configPath],
      ensurePrograms: true,
    });
    const original = originalSnapshot.getConfiguredProject?.(request.configPath) ??
      originalSnapshot.getProjects().find((project) => project.configFileName === request.configPath);
    if (original === undefined || original.configFileName !== request.configPath) {
      throw new Error("发布版没有打开原配置对应的项目");
    }
    if (original.parsedCommandLine.options?.configFilePath !== request.configPath) {
      throw new Error("原配置解析结果没有保留 configFilePath");
    }
    if (original.program.getConfigFileParsingDiagnostics === undefined) {
      throw new Error("发布版没有提供原配置解析诊断");
    }
    originalRoots = [...original.parsedCommandLine.fileNames];
    originalOptions = { ...(original.parsedCommandLine.options ?? {}) };
    originalDiagnostics = [...await original.program.getConfigFileParsingDiagnostics()];
    if (originalDiagnostics.length > 0) {
      throw new Error("发布版不能在 synthetic Program 中保留非空原配置诊断的文件名和起止位置；该实例仍未覆盖");
    }
    originalReferences = [...(original.parsedCommandLine.projectReferences ?? [])];
  } finally {
    if (originalSnapshot !== undefined) await originalSnapshot.dispose();
  }

  const preOptions = { ...request.compilerOptions, traceResolution: false };
  const postOptions = { ...request.compilerOptions };
  let prePass: ReplayPass | undefined;
  let postPass: ReplayPass | undefined;
  const createPass = async (options: Record<string, unknown>, label: "pre" | "post"): Promise<ReplayPass> => {
    const snapshot = await api.createSnapshot({
      fileSystem: request.fileSystem,
      createPrograms: [{
        rootFiles: request.rootFiles,
        compilerOptions: options,
        options: {
          projectReferences: originalReferences,
          configFileParsingDiagnostics: originalDiagnostics,
        },
      }],
      ensurePrograms: true,
    });
    try {
      const program = snapshot.operation?.createdPrograms?.[0];
      const programId = (program as { id?: string } | undefined)?.id;
      const project = programId === undefined
        ? snapshot.getProjects().find((candidate) => candidate.program === program)
        : snapshot.getProject?.(programId);
      if (program === undefined || project === undefined || snapshot.id === undefined) {
        throw new Error(`${label} Program 没有返回独立项目及快照 ID`);
      }
      const roots = [...project.parsedCommandLine.fileNames];
      const actualOptions = { ...(project.parsedCommandLine.options ?? {}) };
      if (!isDeepStrictEqual(roots, request.rootFiles)) {
        throw new Error(`${label} Program 的入口集合或顺序与官方运行器不同`);
      }
      if (!isDeepStrictEqual(actualOptions, options)) {
        throw new Error(`${label} Program 的实际编译选项与官方运行器不同`);
      }
      return { snapshot, project, receipt: { snapshotId: snapshot.id, roots, options: actualOptions, configDiagnosticsMatched: false } };
    } catch (error) {
      await snapshot.dispose();
      throw error;
    }
  };
  const withConfigDiagnosticCheck = <T extends OfficialProgramDiagnosticSource<ApiDiagnosticResponse>>(pass: ReplayPass, source: T): T => {
    const read = source.getConfigFileParsingDiagnostics;
    source.getConfigFileParsingDiagnostics = async () => {
      const actual = await read();
      if (!isDeepStrictEqual(actual, originalDiagnostics)) {
        throw new Error("回放 Program 没有逐字段保留原配置解析诊断");
      }
      pass.receipt.configDiagnosticsMatched = true;
      return actual;
    };
    return source;
  };

  try {
    const diagnostics = await collectOfficialProgramDiagnostics({
      pre: async () => {
        prePass = await createPass(preOptions, "pre");
        return withConfigDiagnosticCheck(prePass, officialProgramSource(prePass.project.program));
      },
      post: async () => {
        postPass = await createPass(postOptions, "post");
        if (prePass === undefined || prePass.receipt.snapshotId === postPass.receipt.snapshotId) {
          throw new Error("原配置回放需要两个独立的 Program 快照");
        }
        return withConfigDiagnosticCheck(postPass, officialPostProgramSource(postPass.project.program));
      },
    }, {
      emitDeclarations: request.compilerOptions.declaration === true || request.compilerOptions.composite === true,
      captureSuggestions: request.captureSuggestions,
      sortAndDeduplicate: sortApiDiagnostics,
    });
    if (prePass === undefined || postPass === undefined ||
        !prePass.receipt.configDiagnosticsMatched || !postPass.receipt.configDiagnosticsMatched) {
      throw new Error("两遍 Program 均未完成原配置诊断核对");
    }
    let disposed = false;
    return {
      original: {
        configPath: request.configPath,
        configSha256: request.configSha256,
        roots: originalRoots,
        options: originalOptions,
        diagnostics: originalDiagnostics,
      },
      parserSnapshotDisposedBeforePrograms: true,
      configurationSyntaxTree: "not-transported",
      pre: prePass.receipt,
      post: postPass.receipt,
      diagnostics,
      postProject: postPass.project,
      async dispose() {
        if (disposed) return;
        disposed = true;
        for (const pass of [postPass, prePass]) if (pass !== undefined) await pass.snapshot.dispose();
      },
    };
  } catch (error) {
    for (const pass of [postPass, prePass]) {
      if (pass !== undefined) await pass.snapshot.dispose();
    }
    throw error;
  }
}
