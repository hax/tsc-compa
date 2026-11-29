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
  /**
   * Official diagnostic count. For executed configurations this is the
   * diagnostics array length observed from the official Program; otherwise it
   * is the summary-block count, or null when no reference could be read.
   */
  diagnosticCount: number | null;
  /** Actual diagnostics from the official Program, when executed. */
  execution: RawOfficialJsExecutionEvidence | null;
}

export type OfficialJsReferenceStatus = "errors-file" | "verified-zero" | "verified-nonzero" | "inferred-zero" | "inferred-unsupported";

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
  /** Executed configurations whose official Program produced zero diagnostics. */
  verifiedZero: number;
  /** Executed configurations whose official Program produced at least one diagnostic. */
  verifiedNonzero: number;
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
    /** `not-run` when none, `partial` when some, `complete` when every instance was executed. */
    execution: "not-run" | "partial" | "complete";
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

export interface RawOfficialJsInputEvidence {
  /** Unit name passed to the official Program. */
  name: string;
  /** SHA-256 of the exact unit content passed to the official Program. */
  sha256: string;
}

export interface RawOfficialJsExecutionEvidence {
  /** `configuredName` reported by the official runner. */
  configuredName: string;
  /** Diagnostic array length the official Program produced. */
  diagnosticCount: number;
  /** Exact input units the official runner delivered to the Program. */
  inputFiles: readonly RawOfficialJsInputEvidence[];
  /** Whether the official runner's own errors-baseline comparison passed. */
  baselinePassed: boolean;
  /** Baseline comparison failure, or null when it passed. */
  baselineFailure: string | null;
}

export interface RawOfficialJsConfiguration {
  label: string;
  /** Present only when this exact configuration was actually executed. */
  execution?: RawOfficialJsExecutionEvidence | null;
  /** Settings decoded from the label, retained so the evidence is self-checking. */
  settings: Readonly<Record<string, string>>;
  /**
   * Official reference diagnostic count. Executed records use the observed
   * Program count; registration-only records use the errors-file count when it
   * is unambiguous, or null.
   */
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
  // The official runner lowercases both option names and values when it builds
  // `configuredName`, so baseline filenames are always lowercase.
  const suffix = Object.entries(settingsFromLabel(label))
    .map(([key, value]) => `${key.toLowerCase()}=${value.toLowerCase()}`)
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .join(",");
  return `${stem}(${suffix})`;
}

/** The official `configuredName`, including the source extension. */
export function configuredNameOf(source: string, label: string): string {
  const base = source.slice(source.lastIndexOf("/") + 1);
  const extension = /\.(ts|tsx)$/.exec(base)?.[0];
  if (extension === undefined) fail(`source ${source} has no .ts/.tsx extension`);
  return `${baselineStem(source, label)}${extension}`;
}

export function referenceFor(stem: string, diagnosticCount: number | null, evidence: OfficialJsReferenceEvidence, execution: RawOfficialJsExecutionEvidence | null = null): OfficialJsReference {
  if (evidence.errorsPath !== null) {
    if (evidence.errorsSha256 === null || !SHA256.test(evidence.errorsSha256)) fail(`${stem} has an errors path without a SHA-256`);
    if (execution === null && diagnosticCount === null) fail(`${stem} has an errors file but no official diagnostic count`);
  } else if (evidence.errorsSha256 !== null) {
    fail(`${stem} has an errors SHA-256 without a path`);
  }
  if (execution !== null) {
    if (!execution.baselinePassed) {
      fail(`${stem} official baseline comparison failed: ${execution.baselineFailure ?? "no failure detail"}`);
    }
    if (diagnosticCount === null) fail(`${stem} execution has no configuration diagnostic count`);
    if (diagnosticCount !== execution.diagnosticCount) fail(`${stem} configuration diagnostic count does not match its execution evidence`);
    if (execution.diagnosticCount > 0 && evidence.errorsPath === null) {
      fail(`${stem} official execution produced diagnostics without an errors baseline`);
    }
    // A record that carries an errors baseline must state the same non-zero
    // count the baseline holds. `diagnosticCount: 0` alongside an errors file is
    // contradictory: the official runner compares zero against "no content".
    if (evidence.errorsPath !== null && diagnosticCount === 0 && execution.diagnosticCount === 0) {
      fail(`${stem} verified zero contradicts its errors baseline`);
    }
    const status = execution.diagnosticCount === 0 ? "verified-zero" : "verified-nonzero";
    return {
      status,
      path: evidence.errorsPath,
      sha256: evidence.errorsSha256,
      observedArtifact: null,
      reason: execution.diagnosticCount === 0
        ? "official Program execution and baseline comparison produced zero diagnostics"
        : `official Program execution and baseline comparison produced ${execution.diagnosticCount} diagnostics`,
    };
  }
  if (evidence.errorsPath !== null) {
    return {
      status: "errors-file", path: evidence.errorsPath, sha256: evidence.errorsSha256, observedArtifact: null,
      reason: diagnosticCount === 0 ? "official baseline has per-file sections but a zero top-level count" : null,
    };
  }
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

const emptyCounts = (): OfficialJsCategoryCount => ({ files: 0, instances: 0, defaultInstances: 0, namedInstances: 0, withErrorsFile: 0, verifiedZero: 0, verifiedNonzero: 0, withErrorsFileZeroSections: 0, inferredZeroWithArtifact: 0, inferredZeroWithoutArtifact: 0, unsupportedReference: 0 });

function summarize(entries: readonly OfficialJsInventoryEntry[]): Record<OfficialJsSuite, OfficialJsCategoryCount> {
  const categories: Record<OfficialJsSuite, OfficialJsCategoryCount> = { compiler: emptyCounts(), conformance: emptyCounts() };
  for (const entry of entries) {
    categories[entry.suite].instances++;
    if (entry.configuration.label === "") categories[entry.suite].defaultInstances++; else categories[entry.suite].namedInstances++;
    if (entry.configuration.execution !== null) {
      if (entry.configuration.execution.diagnosticCount === 0) categories[entry.suite].verifiedZero++;
      else categories[entry.suite].verifiedNonzero++;
    }
    if (entry.reference.path !== null) {
      categories[entry.suite].withErrorsFile++;
      if (entry.configuration.diagnosticCount === 0) categories[entry.suite].withErrorsFileZeroSections++;
    }
    if (entry.reference.status === "inferred-zero") {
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
      const execution = config.execution ?? null;
      if (execution !== null) {
        const expectedName = configuredNameOf(file.file, config.label);
        if (execution.configuredName !== expectedName) fail(`source ${file.file} execution configuredName ${execution.configuredName} does not match ${expectedName}`);
        if (!Array.isArray(execution.inputFiles) || execution.inputFiles.length === 0) fail(`source ${file.file} execution has no input files`);
        for (const input of execution.inputFiles) {
          if (typeof input !== "object" || input === null || Array.isArray(input)) fail(`source ${file.file} execution has an invalid input file`);
          const record = input as unknown as Record<string, unknown>;
          if (typeof record.name !== "string" || record.name.length === 0) fail(`source ${file.file} execution has an input file without a name`);
          if (typeof record.sha256 !== "string" || !SHA256.test(record.sha256)) fail(`source ${file.file} execution input ${record.name} has no SHA-256`);
        }
        if (typeof execution.baselinePassed !== "boolean") fail(`source ${file.file} execution has no baseline status`);
        if (execution.baselinePassed !== (execution.baselineFailure === null)) fail(`source ${file.file} execution baseline status disagrees with failure detail`);
        if (execution.baselineFailure !== null && typeof execution.baselineFailure !== "string") fail(`source ${file.file} execution has an invalid baseline failure`);
        if (diagnosticCount !== null && diagnosticCount !== count(execution.diagnosticCount, `source ${file.file} execution diagnosticCount`)) {
          fail(`source ${file.file} configuration diagnostic count does not match its execution evidence`);
        }
        if (execution.diagnosticCount > 0 && config.reference.errorsPath === null) {
          fail(`source ${file.file} execution produced diagnostics without an errors baseline`);
        }
      }
      entries.push({
        id: `${file.file}#${config.label || "default"}`,
        suite,
        source: file.file,
        sourceSha256: file.sourceSha256,
        configuration: { label: config.label, settings, diagnosticCount, execution },
        reference: referenceFor(baselineStem(file.file, config.label), diagnosticCount, config.reference, execution),
      });
    }
  }
  entries.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const executed = entries.filter((entry) => entry.configuration.execution !== null).length;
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
      execution: executed === 0 ? "not-run" : executed === entries.length ? "complete" : "partial",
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
    if (!["errors-file", "verified-zero", "verified-nonzero", "inferred-zero", "inferred-unsupported"].includes(status)) fail(`${id} has an unknown reference status`);
    if (status === "errors-file" && reference.path === null) fail(`${id} errors-file reference requires a path`);
    if (status === "errors-file" && reference.observedArtifact !== null) fail(`${id} errors-file must not claim an observed artifact`);
    if ((status === "verified-zero" || status === "verified-nonzero") && reference.sha256 === null && reference.path !== null) fail(`${id} verified reference with a path requires a SHA-256`);
    if (status !== "errors-file" && status !== "verified-zero" && status !== "verified-nonzero" && reference.path !== null) fail(`${id} inferred reference must not claim a path`);
    if ((status === "verified-zero" || status === "verified-nonzero") && reference.observedArtifact !== null) fail(`${id} executed reference must not claim an observed artifact`);
    if (reference.path === null && reference.sha256 !== null) fail(`${id} reference has a SHA-256 without a path`);
    if (status === "errors-file" && reference.sha256 === null) fail(`${id} errors-file reference requires a SHA-256`);
    let file = files.get(source);
    if (file === undefined) {
      if (files.has(source)) fail(`source ${source} appears more than once`);
      file = { file: source, sourceSha256: hash(entry.sourceSha256, `entries[${index}].sourceSha256`)!, configurations: [] };
      files.set(source, file);
    } else if (file.sourceSha256 !== hash(entry.sourceSha256, `entries[${index}].sourceSha256`)) {
      fail(`source ${source} has inconsistent hashes`);
    }
    const rawExecution = config.execution ?? null;
    const execution = rawExecution === null ? null : (() => {
      const value = object(rawExecution, `entries[${index}].configuration.execution`);
      const rawInputs = value.inputFiles;
      if (!Array.isArray(rawInputs) || rawInputs.length === 0) fail(`entries[${index}].configuration.execution.inputFiles must be a non-empty array`);
      const inputFiles = (rawInputs as unknown[]).map((input, inputIndex) => {
        const record = object(input, `entries[${index}].configuration.execution.inputFiles[${inputIndex}]`);
        return {
          name: text(record.name, `entries[${index}].configuration.execution.inputFiles[${inputIndex}].name`),
          sha256: hash(record.sha256, `entries[${index}].configuration.execution.inputFiles[${inputIndex}].sha256`)!,
        };
      });
      if (typeof value.baselinePassed !== "boolean") fail(`entries[${index}].configuration.execution.baselinePassed must be a boolean`);
      const baselinePassed = value.baselinePassed as boolean;
      if (value.baselineFailure !== null && typeof value.baselineFailure !== "string") fail(`entries[${index}].configuration.execution.baselineFailure must be a string or null`);
      const baselineFailure = value.baselineFailure as string | null;
      if (baselinePassed !== (baselineFailure === null)) fail(`entries[${index}].configuration.execution baseline status disagrees with failure detail`);
      if (!baselinePassed) fail(`entries[${index}].configuration.execution baseline did not pass`);
      const diagnosticCount = count(value.diagnosticCount, `entries[${index}].configuration.execution.diagnosticCount`);
      const expectedStatus = diagnosticCount === 0 ? "verified-zero" : "verified-nonzero";
      if (status !== expectedStatus) fail(`${id} reference status ${status} does not match executed diagnostic count ${diagnosticCount}`);
      return {
        configuredName: text(value.configuredName, `entries[${index}].configuration.execution.configuredName`),
        diagnosticCount,
        inputFiles,
        baselinePassed,
        baselineFailure,
      };
    })();
    if (execution === null && (status === "verified-zero" || status === "verified-nonzero")) {
      fail(`${id} verified reference requires execution evidence`);
    }
    (file.configurations as RawOfficialJsConfiguration[]).push({
      label,
      settings: settingsFromLabel(label),
      diagnosticCount: config.diagnosticCount === null ? null : count(config.diagnosticCount, `entries[${index}].configuration.diagnosticCount`),
      execution,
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
  if (authority.execution !== rebuilt.authority.execution) fail(`authority.execution must be ${rebuilt.authority.execution}`);
  const summary = object(root.summary, "summary");
  for (const key of ["files", "instances", "defaultInstances", "namedInstances", "withErrorsFile", "verifiedZero", "verifiedNonzero", "withErrorsFileZeroSections", "inferredZeroWithArtifact", "inferredZeroWithoutArtifact", "unsupportedReference", "entries"] as const) {
    if (summary[key] !== rebuilt.summary[key]) fail(`summary.${key} must be ${rebuilt.summary[key]}`);
  }
  const categories = object(root.categories, "categories");
  for (const suite of OFFICIAL_JS_SUITES) {
    const declared = object(categories[suite], `categories.${suite}`);
    for (const key of Object.keys(rebuilt.categories[suite]) as (keyof OfficialJsCategoryCount)[]) {
      if (declared[key] !== rebuilt.categories[suite][key]) fail(`categories.${suite}.${key} must be ${rebuilt.categories[suite][key]}`);
    }
  }
  return rebuilt;
}
