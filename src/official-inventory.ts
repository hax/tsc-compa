// Authoritative official inventory: the runner enumerates source cases and
// concrete configurations; this module validates and exposes that list.
// It deliberately does not infer completed checks, baseline diagnostics, or
// candidate coverage. Those are consumed and recorded separately.

import type { ApiDiagnosticResponse } from "./adapters/ts7-api.ts";

export const OFFICIAL_INVENTORY_SCHEMA = "tsc-compa-official-inventory";
export const OFFICIAL_INVENTORY_VERSION = 1;
export const OFFICIAL_INVENTORY_RELEASES = {
  beta: { runnerCommit: "3e9236361fa97a9e6c685f4833ac457ae2d8c50a", typescriptVersion: "7.1.0-beta" },
  rc: { runnerCommit: "75280642094620aaa7fa01077be1f456d0178655", typescriptVersion: "7.1.1-rc" },
} as const;
export type OfficialInventoryRelease = keyof typeof OFFICIAL_INVENTORY_RELEASES;
export const OFFICIAL_RUNNER_COMMIT = OFFICIAL_INVENTORY_RELEASES.beta.runnerCommit;
export const OFFICIAL_TS_VERSION = OFFICIAL_INVENTORY_RELEASES.beta.typescriptVersion;
export const OFFICIAL_REFERENCE_ROOT = "tsc/testdata/baselines/reference";
export const OFFICIAL_SUITES = ["compiler", "conformance"] as const;

export function officialInventoryRelease(value: string): OfficialInventoryRelease {
  if (value !== "beta" && value !== "rc") throw new Error(`Unknown official inventory release: ${value}`);
  return value;
}

export function officialInventoryReleaseForCommit(commit: string): OfficialInventoryRelease {
  const found = (Object.keys(OFFICIAL_INVENTORY_RELEASES) as OfficialInventoryRelease[])
    .find((key) => OFFICIAL_INVENTORY_RELEASES[key].runnerCommit === commit);
  if (found === undefined) throw new Error(`Unknown official runner commit: ${commit}`);
  return found;
}

export type OfficialSuite = typeof OFFICIAL_SUITES[number];
export type OfficialInventoryStatus = "enumerated" | "skipped-by-runner";
export type OfficialExecutionGate = "runs" | "skip-unsupported-option" | "fatal-unsupported-option";
export type ReferenceEvidenceStatus =
  | "baseline-file"
  | "official-run-zero"
  | "official-run-diagnostics"
  | "inferred-zero"
  | "inferred-unsupported"
  | "missing";

export interface OfficialConfiguration {
  /** Official runner's normalized setting map (lowercase keys, runner values). */
  settings: Readonly<Record<string, string>>;
  /** Official runner's parenthetical configuration label, or "" for default. */
  name: string;
  /** Official baseline name, e.g. `Foo(target=es2015).ts`. */
  configuredName: string;
  /** Whether the official runner's SkipUnsupportedCompilerOptions will run or skip it. */
  executionGate: OfficialExecutionGate;
  /** Stable explanatory code when executionGate is not "runs". */
  executionGateReason: string | null;
  /** Effective in-process inputs observed in the runner, before adapter path remapping. */
  runnerInput?: OfficialRunnerInput;
}

export interface OfficialRunnerInput {
  cwd: string;
  baseDirectory: string;
  rootFiles: readonly string[];
  compilerOptions: Readonly<Record<string, unknown>>;
  caseSensitive: boolean;
  captureSuggestions: boolean;
  /** Hashes of original case units and absolute targets of virtual symlinks, before any emit or mapping. */
  fixtureFiles?: Readonly<Record<string, string>>;
  fixtureLinks?: Readonly<Record<string, string>>;
}

export interface ReferenceEvidence {
  status: ReferenceEvidenceStatus;
  /** Relative to OFFICIAL_REFERENCE_ROOT when a baseline artifact exists. */
  path: string | null;
  sha256: string | null;
  reason: string | null;
  /** The official Program's actual count before text serialization. */
  runnerDiagnosticCount?: number;
  runnerDiagnostics?: readonly ApiDiagnosticResponse[];
}

export interface OfficialInventoryEntry {
  /** `${source}#${name || "default"}`; source includes compiler/ or conformance/. */
  id: string;
  suite: OfficialSuite;
  /** Corpus-relative source path, e.g. `compiler/Foo.ts`. */
  source: string;
  sourceSha256: string;
  status: OfficialInventoryStatus;
  runnerSkipReason: string | null;
  configuration: OfficialConfiguration | null;
  reference: ReferenceEvidence;
}

export interface OfficialInventoryCategory {
  name: OfficialSuite;
  enumeratedSources: number;
  runnerSkippedSources: number;
  enumeratedInstances: number;
  executionGatedInstances: number;
}

export interface OfficialInventory {
  schema: typeof OFFICIAL_INVENTORY_SCHEMA;
  version: typeof OFFICIAL_INVENTORY_VERSION;
  authority: {
    runnerCommit: string;
    typescriptVersion: string;
    referenceRoot: typeof OFFICIAL_REFERENCE_ROOT;
    enumeration: "official-runner-probe";
    /** True only when the probe's declared suites exactly match enumeration. */
    verified: boolean;
    expectedSuites: readonly OfficialSuite[];
    sourceGlob: string;
    categories: readonly OfficialInventoryCategory[];
    unsupportedSuites: readonly { name: string; reason: string }[];
  };
  summary: {
    enumeratedSources: number;
    runnerSkippedSources: number;
    enumeratedInstances: number;
    executionGatedInstances: number;
    entries: number;
  };
  entries: readonly OfficialInventoryEntry[];
}

const SHA256 = /^[a-f0-9]{64}$/;
const SAFE_ID = /^[a-zA-Z0-9_.@+-]+(?:\/[a-zA-Z0-9_.@+-]+)*$/;
const SAFE_CONFIG = /^[a-z0-9_-]+=[a-z0-9_.+-]+(?:,[a-z0-9_-]+=[a-z0-9_.+-]+)*$/;

const fail = (message: string): never => { throw new Error(`Invalid official inventory: ${message}`); };
const object = (value: unknown, field: string): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail(`${field} must be an object`);
  return value as Record<string, unknown>;
};
const string = (value: unknown, field: string): string => typeof value === "string" ? value : fail(`${field} must be a string`);
const count = (value: unknown, field: string): number => Number.isSafeInteger(value) && (value as number) >= 0 ? value as number : fail(`${field} must be a non-negative integer`);
const boolean = (value: unknown, field: string): boolean => typeof value === "boolean" ? value : fail(`${field} must be a boolean`);
const hash = (value: unknown, field: string, nullable = false): string | null => {
  if (value === null && nullable) return null;
  const text = string(value, field);
  return SHA256.test(text) ? text : fail(`${field} must be a lowercase SHA-256`);
};

function parseConfiguration(value: unknown, field: string): OfficialConfiguration {
  const config = object(value, field);
  const settingsValue = object(config.settings, `${field}.settings`);
  const settings: Record<string, string> = {};
  for (const key of Object.keys(settingsValue).sort()) {
    if (!/^[a-z0-9_-]+$/.test(key)) fail(`${field}.settings has an invalid name: ${key}`);
    settings[key] = string(settingsValue[key], `${field}.settings.${key}`);
  }
  const executionGate = string(config.executionGate, `${field}.executionGate`);
  if (!["runs", "skip-unsupported-option", "fatal-unsupported-option"].includes(executionGate)) fail(`${field}.executionGate is unknown`);
  const reason = config.executionGateReason === null ? null : string(config.executionGateReason, `${field}.executionGateReason`);
  if (executionGate === "runs" ? reason !== null : !reason?.trim()) fail(`${field}.executionGateReason contradicts the gate`);
  const runnerInput = config.runnerInput === undefined ? undefined : parseOfficialRunnerInput(config.runnerInput, `${field}.runnerInput`);
  return {
    name: string(config.name, `${field}.name`),
    configuredName: string(config.configuredName, `${field}.configuredName`),
    settings,
    executionGate: executionGate as OfficialExecutionGate,
    executionGateReason: reason,
    ...(runnerInput === undefined ? {} : { runnerInput }),
  };
}

export function parseOfficialRunnerInput(value: unknown, field = "runnerInput"): OfficialRunnerInput {
  const input = object(value, field);
  const path = (value: unknown, name: string) => {
    const result = string(value, name);
    // A Windows drive is an official virtual root too. Retain it even if an
    // adapter cannot restore that case; validation must not erase valid IDs.
    if ((!result.startsWith("/") && !/^[A-Za-z]:\//.test(result)) || /[\\\u0000]/.test(result) || result.split("/").some((part) => part === "." || part === "..")) {
      fail(`${name} must be an absolute official virtual path`);
    }
    return result;
  };
  const files = input.rootFiles;
  if (!Array.isArray(files)) return fail(`${field}.rootFiles must be an array`);
  const fixtureMap = (name: string, kind: "file" | "link") => input[name] === undefined ? undefined
    : Object.fromEntries(Object.entries(object(input[name], `${field}.${name}`)).map(([key, value]) => [path(key, `${field}.${name} key`),
      kind === "file" ? hash(value, `${field}.${name}[${key}]`)! : path(value, `${field}.${name}[${key}]`)]));
  const fixtureFiles = fixtureMap("fixtureFiles", "file");
  const fixtureLinks = fixtureMap("fixtureLinks", "link");
  if ((fixtureFiles === undefined) !== (fixtureLinks === undefined)) fail(`${field} requires paired fixtureFiles and fixtureLinks`);
  return {
    cwd: path(input.cwd, `${field}.cwd`),
    baseDirectory: path(input.baseDirectory, `${field}.baseDirectory`),
    rootFiles: files.map((file, i) => path(file, `${field}.rootFiles[${i}]`)),
    compilerOptions: object(input.compilerOptions, `${field}.compilerOptions`),
    caseSensitive: boolean(input.caseSensitive, `${field}.caseSensitive`),
    captureSuggestions: boolean(input.captureSuggestions, `${field}.captureSuggestions`),
    ...(fixtureFiles === undefined ? {} : { fixtureFiles, fixtureLinks: fixtureLinks! }),
  };
}

function parseReference(value: unknown, field: string): ReferenceEvidence {
  const reference = object(value, field);
  const status = string(reference.status, `${field}.status`);
  if (!["baseline-file", "official-run-zero", "official-run-diagnostics", "inferred-zero", "inferred-unsupported", "missing"].includes(status)) {
    fail(`${field}.status is not recognized`);
  }
  const path = reference.path === null ? null : string(reference.path, `${field}.path`);
  const sha256 = hash(reference.sha256, `${field}.sha256`, true);
  const reason = reference.reason === null ? null : string(reference.reason, `${field}.reason`);
  if (status === "baseline-file" && (path === null || sha256 === null)) fail(`${field} requires path and sha256`);
  if (status === "official-run-zero" && path !== null) fail(`${field} official-run-zero must not claim a baseline path`);
  if (status === "inferred-unsupported" && reason === null) fail(`${field}.reason is required`);
  const runnerDiagnosticCount = reference.runnerDiagnosticCount === undefined ? undefined
    : count(reference.runnerDiagnosticCount, `${field}.runnerDiagnosticCount`);
  const runnerDiagnostics = reference.runnerDiagnostics === undefined ? undefined
    : parseRunnerDiagnostics(reference.runnerDiagnostics, `${field}.runnerDiagnostics`);
  if (runnerDiagnostics !== undefined && runnerDiagnostics.length !== runnerDiagnosticCount) fail(`${field}.runnerDiagnostics count mismatch`);
  if (status === "official-run-diagnostics" && (path !== null || sha256 !== null || !runnerDiagnostics?.length)) {
    fail(`${field} requires nonempty executed diagnostics and no baseline path`);
  }
  if (status === "official-run-zero" && runnerDiagnosticCount !== undefined && runnerDiagnosticCount !== 0) {
    fail(`${field}.runnerDiagnosticCount contradicts official-run-zero`);
  }
  return { status: status as ReferenceEvidenceStatus, path, sha256, reason,
    ...(runnerDiagnosticCount === undefined ? {} : { runnerDiagnosticCount }),
    ...(runnerDiagnostics === undefined ? {} : { runnerDiagnostics }) };
}

export function parseRunnerDiagnostics(value: unknown, field = "diagnostics", depth = 0): ApiDiagnosticResponse[] {
  if (!Array.isArray(value) || depth > 64) return fail(`${field} must be an array with bounded nesting`);
  return value.map((entry, index) => {
    const label = `${field}[${index}]`;
    const d = object(entry, label);
    if (typeof d.code !== "number" || !Number.isSafeInteger(d.code) || d.code < -1 || d.code === 0) fail(`${label}.code is invalid`);
    if (count(d.category, `${label}.category`) > 3) fail(`${label}.category is invalid`);
    const start = count(d.pos, `${label}.pos`), end = count(d.end, `${label}.end`);
    if (end < start) fail(`${label}.end precedes pos`);
    string(d.text, `${label}.text`);
    for (const key of ["fileName", "source"] as const) if (d[key] !== undefined) string(d[key], `${label}.${key}`);
    for (const key of ["startPosition", "endPosition"] as const) if (d[key] !== undefined) {
      const position = object(d[key], `${label}.${key}`);
      count(position.line, `${label}.${key}.line`);
      count(position.character, `${label}.${key}.character`);
    }
    for (const key of ["messageChain", "relatedInformation"] as const) if (d[key] !== undefined) parseRunnerDiagnostics(d[key], `${label}.${key}`, depth + 1);
    return d as unknown as ApiDiagnosticResponse;
  });
}

/** Validate a machine-readable inventory and reject duplicate or unstable IDs. */
export function verifyOfficialInventory(value: unknown, release?: OfficialInventoryRelease): OfficialInventory {
  const root = object(value, "inventory");
  if (root.schema !== OFFICIAL_INVENTORY_SCHEMA) fail("schema");
  if (root.version !== OFFICIAL_INVENTORY_VERSION) fail("version");
  const authority = object(root.authority, "authority");
  const selectedRelease = release ?? officialInventoryReleaseForCommit(string(authority.runnerCommit, "authority.runnerCommit"));
  const expectedRelease = OFFICIAL_INVENTORY_RELEASES[selectedRelease];
  if (authority.runnerCommit !== expectedRelease.runnerCommit) fail(`authority.runnerCommit is not the pinned ${selectedRelease} commit`);
  if (authority.typescriptVersion !== expectedRelease.typescriptVersion) fail(`authority.typescriptVersion is not the pinned ${selectedRelease} package`);
  if (authority.referenceRoot !== OFFICIAL_REFERENCE_ROOT) fail("authority.referenceRoot");
  if (authority.enumeration !== "official-runner-probe") fail("authority.enumeration");
  if (!Array.isArray(authority.expectedSuites) || JSON.stringify(authority.expectedSuites) !== JSON.stringify(OFFICIAL_SUITES)) fail("authority.expectedSuites");
  const sourceGlob = string(authority.sourceGlob, "authority.sourceGlob");
  if (sourceGlob !== "\\.tsx?$") fail("authority.sourceGlob is not the pinned compiler runner regex");
  const categories = authority.categories;
  const categoryNames: string[] = [];
  const parsedCategories = (Array.isArray(categories) ? categories : fail("authority.categories")).map((value: unknown, index: number) => {
    const category = object(value, `authority.categories[${index}]`);
    const name = string(category.name, `authority.categories[${index}].name`);
    if (!(OFFICIAL_SUITES as readonly string[]).includes(name) || categoryNames.includes(name)) fail(`authority.categories[${index}] is duplicate or unknown`);
    categoryNames.push(name);
    return {
      name: name as OfficialSuite,
      enumeratedSources: count(category.enumeratedSources, `authority.categories[${index}].enumeratedSources`),
      runnerSkippedSources: count(category.runnerSkippedSources, `authority.categories[${index}].runnerSkippedSources`),
      enumeratedInstances: count(category.enumeratedInstances, `authority.categories[${index}].enumeratedInstances`),
      executionGatedInstances: count(category.executionGatedInstances, `authority.categories[${index}].executionGatedInstances`),
    };
  });
  if (JSON.stringify(categoryNames) !== JSON.stringify(OFFICIAL_SUITES)) fail("authority.categories must cover compiler and conformance exactly");
  const unsupported = authority.unsupportedSuites;
  const unsupportedSuites = (Array.isArray(unsupported) ? unsupported : fail("authority.unsupportedSuites must be an array")).map((value: unknown, index: number) => {
    const item = object(value, `authority.unsupportedSuites[${index}]`);
    return { name: string(item.name, `authority.unsupportedSuites[${index}].name`), reason: string(item.reason, `authority.unsupportedSuites[${index}].reason`) };
  });
  const entriesRaw = root.entries;
  const seen = new Set<string>();
  const bySource = new Map<string, { enumerated: number; skipped: number; instances: number; gated: number }>();
  const entries = (Array.isArray(entriesRaw) ? entriesRaw : fail("entries must be an array")).map((value: unknown, index: number) => {
    const entry = object(value, `entries[${index}]`);
    const id = string(entry.id, `entries[${index}].id`);
    if (seen.has(id)) fail(`duplicate ID ${id}`);
    seen.add(id);
    const suite = string(entry.suite, `entries[${index}].suite`);
    if (!(OFFICIAL_SUITES as readonly string[]).includes(suite)) fail(`entries[${index}].suite is unknown`);
    const source = string(entry.source, `entries[${index}].source`);
    if (!source.startsWith(`${suite}/`) || !SAFE_ID.test(source)) fail(`entries[${index}].source is invalid`);
    const sourceSha256 = hash(entry.sourceSha256, `entries[${index}].sourceSha256`)!;
    const status = string(entry.status, `entries[${index}].status`);
    if (status !== "enumerated" && status !== "skipped-by-runner") fail(`entries[${index}].status is unknown`);
    const configuration = entry.configuration === null ? null : parseConfiguration(entry.configuration, `entries[${index}].configuration`);
    const runnerSkipReason = entry.runnerSkipReason === null ? null : string(entry.runnerSkipReason, `entries[${index}].runnerSkipReason`);
    if (status === "enumerated" && (configuration === null || runnerSkipReason !== null)) fail(`${id} must have a configuration and no source skip reason`);
    if (status === "skipped-by-runner" && (configuration !== null || !runnerSkipReason?.trim())) fail(`${id} must be a skipped source with a reason`);
    let suffix = "runner-skip";
    if (configuration !== null) {
      if (configuration.name !== "" && !SAFE_CONFIG.test(configuration.name)) fail(`${id} has an unstable configuration name`);
      suffix = configuration.name || "default";
      const slash = source.lastIndexOf("/");
      const dot = source.lastIndexOf(".");
      const extension = dot > slash ? source.slice(dot) : "";
      const basename = source.slice(slash + 1, dot > slash ? dot : undefined);
      const expectedConfiguredName = configuration.name === "" ? `${basename}${extension}`
        : `${basename}(${configuration.name})${extension}`;
      if (configuration.configuredName !== expectedConfiguredName) {
        fail(`${id}.configuredName is ${configuration.configuredName}, expected ${expectedConfiguredName}`);
      }
    }
    if (id !== `${source}#${suffix}`) fail(`${id} does not match ${source}#${suffix}`);
    const counts = bySource.get(source) ?? { enumerated: 0, skipped: 0, instances: 0, gated: 0 };
    if (status === "enumerated") counts.enumerated++; else counts.skipped++;
    if (configuration !== null) {
      counts.instances++;
      if (configuration.executionGate !== "runs") counts.gated++;
    }
    bySource.set(source, counts);
    return {
      id, suite: suite as OfficialSuite, source, sourceSha256, status: status as OfficialInventoryStatus,
      runnerSkipReason, configuration, reference: parseReference(entry.reference, `entries[${index}].reference`),
    };
  });
  for (const [source, counts] of bySource) {
    if (Number(counts.enumerated > 0) + counts.skipped !== 1) fail(`${source} must have exactly one source-level status`);
    if (counts.enumerated === 1 && counts.instances === 0) fail(`${source} has no configurations`);
    if (counts.enumerated === 0 && counts.instances !== 0) fail(`${source} is skipped but has configurations`);
  }
  for (const category of parsedCategories) {
    const observed = { enumeratedSources: 0, runnerSkippedSources: 0, enumeratedInstances: 0, executionGatedInstances: 0 };
    for (const [source, counts] of bySource) {
      if (!source.startsWith(`${category.name}/`)) continue;
      observed.enumeratedSources += Number(counts.enumerated > 0);
      observed.runnerSkippedSources += counts.skipped;
      observed.enumeratedInstances += counts.instances;
      observed.executionGatedInstances += counts.gated;
    }
    for (const key of Object.keys(observed) as (keyof typeof observed)[]) {
      if (category[key] !== observed[key]) fail(`${category.name}.${key} does not match entries`);
    }
  }
  const summary = object(root.summary, "summary");
  const parsedSummary = {
    enumeratedSources: count(summary.enumeratedSources, "summary.enumeratedSources"),
    runnerSkippedSources: count(summary.runnerSkippedSources, "summary.runnerSkippedSources"),
    enumeratedInstances: count(summary.enumeratedInstances, "summary.enumeratedInstances"),
    executionGatedInstances: count(summary.executionGatedInstances, "summary.executionGatedInstances"),
    entries: count(summary.entries, "summary.entries"),
  };
  if (parsedSummary.entries !== entries.length) fail("summary.entries does not match");
  for (const key of ["enumeratedSources", "runnerSkippedSources", "enumeratedInstances", "executionGatedInstances"] as const) {
    if (parsedSummary[key] !== parsedCategories.reduce((n: number, category) => n + category[key], 0)) fail(`summary.${key} does not match categories`);
  }
  const sourceStats = [...bySource.values()];
  if (parsedSummary.enumeratedSources !== sourceStats.filter((c) => c.enumerated > 0).length) fail("enumerated source count does not match entries");
  if (parsedSummary.runnerSkippedSources !== sourceStats.filter((c) => c.skipped === 1).length) fail("runner skip count does not match entries");
  if (parsedSummary.enumeratedInstances !== sourceStats.reduce((n, c) => n + c.instances, 0)) fail("instance count does not match entries");
  if (parsedSummary.executionGatedInstances !== sourceStats.reduce((n, c) => n + c.gated, 0)) fail("gated instance count does not match entries");
  const verified = boolean(authority.verified, "authority.verified");
  if (verified && parsedSummary.enumeratedInstances === 0) fail("verified inventory cannot be empty");
  return {
    schema: OFFICIAL_INVENTORY_SCHEMA, version: OFFICIAL_INVENTORY_VERSION,
    authority: { runnerCommit: expectedRelease.runnerCommit, typescriptVersion: expectedRelease.typescriptVersion, referenceRoot: OFFICIAL_REFERENCE_ROOT,
      enumeration: "official-runner-probe", verified, expectedSuites: [...OFFICIAL_SUITES], sourceGlob, categories: parsedCategories, unsupportedSuites },
    summary: parsedSummary, entries,
  };
}

/** Return a defensive copy: consumers must not mutate or derive a configuration. */
export function inventoryConfigurationOf(entry: OfficialInventoryEntry): OfficialConfiguration | null {
  return entry.configuration === null ? null : { ...entry.configuration, settings: { ...entry.configuration.settings } };
}

/** Categories not covered by this inventory can never be counted as verified. */
export function inventoryCoverageGaps(inventory: OfficialInventory): readonly { name: string; reason: string }[] {
  return inventory.authority.unsupportedSuites;
}

/** A runner-skipped source still appears once; it is not an executable instance. */
export function executableEntries(inventory: OfficialInventory): readonly OfficialInventoryEntry[] {
  return inventory.entries.filter((entry) => entry.status === "enumerated" && entry.configuration?.executionGate === "runs");
}
