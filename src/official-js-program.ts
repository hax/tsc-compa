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
  /** SHA-256 of the exact text delivered to Program. */
  sha256: string;
  /** UTF-16 length of that text, for a cheap independent check. */
  length: number;
  /** Per-file `@` options the runner attached to this unit. */
  fileOptions: Readonly<Record<string, string>>;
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
  /** Selected roots in the exact order passed to Program. */
  rootFiles: readonly string[];
  /** `otherFiles` partition; present in the tree but not roots. */
  otherFiles: readonly string[];
  /** Complete document set, sorted by unit name; duplicates are rejected. */
  documents: readonly OfficialJsProgramDocument[];
  /** Symlinks applied to the VFS, sorted by path. */
  links: readonly OfficialJsProgramLink[];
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
  otherFiles: readonly string[];
  documents: readonly { unitName: string; content: string; fileOptions?: Record<string, string> }[];
  runnerSymlinks: readonly { path: string; target: string }[];
  documentSymlinks: readonly { path: string; target: string }[];
  harnessSettings: Record<string, string>;
  rawCompilerOptions: Record<string, unknown> | null;
  effectiveOptions: Record<string, unknown>;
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

/** Build a validated record from a runner capture. Nothing is inferred. */
export function buildOfficialJsProgramInput(raw: RawOfficialJsProgramInput): OfficialJsProgramInput {
  const corpus = raw.corpus === "5.9.3" || raw.corpus === "6.0.3" ? raw.corpus : fail(`unknown corpus ${raw.corpus}`);
  if (!/^[a-f0-9]{40}$/.test(raw.commit)) fail("commit must be a 40-character SHA");
  if (raw.documents.length === 0) fail("capture has no documents");
  const seen = new Map<string, string>();
  const documents: OfficialJsProgramDocument[] = [];
  for (const document of raw.documents) {
    if (document.unitName.length === 0) fail("document has an empty unitName");
    if (seen.has(document.unitName)) fail(`duplicate document ${document.unitName}`);
    seen.set(document.unitName, document.content);
    documents.push({
      unitName: document.unitName,
      sha256: sha256(document.content),
      length: document.content.length,
      fileOptions: { ...(document.fileOptions ?? {}) },
    });
  }
  documents.sort((a, b) => a.unitName < b.unitName ? -1 : a.unitName > b.unitName ? 1 : 0);
  for (const root of raw.rootFiles) if (!seen.has(root)) fail(`root ${root} is not among the captured documents`);
  for (const other of raw.otherFiles) if (!seen.has(other)) fail(`other file ${other} is not among the captured documents`);
  if (new Set(raw.rootFiles).size !== raw.rootFiles.length) fail("rootFiles contains a duplicate");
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
    otherFiles: [...raw.otherFiles],
    documents,
    links,
    options: {
      harness: stringMap(raw.harnessSettings, "harnessSettings"),
      raw: raw.rawCompilerOptions === null ? null : { ...raw.rawCompilerOptions },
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
  if ("configFile" in input.options.effective && input.options.effective.configFile !== undefined) {
    gaps.push({ code: "configuration-file-object", detail: "effective options carry a parsed configFile object" });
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
  if (!/^[a-f0-9]{40}$/.test(text(root.commit, "commit"))) fail("commit must be a 40-character SHA");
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
    return {
      unitName,
      sha256: hash(document.sha256, `documents[${index}].sha256`),
      length: document.length as number,
      fileOptions: stringMap(document.fileOptions, `documents[${index}].fileOptions`),
    };
  });
  const names = documents.map((document) => document.unitName);
  if (new Set(names).size !== names.length) fail("documents contain a duplicate unit name");
  for (let index = 1; index < names.length; index++) {
    if (names[index - 1]! >= names[index]!) fail("documents are not sorted by unit name");
  }
  const known = new Set(names);

  const stringArray = (value: unknown, field: string): string[] => {
    if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) fail(`${field} must be a string array`);
    return [...value as string[]];
  };
  const rootFiles = stringArray(root.rootFiles, "rootFiles");
  const otherFiles = stringArray(root.otherFiles, "otherFiles");
  if (rootFiles.length === 0) fail("rootFiles is empty");
  if (new Set(rootFiles).size !== rootFiles.length) fail("rootFiles contains a duplicate");
  for (const rootFile of rootFiles) if (!known.has(rootFile)) fail(`root ${rootFile} is not among the captured documents`);
  for (const other of otherFiles) if (!known.has(other)) fail(`other file ${other} is not among the captured documents`);
  const rootSet = new Set(rootFiles);
  for (const other of otherFiles) if (rootSet.has(other)) fail(`${other} is both a root and an other file`);

  const rawLinks = root.links;
  if (!Array.isArray(rawLinks)) fail("links must be an array");
  const links: OfficialJsProgramLink[] = (rawLinks as unknown[]).map((entry, index) => {
    const link = object(entry, `links[${index}]`);
    const kind = link.source;
    if (kind !== "runner-symlink" && kind !== "document-symlink") throw new Error(`Invalid official JS program evidence: links[${index}].source is unknown`);
    const source = kind as OfficialJsProgramLink["source"];
    const path = text(link.path, `links[${index}].path`);
    const target = text(link.target, `links[${index}].target`);
    if (path.length === 0 || target.length === 0) fail(`links[${index}] has an empty path or target`);
    return { path, target, source };
  });
  if (new Set(links.map((link) => link.path)).size !== links.length) fail("links contain a duplicate path");
  for (let index = 1; index < links.length; index++) {
    if (links[index - 1]!.path >= links[index]!.path) fail("links are not sorted by path");
  }

  const options = object(root.options, "options");
  const harness = stringMap(options.harness, "options.harness");
  const rawOptions = options.raw === null ? null : object(options.raw, "options.raw");
  const effective = object(options.effective, "options.effective");
  if (programOptionsSha256(effective) !== hash(options.effectiveSha256, "options.effectiveSha256")) {
    fail("effective option hash does not match the recorded options");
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
    const number = (value: unknown, what: string): number => {
      if (!Number.isSafeInteger(value)) fail(`${what} must be an integer`);
      return value as number;
    };
    const nullableNumber = (value: unknown, what: string): number | null => value === null ? null : number(value, what);
    const nullableText = (value: unknown, what: string): string | null => value === null ? null : text(value, what);
    const related = d.related;
    if (!Array.isArray(related)) fail(`reference.diagnostics[${index}].related must be an array`);
    return {
      code: number(d.code, `reference.diagnostics[${index}].code`),
      category: number(d.category, `reference.diagnostics[${index}].category`),
      file: nullableText(d.file, `reference.diagnostics[${index}].file`),
      start: nullableNumber(d.start, `reference.diagnostics[${index}].start`),
      length: nullableNumber(d.length, `reference.diagnostics[${index}].length`),
      message: text(d.message, `reference.diagnostics[${index}].message`),
      related: (related as unknown[]).map((item, relatedIndex) => {
        const r = object(item, `reference.diagnostics[${index}].related[${relatedIndex}]`);
        return {
          code: number(r.code, `reference.diagnostics[${index}].related[${relatedIndex}].code`),
          category: number(r.category, `reference.diagnostics[${index}].related[${relatedIndex}].category`),
          file: nullableText(r.file, `reference.diagnostics[${index}].related[${relatedIndex}].file`),
          start: nullableNumber(r.start, `reference.diagnostics[${index}].related[${relatedIndex}].start`),
          length: nullableNumber(r.length, `reference.diagnostics[${index}].related[${relatedIndex}].length`),
          message: text(r.message, `reference.diagnostics[${index}].related[${relatedIndex}].message`),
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
    commit: text(root.commit, "commit"),
    runnerSha256,
    id,
    source,
    label,
    suiteTitle: text(root.suiteTitle, "suiteTitle"),
    currentDirectory: text(root.currentDirectory, "currentDirectory"),
    vfsCwd: text(root.vfsCwd, "vfsCwd"),
    rootFiles,
    otherFiles,
    documents,
    links,
    options: { harness, raw: rawOptions, effective, effectiveSha256: options.effectiveSha256 as string },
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
