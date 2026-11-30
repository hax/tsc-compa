import { posix } from "node:path";
import { normalizedAbsolutePath, type OfficialJsProgramInput } from "./official-js-program.ts";

// The old test host normalizes virtual paths before walking directory entries.
// Its case policy and link targets belong to the input, not the host OS.
type Node = { kind: "file"; text: string } | { kind: "link"; target: string } | { kind: "directory"; children: Map<string, string> };

export function officialJsVfs(input: OfficialJsProgramInput, files: ReadonlyMap<string, string>) {
  const cwd = input.vfsCwd;
  const key = (value: string) => input.caseSensitive ? value : value.toLowerCase();
  const absolute = (path: string) => normalizedAbsolutePath(path, cwd);
  const entries = new Map<string, Node>();
  const get = (path: string) => entries.get(key(path));
  const put = (path: string, node: Node) => entries.set(key(path), node);
  type Match = { path: string; node?: Node };
  function resolve(path: string): Match | undefined {
    let parts = absolute(path).split("/").filter(Boolean);
    for (let depth = 0; depth < 40; depth++) {
      let current = "/";
      if (!parts.length) return { path: current, node: get(current) };
      let expanded = false;
      for (let i = 0; i < parts.length; i++) {
        const parent = get(current);
        if (parent?.kind !== "directory") return undefined;
        const part = parts[i]!;
        current = posix.join(current, parent.children.get(key(part)) ?? part);
        const node = get(current);
        const terminal = i === parts.length - 1;
        if (node?.kind === "link") {
          parts = absolute(`${node.target}/${parts.slice(i + 1).join("/")}`).split("/").filter(Boolean);
          expanded = true;
          break;
        }
        if (terminal) return { path: current, node };
      }
      if (!expanded) return undefined;
    }
  }
  function insert(path: string, node: Node) {
    const parent = get(posix.dirname(path));
    if (parent?.kind !== "directory") throw new Error(`invalid virtual parent: ${path}`);
    const name = posix.basename(path);
    if (!parent.children.has(key(name))) parent.children.set(key(name), name);
    put(path, node);
  }
  function mkdir(path: string): string {
    const found = resolve(path);
    if (found?.node?.kind === "directory") return found.path;
    if (found?.node !== undefined || path === "/") throw new Error(`virtual directory conflicts with another entry: ${path}`);
    const dir = posix.join(mkdir(posix.dirname(path)), posix.basename(path));
    insert(dir, { kind: "directory", children: new Map() });
    return dir;
  }
  function write(path: string, text: string) {
    const full = absolute(path);
    mkdir(posix.dirname(full));
    const destination = resolve(full);
    if (destination === undefined || (destination.node !== undefined && destination.node.kind !== "file")) {
      throw new Error(`cannot write virtual file: ${path}`);
    }
    insert(destination.path, { kind: "file", text });
  }
  put("/", { kind: "directory", children: new Map() });
  for (const mount of input.hostMounts) mkdir(absolute(mount.path));
  mkdir("/.src");
  mkdir(cwd);
  const fixture = new Map(input.tree.map(({ unitName, content }) => [key(unitName), content]));
  for (const [path, text] of files) if (!fixture.has(key(path))) write(path, text);
  for (const { unitName, content } of input.tree) {
    if (files.get(unitName) !== content) throw new Error(`fixture content disagrees with input: ${unitName}`);
  }
  // Re-establish directory and leaf spellings in fixture write order. Content
  // comes from the independently verified final tree (including last-wins writes).
  for (const { unitName } of input.documents) {
    const text = fixture.get(key(absolute(unitName)));
    if (text === undefined) throw new Error(`missing virtual fixture: ${unitName}`);
    write(unitName, text);
  }
  const pending = [...(input.observedLinks ?? [])];
  // Captured links are sorted for evidence, not creation order. Create links
  // under other links only after their ancestors resolve to the real directory.
  while (pending.length > 0) {
    const index = pending.findIndex((link) => !pending.some((parent) => parent !== link &&
      key(absolute(link.path)).startsWith(`${key(absolute(parent.path))}/`)));
    if (index < 0) throw new Error("cannot order virtual link ancestors");
    const [link] = pending.splice(index, 1);
    const parent = mkdir(posix.dirname(absolute(link!.path)));
    const path = posix.join(parent, posix.basename(link!.path));
    if (get(path) !== undefined) throw new Error(`virtual link conflicts with another entry: ${path}`);
    insert(path, { kind: "link", target: absolute(link!.target) });
  }
  const children = (path: string) => {
    const directory = resolve(path);
    if (directory?.node?.kind !== "directory") return { files: [], directories: [] };
    const members = { files: [] as string[], directories: [] as string[] };
    for (const name of [...directory.node.children.values()].sort()) {
      const kind = resolve(posix.join(directory.path, name))?.node?.kind;
      if (kind === "file") members.files.push(name);
      else if (kind === "directory") members.directories.push(name);
    }
    return members;
  };
  return {
    key,
    read(path: string) {
      const entry = resolve(path)?.node;
      return entry?.kind === "file" ? entry.text.replace(/^\uFEFF/, "") : undefined;
    },
    write,
    children,
    isFile: (path: string) => resolve(path)?.node?.kind === "file",
    isDirectory: (path: string) => resolve(path)?.node?.kind === "directory",
    realpath: (path: string) => resolve(path)?.path ?? path,
  };
}
