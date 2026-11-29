// Official JavaScript runner inventory for the pinned TypeScript compiler tests.
//
// Authority: the pinned `src/testRunner/compilerRunner.ts` in each corpus. This
// module validates and normalizes evidence captured from that runner. It never
// re-derives configurations from the locally installed `typescript` package,
// because option declarations differ between releases; every entry keeps the
// runner's own configuration label, selected settings, official diagnostic
// count, and the reference artifact that proves what the runner emitted.

export const OFFICIAL_JS_INVENTORY_SCHEMA = "tsc-compa-official-js-inventory";
export const OFFICIAL_JS_INVENTORY_VERSION = 1;

export interface OfficialJsCorpusPin {
  /** npm package version whose `gitHead` is this commit. */
  version: string;
  /** Full commit SHA of the pinned `microsoft/TypeScript` tag. */
  commit: string;
  /** Tag name as published. */
  tag: string;
}

export const OFFICIAL_JS_CORPORA = {
  "5.9.3": {
    version: "5.9.3",
    commit: "c63de15a992d37f0d6cec03ac7631872838602cb",
    tag: "v5.9.3",
  },
  "6.0.3": {
    version: "6.0.3",
    commit: "050880ce59e30b356b686bd3144efe24f875ebc8",
    tag: "v6.0.3",
  },
} as const satisfies Record<string, OfficialJsCorpusPin>;

export type OfficialJsVersion = keyof typeof OFFICIAL_JS_CORPORA;
export const OFFICIAL_JS_SUITES = ["compiler", "conformance"] as const;
export type OfficialJsSuite = typeof OFFICIAL_JS_SUITES[number];

/** A concrete configuration the official runner registered. */
export interface OfficialJsConfiguration {
  /** Official runner's own label, e.g. `@target: es5`, or "" for the implicit configuration. */
  label: string;
  /** Settings the official runner supplied for this label, sorted by name. */
  settings: Readonly<Record<string, string>>;
  /** Official summary-block diagnostic count, or null when no reference could be read. */
  diagnosticCount: number | null;
}

export type OfficialJsReferenceStatus = "errors-file" | "inferred-zero" | "inferred-unsupported";

export interface OfficialJsReference {
  status: OfficialJsReferenceStatus;
  /** Corpus-relative path under `tests/baselines/reference` for a real errors file. */
  path: string | null;
  sha256: string | null;
  /** Same-configuration emitted artifact, if present. It is context, not zero proof. */
  observedArtifact: string | null;
  reason: string | null;
}

export interface OfficialJsInventoryEntry {
  /** `${source}#${label || "default"}`. */
  id: string;
  suite: OfficialJsSuite;
  /** Corpus-relative source path, e.g. `compiler/Foo.ts`. */
  source: string;
  /** SHA-256 of the bytes the runner read. */
  sourceSha256: string;
  configuration: OfficialJsConfiguration;
  reference: OfficialJsReference;
}

export interface OfficialJsCategoryCount {
  files: number;
  instances: number;
  defaultInstances: number;
  namedInstances: number;
  withErrorsFile: number;
  /** Runs whose official baseline comparison passed. Always 0 until execution evidence exists. */
  verifiedZero: number;
  /** Real errors files whose diagnostic count came from location-less/section entries. */
  withErrorsFileZeroSections: number;
  /** No errors file; an emitted artifact was seen, but that does not prove zero diagnostics. */
  inferredZeroWithArtifact: number;
  /** No errors file and no same-configuration emitted artifact. */
  inferredZeroWithoutArtifact: number;
  unsupportedReference: number;
}

export interface OfficialJsInventory {
  schema: typeof OFFICIAL_JS_INVENTORY_SCHEMA;
  version: typeof OFFICIAL_JS_INVENTORY_VERSION;
  authority: {
    corpus: OfficialJsCorpusPin;
    enumeration: "official-js-runner-registration";
    /** This inventory records registration only; no case has been executed. */
    execution: "not-run";
    /** The configuration handed to the official runner. */
    config: Readonly<Record<string, unknown>>;
    /** SHA-256 of the built runner that produced this evidence, when available. */
    runnerSha256: string | null;
    suites: readonly OfficialJsSuite[];
    /**
     * Categories covered by other official runners. They are not part of this
     * inventory and must never be counted as covered by it.
     */
    unsupportedSuites: readonly { name: string; reason: string }[];
  };
  summary: OfficialJsCategoryCount & { entries: number };
  categories: Readonly<Record<OfficialJsSuite, OfficialJsCategoryCount>>;
  entries: readonly OfficialJsInventoryEntry[];
}

/** Reference evidence captured for one concrete configuration. */
export interface OfficialJsReferenceEvidence {
  /** Corpus-relative path of a real `.errors.txt`, when present. */
  errorsPath: string | null;
  /** SHA-256 of that file, required when errorsPath is set. */
  errorsSha256: string | null;
  /** Same-configuration emitted artifact, if present. It is context, not zero proof. */
  observedArtifact: string | null;
}

export interface RawOfficialJsConfiguration {
  label: string;
  /** Settings decoded from the label, retained so the evidence is self-checking. */
  settings: Readonly<Record<string, string>>;
  /** Official diagnostic count read from the reference summary; null if unavailable. */
  diagnosticCount: number | null;
  reference: OfficialJsReferenceEvidence;
}

export interface RawOfficialJsFile {
  /** Corpus-relative path, e.g. `compiler/Foo.ts`. */
  file: string;
  /** SHA-256 of the bytes the official runner read. */
  sourceSha256: string;
  configurations: readonly RawOfficialJsConfiguration[];
}

export interface RawOfficialJsRunner {
  corpus: OfficialJsVersion;
  /** The exact commit observed in the checkout. */
  commit: string;
  config: Readonly<Record<string, unknown>>;
  runnerSha256: string | null;
  files: readonly RawOfficialJsFile[];
}

const SHA256 = /^[a-f0-9]{64}$/;
const SAFE_SOURCE = /^(compiler|conformance)\/[A-Za-z0-9_.@+/-]+\.(ts|tsx)$/;
const SAFE_SETTING = /^[a-z][a-zA-Z0-9_-]*$/;
const SAFE_LABEL = /^@[a-z][a-zA-Z0-9_]*: [^,]+(?:, @[a-z][a-zA-Z0-9_]*: [^,]+)*$/;
const fail = (message: string): never => { throw new Error(`Invalid official JS inventory: ${message}`); };
const object = (value: unknown, field: string): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail(`${field} must be an object`);
  return value as Record<string, unknown>;
};
const text = (value: unknown, field: string): string => typeof value === "string" ? value : fail(`${field} must be a string`);
const count = (value: unknown, field: string): number => Number.isSafeInteger(value) && (value as number) >= 0 ? value as number : fail(`${field} must be a non-negative integer`);
const hash = (value: unknown, field: string, nullable = false): string | null => {
  if (value === null && nullable) return null;
  const result = text(value, field);
  return SHA256.test(result) ? result : fail(`${field} must be a lowercase SHA-256`);
};

/** Decode the official runner's parenthetical label back into its settings map. */
export function settingsFromLabel(label: string): Readonly<Record<string, string>> {
  if (label === "") return {};
  if (!SAFE_LABEL.test(label)) fail(`configuration label ${JSON.stringify(label)} is not an official runner label`);
  const decoded: Record<string, string> = {};
  for (const part of label.split(/,\s*/)) {
    const match = /^@([a-z][a-zA-Z0-9_]*): (.+)$/.exec(part)!;
    if (Object.hasOwn(decoded, match[1]!)) fail(`configuration label ${JSON.stringify(label)} repeats ${match[1]}`);
    decoded[match[1]!] = match[2]!;
  }
  return Object.fromEntries(Object.entries(decoded).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
}

/**
 * Official baseline stem for a source and configuration label. Baselines are
 * flat and append the label with spaces dropped:
 * `@target: es5, @module: esnext` → `Foo(module=esnext,target=es5)`.
 */
export function baselineStem(source: string, label: string): string {
  const base = source.slice(source.lastIndexOf("/") + 1);
  const stem = base.replace(/\.(ts|tsx)$/, "");
  if (label === "") return stem;
  const suffix = Object.entries(settingsFromLabel(label)).map(([key, value]) => `${key}=${value}`).join(",");
  return `${stem}(${suffix})`;
}

export function referenceFor(stem: string, diagnosticCount: number | null, evidence: OfficialJsReferenceEvidence): OfficialJsReference {
  if (evidence.errorsPath !== null) {
    if (evidence.errorsSha256 === null || !SHA256.test(evidence.errorsSha256)) fail(`${stem} has an errors path without a SHA-256`);
    if (diagnosticCount === null) fail(`${stem} has an errors file but no official diagnostic count`);
    return {
      status: "errors-file", path: evidence.errorsPath, sha256: evidence.errorsSha256, observedArtifact: null,
      reason: diagnosticCount === 0 ? "official baseline has per-file sections but a zero top-level count" : null,
    };
  }
  if (evidence.errorsSha256 !== null) fail(`${stem} has an errors SHA-256 without a path`);
  if (diagnosticCount !== null && diagnosticCount > 0) {
    return { status: "inferred-unsupported", path: null, sha256: null, observedArtifact: evidence.observedArtifact, reason: "official diagnostic count is positive but no errors file exists" };
  }
  // An emitted .js/.types/.symbols artifact only shows that the runner wrote
  // something. It does not prove that diagnostics were zero. Until a real
  // per-case official execution or diagnostic hook records that fact, the
  // entry stays inferred-zero and is never counted as a verified pass.
  return {
    status: "inferred-zero", path: null, sha256: null, observedArtifact: evidence.observedArtifact,
    reason: evidence.observedArtifact === null
      ? "no errors file; zero diagnostics not verified"
      : `no errors file; ${evidence.observedArtifact} exists but does not prove zero diagnostics`,
  };
}

const emptyCounts = (): OfficialJsCategoryCount => ({ files: 0, instances: 0, defaultInstances: 0, namedInstances: 0, withErrorsFile: 0, verifiedZero: 0, withErrorsFileZeroSections: 0, inferredZeroWithArtifact: 0, inferredZeroWithoutArtifact: 0, unsupportedReference: 0 });

function summarize(entries: readonly OfficialJsInventoryEntry[]): Record<OfficialJsSuite, OfficialJsCategoryCount> {
  const categories: Record<OfficialJsSuite, OfficialJsCategoryCount> = { compiler: emptyCounts(), conformance: emptyCounts() };
  for (const entry of entries) {
    categories[entry.suite].instances++;
    if (entry.configuration.label === "") categories[entry.suite].defaultInstances++; else categories[entry.suite].namedInstances++;
    if (entry.reference.status === "errors-file") {
      categories[entry.suite].withErrorsFile++;
      if (entry.configuration.diagnosticCount === 0) categories[entry.suite].withErrorsFileZeroSections++;
      // Registration evidence never proves execution. verifiedZero stays 0.
    }
    else if (entry.reference.status === "inferred-zero") {
      if (entry.reference.observedArtifact === null) categories[entry.suite].inferredZeroWithoutArtifact++;
      else categories[entry.suite].inferredZeroWithArtifact++;
    }
    else if (entry.reference.status === "inferred-unsupported") categories[entry.suite].unsupportedReference++;
  }
  for (const suite of OFFICIAL_JS_SUITES) {
    categories[suite].files = new Set(entries.filter((entry) => entry.suite === suite).map((entry) => entry.source)).size;
  }
  return categories;
}

export function generateOfficialJsInventory(raw: RawOfficialJsRunner): OfficialJsInventory {
  const pin = OFFICIAL_JS_CORPORA[raw.corpus] ?? fail(`unknown corpus ${String(raw.corpus)}`);
  if (raw.commit !== pin.commit) fail(`commit ${raw.commit} is not pinned ${pin.commit}`);
  if (raw.runnerSha256 !== null && !SHA256.test(raw.runnerSha256)) fail("runnerSha256 must be a lowercase SHA-256");
  const entries: OfficialJsInventoryEntry[] = [];
  const seenFiles = new Set<string>();
  for (const file of raw.files) {
    if (!SAFE_SOURCE.test(file.file)) fail(`source ${file.file} is not a compiler/conformance .ts/.tsx path`);
    const suite = file.file.slice(0, file.file.indexOf("/")) as OfficialJsSuite;
    if (seenFiles.has(file.file)) fail(`source ${file.file} appears more than once`);
    seenFiles.add(file.file);
    if (!SHA256.test(file.sourceSha256)) fail(`source ${file.file} has no source hash`);
    if (file.configurations.length === 0) fail(`source ${file.file} has no configurations`);
    const seenLabels = new Set<string>();
    for (const config of file.configurations) {
      if (seenLabels.has(config.label)) fail(`source ${file.file} repeats configuration ${JSON.stringify(config.label)}`);
      seenLabels.add(config.label);
      const settings = settingsFromLabel(config.label);
      const declared = Object.fromEntries(Object.entries(config.settings).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
      for (const key of Object.keys(declared)) if (!SAFE_SETTING.test(key)) fail(`source ${file.file} has invalid setting ${key}`);
      if (JSON.stringify(settings) !== JSON.stringify(declared)) fail(`source ${file.file} settings do not match label ${config.label}`);
      const diagnosticCount = config.diagnosticCount === null ? null : count(config.diagnosticCount, `source ${file.file} diagnosticCount`);
      entries.push({
        id: `${file.file}#${config.label || "default"}`,
        suite,
        source: file.file,
        sourceSha256: file.sourceSha256,
        configuration: { label: config.label, settings, diagnosticCount },
        reference: referenceFor(baselineStem(file.file, config.label), diagnosticCount, config.reference),
      });
    }
  }
  entries.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const categories = summarize(entries);
  const summary = emptyCounts();
  for (const suite of OFFICIAL_JS_SUITES) {
    const category = categories[suite];
    for (const key of Object.keys(category) as (keyof OfficialJsCategoryCount)[]) summary[key] += category[key];
  }
  const unsupportedSuites = [
    { name: "project", reason: "separate ProjectRunner; not compiler/conformance type-check cases" },
    { name: "fourslash", reason: "language-service tests" },
    { name: "fourslash-server", reason: "language-service tests" },
    { name: "transpile", reason: "separate TranspileRunner" },
    { name: "unittests", reason: "unit tests, not corpus cases" },
    { name: "tsc", reason: "separate CLI runner" },
    { name: "tsbuild", reason: "separate build runner" },
  ];
  return {
    schema: OFFICIAL_JS_INVENTORY_SCHEMA,
    version: OFFICIAL_JS_INVENTORY_VERSION,
    authority: {
      corpus: pin,
      enumeration: "official-js-runner-registration",
      execution: "not-run",
      config: { ...raw.config },
      runnerSha256: raw.runnerSha256,
      suites: [...OFFICIAL_JS_SUITES],
      unsupportedSuites,
    },
    summary: { ...summary, entries: entries.length },
    categories,
    entries,
  };
}

/** Validate a generated envelope by rebuilding it from the evidence it contains. */
export function verifyOfficialJsInventory(value: unknown): OfficialJsInventory {
  const root = object(value, "inventory");
  if (root.schema !== OFFICIAL_JS_INVENTORY_SCHEMA) fail("schema");
  if (root.version !== OFFICIAL_JS_INVENTORY_VERSION) fail("version");
  const authority = object(root.authority, "authority");
  if (authority.enumeration !== "official-js-runner-registration") fail("authority.enumeration");
  const corpus = text(object(authority.corpus, "authority.corpus").version, "authority.corpus.version") as OfficialJsVersion;
  if (!Object.hasOwn(OFFICIAL_JS_CORPORA, corpus)) fail(`unknown corpus ${corpus}`);
  if (authority.corpus && typeof authority.corpus === "object") {
    const declared = authority.corpus as Record<string, unknown>;
    if (declared.commit !== OFFICIAL_JS_CORPORA[corpus].commit || declared.tag !== OFFICIAL_JS_CORPORA[corpus].tag) fail("authority.corpus does not match the pinned tag");
  }
  if (!Array.isArray(root.entries)) fail("entries must be an array");
  const files = new Map<string, RawOfficialJsFile>();
  for (const [index, value] of (root.entries as unknown[]).entries()) {
    const entry = object(value, `entries[${index}]`);
    const reference = object(entry.reference, `entries[${index}].reference`);
    const source = text(entry.source, `entries[${index}].source`);
    const config = object(entry.configuration, `entries[${index}].configuration`);
    const label = text(config.label, `entries[${index}].configuration.label`);
    const id = text(entry.id, `entries[${index}].id`);
    if (id !== `${source}#${label || "default"}`) fail(`entries[${index}].id must be ${source}#${label || "default"}`);
    const status = text(reference.status, `entries[${index}].reference.status`);
    if (!["errors-file", "inferred-zero", "inferred-unsupported"].includes(status)) fail(`${id} has an unknown reference status`);
    if (status === "errors-file") {
      if (reference.path === null) fail(`${id} errors-file reference requires a path`);
      if (reference.observedArtifact !== null) fail(`${id} errors-file must not claim an observed artifact`);
    }
    if (status !== "errors-file" && reference.path !== null) fail(`${id} non-errors reference must not claim a path`);
    if (status === "errors-file" && reference.sha256 === null) fail(`${id} errors-file reference requires a SHA-256`);
    let file = files.get(source);
    if (file === undefined) {
      if (files.has(source)) fail(`source ${source} appears more than once`);
      file = { file: source, sourceSha256: hash(entry.sourceSha256, `entries[${index}].sourceSha256`)!, configurations: [] };
      files.set(source, file);
    } else if (file.sourceSha256 !== hash(entry.sourceSha256, `entries[${index}].sourceSha256`)) {
      fail(`source ${source} has inconsistent hashes`);
    }
    (file.configurations as RawOfficialJsConfiguration[]).push({
      label,
      settings: settingsFromLabel(label),
      diagnosticCount: config.diagnosticCount === null ? null : count(config.diagnosticCount, `entries[${index}].configuration.diagnosticCount`),
      reference: {
        errorsPath: reference.path === null ? null : text(reference.path, `entries[${index}].reference.path`),
        errorsSha256: hash(reference.sha256, `entries[${index}].reference.sha256`, true),
        observedArtifact: reference.observedArtifact === null ? null : text(reference.observedArtifact, `entries[${index}].reference.observedArtifact`),
      },
    });
  }
  const rebuilt = generateOfficialJsInventory({
    corpus,
    commit: OFFICIAL_JS_CORPORA[corpus].commit,
    config: object(authority.config, "authority.config"),
    runnerSha256: hash(authority.runnerSha256, "authority.runnerSha256", true),
    files: [...files.values()],
  });
  const summary = object(root.summary, "summary");
  for (const key of ["files", "instances", "defaultInstances", "namedInstances", "withErrorsFile", "verifiedZero", "withErrorsFileZeroSections", "inferredZeroWithArtifact", "inferredZeroWithoutArtifact", "unsupportedReference", "entries"] as const) {
    if (summary[key] !== rebuilt.summary[key]) fail(`summary.${key} must be ${rebuilt.summary[key]}`);
  }
  return rebuilt;
}
