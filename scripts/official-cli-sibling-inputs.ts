// Rebase a captured official CLI VFS onto a host directory without changing
// argv or the cwd-relative meaning of its files.
//
// The pinned runner's VFS can contain files beside the captured cwd (for
// example `${configDir}` extending ../configs, or a workspace node_modules).
// The cwd itself stays a distinct directory inside the delivered root. Runner
// libraries under /home/src/tslibs and /.lib are not case inputs and must never
// become project files.

import { posix } from "node:path";
import type { ProjectFile } from "../src/project-input.ts";

export interface CapturedVfsFile {
  path: string;
  content?: string;
  symlink?: string;
}

export type RebasedCapture =
  | { status: "ok"; root: string; cwd: string; files: ProjectFile[]; paths: Set<string> }
  | { status: "uncovered"; reason: string };

function hasCanonicalAncestors(path: string): boolean {
  return path.split("/").every((part) => part !== "." && part !== "..");
}

function canonicalDirectory(path: string): boolean {
  return path.startsWith("/") && !path.includes("\\") && !path.includes("\0") &&
    !path.includes("//") && posix.normalize(path) === path && hasCanonicalAncestors(path);
}

/** A path whose components are a runner-owned library root and a descendant. */
export function isRunnerLibraryPath(path: string): boolean {
  return path === "/home/src/tslibs" || path.startsWith("/home/src/tslibs/") ||
    path === "/.lib" || path.startsWith("/.lib/");
}

function commonDirectory(paths: readonly string[]): string {
  const split = paths.map((path) => path.split("/"));
  const first = split[0]!;
  let length = first.length;
  for (const parts of split.slice(1)) {
    let index = 0;
    while (index < length && index < parts.length && parts[index] === first[index]) index++;
    length = index;
  }
  return first.slice(0, length).join("/") || "/";
}

/**
 * Keep the captured cwd below the delivered root. A cwd may be a sibling of
 * another input, so the root is their common directory; rejecting a root above
 * /home/src prevents the runner's reserved library tree from being folded in.
 * Absolute symlink targets are rebased only when they remain inside that root.
 */
export interface SharedRootPaths {
  /** Absolute captured cwd. */
  cwd: string;
  /** Absolute captured common root. */
  root: string;
}

/** Absolute diagnostics are normalized to the same root-relative spelling. */
export function sharedRootOf(cwd: string, source: readonly CapturedVfsFile[]): SharedRootPaths | undefined {
  const rebased = rebaseCapturedVfs(cwd, source);
  return rebased.status === "ok" ? { cwd: cwd.replace(/\/+$/, ""), root: rebased.root } : undefined;
}

/** Root-relative spelling shared by both sides; non-case absolute paths stay unsupported. */
export function sharedRootRelativePath(token: string, cwd: string, root: string): string | undefined {
  const candidate = token.startsWith("/") ? posix.normalize(token) : posix.normalize(posix.join(cwd, token));
  if (!candidate.startsWith("/")) return undefined;
  const relative = posix.relative(root, candidate);
  if (relative === ".." || relative.startsWith("../")) return undefined;
  return relative === "" ? "." : relative;
}

/** Rebase one path field to the shared root; absolute siblings are not cwd-joined. */
export function rebaseDiagnosticPathToken(token: string, cwd: string, root: string): string | undefined {
  return sharedRootRelativePath(token, cwd, root);
}

/**
 * Rebase only structural diagnostic lines (headers and related-information
 * headers). A relative header is resolved against captured cwd; an absolute
 * sibling header is never prefixed with cwd again. Free-form message text is
 * still handled by the existing absolute-token pass.
 */
export function rebaseCapturedDiagnosticHeaders(text: string, cwd: string, root: string): { status: "ok"; text: string } | { status: "unsupported"; reason: string } {
  const header = /^([^\n()]+?)\((\d+),(\d+)\): (error|warning) TS(\d+): ?(.*)$/;
  const related = /^ {2}([^\n:]+?):(\d+):(\d+) - (.*)$/;
  let unsafe: string | undefined;
  const rebase = (token: string): string => {
    const result = sharedRootRelativePath(token, cwd, root);
    if (result === undefined) { unsafe ??= token; return token; }
    return result;
  };
  const body = text.split("\n").map((line) => {
    const match = header.exec(line);
    if (match !== null) {
      return `${rebase(match[1]!)}(${match[2]},${match[3]}): ${match[4]} TS${match[5]}:${match[6]!.length === 0 ? "" : ` ${match[6]}`}`;
    }
    const relation = related.exec(line);
    if (relation !== null) return `  ${rebase(relation[1]!)}:${relation[2]}:${relation[3]} - ${relation[4]}`;
    return line;
  }).join("\n");
  return unsafe === undefined ? { status: "ok", text: body } : { status: "unsupported", reason: `path is outside the shared project root: ${unsafe}` };
}

export function rebaseCapturedVfs(cwdValue: string, source: readonly CapturedVfsFile[]): RebasedCapture {
  const cwd = cwdValue.replace(/\/+$/, "");
  if (cwd === "" || !canonicalDirectory(cwd)) return { status: "uncovered", reason: "captured cwd is not a canonical absolute POSIX directory" };
  if (cwd === "/") return { status: "uncovered", reason: "captured cwd is the filesystem root; project-root rebasing is not supported" };
  if (isRunnerLibraryPath(cwd)) {
    return { status: "uncovered", reason: "captured cwd is a runner library path, not a case directory" };
  }

  const inputPaths = [...source.map(({ path }) => path)];
  for (const file of source) {
    if (file.symlink === undefined || !file.symlink.startsWith("/")) continue;
    if (!canonicalDirectory(file.symlink)) {
      return { status: "uncovered", reason: `captured symlink target is not a canonical absolute path: ${file.path}` };
    }
    // The target is a location in the same captured VFS even when no regular
    // file there was captured. Include its directory in root selection, then
    // verify the real target later; do not silently rewrite it to a cwd-relative
    // sibling just because the common-file ancestor happened to be nearer.
    inputPaths.push(file.path, file.symlink);
  }
  const paths = [...new Set(inputPaths)];
  if (source.length === 0) {
    // The captured runner may legitimately execute a missing explicit root.
    // Its cwd is then the complete tree root, and the missing file stays absent.
    return { status: "ok", root: cwd, cwd: ".", files: [], paths: new Set() };
  }
  for (const file of source) {
    // The input contract needs exactly one kind. The capture schema enforces
    // this, but a direct caller must not turn a malformed entry into content.
    if ((file.content === undefined) === (file.symlink === undefined)) {
      return { status: "uncovered", reason: `captured file must have exactly one of content or symlink: ${file.path}` };
    }
  }
  if (inputPaths.some((path) => !canonicalDirectory(path) || path === "/")) {
    return { status: "uncovered", reason: "captured VFS contains an invalid absolute file path" };
  }
  if (inputPaths.some((path) => isRunnerLibraryPath(path))) {
    return { status: "uncovered", reason: "captured VFS includes a runner-provided library path that is not part of the case" };
  }

  const root = commonDirectory([cwd, ...paths]);
  if (root === "/" || root === "/home" || root === "/home/src") {
    return { status: "uncovered", reason: `captured VFS common root ${root} would include runner infrastructure` };
  }
  if (isRunnerLibraryPath(root)) {
    return { status: "uncovered", reason: `captured VFS common root ${root} is inside runner library infrastructure` };
  }
  const cwdRelative = posix.relative(root, cwd);
  if (cwdRelative === ".." || cwdRelative.startsWith("../")) {
    return { status: "uncovered", reason: "captured cwd is not inside the shared input root" };
  }

  const files: ProjectFile[] = [];
  const relativePaths = new Set<string>();
  for (const file of source) {
    const relative = posix.relative(root, file.path);
    if (relative === "" || relative === ".." || relative.startsWith("../")) {
      return { status: "uncovered", reason: `captured file is outside the shared input root: ${file.path}` };
    }
    if (relativePaths.has(relative)) return { status: "uncovered", reason: `captured VFS has a duplicate path: ${file.path}` };
    relativePaths.add(relative);
    if (file.symlink === undefined) {
      files.push({ path: relative, text: file.content! });
      continue;
    }
    if (file.symlink.startsWith("/")) {
      if (!canonicalDirectory(file.symlink)) {
        return { status: "uncovered", reason: `captured symlink target is not a canonical absolute path: ${file.path}` };
      }
      if (isRunnerLibraryPath(file.symlink)) {
        return { status: "uncovered", reason: `captured symlink target is a runner library path: ${file.path}` };
      }
      const targetRelative = posix.relative(root, file.symlink);
      if (targetRelative !== "" && (targetRelative === ".." || targetRelative.startsWith("../"))) {
        return { status: "uncovered", reason: `captured symlink target is outside the shared input root: ${file.path}` };
      }
      const targetPath = targetRelative === "" ? "." : targetRelative;
      files.push({ kind: "symlink", path: relative, target: posix.relative(posix.dirname(relative), targetPath) });
    } else {
      if (file.symlink.length === 0 || file.symlink.includes("\\") || file.symlink.includes("\0")) {
        return { status: "uncovered", reason: `captured symlink target is not a relative POSIX path: ${file.path}` };
      }
      // A relative link is already interpreted from its own directory. The
      // root move preserves that relation; validate its lexical escape now.
      const resolved = posix.normalize(posix.join(posix.dirname(file.path), file.symlink));
      const resolvedRelative = posix.relative(root, resolved);
      if (resolvedRelative === ".." || resolvedRelative.startsWith("../")) {
        return { status: "uncovered", reason: `captured symlink target is outside the shared input root: ${file.path}` };
      }
      if (isRunnerLibraryPath(resolved)) {
        return { status: "uncovered", reason: `captured symlink target is a runner library path: ${file.path}` };
      }
      files.push({ kind: "symlink", path: relative, target: file.symlink });
    }
  }
  return { status: "ok", root, cwd: cwdRelative === "" ? "." : cwdRelative, files, paths: relativePaths };
}
