// Read independently from the official harness VFS at Program creation. A
// source may have a later emit with the same path, so a post-emit read cannot
// attest the file that was delivered before the checker ran.
import { createHash } from "node:crypto";

export function observeJsCaseVfs(ts, vfs, files) {
  const cwd = vfs.cwd();
  const observed = new Map();
  for (const file of files) {
    const path = ts.getNormalizedAbsolutePath(String(file.unitName), cwd);
    // Keep the first spelling, as the harness VFS does for case-folded names;
    // the actual content is independently read after the last fixture write.
    const prior = [...observed.keys()].find((key) => vfs.stringComparer(key, path) === 0);
    if (!vfs.statSync(path).isFile()) throw new Error(`official Program fixture is not a regular file: ${path}`);
    const bytes = vfs.readFileSync(path);
    observed.set(prior ?? path, createHash("sha256").update(bytes).digest("hex"));
  }
  const tree = [...observed].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([path, sha256]) => ({ path, sha256 }));
  const links = vfs.getFileListing().split("\n").flatMap((line) => {
    const match = /^[ *]((?:[A-Za-z]:)?\/[^\r\n]*?) -> ((?:[A-Za-z]:)?\/[^\r\n]*)$/.exec(line);
    return match === null ? [] : [{ path: match[1], target: match[2] }];
  });
  return { tree, links };
}
