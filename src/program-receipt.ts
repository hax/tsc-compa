import { posix } from "node:path";
import type { ProjectInput } from "./project-input.ts";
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
  const rooted = (value: unknown) => typeof value === "string" && value !== "" ? posix.resolve(cwd, value) : value;
  return Object.fromEntries(Object.entries(options).map(([name, value]) => [name,
    pathOptions.has(name) ? rooted(value) : pathLists.has(name) && Array.isArray(value) ? value.map(rooted) : value]));
}

export function expectedProgramDelivery(input: ProjectInput) {
  if (input.invocation.kind !== "files" || !input.program) throw new Error("Missing Program input");
  const cwd = posix.resolve("/", input.cwd);
  const files: Record<string, string> = Object.fromEntries(input.files.flatMap((file) => file.kind === "symlink" ? [] : [[posix.resolve("/", file.path), file.text]]));
  const symlinks = Object.fromEntries(input.files.flatMap((file) => {
    if (file.kind !== "symlink") return [];
    const path = posix.resolve("/", file.path);
    return [[path, posix.resolve(posix.dirname(path), file.target)]];
  }));
  const roots = input.invocation.files.map((file) => posix.resolve("/", file));
  return { cwd, files, symlinks, roots,
    preOptions: programWireOptions(input.program.preCompilerOptions, cwd), postOptions: programWireOptions(input.program.compilerOptions, cwd) };
}

export function verifyProgramDelivery(input: ProjectInput, proof: CaseOutcome["programEvidence"]): string | undefined {
  const expected = expectedProgramDelivery(input);
  const receipt = proof?.delivery;
  if (receipt === undefined) return "没有从实际检查器取得 Program 输入证据";
  if (receipt.vfsSha256 !== programReceiptHash({ files: expected.files, symlinks: expected.symlinks })) {
    return "交付给检查器的虚拟文件树与官方输入不一致";
  }
  if (receipt.pre.snapshotId === receipt.post.snapshotId) return "两次 Program 使用了同一个快照";
  const check = (pass: ProgramPassReceipt, options: Record<string, unknown>): boolean => {
    if (typeof pass.id !== "string" || pass.id.length === 0 || !Number.isSafeInteger(pass.snapshotId) || pass.snapshotId < 0) return false;
    const optionsHash = programReceiptHash(options);
    if (pass.cwd !== expected.cwd || programReceiptHash(pass.roots) !== programReceiptHash(expected.roots) ||
        pass.requestedOptionsSha256 !== optionsHash || pass.observedOptionsSha256 !== optionsHash) return false;
    return expected.roots.every((path) => expected.files[path] !== undefined && pass.observedRootHashes[path] === sha256(expected.files[path]!.replace(/^\uFEFF/, "")));
  };
  return check(receipt.pre, expected.preOptions) && check(receipt.post, expected.postOptions) ? undefined : "检查器读取的 Program 入口、文件内容或选项与官方输入不一致";
}
