// Deliver the pinned Go runner's synthetic default libraries to a real TS7
// native CLI as an explicit, hash-bound fixture.
//
// Background: TscSystem installs `tscDefaultLibContent` under
// `/home/src/tslibs/TS/Lib` for every bundled lib name, and the pre-execution
// capture excludes those files. A real CLI instead derives its default-library
// directory from realpath(executable).Directory(). Copying the *native* binary
// to a fixture directory and placing that exact synthetic content beside it
// reproduces the official type environment without changing argv, without
// touching the case's tsconfig, and without teaching the harness to parse
// configs for the candidate.
//
// Everything here is evidence-bound:
// - the synthetic text is extracted from the pinned `sys.go` and dedented with
//   the pinned algorithm, never retyped;
// - the lib name list comes from the pinned `libs_generated.go`;
// - the copied binary and every written lib are re-hashed after writing;
// - callers must cross-check the delivered lib hashes against the read-only
//   Program receipt before treating a case as comparable.

import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

export const FIXTURE_LIB_SCHEMA = "tsc-compa-official-fixture-libs";
const SYS_SOURCE = "tsc/internal/execute/tsctests/sys.go";
const LIBS_SOURCE = "tsc/internal/bundled/libs_generated.go";

const sha256 = (value: string | Uint8Array): string => createHash("sha256").update(value).digest("hex");

/** Port of the pinned stringtestutil.Dedent, which shapes tscDefaultLibContent. */
export function pinnedDedent(text: string): string {
  const lines = text.split("\n");
  let startLine = -1;
  let lastLine = 0;
  for (let index = 0; index < lines.length; index++) {
    let line = lines[index]!;
    const firstNonWhite = line.search(/\S/);
    if (firstNonWhite > 0) {
      line = line.slice(0, firstNonWhite).replaceAll("\t", "    ") + line.slice(firstNonWhite);
      lines[index] = line;
    }
    if (line.trim() !== "") {
      if (startLine === -1) startLine = index;
      lastLine = index;
    }
  }
  if (startLine === -1) return "";
  const kept = lines.slice(startLine, lastLine + 1).map((line) => line.trim() === "" ? "" : line);
  let indentation = Number.MAX_SAFE_INTEGER;
  for (const line of kept) {
    if (line.length === 0) continue;
    let count = 0;
    while (count < line.length && count < indentation && /\s/.test(line[count]!)) count++;
    if (count < indentation) indentation = count;
    if (indentation === 0) break;
  }
  if (indentation === 0 || indentation === Number.MAX_SAFE_INTEGER) return kept.join("\n");
  return kept.map((line) => line.length > indentation ? line.slice(indentation) : "").join("\n");
}

export interface OfficialSyntheticLib {
  /** Exact bytes the pinned runner writes for every bundled lib name. */
  text: string;
  sha256: string;
  bytes: number;
  /** Bundled lib file names from the pinned generated list. */
  names: readonly string[];
  sourceSha256: string;
  libsSourceSha256: string;
}

export function readOfficialSyntheticLib(corpusRoot: string): OfficialSyntheticLib {
  const sysPath = join(corpusRoot, SYS_SOURCE);
  const sysText = readFileSync(sysPath, "utf8");
  const start = sysText.indexOf("var tscDefaultLibContent = stringtestutil.Dedent(`");
  if (start < 0) throw new Error(`pinned ${SYS_SOURCE} has no tscDefaultLibContent block`);
  const bodyStart = start + "var tscDefaultLibContent = stringtestutil.Dedent(`".length;
  const bodyEnd = sysText.indexOf("`)", bodyStart);
  if (bodyEnd < 0) throw new Error("tscDefaultLibContent block is not terminated");
  const raw = sysText.slice(bodyStart, bodyEnd);
  if (raw.includes("`")) throw new Error("tscDefaultLibContent raw literal contains a backtick");
  const text = pinnedDedent(raw);

  const libsPath = join(corpusRoot, LIBS_SOURCE);
  const libsText = readFileSync(libsPath, "utf8");
  const names = [...libsText.matchAll(/"([^"]+\.d\.ts)"/g)].map((match) => match[1]!);
  if (names.length < 100) throw new Error(`pinned lib name list looks truncated: ${names.length}`);
  if (!names.includes("lib.d.ts") || !names.includes("lib.es2026.full.d.ts")) {
    throw new Error("pinned lib name list is missing lib.d.ts or lib.es2026.full.d.ts");
  }
  if (new Set(names).size !== names.length) throw new Error("pinned lib name list has duplicates");
  return {
    text, sha256: sha256(text), bytes: Buffer.byteLength(text), names,
    sourceSha256: sha256(sysText), libsSourceSha256: sha256(libsText),
  };
}

export interface FixtureLibManifest {
  schema: typeof FIXTURE_LIB_SCHEMA;
  version: 1;
  source: {
    corpusRoot: string;
    sys: { path: string; sha256: string };
    libNames: { path: string; sha256: string; count: number };
    /** SHA-256 of the dedented synthetic text. */
    syntheticLibSha256: string;
    syntheticLibBytes: number;
  };
  native: {
    /** Resolved binary the candidate adapter otherwise executes. */
    sourcePath: string;
    sourceSha256: string;
    copiedPath: string;
    copiedSha256: string;
  };
  /** Exactly what was written; hashes are re-read after writing. */
  delivered: readonly { name: string; sha256: string; bytes: number }[];
  directory: string;
  manifestSha256: string;
}

export interface FixtureLibDelivery {
  /** Copied native binary to hand to the CLI adapter. */
  bin: string;
  manifest: FixtureLibManifest;
  manifestPath: string;
  /** basename -> SHA-256 of the delivered lib content. */
  libHashes: ReadonlyMap<string, string>;
  /** SHA-256 of the synthetic content that all delivered libs share. */
  syntheticLibSha256: string;
}

const HASH = /^[a-f0-9]{64}$/;
const object = (value: unknown, field: string): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`${field} must be an object`);
  return value as Record<string, unknown>;
};
const string = (value: unknown, field: string): string => typeof value === "string" ? value : (() => { throw new Error(`${field} must be a string`); })();
const hash = (value: unknown, field: string): string => {
  const text = string(value, field);
  if (!HASH.test(text)) throw new Error(`${field} must be a lowercase SHA-256`);
  return text;
};
const count = (value: unknown, field: string): number => {
  if (!Number.isSafeInteger(value) || (value as number) < 0) throw new Error(`${field} must be a non-negative integer`);
  return value as number;
};

function verifyManifest(value: unknown, manifestPath: string): FixtureLibManifest {
  const root = object(value, "fixture-libs.json");
  if (root.schema !== FIXTURE_LIB_SCHEMA || root.version !== 1) throw new Error("fixture-libs.json schema/version mismatch");
  const recordedSha = hash(root.manifestSha256, "manifestSha256");
  const unsigned = { ...root, manifestSha256: "" };
  if (sha256(JSON.stringify(unsigned)) !== recordedSha) throw new Error("fixture-libs.json does not match its own manifestSha256");
  const source = object(root.source, "source");
  const sys = object(source.sys, "source.sys");
  if (string(sys.path, "source.sys.path") !== SYS_SOURCE) throw new Error("source.sys.path is not the pinned runner file");
  const libNames = object(source.libNames, "source.libNames");
  if (string(libNames.path, "source.libNames.path") !== LIBS_SOURCE) throw new Error("source.libNames.path is not the pinned generated list");
  const native = object(root.native, "native");
  const deliveredRaw = root.delivered;
  if (!Array.isArray(deliveredRaw) || deliveredRaw.length === 0) throw new Error("delivered must be a non-empty array");
  const delivered = (deliveredRaw as unknown[]).map((entry, index) => {
    const item = object(entry, `delivered[${index}]`);
    const name = string(item.name, `delivered[${index}].name`);
    if (name.includes("/") || name.includes("\\") || name === "." || name === "..") throw new Error(`delivered[${index}].name is not a plain file name`);
    return { name, sha256: hash(item.sha256, `delivered[${index}].sha256`), bytes: count(item.bytes, `delivered[${index}].bytes`) };
  });
  if (new Set(delivered.map(({ name }) => name)).size !== delivered.length) throw new Error("delivered names contain duplicates");
  return {
    schema: FIXTURE_LIB_SCHEMA, version: 1,
    source: {
      corpusRoot: string(source.corpusRoot, "source.corpusRoot"),
      sys: { path: SYS_SOURCE, sha256: hash(sys.sha256, "source.sys.sha256") },
      libNames: { path: LIBS_SOURCE, sha256: hash(libNames.sha256, "source.libNames.sha256"), count: count(libNames.count, "source.libNames.count") },
      syntheticLibSha256: hash(source.syntheticLibSha256, "source.syntheticLibSha256"),
      syntheticLibBytes: count(source.syntheticLibBytes, "source.syntheticLibBytes"),
    },
    native: {
      sourcePath: string(native.sourcePath, "native.sourcePath"),
      sourceSha256: hash(native.sourceSha256, "native.sourceSha256"),
      copiedPath: string(native.copiedPath, "native.copiedPath"),
      copiedSha256: hash(native.copiedSha256, "native.copiedSha256"),
    },
    delivered,
    directory: string(root.directory, "directory"),
    manifestSha256: recordedSha,
  };
}

/**
 * Verify a saved delivery against the bytes on disk and, when given, against
 * the pinned corpus sources. The returned hashes are recomputed from disk and
 * from the pinned source text; nothing is trusted from the manifest alone.
 */
export function loadFixtureLibDelivery(manifestPath: string, corpusRoot?: string): FixtureLibDelivery {
  const path = resolve(manifestPath);
  const manifest = verifyManifest(JSON.parse(readFileSync(path, "utf8")), path);
  const directory = resolve(manifest.directory);
  if (resolve(manifest.native.copiedPath).slice(0, directory.length + 1) !== `${directory}/`) {
    throw new Error("copied native binary is outside the fixture directory");
  }
  const bin = resolve(manifest.native.copiedPath);
  const copiedSha256 = hashFile(bin);
  if (copiedSha256 !== manifest.native.copiedSha256) throw new Error("copied native binary changed after delivery");
  const libHashes = new Map<string, string>();
  for (const entry of manifest.delivered) {
    const libPath = join(directory, entry.name);
    const bytes = readFileSync(libPath);
    if (bytes.byteLength !== entry.bytes) throw new Error(`delivered lib size mismatch: ${entry.name}`);
    const actual = sha256(bytes);
    if (actual !== entry.sha256) throw new Error(`delivered lib hash mismatch: ${entry.name}`);
    if (actual !== manifest.source.syntheticLibSha256) throw new Error(`delivered lib is not the pinned synthetic content: ${entry.name}`);
    libHashes.set(entry.name, actual);
  }
  if (corpusRoot !== undefined) {
    const official = readOfficialSyntheticLib(resolve(corpusRoot));
    if (official.sha256 !== manifest.source.syntheticLibSha256) throw new Error("pinned synthetic lib changed since delivery");
    if (official.names.length !== manifest.delivered.length) throw new Error("pinned lib name count changed since delivery");
    for (const name of official.names) if (!libHashes.has(name)) throw new Error(`delivery is missing pinned lib: ${name}`);
    if (sha256(readFileSync(join(resolve(corpusRoot), SYS_SOURCE), "utf8")) !== manifest.source.sys.sha256) {
      throw new Error("pinned sys.go changed since delivery");
    }
    if (sha256(readFileSync(join(resolve(corpusRoot), LIBS_SOURCE), "utf8")) !== manifest.source.libNames.sha256) {
      throw new Error("pinned libs_generated.go changed since delivery");
    }
  }
  return { bin, manifest, manifestPath: path, libHashes, syntheticLibSha256: manifest.source.syntheticLibSha256 };
}

function hashFile(path: string): string {
  return sha256(readFileSync(path));
}

/**
 * Copy `nativeBinary` into `directory` and write the pinned synthetic libs
 * beside it. Returns hashes read back from disk, not from memory.
 */
export function deliverFixtureLibs(options: {
  nativeBinary: string;
  corpusRoot: string;
  directory: string;
}): FixtureLibDelivery {
  const directory = resolve(options.directory);
  const corpusRoot = resolve(options.corpusRoot);
  const sourcePath = resolve(options.nativeBinary);
  if (!statSync(sourcePath).isFile()) throw new Error(`native binary is not a file: ${sourcePath}`);
  if (!statSync(corpusRoot).isDirectory()) throw new Error(`corpus root is not a directory: ${corpusRoot}`);
  const official = readOfficialSyntheticLib(corpusRoot);

  mkdirSync(directory, { recursive: true });
  const copiedPath = join(directory, basename(sourcePath));
  copyFileSync(sourcePath, copiedPath);
  try { statSync(copiedPath); } catch { throw new Error(`fixture binary was not written: ${copiedPath}`); }

  const delivered: { name: string; sha256: string; bytes: number }[] = [];
  for (const name of official.names) {
    if (name.includes("/") || name.includes("\\") || name === "." || name === "..") {
      throw new Error(`pinned lib name is not a plain file name: ${name}`);
    }
    const path = join(directory, name);
    writeFileSync(path, official.text);
    const written = readFileSync(path, "utf8");
    if (written !== official.text) throw new Error(`fixture lib was not written verbatim: ${name}`);
    delivered.push({ name, sha256: hashFile(path), bytes: Buffer.byteLength(written) });
  }
  if (!delivered.every(({ sha256: hash }) => hash === official.sha256)) {
    throw new Error("delivered fixture libs do not all match the pinned synthetic content");
  }
  const sourceSha256 = hashFile(sourcePath);
  const copiedSha256 = hashFile(copiedPath);
  if (sourceSha256 !== copiedSha256) throw new Error("copied fixture binary does not match its source bytes");

  const manifest = {
    schema: FIXTURE_LIB_SCHEMA, version: 1,
    source: {
      corpusRoot,
      sys: { path: SYS_SOURCE, sha256: official.sourceSha256 },
      libNames: { path: LIBS_SOURCE, sha256: official.libsSourceSha256, count: official.names.length },
      syntheticLibSha256: official.sha256,
      syntheticLibBytes: official.bytes,
    },
    native: { sourcePath, sourceSha256, copiedPath, copiedSha256 },
    delivered,
    directory,
    manifestSha256: "",
  } satisfies FixtureLibManifest;
  const manifestSha256 = sha256(JSON.stringify({ ...manifest, manifestSha256: "" }));
  const final = { ...manifest, manifestSha256 };
  writeFileSync(join(directory, "fixture-libs.json"), `${JSON.stringify(final, null, 2)}\n`);
  return {
    bin: copiedPath, manifest: final, manifestPath: join(directory, "fixture-libs.json"),
    libHashes: new Map(delivered.map(({ name, sha256: hash }) => [name, hash])),
    syntheticLibSha256: official.sha256,
  };
}
