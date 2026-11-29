// Exact input and comparison evidence captured at the official JavaScript
// compiler runner's `compileFiles` boundary.
//
// This is deliberately separate from ProjectInput and from the TS7 async
// adapter. The official runner passes `Compiler.TestFile[]` roots/other files,
// harness settings, raw `CompilerOptions`, a virtual current directory and a
// symlink set into an in-process Program. None of that is CLI argv, and the
// JavaScript compiler's numeric option values are release-specific; they must
// never be copied into TS7's RawCompilerOptions by number.
//
// A capture record binds:
// - the exact document tree and links delivered to the harness VFS,
// - the selected roots in order plus the other files,
// - the harness settings and raw options that preceded Program creation,
// - the official errors baseline and the diagnostics that baseline compared.
//
// Later candidate execution must consume this record, not re-derive it.

import { sha256 } from "./provenance.ts";

export const OFFICIAL_JS_PROGRAM_SCHEMA = "tsc-compa-official-js-program-input";
export const OFFICIAL_JS_PROGRAM_VERSION = 1;

const HASH = /^[a-f0-9]{64}$/;
const fail = (message: string): never => { throw new Error(`Invalid official JS program evidence: ${message}`); };
const text = (value: unknown, field: string): string => typeof value === "string" ? value : fail(`${field} must be a string`);
const hash = (value: unknown, field: string): string => {
  const result = text(value, field);
  return HASH.test(result) ? result : fail(`${field} must be a lowercase SHA-256`);
};
const count = (value: unknown, field: string): number => {
  if (!Number.isSafeInteger(value) || (value as number) < 0) fail(`${field} must be a non-negative integer`);
  return value as number;
};
const object = (value: unknown, field: string): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail(`${field} must be an object`);
  return value as Record<string, unknown>;
};
const stringMap = (value: unknown, field: string): Record<string, string> => {
  const record = object(value, field);
  const out: Record<string, string> = {};
  for (const [key, item] of Object.entries(record)) out[key] = text(item, `${field}.${key}`);
  return out;
};

export interface OfficialJsProgramDocument {
  /** Unit name exactly as handed to the runner (`Compiler.TestFile.unitName`). */
  unitName: string;
  /** SHA-256 of the exact text delivered for this occurrence. */
  sha256: string;
  /** UTF-16 length of that text, for a cheap independent check. */
  length: number;
  /** Per-file `@` options the runner attached to this unit. */
  fileOptions: Readonly<Record<string, string>>;
  /** 0-based position in the harness `inputFiles.concat(otherFiles)` sequence. */
  order: number;
  /** `root` when the unit was in `inputFiles`, `other` when only in `otherFiles`. */
  partition: "root" | "other";
}

/** Final state of one path after the harness applied every write in order. */
export interface OfficialJsProgramTreeEntry {
  unitName: string;
  sha256: string;
  length: number;
  /** Exact final text the harness VFS held when Program was created. */
  content: string;
  /** Document order indices that wrote this path; the last one wins. */
  writes: readonly number[];
}

/** One host-backed mount the harness added; its files are not case documents. */
export interface OfficialJsHostMount {
  /** Virtual mount point, e.g. `/.ts`. */
  path: string;
  /** Checkout-relative source directory, e.g. `built/local`. */
  source: string;
  /** Recursive file paths relative to the mount, sorted. Proves membership. */
  files: readonly string[];
  /** Delimited canonical digest over the recursive tree, or null when empty. */
  treeSha256: string | null;
}

export interface OfficialJsProgramLink {
  /** Virtual path of the link inside the harness VFS. */
  path: string;
  /** Target exactly as the runner supplied it (runner symlinks are absolute). */
  target: string;
  /** `@link`/`@symlink` from the case, or an explicit runner symlink. */
  source: "runner-symlink" | "document-symlink";
}

export interface OfficialJsProgramOptions {
  /** Official test-case settings applied after fixed harness defaults. */
  harness: Readonly<Record<string, string>>;
  /**
   * Raw `CompilerOptions` after the runner applied `harness` and before
   * Program. Only present when the case itself embedded a tsconfig; this is
   * the exact object handed to `Program`, not a CLI projection.
   */
  raw: Readonly<Record<string, unknown>> | null;
  /**
   * Verifiable identity of the parsed tsconfig the harness attached, or null.
   * The AST itself is not JSON, so its source text hash and length stand in.
   */
  configFile: { fileName: string; sha256: string; length: number } | null;
  /** Effective options reported by the Program (`program.getCompilerOptions()`). */
  effective: Readonly<Record<string, unknown>>;
  /** SHA-256 over a canonical serialization of `effective`. */
  effectiveSha256: string;
}

export interface OfficialJsProgramDiagnostic {
  code: number;
  category: number;
  file: string | null;
  start: number | null;
  length: number | null;
  related: readonly { code: number; category: number; file: string | null; start: number | null; length: number | null; message: string }[];
  message: string;
}

export interface OfficialJsProgramReference {
  /** Corpus-relative `.errors.txt`, or null when the runner compared to no content. */
  path: string | null;
  sha256: string | null;
  /** Diagnostics the official baseline comparison actually received. */
  diagnostics: readonly OfficialJsProgramDiagnostic[];
  diagnosticsSha256: string;
  /** Official baseline comparison passed for this instance. */
  passed: boolean;
  failure: string | null;
}

export interface OfficialJsProgramInput {
  schema: typeof OFFICIAL_JS_PROGRAM_SCHEMA;
  version: typeof OFFICIAL_JS_PROGRAM_VERSION;
  corpus: "5.9.3" | "6.0.3";
  commit: string;
  runnerSha256: string;
  /** `${source}#${label || "default"}` from the inventory. */
  id: string;
  source: string;
  label: string;
  /** Official suite title; the authority for source/label and result association. */
  suiteTitle: string;
  /** Virtual current directory handed to `compileFiles`. */
  currentDirectory: string;
  /** Harness VFS cwd after the runner applied it. */
  vfsCwd: string;
  /** Roots exactly as `compileFiles` received them (`inputFiles`). */
  rootFiles: readonly string[];
  /** Roots Program actually received, in order. */
  programRoots: readonly string[];
  /**
   * Exact ordered explanation of every root the harness produced, including
   * config-based relative→absolute normalization, `.json` filtering and the
   * library roots that `includeBuiltFile`/`libFiles` requested. Order and
   * multiplicity are part of the evidence.
   */
  rootTransform: readonly OfficialJsRootStep[];
  /** True when a parsed configFile made the harness absolutize every root. */
  configNormalized: boolean;
  /** `otherFiles` partition; present in the tree but not roots. */
  otherFiles: readonly string[];
  /**
   * Every unit in harness write order, duplicates preserved. Later writes
   * overwrite earlier ones in the VFS, so both the sequence and the final state
   * are evidence.
   */
  documents: readonly OfficialJsProgramDocument[];
  /** Final VFS content per path, sorted by path. */
  tree: readonly OfficialJsProgramTreeEntry[];
  /** Symlinks applied to the VFS, sorted by path. */
  links: readonly OfficialJsProgramLink[];
  /** Host mounts the harness added, sorted by path. */
  hostMounts: readonly OfficialJsHostMount[];
  options: OfficialJsProgramOptions;
  reference: OfficialJsProgramReference;
  /** True when every input above came from the same runner invocation. */
  complete: true;
}

export interface RawOfficialJsProgramInput {
  schema?: string;
  version?: number;
  corpus: string;
  commit: string;
  runnerSha256: string;
  id: string;
  source: string;
  label: string;
  suiteTitle: string;
  currentDirectory: string;
  vfsCwd: string;
  rootFiles: readonly string[];
  programRoots: readonly string[];
  rootTransform: readonly OfficialJsRootStep[];
  /** True when every root was rewritten to an absolute path because of configFile. */
  configNormalized: boolean;
  otherFiles: readonly string[];
  documents: readonly { unitName: string; content: string; fileOptions?: Record<string, string>; partition?: "root" | "other" }[];
  runnerSymlinks: readonly { path: string; target: string }[];
  documentSymlinks: readonly { path: string; target: string }[];
  /**
   * Host-backed mounts the harness added (`/.ts` library, `/.lib` fixtures).
   * Their contents are not documents; record an identity so a replay can prove
   * it used the same source, and so a mismatch is a gap rather than a
   * candidate module-resolution failure.
   */
  hostMounts?: readonly OfficialJsHostMount[];
  harnessSettings: Record<string, string>;
  rawCompilerOptions: Record<string, unknown> | null;
  rawConfigFile?: { fileName: string; sha256: string; length: number } | null;
  effectiveOptions: Record<string, unknown>;
  effectiveConfigFile?: { fileName: string; sha256: string; length: number } | null;
  reference: { path: string | null; sha256: string | null; baselineText: string | null; passed: boolean; failure: string | null };
  officialDiagnostics: readonly OfficialJsProgramDiagnostic[];
}

/** Stable JSON: object keys sorted, so hashes do not depend on insertion order. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
}

export function programOptionsSha256(options: Readonly<Record<string, unknown>>): string {
  return sha256(canonicalJson(options));
}

/**
 * How the harness turned `compileFiles` roots into Program roots.
 *
 * The official `Harness.Compiler.compileFiles` performs exactly this, in order:
 * 1. if the options carry a parsed `configFile`, each root name is normalized
 *    against the virtual cwd (relative `a.ts` becomes `/.src/a.ts`);
 * 2. `.json` roots are dropped;
 * 3. `includeBuiltFile` appends `/.ts/<name>`;
 * 4. each `libFiles` entry appends `/.lib/<name>`.
 *
 * Order and multiplicity are preserved on purpose: a reordering or a duplicated
 * root is not the same Program input as the original sequence.
 */
export type OfficialJsRootStepKind = "verbatim" | "config-absolute" | "cwd-absolute" | "json-filtered" | "built-file" | "test-lib";

export interface OfficialJsRootStep {
  /** Root path at this stage (the pre-drop path for `json-filtered`). */
  path: string;
  kind: OfficialJsRootStepKind;
}

export interface OfficialJsRootPlan {
  steps: readonly OfficialJsRootStep[];
  /** Program roots implied by the steps; must equal the captured `programRoots`. */
  programRoots: readonly string[];
}

function joinRoot(cwd: string, name: string): string {
  if (name.startsWith("/")) return name;
  return `${cwd.replace(/\/$/, "")}/${name}`.replace(/\/{2,}/g, "/");
}

/**
 * Compute the exact root sequence the official harness would build, and record
 * what happened to each root. Adds library roots only for the options that
 * actually request them, and only when the mount really contains that file.
 */
export function officialRootPlan(options: {
  compileRoots: readonly string[];
  cwd: string;
  configNormalized: boolean;
  includeBuiltFile?: string | null;
  libFiles?: readonly string[] | null;
  mounts: readonly OfficialJsHostMount[];
}): OfficialJsRootPlan {
  const steps: OfficialJsRootStep[] = [];
  const programRoots: string[] = [];
  for (const root of options.compileRoots) {
    // With a parsed configFile the harness rewrites every root to an absolute
    // path; without one it passes relative names through and Program resolves
    // them against the same harness cwd. Both are recorded exactly as observed.
    const normalized = options.configNormalized ? joinRoot(options.cwd, root) : root;
    if (/\.json$/i.test(normalized)) {
      steps.push({ path: normalized, kind: "json-filtered" });
      continue;
    }
    const kind: OfficialJsRootStepKind = normalized === root
      ? "verbatim"
      : "config-absolute";
    steps.push({ path: normalized, kind });
    programRoots.push(normalized);
  }
  const mount = (path: string) => options.mounts.find((entry) => entry.path === path);
  if (options.includeBuiltFile !== undefined && options.includeBuiltFile !== null && options.includeBuiltFile.length > 0) {
    const path = `/.ts/${options.includeBuiltFile}`;
    if (!(mount("/.ts")?.files.includes(options.includeBuiltFile) ?? false)) {
      fail(`includeBuiltFile ${options.includeBuiltFile} is not present in the captured /.ts mount`);
    }
    steps.push({ path, kind: "built-file" });
    programRoots.push(path);
  }
  for (const name of options.libFiles ?? []) {
    const path = `/.lib/${name}`;
    if (!(mount("/.lib")?.files.includes(name) ?? false)) {
      fail(`libFiles entry ${name} is not present in the captured /.lib mount`);
    }
    steps.push({ path, kind: "test-lib" });
    programRoots.push(path);
  }
  return { steps, programRoots };
}

/**
 * Compare the captured Program roots with the plan. Any difference in order,
 * multiplicity, or an unrequested library root is a fidelity failure.
 */
export function verifyRootPlan(plan: OfficialJsRootPlan, programRoots: readonly string[]): void {
  if (plan.programRoots.length !== programRoots.length) {
    fail(`Program has ${programRoots.length} roots but the official root plan produces ${plan.programRoots.length}`);
  }
  for (let index = 0; index < plan.programRoots.length; index++) {
    if (plan.programRoots[index] !== programRoots[index]) {
      fail(`Program root ${index} is ${programRoots[index]}, expected ${plan.programRoots[index]} (order and multiplicity matter)`);
    }
  }
}

/** Build a validated record from a runner capture. Nothing is inferred. */
export function buildOfficialJsProgramInput(raw: RawOfficialJsProgramInput): OfficialJsProgramInput {
  const corpus = raw.corpus === "5.9.3" || raw.corpus === "6.0.3" ? raw.corpus : fail(`unknown corpus ${raw.corpus}`);
  if (!/^[a-f0-9]{40}$/.test(raw.commit)) fail("commit must be a 40-character SHA");
  if (raw.documents.length === 0) fail("capture has no documents");
  const seen = new Map<string, string>(); // final content per path
  const writes = new Map<string, number[]>();
  const documents: OfficialJsProgramDocument[] = [];
  for (const [order, document] of raw.documents.entries()) {
    if (document.unitName.length === 0) fail("document has an empty unitName");
    seen.set(document.unitName, document.content);
    const list = writes.get(document.unitName) ?? [];
    list.push(order);
    writes.set(document.unitName, list);
    documents.push({
      unitName: document.unitName,
      sha256: sha256(document.content),
      length: document.content.length,
      fileOptions: { ...(document.fileOptions ?? {}) },
      order,
      partition: document.partition ?? "root",
    });
  }
  const tree: OfficialJsProgramTreeEntry[] = [...seen.entries()].map(([unitName, content]) => ({
    unitName,
    sha256: sha256(content),
    length: content.length,
    content,
    writes: [...(writes.get(unitName) ?? [])],
  })).sort((a, b) => a.unitName < b.unitName ? -1 : a.unitName > b.unitName ? 1 : 0);
  for (const root of raw.rootFiles) if (!seen.has(root)) fail(`root ${root} is not among the captured documents`);
  for (const other of raw.otherFiles) if (!seen.has(other)) fail(`other file ${other} is not among the captured documents`);
  // The official runner passes roots verbatim; a source that repeats an
  // @filename legitimately appears more than once in this list.
  const roots = new Set(raw.rootFiles);
  for (const other of raw.otherFiles) if (roots.has(other)) fail(`${other} is both a root and an other file`);
  const links: OfficialJsProgramLink[] = [
    ...raw.runnerSymlinks.map((link) => ({ path: link.path, target: link.target, source: "runner-symlink" as const })),
    ...raw.documentSymlinks.map((link) => ({ path: link.path, target: link.target, source: "document-symlink" as const })),
  ];
  const seenLinks = new Set<string>();
  for (const link of links) {
    if (link.path.length === 0) fail("link has an empty path");
    if (link.target.length === 0) fail(`link ${link.path} has an empty target`);
    if (seenLinks.has(link.path)) fail(`link path ${link.path} appears twice`);
    seenLinks.add(link.path);
  }
  links.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  if (raw.reference.passed && raw.reference.failure !== null) fail("reference says passed but carries a failure");
  if (!raw.reference.passed) fail(`official baseline comparison did not pass: ${raw.reference.failure ?? "no detail"}`);
  if (raw.reference.path === null && raw.officialDiagnostics.length > 0) {
    fail("official diagnostics exist but no errors baseline was compared");
  }
  if (raw.reference.path !== null && raw.reference.sha256 === null) fail("baseline path without a SHA-256");
  if (raw.reference.baselineText !== null && raw.reference.path === null) fail("baseline text without a path");
  const diagnostics = raw.officialDiagnostics.map((diagnostic) => ({
    ...diagnostic,
    related: diagnostic.related.map((related) => ({ ...related })),
  }));
  const normalizedMounts = [...(raw.hostMounts ?? [])].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const plan = officialRootPlan({
    compileRoots: raw.rootFiles,
    cwd: raw.vfsCwd,
    configNormalized: raw.configNormalized,
    includeBuiltFile: typeof raw.effectiveOptions.includeBuiltFile === "string" ? raw.effectiveOptions.includeBuiltFile : null,
    libFiles: typeof raw.effectiveOptions.libFiles === "string"
      ? raw.effectiveOptions.libFiles.split(",").map((value) => value.trim()).filter((value) => value.length > 0)
      : null,
    mounts: normalizedMounts,
  });
  verifyRootPlan(plan, raw.programRoots);
  if (JSON.stringify(plan.steps) !== JSON.stringify(raw.rootTransform)) {
    fail(`rootTransform does not match the official root plan: expected ${JSON.stringify(plan.steps)}`);
  }
  const effective = { ...raw.effectiveOptions };
  return {
    schema: OFFICIAL_JS_PROGRAM_SCHEMA,
    version: OFFICIAL_JS_PROGRAM_VERSION,
    corpus,
    commit: raw.commit,
    runnerSha256: hash(raw.runnerSha256, "runnerSha256"),
    id: raw.id,
    source: raw.source,
    label: raw.label,
    suiteTitle: raw.suiteTitle,
    currentDirectory: raw.currentDirectory,
    vfsCwd: raw.vfsCwd,
    rootFiles: [...raw.rootFiles],
    programRoots: [...raw.programRoots],
    rootTransform: raw.rootTransform.map((entry) => ({ ...entry })),
    configNormalized: raw.configNormalized,
    otherFiles: [...raw.otherFiles],
    documents,
    tree,
    links,
    hostMounts: normalizedMounts,
    options: {
      harness: stringMap(raw.harnessSettings, "harnessSettings"),
      raw: raw.rawCompilerOptions === null ? null : { ...raw.rawCompilerOptions },
      configFile: raw.effectiveConfigFile ?? null,
      effective,
      effectiveSha256: programOptionsSha256(effective),
    },
    reference: {
      path: raw.reference.path,
      sha256: raw.reference.sha256 === null ? null : hash(raw.reference.sha256, "reference.sha256"),
      diagnostics,
      diagnosticsSha256: sha256(canonicalJson(diagnostics)),
      passed: true,
      failure: null,
    },
    complete: true,
  };
}

/**
 * Reasons a captured JavaScript Program input cannot yet be handed to a
 * candidate. These are test-harness gaps, never candidate failures. The list is
 * exhaustive for the cases this slice recognizes; unknown conditions must be
 * added explicitly instead of silently proceeding.
 */
export type OfficialJsProgramGap =
  | { code: "absolute-virtual-root"; detail: string }
  | { code: "declaration-or-js-input-outside-cwd"; detail: string }
  | { code: "host-mounted-library"; detail: string }
  | { code: "configuration-file-object"; detail: string }
  | { code: "non-json-option"; detail: string }
  | { code: "runner-setting-without-candidate-mapping"; detail: string }
  | { code: "document-symlink"; detail: string };

/** `capture` can prove input fidelity even when translation has gaps. */
export function assessOfficialJsProgramGaps(input: OfficialJsProgramInput): readonly OfficialJsProgramGap[] {
  const gaps: OfficialJsProgramGap[] = [];
  // `/ .ts` and `/.lib` are host-backed mounts in the harness VFS. A capture that
  // needs either cannot be reproduced by a plain file tree alone.
  // A Program root that lives inside a host mount needs that mount's contents;
  // the case tree alone cannot reproduce it.
  for (const root of input.programRoots) {
    if (root.startsWith("/.lib/") || root.startsWith("/.ts/")) {
      gaps.push({ code: "host-mounted-library", detail: root });
    }
  }
  for (const document of input.documents) {
    if (document.unitName.startsWith("/.lib/") || document.unitName === "/.ts" || document.unitName.startsWith("/.ts/")) {
      gaps.push({ code: "host-mounted-library", detail: document.unitName });
    }
    // `/foo.jsx` etc. are virtual paths outside the cwd. They round-trip through
    // the runner but cannot be rebased into a project tree without changing the
    // absolute import they're resolved against.
    if (document.unitName.startsWith("/") && !document.unitName.startsWith(`${input.vfsCwd}/`) && !document.unitName.startsWith("/.ts/")) {
      gaps.push({ code: "absolute-virtual-root", detail: document.unitName });
    }
  }
  // A parsed tsconfig AST cannot be delivered through a plain file tree or a
  // JSON options object; the identity alone is evidence, not a substitute.
  if (input.options.configFile !== null) {
    gaps.push({ code: "configuration-file-object", detail: input.options.configFile.fileName });
  }
  for (const [name, value] of Object.entries(input.options.effective)) {
    if (value === undefined || typeof value === "function" || typeof value === "symbol" || typeof value === "bigint") {
      gaps.push({ code: "non-json-option", detail: name });
    }
  }
  return gaps;
}

/**
 * Validate a stored record by checking its own structure and digests. This does
 * not need the source text: content identity is the recorded SHA-256, and the
 * binding to the runner is the capture fields around it.
 */
export function verifyOfficialJsProgramInput(value: unknown): OfficialJsProgramInput {
  const root = object(value, "input");
  if (root.schema !== OFFICIAL_JS_PROGRAM_SCHEMA || root.version !== OFFICIAL_JS_PROGRAM_VERSION) fail("schema or version");
  if (root.complete !== true) fail("record is not marked complete");

  const corpusText = text(root.corpus, "corpus");
  if (corpusText !== "5.9.3" && corpusText !== "6.0.3") fail(`unknown corpus ${corpusText}`);
  const corpus = corpusText as OfficialJsProgramInput["corpus"];
  const commit = text(root.commit, "commit");
  if (!/^[a-f0-9]{40}$/.test(commit)) fail("commit must be a 40-character SHA");
  const runnerSha256 = hash(root.runnerSha256, "runnerSha256");
  const id = text(root.id, "id");
  const source = text(root.source, "source");
  const label = text(root.label, "label");
  if (id !== `${source}#${label || "default"}`) fail(`id ${id} does not match ${source} with label ${label}`);

  const rawDocuments = root.documents;
  if (!Array.isArray(rawDocuments) || rawDocuments.length === 0) fail("documents must be a non-empty array");
  const documents: OfficialJsProgramDocument[] = (rawDocuments as unknown[]).map((entry, index) => {
    const document = object(entry, `documents[${index}]`);
    const unitName = text(document.unitName, `documents[${index}].unitName`);
    if (unitName.length === 0) fail(`documents[${index}].unitName is empty`);
    if (!Number.isSafeInteger(document.length) || (document.length as number) < 0) fail(`documents[${index}].length`);
    if (!Number.isSafeInteger(document.order) || document.order !== index) fail(`documents[${index}].order must equal its sequence position`);
    if (document.partition !== "root" && document.partition !== "other") fail(`documents[${index}].partition`);
    return {
      unitName,
      sha256: hash(document.sha256, `documents[${index}].sha256`),
      length: document.length as number,
      fileOptions: stringMap(document.fileOptions, `documents[${index}].fileOptions`),
      order: index,
      partition: document.partition as "root" | "other",
    };
  });

  const rawTree = root.tree;
  if (!Array.isArray(rawTree)) fail("tree must be an array");
  const tree: OfficialJsProgramTreeEntry[] = (rawTree as unknown[]).map((entry, index) => {
    const item = object(entry, `tree[${index}]`);
    const writes = item.writes;
    if (!Array.isArray(writes) || writes.length === 0 || writes.some((value) => !Number.isSafeInteger(value))) fail(`tree[${index}].writes`);
    const content = text(item.content, `tree[${index}].content`);
    return {
      unitName: text(item.unitName, `tree[${index}].unitName`),
      sha256: hash(item.sha256, `tree[${index}].sha256`),
      length: count(item.length, `tree[${index}].length`),
      content,
      writes: [...(writes as number[])],
    };
  });
  if (new Set(tree.map((item) => item.unitName)).size !== tree.length) fail("tree contains a duplicate path");
  for (let index = 1; index < tree.length; index++) {
    if (tree[index - 1]!.unitName >= tree[index]!.unitName) fail("tree is not sorted by path");
  }
  // The final VFS state must be exactly the last write for that path.
  for (const item of tree) {
    const last = item.writes[item.writes.length - 1]!;
    const writer = documents[last];
    if (writer === undefined || writer.unitName !== item.unitName) fail(`tree entry ${item.unitName} does not end with a write to itself`);
    if (writer.sha256 !== item.sha256 || writer.length !== item.length) fail(`tree entry ${item.unitName} does not match its last write`);
    if (sha256(item.content) !== item.sha256) fail(`tree entry ${item.unitName} content hash does not match`);
    if (item.content.length !== item.length) fail(`tree entry ${item.unitName} content length does not match`);
  }
  const expectedPaths = new Set(documents.map((document) => document.unitName));
  if (tree.length !== expectedPaths.size) fail("tree does not cover every final document path");
  const known = new Set(tree.map((item) => item.unitName));

  const stringArray = (value: unknown, field: string): string[] => {
    if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) fail(`${field} must be a string array`);
    return [...value as string[]];
  };
  const rootFiles = stringArray(root.rootFiles, "rootFiles");
  const programRoots = stringArray(root.programRoots, "programRoots");
  const otherFiles = stringArray(root.otherFiles, "otherFiles");
  if (!Array.isArray(root.rootTransform)) fail("rootTransform must be an array");
  if (typeof root.configNormalized !== "boolean") fail("configNormalized must be a boolean");
  const configNormalized = root.configNormalized as boolean;
  const rootTransform = (root.rootTransform as unknown[]).map((entry, index) => {
    const item = object(entry, `rootTransform[${index}]`);
    const kinds = ["verbatim", "config-absolute", "cwd-absolute", "json-filtered", "built-file", "test-lib"];
    if (typeof item.kind !== "string" || !kinds.includes(item.kind)) fail(`rootTransform[${index}].kind`);
    return { path: text(item.path, `rootTransform[${index}].path`), kind: item.kind as OfficialJsRootStepKind };
  });
  if (rootFiles.length === 0) fail("rootFiles is empty");

  for (const file of rootFiles) if (!known.has(file)) fail(`root ${file} is not among the captured documents`);
  for (const file of otherFiles) if (!known.has(file)) fail(`other file ${file} is not among the captured documents`);
  const rootSet = new Set(rootFiles);
  for (const file of otherFiles) if (rootSet.has(file)) fail(`${file} is both a root and an other file`);

  const rawMounts = root.hostMounts;
  if (!Array.isArray(rawMounts)) fail("hostMounts must be an array");
  const hostMounts: OfficialJsHostMount[] = (rawMounts as unknown[]).map((entry, index) => {
    const mount = object(entry, `hostMounts[${index}]`);
    const files = mount.files;
    if (!Array.isArray(files) || files.some((file) => typeof file !== "string")) fail(`hostMounts[${index}].files must be a string array`);
    return {
      path: text(mount.path, `hostMounts[${index}].path`),
      source: text(mount.source, `hostMounts[${index}].source`),
      files: [...files as string[]],
      treeSha256: mount.treeSha256 === null ? null : hash(mount.treeSha256, `hostMounts[${index}].treeSha256`),
    };
  });
  if (new Set(hostMounts.map((mount) => mount.path)).size !== hostMounts.length) fail("hostMounts contain a duplicate path");
  for (let index = 1; index < hostMounts.length; index++) {
    if (hostMounts[index - 1]!.path >= hostMounts[index]!.path) fail("hostMounts are not sorted by path");
  }

  const rawLinks = root.links;
  if (!Array.isArray(rawLinks)) fail("links must be an array");
  const links: OfficialJsProgramLink[] = (rawLinks as unknown[]).map((entry, index) => {
    const link = object(entry, `links[${index}]`);
    const kind = link.source;
    if (kind !== "runner-symlink" && kind !== "document-symlink") fail(`links[${index}].source is unknown`);
    const path = text(link.path, `links[${index}].path`);
    const target = text(link.target, `links[${index}].target`);
    if (path.length === 0 || target.length === 0) fail(`links[${index}] has an empty path or target`);
    return { path, target, source: kind as OfficialJsProgramLink["source"] };
  });
  if (new Set(links.map((link) => link.path)).size !== links.length) fail("links contain a duplicate path");
  for (let index = 1; index < links.length; index++) {
    if (links[index - 1]!.path >= links[index]!.path) fail("links are not sorted by path");
  }

  const options = object(root.options, "options");
  const harness = stringMap(options.harness, "options.harness");
  const rawOptions = options.raw === null ? null : object(options.raw, "options.raw");
  const effective = object(options.effective, "options.effective");
  const configFileValue = options.configFile;
  let configFile: { fileName: string; sha256: string; length: number } | null = null;
  if (configFileValue !== null && configFileValue !== undefined) {
    const identity = object(configFileValue, "options.configFile");
    configFile = {
      fileName: text(identity.fileName, "options.configFile.fileName"),
      sha256: hash(identity.sha256, "options.configFile.sha256"),
      length: count(identity.length, "options.configFile.length"),
    };
  }
  if (programOptionsSha256(effective) !== hash(options.effectiveSha256, "options.effectiveSha256")) {
    fail("effective option hash does not match the recorded options");
  }

  const verifiedPlan = officialRootPlan({
    compileRoots: rootFiles,
    cwd: text(root.vfsCwd, "vfsCwd"),
    configNormalized,
    includeBuiltFile: typeof effective.includeBuiltFile === "string" ? effective.includeBuiltFile : null,
    libFiles: typeof effective.libFiles === "string"
      ? effective.libFiles.split(",").map((value) => value.trim()).filter((value) => value.length > 0)
      : null,
    mounts: hostMounts,
  });
  verifyRootPlan(verifiedPlan, programRoots);
  if (JSON.stringify(verifiedPlan.steps) !== JSON.stringify(rootTransform)) {
    fail(`rootTransform does not match the official root plan: expected ${JSON.stringify(verifiedPlan.steps)}`);
  }

  const reference = object(root.reference, "reference");
  if (reference.passed !== true) fail("reference did not pass");
  if (reference.failure !== null) fail("passed reference carries a failure");
  const referencePath = reference.path === null ? null : text(reference.path, "reference.path");
  const referenceSha = reference.sha256 === null ? null : hash(reference.sha256, "reference.sha256");
  if (referencePath === null && referenceSha !== null) fail("reference has a SHA-256 without a path");
  if (referencePath !== null && referenceSha === null) fail("reference path has no SHA-256");
  if (!Array.isArray(reference.diagnostics)) fail("reference.diagnostics must be an array");
  const diagnostics = (reference.diagnostics as unknown[]).map((entry, index) => {
    const d = object(entry, `reference.diagnostics[${index}]`);
    const nullableText = (value: unknown, what: string): string | null => value === null ? null : text(value, what);
    const nullableCount = (value: unknown, what: string): number | null => value === null ? null : count(value, what);
    const related = d.related;
    if (!Array.isArray(related)) fail(`reference.diagnostics[${index}].related must be an array`);
    return {
      code: count(d.code, `reference.diagnostics[${index}].code`),
      category: count(d.category, `reference.diagnostics[${index}].category`),
      file: nullableText(d.file, `reference.diagnostics[${index}].file`),
      start: nullableCount(d.start, `reference.diagnostics[${index}].start`),
      length: nullableCount(d.length, `reference.diagnostics[${index}].length`),
      message: text(d.message, `reference.diagnostics[${index}].message`),
      related: (related as unknown[]).map((item, relatedIndex) => {
        const r = object(item, `reference.diagnostics[${index}].related[${relatedIndex}]`);
        const at = `reference.diagnostics[${index}].related[${relatedIndex}]`;
        return {
          code: count(r.code, `${at}.code`),
          category: count(r.category, `${at}.category`),
          file: nullableText(r.file, `${at}.file`),
          start: nullableCount(r.start, `${at}.start`),
          length: nullableCount(r.length, `${at}.length`),
          message: text(r.message, `${at}.message`),
        };
      }),
    };
  });
  if (referencePath === null && diagnostics.length > 0) fail("diagnostics exist but no errors baseline was compared");
  if (sha256(canonicalJson(diagnostics)) !== hash(reference.diagnosticsSha256, "reference.diagnosticsSha256")) {
    fail("reference diagnostic hash does not match");
  }

  return {
    schema: OFFICIAL_JS_PROGRAM_SCHEMA,
    version: OFFICIAL_JS_PROGRAM_VERSION,
    corpus,
    commit,
    runnerSha256,
    id,
    source,
    label,
    suiteTitle: text(root.suiteTitle, "suiteTitle"),
    currentDirectory: text(root.currentDirectory, "currentDirectory"),
    vfsCwd: text(root.vfsCwd, "vfsCwd"),
    rootFiles,
    programRoots,
    rootTransform,
    configNormalized,
    otherFiles,
    documents,
    tree,
    links,
    hostMounts,
    options: { harness, raw: rawOptions, configFile, effective, effectiveSha256: options.effectiveSha256 as string },
    reference: {
      path: referencePath,
      sha256: referenceSha,
      diagnostics,
      diagnosticsSha256: reference.diagnosticsSha256 as string,
      passed: true,
      failure: null,
    },
    complete: true,
  };
}
