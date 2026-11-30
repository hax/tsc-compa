import { posix } from "node:path";
import { isVirtualDrivePath, programRawByteFiles, type ProjectInput } from "./project-input.ts";
import { sha256 } from "./provenance.ts";
import type { CaseOutcome, ProgramPassReceipt } from "./types.ts";

/** Stable across checkout paths and object insertion order; array order is meaningful. */
export function programReceiptHash(value: unknown): string {
  return sha256(JSON.stringify(value, (_key, item: unknown) => {
    if (item === null || typeof item !== "object" || Array.isArray(item)) return item;
    return Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
  }));
}

const pathOptions = new Set(["outDir", "outFile", "rootDir", "declarationDir", "tsBuildInfoFile", "baseUrl"]);
const pathLists = new Set(["rootDirs", "typeRoots"]);
export function programWireOptions(options: Readonly<Record<string, unknown>>, cwd: string): Record<string, unknown> {
  const rooted = (value: unknown) => typeof value === "string" && value !== "" && !isVirtualDrivePath(value)
    ? posix.resolve(cwd, value) : value;
  return Object.fromEntries(Object.entries(options).map(([name, value]) => [name,
    pathOptions.has(name) ? rooted(value) : pathLists.has(name) && Array.isArray(value) ? value.map(rooted) : value]));
}

export function virtualProgramPath(path: string): string {
  return isVirtualDrivePath(path) ? path : posix.resolve("/", path);
}

export function expectedProgramDelivery(input: ProjectInput) {
  if (input.invocation.kind !== "files" || !input.program) throw new Error("Missing Program input");
  const cwd = posix.resolve("/", input.cwd);
  const rawPaths = new Set(programRawByteFiles(input).map((file) => virtualProgramPath(file.path)));
  const files: Record<string, string> = Object.fromEntries(input.files.flatMap((file) =>
    file.kind === "symlink" || rawPaths.has(virtualProgramPath(file.path)) ? [] : [[virtualProgramPath(file.path), file.text]]));
  const rawMounts = Object.fromEntries(programRawByteFiles(input).map((file) => [virtualProgramPath(file.path), { host: true as const }]));
  const symlinks = Object.fromEntries(input.files.flatMap((file) => {
    if (file.kind !== "symlink") return [];
    const path = virtualProgramPath(file.path);
    return [[path, posix.resolve(posix.dirname(path), file.target)]];
  }));
  const roots = input.invocation.files.map(virtualProgramPath);
  return { cwd, files, symlinks, roots, rawMounts,
    preOptions: programWireOptions(input.program.preCompilerOptions, cwd), postOptions: programWireOptions(input.program.compilerOptions, cwd) };
}

/** Normalize fixture text to the SDK source representation; observed SDK text is hashed verbatim. */
export function programSourceHash(text: string): string {
  return sha256(text.replace(/^\uFEFF/, ""));
}

/**
 * Resolve only files owned by the case, including its explicit virtual links.
 * This never reads the host, infers directory ownership, or fetches SDK files.
 */
export function programOwnedSourceLookup(files: Readonly<Record<string, string>>, links: Readonly<Record<string, string>>,
  caseSensitive = true): (path: string) => { path: string; text: string } | undefined {
  const key = (path: string) => caseSensitive ? path : path.toLowerCase();
  const owned = new Map<string, { path: string; text: string }>();
  for (const [path, text] of Object.entries(files)) {
    const canonical = posix.normalize(path);
    const existing = owned.get(key(canonical));
    if (existing !== undefined && existing.path !== canonical) throw new Error("官方文件树在当前大小写规则下有重名文件");
    owned.set(key(canonical), { path: canonical, text });
  }
  const symlinks = Object.entries(links).map(([path, target]) => ({ path: posix.normalize(path), target: posix.normalize(target) }))
    .sort((a, b) => b.path.length - a.path.length);
  return (path) => {
    // In particular bundled:/// SDK identities are not case-owned POSIX paths.
    if ((!path.startsWith("/") && !isVirtualDrivePath(path)) || path.startsWith("//") || path.includes("\\")) return undefined;
    let current = posix.normalize(path);
    for (let depth = 0; depth < 40; depth++) {
      const match = symlinks.find((link) => key(current) === key(link.path) || key(current).startsWith(`${key(link.path)}/`));
      if (match === undefined) return owned.get(key(current));
      current = posix.normalize(match.target + current.slice(match.path.length));
    }
    return undefined; // Cycles cannot establish a case-owned file identity.
  };
}

export function verifyProgramDelivery(input: ProjectInput, proof: CaseOutcome["programEvidence"], requireWire = false): string | undefined {
  const expected = expectedProgramDelivery(input);
  const receipt = proof?.delivery;
  if (receipt === undefined) return "没有从实际检查器取得 Program 输入证据";
  if (receipt.vfsSha256 !== programReceiptHash({ files: expected.files, symlinks: expected.symlinks })) {
    return "交付给检查器的虚拟文件树与官方输入不一致";
  }
  if (receipt.pre === undefined || receipt.post === undefined || receipt.pre === null || receipt.post === null) return "缺少两遍 Program 输入证据";
  if (requireWire && (receipt.pre.wireVfsSha256 !== receipt.vfsSha256 || receipt.post.wireVfsSha256 !== receipt.vfsSha256)) {
    return "两遍 Program 实际发送的完整虚拟文件树与预期不一致，或未取得传输证据";
  }
  if (receipt.pre.snapshotId === receipt.post.snapshotId) return "两次 Program 使用了同一个快照";
  const rawBytes = programRawByteFiles(input);
  if (rawBytes.length > 0) {
    if (!requireWire) return "raw-byte Program 必须取得实际传输与原生字节证据";
    const expectedRaw = Object.fromEntries(rawBytes.map((file) => [virtualProgramPath(file.path), file.sha256]));
    const expectedRawMounts = expected.rawMounts;
    for (const [label, pass] of [["pre", receipt.pre], ["post", receipt.post]] as const) {
      if (pass.rawByteTransport === undefined || pass.rawByteTransport.kind !== "adapter-owned-host-mount" ||
          typeof pass.rawByteTransport.sdkSha256 !== "string" || !/^[a-f0-9]{64}$/.test(pass.rawByteTransport.sdkSha256) ||
          typeof pass.rawByteTransport.nativeSha256 !== "string" || !/^[a-f0-9]{64}$/.test(pass.rawByteTransport.nativeSha256) ||
          typeof pass.rawByteTransport.requestSha256 !== "string" || !/^[a-f0-9]{64}$/.test(pass.rawByteTransport.requestSha256)) {
        return `${label} Program 缺少受约束的 raw-byte 传输证据`;
      }
      if (programReceiptHash(pass.rawByteTransport.mounts) !== programReceiptHash(expectedRawMounts)) {
        return `${label} Program 的 raw-byte 临时挂载与唯一允许的虚拟路径不一致`;
      }
      if (pass.rawByteTransport.requestSha256 === pass.wireVfsSha256) {
        // The actual request digest is the full SDK request, not the projected
        // logical VFS digest. It must differ because the host mount target is
        // part of the request and deliberately absent from logical evidence.
        return `${label} Program 的 raw-byte 请求摘要未包含临时挂载`;
      }
      if (!pass.rawByteReceipts || programReceiptHash(Object.keys(pass.rawByteReceipts).sort()) !== programReceiptHash(Object.keys(expectedRaw).sort())) {
        return `${label} Program 的原生 SourceFile 字节回执不完整`;
      }
      for (const [path, sha] of Object.entries(expectedRaw)) {
        const observed = pass.rawByteReceipts[path];
        if (observed === undefined || observed.sha256 !== sha || observed.size !== rawBytes.find((file) => virtualProgramPath(file.path) === path)?.size) {
          return `${label} Program 的原生 SourceFile 字节与官方输入不一致`;
        }
        if (observed.contentHash === undefined) return `${label} Program 缺少原生 content hash`;
      }
    }
  } else if (receipt.pre.rawByteTransport !== undefined || receipt.post.rawByteTransport !== undefined) {
    return "文本 Program 不得声称 raw-byte 传输";
  }
  const directRawRoots = new Set(rawBytes.map((file) => virtualProgramPath(file.path)));
  if (rawBytes.length > 0) {
    for (const pass of [receipt.pre, receipt.post] as const) {
      for (const [path, receipts] of Object.entries(pass.rawByteReceipts ?? {})) {
        if (!directRawRoots.has(path) || receipts.contentHash === undefined) return "raw-byte SourceFile 回执指向未声明的路径或缺少原生 content hash";
      }
    }
  }
  const lookup = programOwnedSourceLookup(expected.files, expected.symlinks, input.program?.caseSensitive ?? true);
  const sourceKey = (path: string) => input.program?.caseSensitive === false ? path.toLowerCase() : path;
  const check = (pass: ProgramPassReceipt, options: Record<string, unknown>): boolean => {
    if (typeof pass.id !== "string" || pass.id.length === 0 || !Number.isSafeInteger(pass.snapshotId) || pass.snapshotId < 0) return false;
    const optionsHash = programReceiptHash(options);
    if (pass.cwd !== expected.cwd || programReceiptHash(pass.roots) !== programReceiptHash(expected.roots) ||
        pass.requestedOptionsSha256 !== optionsHash || pass.observedOptionsSha256 !== optionsHash) return false;
    if (!Array.isArray(pass.loadedOwnedFiles) || pass.observedOwnedFileHashes === undefined ||
        pass.observedOwnedFileHashes === null || typeof pass.observedOwnedFileHashes !== "object") return false;
    const seen = new Set<string>();
    const loadedHashes = new Map<string, string>();
    for (const path of pass.loadedOwnedFiles) {
      if (typeof path !== "string" || posix.normalize(path) !== path || seen.has(sourceKey(path))) return false;
      seen.add(sourceKey(path));
      const owned = lookup(path);
      const hash = pass.observedOwnedFileHashes[path];
      if (owned === undefined) return false;
      const raw = rawBytes.find((file) => virtualProgramPath(file.path) === virtualProgramPath(owned.path) && pass.rawByteReceipts?.[virtualProgramPath(owned.path)] !== undefined);
      if (hash !== (raw === undefined ? programSourceHash(owned.text) : raw.sha256)) return false;
      loadedHashes.set(sourceKey(owned.path), hash);
    }
    const directRawPaths = new Set(rawBytes.map((file) => virtualProgramPath(file.path)));
    const liftedRaw = Object.keys(pass.rawByteReceipts ?? {}).filter((path) => directRawPaths.has(path) && !seen.has(sourceKey(path))).length;
    if (Object.keys(pass.observedOwnedFileHashes).length !== seen.size || liftedRaw > directRawPaths.size) return false;
    // The backend must confirm the entire *requested* root list above. It may
    // legitimately not load some roots (e.g. a .js with allowJs:false). Treat
    // its load decision as candidate behavior, not missing harness input.
    // For each root that it did load through any alias, require its exact hash.
    return expected.roots.every((path) => {
      const owned = lookup(path);
      if (owned === undefined) {
        const raw = pass.rawByteReceipts?.[path];
        return raw !== undefined && pass.rawByteTransport !== undefined && raw.sha256 === rawBytes.find((file) => virtualProgramPath(file.path) === path)?.sha256;
      }
      const observed = loadedHashes.get(sourceKey(owned.path)) ?? pass.rawByteReceipts?.[path]?.sha256;
      return pass.observedRootHashes?.[path] === observed;
    }) && Object.keys(pass.observedRootHashes ?? {}).every((path) => expected.roots.includes(path));
  };
  return check(receipt.pre, expected.preOptions) && check(receipt.post, expected.postOptions) ? undefined : "检查器读取的 Program 入口、文件内容或选项与官方输入不一致";
}
