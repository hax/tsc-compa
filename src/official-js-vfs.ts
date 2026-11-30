import { posix } from "node:path";
import { jsProgramAddressKey, jsProgramDirname, jsProgramDiskRoot, normalizedAbsolutePath, type OfficialJsProgramInput } from "./official-js-program.ts";

// The old test host normalizes virtual paths before walking directory entries.
// Its case policy and link targets belong to the input, not the host OS.
type Node = { kind: "file"; text: string | (() => string) } | { kind: "link"; target: string } | { kind: "directory"; children: Map<string, string> };

export interface JsVirtualMountFiles {
  readonly paths: readonly string[];
  read(path: string): string;
}

export function officialJsVfs(input: OfficialJsProgramInput, files: ReadonlyMap<string, string>, mounts?: JsVirtualMountFiles) {
  const cwd = input.vfsCwd;
  const key = (value: string) => input.caseSensitive ? value : value.toLowerCase();
  const absolute = (path: string) => normalizedAbsolutePath(path, cwd);
  const entries = new Map<string, Node>();
  const address = (path: string) => jsProgramAddressKey(path, input.caseSensitive);
  const get = (path: string) => entries.get(address(path));
  const put = (path: string, node: Node) => entries.set(address(path), node);
  const roots = new Map<string, string>();
  const join = (dir: string, name: string) => `${dir.endsWith("/") ? dir : `${dir}/`}${name}`;
  type Match = { path: string; node?: Node };
  function resolve(path: string): Match | undefined {
    let full = absolute(path);
    for (let depth = 0; depth < 40; depth++) {
      const root = jsProgramDiskRoot(full);
      const parts = full.slice(root.length).split("/").filter(Boolean);
      let current = roots.get(address(root)) ?? root;
      if (!parts.length) return { path: current, node: get(current) };
      let expanded = false;
      for (let i = 0; i < parts.length; i++) {
        const parent = get(current);
        if (parent?.kind !== "directory") return undefined;
        const part = parts[i]!;
        current = join(current, parent.children.get(key(part)) ?? part);
        const node = get(current);
        const terminal = i === parts.length - 1;
        if (node?.kind === "link") {
          full = absolute(join(node.target, parts.slice(i + 1).join("/")));
          expanded = true;
          break;
        }
        if (terminal) return { path: current, node };
      }
      if (!expanded) return undefined;
    }
  }
  function insert(path: string, node: Node) {
    const parent = get(jsProgramDirname(path));
    if (parent?.kind !== "directory") throw new Error(`invalid virtual parent: ${path}`);
    const name = posix.basename(path);
    if (!parent.children.has(key(name))) parent.children.set(key(name), name);
    put(path, node);
  }
  function mkdir(path: string): string {
    const found = resolve(path);
    if (found?.node?.kind === "directory") return found.path;
    if (found?.node !== undefined) throw new Error(`virtual directory conflicts with another entry: ${path}`);
    if (jsProgramDiskRoot(path) === path) {
      roots.set(address(path), path);
      put(path, { kind: "directory", children: new Map() });
      return path;
    }
    const dir = join(mkdir(jsProgramDirname(path)), posix.basename(path));
    insert(dir, { kind: "directory", children: new Map() });
    return dir;
  }
  function install(path: string, text: string | (() => string)) {
    const full = absolute(path);
    mkdir(jsProgramDirname(full));
    const destination = resolve(full);
    if (destination === undefined || (destination.node !== undefined && destination.node.kind !== "file")) {
      throw new Error(`cannot write virtual file: ${path}`);
    }
    insert(destination.path, { kind: "file", text });
  }
  mkdir("/");
  for (const mount of input.hostMounts) mkdir(absolute(mount.path));
  mkdir("/.src");
  mkdir(cwd);
  const fixture = new Map(input.tree.map(({ unitName, content }) => [address(unitName), content]));
  for (const path of mounts?.paths ?? []) install(path, () => mounts!.read(path));
  for (const [path, text] of files) if (!fixture.has(address(path))) install(path, text);
  for (const { unitName, content } of input.tree) {
    if (files.get(unitName) !== content) throw new Error(`fixture content disagrees with input: ${unitName}`);
  }
  // Re-establish directory and leaf spellings in fixture write order. Content
  // comes from the independently verified final tree (including last-wins writes).
  for (const { unitName } of input.documents) {
    const text = fixture.get(address(absolute(unitName)));
    if (text === undefined) throw new Error(`missing virtual fixture: ${unitName}`);
    install(unitName, text);
  }
  const pending = [...(input.observedLinks ?? [])];
  // Captured links are sorted for evidence, not creation order. Create links
  // under other links only after their ancestors resolve to the real directory.
  while (pending.length > 0) {
    const index = pending.findIndex((link) => !pending.some((parent) => parent !== link &&
      address(absolute(link.path)).startsWith(`${address(absolute(parent.path))}/`)));
    if (index < 0) throw new Error("cannot order virtual link ancestors");
    const [link] = pending.splice(index, 1);
    const parent = mkdir(jsProgramDirname(absolute(link!.path)));
    const path = join(parent, posix.basename(link!.path));
    if (get(path) !== undefined) throw new Error(`virtual link conflicts with another entry: ${path}`);
    insert(path, { kind: "link", target: absolute(link!.target) });
  }
  const children = (path: string) => {
    const directory = resolve(path);
    if (directory?.node?.kind !== "directory") return { files: [], directories: [] };
    const members = { files: [] as string[], directories: [] as string[] };
    for (const name of [...directory.node.children.values()].sort()) {
      const kind = resolve(join(directory.path, name))?.node?.kind;
      if (kind === "file") members.files.push(name);
      else if (kind === "directory") members.directories.push(name);
    }
    return members;
  };
  return {
    key,
    read(path: string) {
      const entry = resolve(path)?.node;
      return entry?.kind === "file" ? (typeof entry.text === "string" ? entry.text : entry.text()).replace(/^\uFEFF/, "") : undefined;
    },
    write: (path: string, text: string) => install(path, text),
    children,
    isFile: (path: string) => resolve(path)?.node?.kind === "file",
    isDirectory: (path: string) => resolve(path)?.node?.kind === "directory",
    realpath: (path: string) => resolve(path)?.path ?? path,
  };
}
