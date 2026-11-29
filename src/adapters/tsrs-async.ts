// 固定 npm 发布的 opt-in 候选：使用 tsrs 自己的 async SDK 和原生后端。
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, sep } from "node:path";
import pilotPackage from "../../config/tsrs-async/package.json" with { type: "json" };
import { REPO_ROOT } from "../baselines.ts";
import type { Adapter } from "../types.ts";
import { identifyTool, sha256 } from "../provenance.ts";
import { sdkLibraryFiles, type ProjectApiClientLike, type RequestFileSystemLike } from "./project-async.ts";
import { Ts7ApiAdapter, type ApiDiagnosticFormatter, type Ts7ApiAdapterOptions } from "./ts7-api.ts";

const SDK_MODULE = "tsrs/async";
const FS_MODULE = "tsrs/fs";
const VERSION = pilotPackage.dependencies.tsrs;
const INSTALL_DIR = "config/tsrs-async";

interface TsrsAsyncModule {
  API?: new (options: { cwd: string; tsserverPath?: string; useCaseSensitiveFileNames?: boolean }) => ProjectApiClientLike;
  formatDiagnostics?: ApiDiagnosticFormatter;
}

interface TsrsFileSystemModule {
  createFileSystemWithLib(
    files: readonly (readonly [string, string])[],
    options?: {
      symlinks?: Record<string, { target: string; host?: boolean }>;
      defaultLibraryPath?: string;
    },
  ): RequestFileSystemLike;
}

/**
 * The native platform package ships the executable and its matching declaration
 * libraries side by side. This is TSRS's own SDK library directory, not the
 * reference TypeScript install used by the harness.
 */
function tsrsLibraryDirectory(backendPath: string): string {
  const directory = realpathSync(dirname(backendPath));
  if (!existsSync(join(directory, "lib.es5.d.ts")) || !existsSync(join(directory, "lib.d.ts"))) {
    throw new Error(`tsrs-async 后端缺少固定 SDK 声明库：${directory}`);
  }
  return directory;
}

export async function createTsrsAsyncAdapter(options: Pick<Ts7ApiAdapterOptions, "timeoutMs" | "closeGraceMs" | "programRoot" | "programTimeoutMs"> = {}): Promise<Adapter> {
  if (process.env.TSRS_BINARY) {
    throw new Error("tsrs-async 仅使用固定 npm 后端；请取消设置 TSRS_BINARY");
  }
  const sdkDir = join(REPO_ROOT, INSTALL_DIR);
  if (!existsSync(join(sdkDir, "bun.lock"))) {
    throw new Error(`tsrs-async 缺少固定锁文件 ${INSTALL_DIR}/bun.lock；请恢复仓库中的锁文件`);
  }
  let modulesDir: string;
  let packageFile: string;
  let modulePath: string;
  let fsModulePath: string;
  try {
    modulesDir = realpathSync(join(sdkDir, "node_modules"));
    packageFile = realpathSync(join(modulesDir, "tsrs", "package.json"));
    // 从已找到的 tsrs 包解析自己的 exports，不从运行器目录另找 SDK。
    const requireFromSdk = createRequire(packageFile);
    modulePath = realpathSync(requireFromSdk.resolve(SDK_MODULE));
    fsModulePath = realpathSync(requireFromSdk.resolve(FS_MODULE));
  } catch (error) {
    throw new Error(`缺少固定 tsrs SDK；请先运行 bun install --cwd ${INSTALL_DIR} --frozen-lockfile --registry=https://registry.npmjs.org`, { cause: error });
  }
  const packageDir = dirname(packageFile);
  if (!packageFile.startsWith(modulesDir + sep) || !modulePath.startsWith(packageDir + sep) || !fsModulePath.startsWith(packageDir + sep)) {
    throw new Error(`tsrs-async SDK 不在隔离安装目录 ${modulesDir} 中：${modulePath}`);
  }
  const pkg = JSON.parse(readFileSync(packageFile, "utf8"));
  if (pkg.name !== "tsrs" || pkg.version !== VERSION) {
    throw new Error(`tsrs-async 需要 tsrs@${VERSION}，实际为 ${pkg.name}@${pkg.version}`);
  }

  // 复用此版本 SDK 的平台选择逻辑（包括 Linux libc）。把同一个原生路径
  // 显式传给 SDK 并用于取指纹，不运行 npm CLI launcher，也不回退到官方 tsc。
  const { default: getExePath } = await import(join(packageDir, "lib", "getExePath.js")) as { default: () => string };
  const backendPath = realpathSync(getExePath());
  if (!backendPath.startsWith(modulesDir + sep)) {
    throw new Error(`tsrs-async 原生后端不在隔离安装目录 ${modulesDir} 中：${backendPath}`);
  }
  const backend = identifyTool(backendPath);
  if (!backend?.sha256 || !backend.version?.includes(`(tsrs ${VERSION},`)) {
    throw new Error(`tsrs-async 后端未自报固定 tsrs 版本 ${VERSION}：${backendPath}`);
  }
  const libraryDirectory = tsrsLibraryDirectory(backendPath);
  const [asyncModule, fsModule] = await Promise.all([
    import(modulePath) as Promise<TsrsAsyncModule>,
    import(fsModulePath) as Promise<TsrsFileSystemModule>,
  ]);
  if (typeof asyncModule.API !== "function") throw new Error(`${modulePath} 没有导出 API 类`);
  if (typeof fsModule.createFileSystemWithLib !== "function") throw new Error(`${fsModulePath} 没有导出 createFileSystemWithLib`);

  // Ts7ApiAdapter is the single session owner for both entries. The factory
  // creates a fresh SDK object on every call so a retired backend cannot leak
  // back through a second cache.
  const formatter = asyncModule.formatDiagnostics;
  const perCase = new Ts7ApiAdapter({
    ...options,
    name: "tsrs-async",
    moduleName: modulePath,
    tsserverPath: backendPath,
    apiFactory: async () => new asyncModule.API!({ cwd: process.cwd(), tsserverPath: backendPath }),
    ...(options.programRoot === undefined ? {} : {
      programApiFactory: async ({ cwd, caseSensitive }: { cwd: string; caseSensitive: boolean }) =>
        new asyncModule.API!({ cwd, tsserverPath: backendPath, useCaseSensitiveFileNames: caseSensitive }),
    }),
    formatter,
    projectExecution: {
      sdkLibraryFiles: sdkLibraryFiles(libraryDirectory),
      createFileSystem: (files, options) => fsModule.createFileSystemWithLib(files, {
        ...options,
        defaultLibraryPath: libraryDirectory,
      }),
    },
  });

  const sdk = { module: SDK_MODULE, path: modulePath, version: VERSION, sha256: sha256(readFileSync(modulePath)) };
  return {
    name: "tsrs-async",
    kind: "api",
    supportsOptions: true,
    // Ordinary callers keep the normal project entry; an official Program
    // uses a separate session for its exact virtual cwd and case policy.
    supportsProgramInput: perCase.supportsProgramInput,
    toolIdentity: { ...backend, sdk },
    init: () => perCase.init(),
    check: (input) => perCase.check(input),
    checkProject: (id, input) => perCase.checkProject(id, input),
    close: () => perCase.close(),
  };
}
