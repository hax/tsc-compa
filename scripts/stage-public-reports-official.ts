// Stage durable, fixed-version official coverage evidence for Pages.
//
// This module does not run the official harness and never downloads a workflow
// artifact. The public data branch may contain:
//
//   official-coverage/index.json
//   official-coverage/evidence/<snapshot-id>.jsonl.gz
//
// The index is a small, validated publication manifest. Per-case evidence is
// compact JSONL (gzip) so reviewers can download and inspect every instance
// without the temporary, expiring Actions shard artifacts. A missing
// official-coverage directory is a valid "not published yet" state; a present
// but invalid directory fails the publication instead of silently dropping
// evidence. The repository-pinned RC publication is merged additively; it never
// relabels or replaces Beta snapshots with a different reference denominator.
//
// Producer contract (all fields are exact; unknown fields are rejected):
// - JS 5.9/6.0 reference-only snapshots contain official-runner results and no
//   candidate comparison. `js-projects-reference` may be omitted; when present,
//   its `referenceChecks` are official checks and are never merged into a
//   candidate column. A passed reference check does not imply zero diagnostics.
// - TS7 Program/CLI snapshots contain harness coverage and, when the producer
//   records them, per-case self-calibration verdicts. They are not external
//   candidate compatibility results.
// - No entry may carry a candidate name, compatibility rate, ranking, workflow
//   run URL, or artifact URL. GitHub commit/tag provenance is retained.
import { createHash } from "node:crypto";
import { appendFileSync, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { gunzipSync } from "node:zlib";
import ts71CliScope from "../config/evidence/ts71/cli-typecheck-scope.json" with { type: "json" };
import ts71ProgramConfigGaps from "../config/evidence/ts71/embedded-config-gaps.json" with { type: "json" };
import ts71rcProgramConfigGaps from "../config/evidence/ts71rc/embedded-config-gaps.json" with { type: "json" };
import ts71rcContentMapperGaps from "../config/evidence/ts71rc/content-mapper-gaps.json" with { type: "json" };
import ts71rcCheckOrderGaps from "../config/evidence/ts71rc/check-order-gaps.json" with { type: "json" };
import referenceLock from "../config/official-ts71-reference.json" with { type: "json" };
import buildLock from "../config/official-ts71-build-inventory.json" with { type: "json" };
import watchLock from "../config/official-ts71-watch-reference.json" with { type: "json" };
import { gzipFourSlashEvidence, readFourSlashPublication } from "./official-fourslash-public.ts";
import { overlayPublication, rcOverlayPublication, readPublishedOverlayLedger, readPublishedRcOverlayLedger } from "./official-ts71-overlay-public.ts";
import { readPinnedWatchEvidence } from "./official-ts71-watch.ts";
import { loadRcCliReference } from "./official-cli-evidence.ts";
import { lockedTranspileProjectionSha256, OFFICIAL_TRANSPILE_REFERENCE, transpileProjectionSha256,
  verifyOfficialTranspileDenominator } from "./official-transpile-reference.ts";
import { TS71_LOCAL_PROGRAM, TS71_LOCAL_PROGRAM_KIND, TS71_LOCAL_PROGRAM_SOURCE, TS71RC_LOCAL_PROGRAM,
  TS71RC_LOCAL_PROGRAM_KIND, TS71RC_LOCAL_PROGRAM_SOURCE, TS71RC_PROGRAM_CANDIDATE, ts71LocalProgramProjectionSha256 } from "./official-ts71-local-program-pins.ts";
import { JS_PROGRAM_CALIBRATION_KIND, JS_PROGRAM_CALIBRATION_PINS, JS_PROGRAM_CALIBRATION_SOURCE,
  jsProgramCalibrationRowsSha256, type JsProgramCalibrationEvidence } from "./official-js-program-calibration-pins.ts";
import { verifyJsProgramCalibrationRows } from "./official-js-program-calibration.ts";
import { JS_PROJECT_CALIBRATION_PINS, JS_PROJECT_CALIBRATION_SOURCE, jsProjectCalibrationProjectionSha256 } from "./official-js-project-calibration-pins.ts";
import { readIndex } from "./public-evaluation.ts";

export const OFFICIAL_COVERAGE_SCHEMA_VERSION = 1 as const;
export const OFFICIAL_COVERAGE_FORMAT = "jsonl+gzip" as const;
const MAX_SNAPSHOTS = 32;
const MAX_RECORDS = 200_000;
const MAX_COMPRESSED_BYTES = 32 * 1024 * 1024;
const MAX_UNCOMPRESSED_BYTES = 128 * 1024 * 1024;
const HASH = /^[a-f0-9]{64}$/;
const ID = /^[a-z0-9][a-z0-9.-]{0,63}$/;
const ARTIFACT = /^[a-z0-9][a-z0-9._-]{0,127}$/;
const ROW_ID = /^[^\u0000-\u001f]{1,300}$/;
const AGGREGATOR_WORKFLOW = ".github/workflows/official-coverage-evidence.yml";
const WORKFLOW_PATTERN = /^(?:\.github\/workflows\/)?[a-z0-9][a-z0-9-]{0,63}(?:\.yml)?$/;
const STAGES = ["input", "invocation", "reference", "diagnostics"] as const;
type Row = Record<string, unknown>;

const PINS = {
  "5.9.3": { commit: "c63de15a992d37f0d6cec03ac7631872838602cb", tag: "v5.9.3" },
  "6.0.3": { commit: "050880ce59e30b356b686bd3144efe24f875ebc8", tag: "v6.0.3" },
  "7.1.0-beta": { commit: "3e9236361fa97a9e6c685f4833ac457ae2d8c50a", tag: null },
  "7.1.1-rc": { commit: "75280642094620aaa7fa01077be1f456d0178655", tag: null },
} as const;
const TS7_TRANSPILE_SOURCE_SHA256 = "d273f976c9a84a7796d227ba98f75745ce71530a0262dc6885ea442cfafdaae2";

export type OfficialCoverageVersion = keyof typeof PINS;
export type OfficialCoverageKind = "js-reference" | "js-projects-reference" | "js-projects-calibration" | typeof JS_PROGRAM_CALIBRATION_KIND | "transpile-reference" | "ts7-program" | typeof TS71_LOCAL_PROGRAM_KIND | typeof TS71RC_LOCAL_PROGRAM_KIND | "ts7-cli" | "ts7-cli-fixture" | "ts7-cli-rc" | "ts7-build-rc" | "ts7-watch-rc";
const isProgramKind = (kind: OfficialCoverageKind) => kind === "ts7-program" || kind === TS71_LOCAL_PROGRAM_KIND || kind === TS71RC_LOCAL_PROGRAM_KIND;
const isRcRunnerKind = (kind: OfficialCoverageKind) => kind === "ts7-cli-rc" || kind === "ts7-build-rc" || kind === "ts7-watch-rc";
export type UncoveredStageCounts = Record<(typeof STAGES)[number], number>;

export interface OfficialCoverageSource {
  repository: "microsoft/TypeScript";
  commit: string;
  tag: string | null;
  runnerSha256: string | null;
  /** Worker workflow name/path. Never assume one legacy integrated workflow. */
  workflow: string;
}

export interface OfficialProducerIdentity {
  runId: number;
  runAttempt: number;
  /** The producer run's own created_at, not publication time. */
  createdAt: string;
  workflow: string;
  headSha: string;
}

export interface OfficialFixtureIdentity {
  kind: "fixture-libs";
  /** Raw delivered fixture-libs.json bytes. */
  rawManifestSha256: string;
  /** Declared fixture manifest hash from inside that file. */
  manifestSha256: string;
  syntheticLibSha256: string;
  delivered: number;
  scope: string;
}

export interface OfficialCoverageCategory {
  name: string;
  instances: number;
}

export interface OfficialCoverageCounts {
  [key: string]: number | UncoveredStageCounts;
}

export interface OfficialReferenceOutcomeCounts {
  passed: number;
  failed: number;
  notRun: number;
}

export interface OfficialReleaseArtifact {
  sourceBlob: string;
  sourceSha256: string;
  runId: number;
  artifactId: number;
  artifactMember: string;
  artifactZipSha256: string;
}

export interface OfficialLocalReleaseArtifact {
  sourceBlob: string;
  sourceSha256: string;
}

export interface OfficialCliLayers {
  records: number;
  restored: number;
  executed: number;
  diagnosticCompared: number;
  diagnosticPass: number;
  diagnosticFail: number;
  typecheckCompared: number;
  typecheckPass: number;
  typecheckFail: number;
  commandOnly: number;
  commandDiagnosticCompared: number;
  runnerOnly: number;
  publicInterfaceGap: number;
  dispositionsSha256: string;
  detailsSha256: string;
  fixtureManifestSha256: string;
}

export interface OfficialBuildLayers {
  rawEvidenceSha256: string;
  compressedSha256: string;
  executed: number;
  diagnosticsAndEmit: number;
  partial: number;
  inputGap: number;
  buildSequencesExecuted: number;
  buildSequencesMatchingObservedPhases: number;
  diagnosticsCompared: number;
  diagnosticsEqual: number;
  scopedEmitEqual: number;
  coherentScopedMatches: number;
}

export interface OfficialWatchLayers {
  referenceMatched: number;
  referencePhases: number;
  lifecycleCompared: number;
  startupCompared: number;
  uncovered: number;
  referenceEvidenceSha256: string;
  startupEvidenceSha256: string;
}

export interface OfficialReferenceChecks {
  executed: number;
  passed: number;
  failed: number;
  notRun: number;
}

export interface OfficialNativeCandidateIdentity {
  adapter: string;
  version: string;
  wrapperSha256: string;
  /** Program API identities require an SDK digest; the CLI path has no SDK code path. */
  sdkSha256: string | null;
  nativeSha256: string;
}

export type OfficialCandidateIdentity = OfficialNativeCandidateIdentity | {
  adapter: "js-project-runner";
  version: "5.9.3" | "6.0.3";
  compilerSha256: string;
} | {
  adapter: "js-program-replay";
  version: "5.9.3" | "6.0.3";
  compilerSha256: string;
};

export interface OfficialOtherFailure {
  id: string;
  result: "timeout" | "crash" | "configuration-rejected";
}

export interface OfficialSelfCalibration {
  status: "verified" | "unverifiable";
  pass: number;
  fail: number;
  otherFailures: OfficialOtherFailure[];
  differences: { id: string }[];
}

export interface OfficialCoverageEvidence {
  file: string;
  format: typeof OFFICIAL_COVERAGE_FORMAT;
  bytes: number;
  records: number;
  sha256: string;
}

export interface OfficialCoverageSnapshot {
  id: string;
  kind: OfficialCoverageKind;
  label: string;
  version: OfficialCoverageVersion;
  generatedAt: string;
  source: OfficialCoverageSource;
  producer: OfficialProducerIdentity | null;
  fixture: OfficialFixtureIdentity | null;
  categories: OfficialCoverageCategory[];
  /** Executable Program instances by suite; never includes exclusions. */
  executableCategories?: OfficialCoverageCategory[];
  counts: OfficialCoverageCounts;
  /** Null on legacy snapshots that did not publish the excluded IDs. */
  runnerExclusions?: { sources: number; configurations: number } | null;
  /** Per-case official output-baseline outcomes; never a candidate comparison. */
  referenceOutcomes: OfficialReferenceOutcomeCounts | null;
  /** TS7's pinned TranspileBaselineRunner source hash; JS uses the built runner hash in source. */
  transpileSourceSha256: string | null;
  /** Cached release evidence that backs TS7; JS transpile evidence instead binds a sibling runner. */
  release: OfficialReleaseArtifact | null;
  localRelease?: OfficialLocalReleaseArtifact | null;
  cliLayers?: OfficialCliLayers;
  buildLayers?: OfficialBuildLayers;
  watchLayers?: OfficialWatchLayers;
  /** Exact local ProjectRunner artifacts; not a CI producer receipt. */
  projectCalibrationEvidence?: { captureSha256: string; replaySha256: string };
  /** Locked two-origin JS Program evidence; never a CI producer receipt. */
  jsProgramCalibrationEvidence?: JsProgramCalibrationEvidence;
  candidate: OfficialCandidateIdentity | null;
  referenceChecks: OfficialReferenceChecks | null;
  selfCalibration: OfficialSelfCalibration | null;
  evidence: OfficialCoverageEvidence;
}

export interface OfficialCoverageGap {
  kind: "transpile-reference";
  version: OfficialCoverageVersion;
  artifact: string;
  reason: string;
}

export interface OfficialCoverageIndex {
  schemaVersion: typeof OFFICIAL_COVERAGE_SCHEMA_VERSION;
  snapshots: OfficialCoverageSnapshot[];
  /** Optional inputs absent from the producer run; never synthetic test rows. */
  gaps: OfficialCoverageGap[];
}

export interface OfficialCoverageRead {
  index: OfficialCoverageIndex;
  evidence: { file: string; bytes: Buffer }[];
}

export interface StageOfficialCoverageResult {
  snapshots: number;
  records: number;
}

const fail = (message: string): never => { throw new Error(`Invalid public official coverage: ${message}`); };
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const object = (value: unknown, field: string): Record<string, unknown> =>
  isRecord(value) ? value : fail(`${field} must be an object`);
const text = (value: unknown, field: string): string => typeof value === "string" ? value : fail(`${field} must be a string`);
const count = (value: unknown, field: string, max = MAX_RECORDS): number =>
  Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= max
    ? value as number : fail(`${field} must be an integer from 0 through ${max}`);
const positiveInteger = (value: unknown, field: string, max = Number.MAX_SAFE_INTEGER): number =>
  Number.isSafeInteger(value) && (value as number) > 0 && (value as number) <= max
    ? value as number : fail(`${field} must be a positive integer`);
const hash = (value: unknown, field: string, nullable = false): string | null => {
  if (value === null && nullable) return null;
  const result = text(value, field);
  return HASH.test(result) ? result : fail(`${field} must be a lowercase SHA-256`);
};
const exactKeys = (value: Record<string, unknown>, keys: string): boolean => {
  const expected = new Set(keys.split(" "));
  return Object.keys(value).length === expected.size && Object.keys(value).every((key) => expected.has(key));
};
const sha256 = (value: Uint8Array | string): string => createHash("sha256").update(value).digest("hex");
const timestamp = (value: unknown, field: string): string => {
  const result = text(value, field);
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(result) || !Number.isFinite(Date.parse(result))) {
    fail(`${field} must be an exact UTC timestamp`);
  }
  return result;
};
const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
const sumCategories = (categories: readonly OfficialCoverageCategory[]): number =>
  categories.reduce((total, category) => total + category.instances, 0);

function parseCategories(value: unknown): OfficialCoverageCategory[] {
  if (!Array.isArray(value) || value.length === 0) return fail("categories must be a non-empty array");
  const seen = new Set<string>();
  return value.map((entry, index) => {
    const category = object(entry, `categories[${index}]`);
    if (!exactKeys(category, "name instances")) fail(`categories[${index}] has unexpected fields`);
    const name = text(category.name, `categories[${index}].name`);
    if (!/^[a-z][a-z0-9_/-]{0,95}$/.test(name) || name.includes("..") || name.includes("//") || seen.has(name)) fail(`categories[${index}] has a duplicate or unsafe name`);
    seen.add(name);
    return { name, instances: count(category.instances, `categories[${index}].instances`) };
  });
}

function parseSource(value: unknown, version: OfficialCoverageVersion, kind: OfficialCoverageKind): OfficialCoverageSource {
  const source = object(value, "source");
  if (!exactKeys(source, "repository commit tag runnerSha256 workflow")) fail("source has unexpected fields");
  if (source.repository !== "microsoft/TypeScript") fail("source.repository must be microsoft/TypeScript");
  const pin = PINS[version];
  if (source.commit !== pin.commit) fail(`source.commit is not pinned ${pin.commit}`);
  if (source.tag !== pin.tag) fail(`source.tag must be ${pin.tag === null ? "null" : pin.tag}`);
  const runnerSha256 = hash(source.runnerSha256, "source.runnerSha256", true);
  if (kind === "js-projects-calibration" && ((version !== "5.9.3" && version !== "6.0.3") || runnerSha256 !== JS_PROJECT_CALIBRATION_PINS[version as "5.9.3" | "6.0.3"].runnerSha256)) {
    fail("ProjectRunner calibration requires the pinned reference runner");
  }
  if ((kind === "js-reference" || kind === "js-projects-reference" ||
      (kind === "transpile-reference" && version !== "7.1.0-beta" && version !== "7.1.1-rc")) && runnerSha256 === null) {
    fail("official-runner snapshots require the built runner SHA-256");
  }
  const workflow = text(source.workflow, "source.workflow");
  if (!WORKFLOW_PATTERN.test(workflow)) fail("source.workflow must be a safe workflow name or path");
  if (kind === TS71_LOCAL_PROGRAM_KIND && (workflow !== TS71_LOCAL_PROGRAM_SOURCE || runnerSha256 !== null)) {
    fail("local Program replay must use the fixed local source");
  }
  if (kind === TS71RC_LOCAL_PROGRAM_KIND && (workflow !== TS71RC_LOCAL_PROGRAM_SOURCE || runnerSha256 !== null)) {
    fail("RC local Program replay must use the fixed local source");
  }
  if ((kind === "ts7-cli-rc" && workflow !== "local-ts71rc-cli-replay") ||
      (kind === "ts7-build-rc" && workflow !== "local-ts71rc-build-replay") ||
      (kind === "ts7-watch-rc" && workflow !== "local-ts71rc-watch-replay")) fail("RC local evidence must use its fixed replay source");
  if ((kind === "ts7-cli-rc" || kind === "ts7-build-rc") && runnerSha256 !== null) fail("RC CLI and Build replay do not claim a Go runner digest");
  if (kind === "ts7-watch-rc" && runnerSha256 !== watchLock.rc.runnerSha256) fail("RC Watch must use its pinned official runner digest");
  if (kind === "js-projects-calibration" && workflow !== JS_PROJECT_CALIBRATION_SOURCE) fail("ProjectRunner calibration must use the fixed local replay source");
  if (kind === JS_PROGRAM_CALIBRATION_KIND) {
    if (workflow !== JS_PROGRAM_CALIBRATION_SOURCE) fail("JS Program calibration must use the fixed local replay source");
    if ((version !== "5.9.3" && version !== "6.0.3") || runnerSha256 !== JS_PROGRAM_CALIBRATION_PINS[version as "5.9.3" | "6.0.3"].historical.runnerSha256) {
      fail("JS Program calibration requires the pinned historical reference runner");
    }
  }
  return { repository: "microsoft/TypeScript", commit: pin.commit, tag: pin.tag, runnerSha256, workflow };
}

function parseTranspileSourceSha(value: unknown, kind: OfficialCoverageKind, version: OfficialCoverageVersion): string | null {
  const ts7 = version === "7.1.0-beta" || version === "7.1.1-rc";
  if (value === null || value === undefined) {
    if (kind === "transpile-reference" && ts7) fail("TS7 transpile-reference requires the pinned runner source hash");
    return null;
  }
  if (kind !== "transpile-reference") fail("transpileSourceSha256 is only valid on transpile-reference snapshots");
  const sourceSha256 = hash(value, "transpileSourceSha256")!;
  if (ts7 && sourceSha256 !== TS7_TRANSPILE_SOURCE_SHA256) {
    fail("transpileSourceSha256 is not the pinned TS7 TranspileBaselineRunner source");
  }
  if (!ts7) fail("JS transpile-reference binds the built runner in source.runnerSha256, not transpileSourceSha256");
  return sourceSha256;
}

function parseRelease(value: unknown, kind: OfficialCoverageKind, version: OfficialCoverageVersion): OfficialReleaseArtifact | null {
  if (value === null || value === undefined) {
    if (kind === "transpile-reference" && version === "7.1.0-beta") fail("TS7 transpile-reference requires cached release artifact provenance");
    return null;
  }
  if (kind !== "transpile-reference" || version === "7.1.1-rc") fail("Actions release provenance is only valid on the cached Beta transpile reference");
  if (version !== "7.1.0-beta") fail("release provenance is only valid on the cached TS7 transpile reference");
  const release = object(value, "release");
  if (!exactKeys(release, "sourceBlob sourceSha256 runId artifactId artifactMember artifactZipSha256")) {
    fail("release has unexpected or missing fields");
  }
  const sourceBlob = text(release.sourceBlob, "release.sourceBlob");
  const artifactMember = text(release.artifactMember, "release.artifactMember");
  if (!/^config\/evidence\/ts71\/[a-z0-9._-]+\.json\.gz$/.test(sourceBlob)) fail("release.sourceBlob is not the in-repo cached evidence path");
  if (artifactMember !== "transpile-inventory.json") fail("release.artifactMember is not the TS7 transpile inventory");
  return {
    sourceBlob,
    sourceSha256: hash(release.sourceSha256, "release.sourceSha256")!,
    runId: positiveInteger(release.runId, "release.runId"),
    artifactId: positiveInteger(release.artifactId, "release.artifactId"),
    artifactMember,
    artifactZipSha256: hash(release.artifactZipSha256, "release.artifactZipSha256")!,
  };
}

function parseLocalRelease(value: unknown, kind: OfficialCoverageKind, version: OfficialCoverageVersion): OfficialLocalReleaseArtifact | null {
  if (value === null || value === undefined) {
    if (kind === "transpile-reference" && version === "7.1.1-rc") fail("RC transpile-reference requires its cached local provenance");
    return null;
  }
  if (kind !== "transpile-reference" || version !== "7.1.1-rc") fail("localRelease is only valid on the RC transpile reference");
  const release = object(value, "localRelease");
  if (!exactKeys(release, "sourceBlob sourceSha256")) fail("localRelease has unexpected fields");
  const sourceBlob = text(release.sourceBlob, "localRelease.sourceBlob");
  if (sourceBlob !== OFFICIAL_TRANSPILE_REFERENCE["7.1.1-rc"].local.sourceBlob) fail("localRelease is not the pinned RC cache");
  const sourceSha256 = hash(release.sourceSha256, "localRelease.sourceSha256")!;
  if (sourceSha256 !== OFFICIAL_TRANSPILE_REFERENCE["7.1.1-rc"].local.sourceSha256) fail("localRelease hash is not the pinned RC cache");
  return { sourceBlob, sourceSha256 };
}

function parseReferenceOutcomes(value: unknown, kind: OfficialCoverageKind): OfficialReferenceOutcomeCounts | null {
  if (value === null || value === undefined) {
    if (kind === "transpile-reference") fail("transpile-reference requires per-case official outcome counts");
    return null;
  }
  if (kind !== "transpile-reference") fail("referenceOutcomes are only valid on transpile-reference snapshots");
  const outcomes = object(value, "referenceOutcomes");
  if (!exactKeys(outcomes, "passed failed notRun")) fail("referenceOutcomes has unexpected fields");
  return {
    passed: count(outcomes.passed, "referenceOutcomes.passed"),
    failed: count(outcomes.failed, "referenceOutcomes.failed"),
    notRun: count(outcomes.notRun, "referenceOutcomes.notRun"),
  };
}

function parseReferenceChecks(value: unknown, kind: OfficialCoverageKind): OfficialReferenceChecks | null {
  if (value === null) return null;
  if (kind !== "js-projects-reference") fail("referenceChecks are only valid on js-projects-reference snapshots");
  const checks = object(value, "referenceChecks");
  if (!exactKeys(checks, "executed passed failed notRun")) fail("referenceChecks has unexpected fields");
  const parsed = {
    executed: count(checks.executed, "referenceChecks.executed"),
    passed: count(checks.passed, "referenceChecks.passed"),
    failed: count(checks.failed, "referenceChecks.failed"),
    notRun: count(checks.notRun, "referenceChecks.notRun"),
  };
  if (parsed.passed + parsed.failed !== parsed.executed) fail("referenceChecks.executed must equal passed + failed");
  return parsed;
}

function parseCandidate(value: unknown, kind: OfficialCoverageKind, referenceVersion: OfficialCoverageVersion): OfficialCandidateIdentity | null {
  if (kind === "js-projects-calibration") {
    if (referenceVersion !== "5.9.3" && referenceVersion !== "6.0.3") return fail("ProjectRunner calibration uses an old JS compiler");
    const candidate = object(value, "ProjectRunner calibration compiler");
    const compilerSha256 = JS_PROJECT_CALIBRATION_PINS[referenceVersion].compilerSha256;
    if (!exactKeys(candidate, "adapter version compilerSha256") || candidate.adapter !== "js-project-runner" ||
        candidate.version !== referenceVersion || candidate.compilerSha256 !== compilerSha256) {
      fail("ProjectRunner calibration requires the pinned npm compiler");
    }
    return { adapter: "js-project-runner", version: referenceVersion, compilerSha256 };
  }
  if (kind === JS_PROGRAM_CALIBRATION_KIND) {
    if (referenceVersion !== "5.9.3" && referenceVersion !== "6.0.3") return fail("JS Program calibration uses an old JS compiler");
    const candidate = object(value, "JS Program calibration compiler");
    const compilerSha256 = JS_PROGRAM_CALIBRATION_PINS[referenceVersion].supplement.compilerSha256;
    if (!exactKeys(candidate, "adapter version compilerSha256") || candidate.adapter !== "js-program-replay" ||
        candidate.version !== referenceVersion || candidate.compilerSha256 !== compilerSha256) {
      fail("JS Program calibration requires the pinned npm compiler");
    }
    return { adapter: "js-program-replay", version: referenceVersion, compilerSha256 };
  }
  if (value === null && kind !== TS71_LOCAL_PROGRAM_KIND && kind !== TS71RC_LOCAL_PROGRAM_KIND) return null;
  if (!isProgramKind(kind) && kind !== "ts7-cli" && kind !== "ts7-cli-fixture" && !isRcRunnerKind(kind)) fail("candidate identity is only valid on TS7 snapshots");
  const candidate = object(value, "candidate");
  if (!exactKeys(candidate, "adapter version wrapperSha256 sdkSha256 nativeSha256")) fail("candidate has unexpected or missing fields");
  const adapter = text(candidate.adapter, "candidate.adapter");
  const version = text(candidate.version, "candidate.version");
  const wrapper = hash(candidate.wrapperSha256, "candidate.wrapperSha256")!;
  const sdk = candidate.sdkSha256 === null ? null : hash(candidate.sdkSha256, "candidate.sdkSha256")!;
  const native = hash(candidate.nativeSha256, "candidate.nativeSha256")!;
  const expected = kind === TS71RC_LOCAL_PROGRAM_KIND ? TS71RC_LOCAL_PROGRAM.candidate : kind === TS71_LOCAL_PROGRAM_KIND ? TS71_LOCAL_PROGRAM.candidate : {
    adapter: "ts7-api", version: "7.1.0-beta",
    wrapperSha256: "2219f428a7e55aaf1f7ad85b9b0f0cf5078aeb76ccc9a7c6036c92d48f492ffd",
    sdkSha256: "d28f34c05665541d61360752231611263d60097fbc2039d383d85b352b03fc4f",
    nativeSha256: "a183b1956edbe7e7d98f2249858eedf2d8a9790809cc4909db1276e202faaa70",
  } as const;
  const cli = isRcRunnerKind(kind)
    ? { adapter: "tsc-cli", version: "7.1.1-rc", wrapperSha256: TS71RC_PROGRAM_CANDIDATE.wrapperSha256, nativeSha256: TS71RC_PROGRAM_CANDIDATE.nativeSha256 } as const
    : { adapter: "tsc-cli", version: "7.1.0-beta", wrapperSha256: expected.wrapperSha256, nativeSha256: expected.nativeSha256 } as const;
  const valid = (kind === "ts7-cli" || kind === "ts7-cli-fixture" || isRcRunnerKind(kind))
    ? adapter === cli.adapter && version === cli.version && sdk === null
    : adapter === expected.adapter && version === expected.version && sdk === expected.sdkSha256;
  const expectedWrapper = isRcRunnerKind(kind) ? cli.wrapperSha256 : expected.wrapperSha256;
  const expectedNative = isRcRunnerKind(kind) ? cli.nativeSha256 : expected.nativeSha256;
  if (!valid || wrapper !== expectedWrapper || native !== expectedNative) {
    fail(kind === "ts7-cli" || kind === "ts7-cli-fixture" || isRcRunnerKind(kind)
      ? "CLI candidate is not the pinned TS7 npm reference wrapper/native"
      : `candidate is not the pinned TS7 npm ${kind === TS71RC_LOCAL_PROGRAM_KIND ? TS71RC_LOCAL_PROGRAM.platform : kind === TS71_LOCAL_PROGRAM_KIND ? TS71_LOCAL_PROGRAM.platform : "Linux/x64"} reference`);
  }
  return { adapter, version, wrapperSha256: wrapper, sdkSha256: sdk, nativeSha256: native };
}

function parseSelfCalibration(value: unknown, kind: OfficialCoverageKind): OfficialSelfCalibration | null {
  if (value === null) return null;
  if (!isProgramKind(kind) && kind !== "ts7-cli" && kind !== "ts7-cli-fixture" && !isRcRunnerKind(kind) && kind !== "js-projects-calibration" && kind !== JS_PROGRAM_CALIBRATION_KIND) fail("selfCalibration is only valid on replay snapshots");
  const calibration = object(value, "selfCalibration");
  if (!exactKeys(calibration, "status pass fail otherFailures differences")) fail("selfCalibration has unexpected fields");
  const status = text(calibration.status, "selfCalibration.status");
  if (status !== "verified" && status !== "unverifiable") fail("selfCalibration.status is unknown");
  const pass = count(calibration.pass, "selfCalibration.pass");
  const failCount = count(calibration.fail, "selfCalibration.fail");
  const rawFailures: unknown = calibration.otherFailures;
  if (!Array.isArray(rawFailures)) return fail("selfCalibration.otherFailures must be an array");
  const seenFailures = new Set<string>();
  const otherFailures = (rawFailures as unknown[]).map((entry: unknown, index: number) => {
    const failure = object(entry, `selfCalibration.otherFailures[${index}]`);
    if (!exactKeys(failure, "id result")) fail(`selfCalibration.otherFailures[${index}] has unexpected fields`);
    const id = text(failure.id, `selfCalibration.otherFailures[${index}].id`);
    const result = text(failure.result, `selfCalibration.otherFailures[${index}].result`);
    if (result !== "timeout" && result !== "crash" && result !== "configuration-rejected") fail(`selfCalibration.otherFailures[${index}] has an unknown result`);
    if (!ROW_ID.test(id) || seenFailures.has(id)) fail(`selfCalibration.otherFailures[${index}] has an unsafe or duplicate ID`);
    seenFailures.add(id);
    return { id, result: result as OfficialOtherFailure["result"] };
  });
  const rawDifferences: unknown = calibration.differences;
  if (!Array.isArray(rawDifferences)) return fail("selfCalibration.differences must be an array");
  const seen = new Set<string>();
  const differences = (rawDifferences as unknown[]).map((entry: unknown, index: number) => {
    const difference = object(entry, `selfCalibration.differences[${index}]`);
    if (!exactKeys(difference, "id")) fail(`selfCalibration.differences[${index}] has unexpected fields`);
    const id = text(difference.id, `selfCalibration.differences[${index}].id`);
    if (!ROW_ID.test(id) || seen.has(id)) fail(`selfCalibration.differences[${index}] has an unsafe or duplicate ID`);
    seen.add(id);
    return { id };
  });
  if (differences.length !== failCount) fail("selfCalibration.differences must list every failed self-calibration case once");
  return { status: status as "verified" | "unverifiable", pass, fail: failCount, otherFailures, differences };
}

function parseCliLayers(value: unknown, kind: OfficialCoverageKind): OfficialCliLayers | undefined {
  if (value === undefined) {
    if (kind === "ts7-cli-rc") fail("ts7-cli-rc requires cliLayers");
    return undefined;
  }
  if (kind !== "ts7-cli-rc") fail("cliLayers is only valid on ts7-cli-rc");
  const layer = object(value, "cliLayers");
  const keys = "records restored executed diagnosticCompared diagnosticPass diagnosticFail typecheckCompared typecheckPass typecheckFail commandOnly commandDiagnosticCompared runnerOnly publicInterfaceGap dispositionsSha256 detailsSha256 fixtureManifestSha256";
  if (!exactKeys(layer, keys)) fail("cliLayers has unexpected or missing fields");
  return {
    records: count(layer.records, "cliLayers.records"), restored: count(layer.restored, "cliLayers.restored"),
    executed: count(layer.executed, "cliLayers.executed"), diagnosticCompared: count(layer.diagnosticCompared, "cliLayers.diagnosticCompared"),
    diagnosticPass: count(layer.diagnosticPass, "cliLayers.diagnosticPass"), diagnosticFail: count(layer.diagnosticFail, "cliLayers.diagnosticFail"),
    typecheckCompared: count(layer.typecheckCompared, "cliLayers.typecheckCompared"), typecheckPass: count(layer.typecheckPass, "cliLayers.typecheckPass"),
    typecheckFail: count(layer.typecheckFail, "cliLayers.typecheckFail"), commandOnly: count(layer.commandOnly, "cliLayers.commandOnly"),
    commandDiagnosticCompared: count(layer.commandDiagnosticCompared, "cliLayers.commandDiagnosticCompared"),
    runnerOnly: count(layer.runnerOnly, "cliLayers.runnerOnly"), publicInterfaceGap: count(layer.publicInterfaceGap, "cliLayers.publicInterfaceGap"),
    dispositionsSha256: hash(layer.dispositionsSha256, "cliLayers.dispositionsSha256")!,
    detailsSha256: hash(layer.detailsSha256, "cliLayers.detailsSha256")!,
    fixtureManifestSha256: hash(layer.fixtureManifestSha256, "cliLayers.fixtureManifestSha256")!,
  };
}

function parseBuildLayers(value: unknown, kind: OfficialCoverageKind): OfficialBuildLayers | undefined {
  if (value === undefined) {
    if (kind === "ts7-build-rc") fail("ts7-build-rc requires buildLayers");
    return undefined;
  }
  if (kind !== "ts7-build-rc") fail("buildLayers is only valid on ts7-build-rc");
  const layer = object(value, "buildLayers");
  const keys = "rawEvidenceSha256 compressedSha256 executed diagnosticsAndEmit partial inputGap buildSequencesExecuted buildSequencesMatchingObservedPhases diagnosticsCompared diagnosticsEqual scopedEmitEqual coherentScopedMatches";
  if (!exactKeys(layer, keys)) fail("buildLayers has unexpected or missing fields");
  const numeric = (key: Exclude<keyof OfficialBuildLayers, "rawEvidenceSha256" | "compressedSha256">) => count(layer[key], `buildLayers.${key}`);
  return {
    rawEvidenceSha256: hash(layer.rawEvidenceSha256, "buildLayers.rawEvidenceSha256")!,
    compressedSha256: hash(layer.compressedSha256, "buildLayers.compressedSha256")!,
    executed: numeric("executed"), diagnosticsAndEmit: numeric("diagnosticsAndEmit"), partial: numeric("partial"), inputGap: numeric("inputGap"),
    buildSequencesExecuted: numeric("buildSequencesExecuted"), buildSequencesMatchingObservedPhases: numeric("buildSequencesMatchingObservedPhases"),
    diagnosticsCompared: numeric("diagnosticsCompared"), diagnosticsEqual: numeric("diagnosticsEqual"),
    scopedEmitEqual: numeric("scopedEmitEqual"), coherentScopedMatches: numeric("coherentScopedMatches"),
  };
}

function parseWatchLayers(value: unknown, kind: OfficialCoverageKind): OfficialWatchLayers | undefined {
  if (value === undefined) {
    if (kind === "ts7-watch-rc") fail("ts7-watch-rc requires watchLayers");
    return undefined;
  }
  if (kind !== "ts7-watch-rc") fail("watchLayers is only valid on ts7-watch-rc");
  const layer = object(value, "watchLayers");
  if (!exactKeys(layer, "referenceMatched referencePhases lifecycleCompared startupCompared uncovered referenceEvidenceSha256 startupEvidenceSha256")) {
    fail("watchLayers has unexpected or missing fields");
  }
  return {
    referenceMatched: count(layer.referenceMatched, "watchLayers.referenceMatched"),
    referencePhases: count(layer.referencePhases, "watchLayers.referencePhases"),
    lifecycleCompared: count(layer.lifecycleCompared, "watchLayers.lifecycleCompared"),
    startupCompared: count(layer.startupCompared, "watchLayers.startupCompared"), uncovered: count(layer.uncovered, "watchLayers.uncovered"),
    referenceEvidenceSha256: hash(layer.referenceEvidenceSha256, "watchLayers.referenceEvidenceSha256")!,
    startupEvidenceSha256: hash(layer.startupEvidenceSha256, "watchLayers.startupEvidenceSha256")!,
  };
}

function parseEvidence(value: unknown, snapshotId: string): OfficialCoverageEvidence {
  const evidence = object(value, "evidence");
  if (!exactKeys(evidence, "file format bytes records sha256")) fail("evidence has unexpected fields");
  const expectedFile = `evidence/${snapshotId}.jsonl.gz`;
  if (evidence.file !== expectedFile) fail(`evidence.file must be ${expectedFile}`);
  if (evidence.format !== OFFICIAL_COVERAGE_FORMAT) fail(`evidence.format must be ${OFFICIAL_COVERAGE_FORMAT}`);
  return {
    file: expectedFile,
    format: OFFICIAL_COVERAGE_FORMAT,
    bytes: count(evidence.bytes, "evidence.bytes", MAX_COMPRESSED_BYTES),
    records: count(evidence.records, "evidence.records", MAX_RECORDS),
    sha256: hash(evidence.sha256, "evidence.sha256")!,
  };
}

function parseCounts(value: unknown, kind: OfficialCoverageKind): OfficialCoverageCounts {
  const counts = object(value, "counts");
  if (kind === "js-reference") {
    if (!exactKeys(counts, "enumeratedInstances executedInstances referenceZero referenceNonzero")) fail("js-reference counts have unexpected fields");
    return {
      enumeratedInstances: count(counts.enumeratedInstances, "counts.enumeratedInstances"),
      executedInstances: count(counts.executedInstances, "counts.executedInstances"),
      referenceZero: count(counts.referenceZero, "counts.referenceZero"),
      referenceNonzero: count(counts.referenceNonzero, "counts.referenceNonzero"),
    };
  }
  if (kind === "js-projects-reference") {
    if (!exactKeys(counts, "enumeratedInstances")) fail("js-projects-reference counts have unexpected fields");
    return { enumeratedInstances: count(counts.enumeratedInstances, "counts.enumeratedInstances") };
  }
  if (kind === JS_PROGRAM_CALIBRATION_KIND) {
    if (!exactKeys(counts, "enumeratedInstances executionGatedInstances plannedInstances restoredInstances executedInstances comparedInstances configurationRejectedInstances crashedInstances timedOutInstances uncoveredInstances uncoveredByStage")) fail("js-program-calibration counts have unexpected fields");
    const rawStages = object(counts.uncoveredByStage, "counts.uncoveredByStage");
    if (!exactKeys(rawStages, "input invocation reference diagnostics")) fail("counts.uncoveredByStage has unexpected fields");
    return {
      enumeratedInstances: count(counts.enumeratedInstances, "counts.enumeratedInstances"),
      executionGatedInstances: count(counts.executionGatedInstances, "counts.executionGatedInstances"),
      plannedInstances: count(counts.plannedInstances, "counts.plannedInstances"),
      restoredInstances: count(counts.restoredInstances, "counts.restoredInstances"),
      executedInstances: count(counts.executedInstances, "counts.executedInstances"),
      comparedInstances: count(counts.comparedInstances, "counts.comparedInstances"),
      configurationRejectedInstances: count(counts.configurationRejectedInstances, "counts.configurationRejectedInstances"),
      crashedInstances: count(counts.crashedInstances, "counts.crashedInstances"),
      timedOutInstances: count(counts.timedOutInstances, "counts.timedOutInstances"),
      uncoveredInstances: count(counts.uncoveredInstances, "counts.uncoveredInstances"),
      uncoveredByStage: Object.fromEntries(STAGES.map((stage) => [stage, count(rawStages[stage], `counts.uncoveredByStage.${stage}`)])) as UncoveredStageCounts,
    };
  }
  if (kind === "transpile-reference") {
    if (!exactKeys(counts, "enumeratedInstances comparedInstances uncoveredInstances")) fail("transpile-reference counts have unexpected fields");
    return {
      enumeratedInstances: count(counts.enumeratedInstances, "counts.enumeratedInstances"),
      comparedInstances: count(counts.comparedInstances, "counts.comparedInstances"),
      uncoveredInstances: count(counts.uncoveredInstances, "counts.uncoveredInstances"),
    };
  }
  if (!exactKeys(counts, `enumeratedInstances executionGatedInstances plannedInstances restoredInstances executedInstances comparedInstances configurationRejectedInstances crashedInstances timedOutInstances uncoveredInstances uncoveredByStage`)) {
    fail(`${kind} counts have unexpected fields`);
  }
  const stages = object(counts.uncoveredByStage, "counts.uncoveredByStage");
  if (!exactKeys(stages, "input invocation reference diagnostics")) fail("counts.uncoveredByStage has unexpected fields");
  const uncoveredByStage = Object.fromEntries(STAGES.map((stage) => [stage, count(stages[stage], `counts.uncoveredByStage.${stage}`)])) as UncoveredStageCounts;
  return {
    enumeratedInstances: count(counts.enumeratedInstances, "counts.enumeratedInstances"),
    executionGatedInstances: count(counts.executionGatedInstances, "counts.executionGatedInstances"),
    plannedInstances: count(counts.plannedInstances, "counts.plannedInstances"),
    restoredInstances: count(counts.restoredInstances, "counts.restoredInstances"),
    executedInstances: count(counts.executedInstances, "counts.executedInstances"),
    comparedInstances: count(counts.comparedInstances, "counts.comparedInstances"),
    configurationRejectedInstances: count(counts.configurationRejectedInstances, "counts.configurationRejectedInstances"),
    crashedInstances: count(counts.crashedInstances, "counts.crashedInstances"),
    timedOutInstances: count(counts.timedOutInstances, "counts.timedOutInstances"),
    uncoveredInstances: count(counts.uncoveredInstances, "counts.uncoveredInstances"),
    uncoveredByStage,
  };
}

function checkCategories(categories: readonly OfficialCoverageCategory[], expectedSum: number): void {
  if (sumCategories(categories) !== expectedSum) fail("categories.instances must sum to counts.enumeratedInstances");
}

function parseProducer(value: unknown): OfficialProducerIdentity | null {
  if (value === null || value === undefined) return null;
  const producer = object(value, "producer");
  if (!exactKeys(producer, "runId runAttempt createdAt workflow headSha")) fail("producer has unexpected or missing fields");
  const workflow = text(producer.workflow, "producer.workflow");
  if (workflow !== AGGREGATOR_WORKFLOW) {
    fail(`producer.workflow must be exactly ${AGGREGATOR_WORKFLOW}`);
  }
  const headSha = text(producer.headSha, "producer.headSha");
  if (!/^[a-f0-9]{40}$/.test(headSha)) fail("producer.headSha must be a full commit SHA");
  return {
    runId: positiveInteger(producer.runId, "producer.runId"),
    runAttempt: positiveInteger(producer.runAttempt, "producer.runAttempt", 100),
    createdAt: timestamp(producer.createdAt, "producer.createdAt"),
    workflow, headSha,
  };
}

function parseFixture(value: unknown, kind: OfficialCoverageKind): OfficialFixtureIdentity | null {
  if (value === null || value === undefined) {
    if (kind === "ts7-cli-fixture") fail("ts7-cli-fixture requires a fixture identity");
    return null;
  }
  if (kind !== "ts7-cli-fixture") fail("fixture identity is only valid on ts7-cli-fixture snapshots");
  const fixture = object(value, "fixture");
  if (!exactKeys(fixture, "kind rawManifestSha256 manifestSha256 syntheticLibSha256 delivered scope") || fixture.kind !== "fixture-libs") fail("fixture has unexpected or missing fields");
  const scope = text(fixture.scope, "fixture.scope");
  if (scope.length === 0 || scope.length > 240) fail("fixture.scope must contain 1 through 240 characters");
  return {
    kind: "fixture-libs" as const,
    rawManifestSha256: hash(fixture.rawManifestSha256, "fixture.rawManifestSha256")!,
    manifestSha256: hash(fixture.manifestSha256, "fixture.manifestSha256")!,
    syntheticLibSha256: hash(fixture.syntheticLibSha256, "fixture.syntheticLibSha256")!,
    delivered: positiveInteger(fixture.delivered, "fixture.delivered", 10_000),
    scope,
  };
}

function parseRunnerExclusions(value: unknown, kind: OfficialCoverageKind): OfficialCoverageSnapshot["runnerExclusions"] {
  if (value === undefined || value === null) return null;
  if (!isProgramKind(kind)) fail("runnerExclusions is only valid for TS7 Program");
  const metadata = object(value, "runnerExclusions");
  if (!exactKeys(metadata, "sources configurations")) fail("runnerExclusions metadata has unexpected fields");
  return { sources: count(metadata.sources, "runnerExclusions.sources"),
    configurations: count(metadata.configurations, "runnerExclusions.configurations") };
}

// SHA-256 projections of the version-locked official Program inventory
// (config/evidence/ts71/program.json.gz), independently reproduced in tests.
export const OFFICIAL_TS71_PROGRAM_IDS = "772abf4025748e446c118daa889b1d5aded6bb4b926ce8c128f657f268172b1d";
export const OFFICIAL_TS71_PROGRAM_EXCLUSIONS = "2cb1dafc5368c044c513f24875bf24001a5bf9462e747c90b09bed277b2e7487";

export function verifyPinnedProgramScope(exclusions: readonly unknown[], executable: readonly unknown[], categories: readonly OfficialCoverageCategory[],
  version: "7.1.0-beta" | "7.1.1-rc" = "7.1.0-beta") {
  const counts = verifyProgramExclusions(exclusions, executable, categories);
  const ids = executable.map((entry) => object(entry, "Program outcome").id as string).sort();
  const entries = exclusions.map((entry) => object(entry, "official exclusion")).sort((a, b) =>
    String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0);
  const expectedIds = version === "7.1.1-rc" ? referenceLock.rc.program.executableIdsSha256 : OFFICIAL_TS71_PROGRAM_IDS;
  const expectedExclusions = version === "7.1.1-rc" ? referenceLock.rc.program.exclusionsSha256 : OFFICIAL_TS71_PROGRAM_EXCLUSIONS;
  if (sha256(JSON.stringify(ids)) !== expectedIds ||
      sha256(JSON.stringify(entries.map(({ id, suite, source, kind, gate, reason }) => [id, suite, source, kind, gate ?? null, reason]))) !== expectedExclusions) {
    fail("official Program outcomes and exclusions do not match the fixed runner inventory");
  }
  return counts;
}

/** Validate the exclusion records independently of execution counts. */
export function verifyProgramExclusions(exclusions: readonly unknown[], executable: readonly unknown[], categories: readonly OfficialCoverageCategory[]) {
  const ids = new Set<string>();
  const usedSources = new Set<string>();
  const skippedSources = new Set<string>();
  const bySuite = new Map<string, number>();
  const executableBySuite = new Map<string, number>();
  const sourceOf = (id: string) => id.slice(0, id.lastIndexOf("#"));
  const validSource = (source: string) => /^(?:compiler|conformance)\/[A-Za-z0-9_.@+/-]+\.tsx?$/.test(source) &&
    !source.split("/").some((name) => name === "" || name === "." || name === "..");
  function addConfiguration(source: string) {
    const suite = source.split("/", 1)[0]!;
    bySuite.set(suite, (bySuite.get(suite) ?? 0) + 1);
    usedSources.add(source);
  }
  for (const entry of executable) {
    const id = text(object(entry, "Program outcome").id, "Program outcome id");
    const source = sourceOf(id);
    if (!ROW_ID.test(id) || !validSource(source) || id.slice(source.length + 1) === "" || id.endsWith("#runner-skip") || ids.has(id)) fail(`invalid executable Program ID: ${id}`);
    ids.add(id);
    addConfiguration(source);
    const suite = source.split("/", 1)[0]!;
    executableBySuite.set(suite, (executableBySuite.get(suite) ?? 0) + 1);
  }
  let configurations = 0;
  for (const entry of exclusions) {
    const row = object(entry, "official exclusion");
    const id = text(row.id, "official exclusion ID");
    const source = text(row.source, `${id}.source`);
    const reason = text(row.reason, `${id}.reason`);
    if (!ROW_ID.test(id) || !validSource(source) || source !== sourceOf(id) || row.suite !== source.split("/", 1)[0] || ids.has(id)) fail(`invalid or duplicate official exclusion: ${id}`);
    if (!reason.trim() || reason.length > 240 || /[\u0000-\u001f]/.test(reason)) fail(`${id} has no safe official exclusion reason`);
    ids.add(id);
    if (row.kind === "source") {
      if (!exactKeys(row, "id suite source kind reason") || id !== `${source}#runner-skip`) fail(`${id} is not a source exclusion`);
      skippedSources.add(source);
    } else if (row.kind === "configuration") {
      if (!exactKeys(row, "id suite source kind gate reason") ||
          (row.gate !== "skip-unsupported-option" && row.gate !== "fatal-unsupported-option") ||
          id.slice(source.length + 1) === "" || id.endsWith("#runner-skip")) fail(`${id} is not a configuration exclusion`);
      configurations++;
      addConfiguration(source);
    } else fail(`${id} has an unknown official exclusion kind`);
  }
  for (const source of skippedSources) if (usedSources.has(source)) fail(`${source} is both source-excluded and enumerated`);
  if ([...bySuite.keys()].some((name) => !categories.some((category) => category.name === name)) ||
      categories.some(({ name, instances }) => (bySuite.get(name) ?? 0) !== instances)) {
    fail("official Program outcomes and exclusions do not reconcile by category");
  }
  return { sources: skippedSources.size, configurations,
    executableCategories: categories.map(({ name }) => ({ name, instances: executableBySuite.get(name) ?? 0 })) };
}

function parseSnapshot(value: unknown, index: number): OfficialCoverageSnapshot {
  const snapshot = object(value, `snapshots[${index}]`);
  const optional = `${Object.hasOwn(snapshot, "producer") ? " producer" : ""}${Object.hasOwn(snapshot, "fixture") ? " fixture" : ""}${Object.hasOwn(snapshot, "referenceOutcomes") ? " referenceOutcomes" : ""}${Object.hasOwn(snapshot, "transpileSourceSha256") ? " transpileSourceSha256" : ""}${Object.hasOwn(snapshot, "release") ? " release" : ""}${Object.hasOwn(snapshot, "runnerExclusions") ? " runnerExclusions" : ""}`;
  const executable = Object.hasOwn(snapshot, "executableCategories") ? " executableCategories" : "";
  const projectCalibration = Object.hasOwn(snapshot, "projectCalibrationEvidence") ? " projectCalibrationEvidence" : "";
  const jsProgramCalibration = Object.hasOwn(snapshot, "jsProgramCalibrationEvidence") ? " jsProgramCalibrationEvidence" : "";
  const localRelease = Object.hasOwn(snapshot, "localRelease") ? " localRelease" : "";
  const cliLayers = Object.hasOwn(snapshot, "cliLayers") ? " cliLayers" : "";
  const buildLayers = Object.hasOwn(snapshot, "buildLayers") ? " buildLayers" : "";
  const watchLayers = Object.hasOwn(snapshot, "watchLayers") ? " watchLayers" : "";
  if (!exactKeys(snapshot, `id kind label version generatedAt source candidate categories counts referenceChecks selfCalibration evidence${optional}${executable}${projectCalibration}${jsProgramCalibration}${localRelease}${cliLayers}${buildLayers}${watchLayers}`)) {
    fail(`snapshots[${index}] has unexpected or missing fields`);
  }
  const id = text(snapshot.id, `snapshots[${index}].id`);
  if (!ID.test(id) || id.includes("..")) fail(`snapshots[${index}].id is not a safe lowercase slug`);
  const kind = text(snapshot.kind, `snapshots[${index}].kind`) as OfficialCoverageKind;
  if (!["js-reference", "js-projects-reference", "js-projects-calibration", JS_PROGRAM_CALIBRATION_KIND, "transpile-reference", "ts7-program", TS71_LOCAL_PROGRAM_KIND, TS71RC_LOCAL_PROGRAM_KIND, "ts7-cli", "ts7-cli-fixture", "ts7-cli-rc", "ts7-build-rc", "ts7-watch-rc"].includes(kind)) fail(`snapshots[${index}].kind is unknown`);
  const version = text(snapshot.version, `snapshots[${index}].version`) as OfficialCoverageVersion;
  if (!Object.hasOwn(PINS, version)) fail(`snapshots[${index}].version is unknown`);
  const isTs7 = isProgramKind(kind) || kind === "ts7-cli" || kind === "ts7-cli-fixture" || isRcRunnerKind(kind);
  if (kind !== "transpile-reference") {
    if (isTs7 !== (version === "7.1.0-beta" || version === "7.1.1-rc")) fail(`snapshots[${index}] has an incompatible kind and version`);
    if ((kind === TS71RC_LOCAL_PROGRAM_KIND || isRcRunnerKind(kind)) ? version !== "7.1.1-rc" : isTs7 && version !== "7.1.0-beta") {
      fail(`snapshots[${index}] has an incompatible TS7 kind and version`);
    }
  }
  if (executable && !isProgramKind(kind)) fail("executableCategories is only valid for TS7 Program");
  const label = text(snapshot.label, `snapshots[${index}].label`);
  if (label.length === 0 || label.length > 160) fail(`snapshots[${index}].label must contain 1 through 160 characters`);
  const generatedAt = text(snapshot.generatedAt, `snapshots[${index}].generatedAt`);
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(generatedAt) || !Number.isFinite(Date.parse(generatedAt))) {
    fail(`snapshots[${index}].generatedAt must be an exact UTC timestamp`);
  }
  const producer = parseProducer(snapshot.producer);
  const runnerExclusions = parseRunnerExclusions(snapshot.runnerExclusions, kind);
  if (kind === TS71_LOCAL_PROGRAM_KIND || kind === TS71RC_LOCAL_PROGRAM_KIND) {
    if (producer !== null) fail("local Program replay is not a CI producer artifact");
    if (id !== kind || !executable || runnerExclusions === null) fail("local Program replay requires its fixed ID and official scope");
  }
  if (isRcRunnerKind(kind) && producer !== null) fail("RC local replay is not a CI producer artifact");
  let projectCalibrationEvidence: OfficialCoverageSnapshot["projectCalibrationEvidence"];
  if (kind === "js-projects-calibration") {
    if (producer !== null) fail("ProjectRunner calibration is fixed local evidence, not a CI producer artifact");
    if (version !== "5.9.3" && version !== "6.0.3") return fail("ProjectRunner calibration has an invalid version");
    const evidence = object(snapshot.projectCalibrationEvidence, "projectCalibrationEvidence");
    const { captureSha256, replaySha256 } = JS_PROJECT_CALIBRATION_PINS[version];
    if (!exactKeys(evidence, "captureSha256 replaySha256") || evidence.captureSha256 !== captureSha256 || evidence.replaySha256 !== replaySha256) {
      fail("ProjectRunner calibration does not identify the pinned capture and replay");
    }
    projectCalibrationEvidence = { captureSha256, replaySha256 };
  } else if (projectCalibration) fail("projectCalibrationEvidence is only valid on ProjectRunner calibration snapshots");
  let jsProgramCalibrationEvidence: OfficialCoverageSnapshot["jsProgramCalibrationEvidence"];
  if (kind === JS_PROGRAM_CALIBRATION_KIND) {
    if (producer !== null) fail("JS Program calibration is fixed local evidence, not a CI producer artifact");
    if ((version !== "5.9.3" && version !== "6.0.3") || id !== `${JS_PROGRAM_CALIBRATION_KIND}-${version}`) fail("JS Program calibration has an invalid version or ID");
    const evidence = object(snapshot.jsProgramCalibrationEvidence, "jsProgramCalibrationEvidence");
    const pin = JS_PROGRAM_CALIBRATION_PINS[version as "5.9.3" | "6.0.3"];
    if (evidence.inventorySha256 !== pin.inventorySha256 || evidence.idsSha256 !== pin.idsSha256 ||
        evidence.rowsSha256 !== pin.rowsSha256 || !isDeepStrictEqual(evidence.historical, pin.historical) ||
        !isDeepStrictEqual(evidence.supplement, pin.supplement)) fail("JS Program calibration does not identify the pinned two origins");
    jsProgramCalibrationEvidence = evidence as unknown as JsProgramCalibrationEvidence;
  } else if (jsProgramCalibration) fail("jsProgramCalibrationEvidence is only valid on JS Program calibration snapshots");
  return {
    id, kind, label, version, generatedAt,
    source: parseSource(snapshot.source, version, kind),
    producer,
    ...(projectCalibrationEvidence === undefined ? {} : { projectCalibrationEvidence }),
    ...(jsProgramCalibrationEvidence === undefined ? {} : { jsProgramCalibrationEvidence }),
    fixture: parseFixture(snapshot.fixture, kind),
    candidate: parseCandidate(snapshot.candidate, kind, version),
    categories: parseCategories(snapshot.categories),
    ...(executable ? { executableCategories: parseCategories(snapshot.executableCategories) } : {}),
    counts: parseCounts(snapshot.counts, kind),
    runnerExclusions,
    referenceOutcomes: parseReferenceOutcomes(snapshot.referenceOutcomes, kind),
    transpileSourceSha256: parseTranspileSourceSha(snapshot.transpileSourceSha256, kind, version),
    release: parseRelease(snapshot.release, kind, version),
    localRelease: parseLocalRelease(snapshot.localRelease, kind, version),
    cliLayers: parseCliLayers(snapshot.cliLayers, kind),
    buildLayers: parseBuildLayers(snapshot.buildLayers, kind),
    watchLayers: parseWatchLayers(snapshot.watchLayers, kind),
    referenceChecks: parseReferenceChecks(snapshot.referenceChecks, kind),
    selfCalibration: parseSelfCalibration(snapshot.selfCalibration, kind),
    evidence: parseEvidence(snapshot.evidence, id),
  };
}

function readRows(snapshot: OfficialCoverageSnapshot, sourceDir: string): { bytes: Buffer; rows: unknown[] } {
  const path = join(sourceDir, snapshot.evidence.file);
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat || stat.isSymbolicLink() || !stat.isFile()) fail(`${snapshot.id} evidence must be a regular file`);
  const bytes = readFileSync(path);
  if (bytes.byteLength !== snapshot.evidence.bytes) fail(`${snapshot.id} evidence byte length does not match the index`);
  if (sha256(bytes) !== snapshot.evidence.sha256) fail(`${snapshot.id} evidence SHA-256 does not match the index`);
  let expanded: Buffer;
  try {
    expanded = gunzipSync(bytes, { maxOutputLength: MAX_UNCOMPRESSED_BYTES });
  } catch (error) {
    return fail(`${snapshot.id} evidence is not readable gzip: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (expanded.byteLength > MAX_UNCOMPRESSED_BYTES) fail(`${snapshot.id} evidence expands beyond the size limit`);
  const content = expanded.toString("utf8");
  if (content.includes("\u0000")) fail(`${snapshot.id} evidence contains NUL bytes`);
  const lines = content.split("\n");
  if (lines.at(-1) === "") lines.pop();
  if (lines.length === 0) fail(`${snapshot.id} evidence contains no records`);
  if (lines.length !== snapshot.evidence.records) fail(`${snapshot.id} evidence record count does not match the index`);
  const rows = lines.map((line, index) => {
    if (line.trim().length === 0) fail(`${snapshot.id} evidence has a blank line at ${index + 1}`);
    try { return JSON.parse(line) as unknown; }
    catch { return fail(`${snapshot.id} evidence line ${index + 1} is not JSON`); }
  });
  return { bytes, rows };
}

function deriveCounts(rows: readonly unknown[], kind: OfficialCoverageKind): OfficialCoverageCounts {
  const seen = new Set<string>();
  let referenceZero = 0, referenceNonzero = 0;
  let restored = 0, executed = 0, compared = 0, rejected = 0, crashed = 0, timedOut = 0, uncovered = 0;
  let referencePassed = 0, referenceFailed = 0, referenceNotRun = 0;
  const byStage: UncoveredStageCounts = { input: 0, invocation: 0, reference: 0, diagnostics: 0 };
  const verdicts = new Map<string, "pass" | "fail">();
  void verdicts;
  const suites = new Map<string, number>();
  const ids: string[] = [];
  for (const [index, entry] of rows.entries()) {
    const row = object(entry, `evidence[${index}]`);
    const id = text(row.id, `evidence[${index}].id`);
    if (!ROW_ID.test(id)) fail(`evidence[${index}] has an unsafe ID`);
    if (seen.has(id)) fail(`evidence has duplicate ID ${id}`);
    seen.add(id);
    ids.push(id);
    if (kind === "js-reference") {
      if (!exactKeys(row, "id source suite label diagnosticCount referenceStatus")) fail(`${id} has unexpected fields`);
      const source = text(row.source, `${id}.source`);
      const suite = text(row.suite, `${id}.suite`);
      const label = text(row.label, `${id}.label`);
      if (suite !== "compiler" && suite !== "conformance") fail(`${id} has an unknown suite`);
      if (!source.startsWith(`${suite}/`) || source.length > 240) fail(`${id} source does not belong to its suite`);
      if (!/^[A-Za-z0-9_.@+/-]+\.(?:ts|tsx)$/.test(source)) fail(`${id} source is not a TypeScript case path`);
      if (label.length > 200 || /[\u0000-\u001f]/.test(label)) fail(`${id} has an unsafe configuration label`);
      if (id !== `${source}#${label || "default"}`) fail(`${id} does not match its source and label`);
      const diagnosticCount = count(row.diagnosticCount, `${id}.diagnosticCount`, 1_000_000);
      const status = text(row.referenceStatus, `${id}.referenceStatus`);
      if (status !== "verified-zero" && status !== "verified-nonzero") fail(`${id} is not a verified reference execution`);
      if ((status === "verified-zero") !== (diagnosticCount === 0)) fail(`${id} reference status contradicts its diagnostic count`);
      if (status === "verified-zero") referenceZero++; else referenceNonzero++;
      suites.set(suite, (suites.get(suite) ?? 0) + 1);
      continue;
    }
    if (kind === "js-projects-reference") {
      if (!exactKeys(row, "id referenceCheck")) fail(`${id} has unexpected fields`);
      const check = text(row.referenceCheck, `${id}.referenceCheck`);
      if (!["passed", "failed", "not-run"].includes(check)) fail(`${id} has an unknown reference check state`);
      if (check === "passed") referencePassed++;
      else if (check === "failed") referenceFailed++;
      else referenceNotRun++;
      continue;
    }
    if (kind === JS_PROGRAM_CALIBRATION_KIND) {
      if (!exactKeys(row, "id origin coverage verdict")) fail(`${id} has unexpected fields`);
      const origin = object(row.origin, `${id}.origin`);
      if (origin.kind === "historical") {
        if (!exactKeys(origin, "kind batch shard receiptSha256")) fail(`${id}.origin has unexpected fields`);
        hash(origin.receiptSha256, `${id}.origin.receiptSha256`);
      } else if (origin.kind === "supplement") {
        if (!exactKeys(origin, "kind commit captureSha256 detailsSha256")) fail(`${id}.origin has unexpected fields`);
        hash(origin.captureSha256, `${id}.origin.captureSha256`);
        hash(origin.detailsSha256, `${id}.origin.detailsSha256`);
      } else fail(`${id}.origin.kind is unknown`);
      const coverage = object(row.coverage, `${id}.coverage`);
      if (!exactKeys(coverage, "result restored executed") || coverage.result !== "compared" ||
          coverage.restored !== true || coverage.executed !== true) fail(`${id} is not a completed comparison`);
      if (row.verdict !== "pass" && row.verdict !== "fail") fail(`${id} has no verdict`);
      restored++; executed++; compared++;
      continue;
    }
    if (kind === "transpile-reference") {
      if (!exactKeys(row, "id source configuration kind officialTest coverage referenceCheck sourceSha256 baselineSha256")) fail(`${id} has unexpected fields`);
      const source = text(row.source, `${id}.source`);
      const configuration = text(row.configuration, `${id}.configuration`);
      const outputKind = text(row.kind, `${id}.kind`);
      if (!/^transpile\/[A-Za-z0-9_.@+/-]+\.(?:ts|tsx)$/.test(source)) fail(`${id} source is not a transpile case path`);
      if (configuration.length === 0 || /[\u0000-\u001f]/.test(configuration)) fail(`${id} has an unsafe configuration`);
      if (outputKind !== "js" && outputKind !== "declaration") fail(`${id} has an unknown transpile output kind`);
      if (id !== `${source}#${configuration}:${outputKind}`) fail(`${id} does not match its source, configuration and output kind`);
      const coverage = object(row.coverage, `${id}.coverage`);
      if (!exactKeys(coverage, "result stage restored executed reason") || coverage.result !== "uncovered" ||
          coverage.stage !== "input" || coverage.restored !== false || coverage.executed !== false ||
          text(coverage.reason, `${id}.coverage.reason`).length === 0) {
        fail(`${id} must remain an unattempted input-stage gap, never a candidate comparison`);
      }
      const referenceCheck = object(row.referenceCheck, `${id}.referenceCheck`);
      if (!exactKeys(referenceCheck, "status")) fail(`${id}.referenceCheck has unexpected fields`);
      const status = text(referenceCheck.status, `${id}.referenceCheck.status`);
      if (status === "passed") referencePassed++;
      else if (status === "failed") referenceFailed++;
      else if (status === "not-verified") referenceNotRun++;
      else fail(`${id} has an unknown official output-baseline status`);
      hash(row.sourceSha256, `${id}.sourceSha256`);
      hash(row.baselineSha256, `${id}.baselineSha256`, true);
      continue;
    }
    const cliRow = kind === "ts7-cli-rc";
    if (cliRow) {
      if (!exactKeys(row, "id coverage officialKind disposition") && !exactKeys(row, "id coverage verdict officialKind disposition")) fail(`${id} has unexpected RC CLI fields`);
      if (!["check", "build", "watch"].includes(text(row.officialKind, `${id}.officialKind`)) ||
          !["typecheck-compared", "command-only", "runner-only", "public-interface-gap"].includes(text(row.disposition, `${id}.disposition`))) {
        fail(`${id} has an unknown RC CLI disposition`);
      }
    } else if (!exactKeys(row, "id coverage") && !exactKeys(row, "id coverage verdict")) fail(`${id} has unexpected fields`);
    const coverage = object(row.coverage, `${id}.coverage`);
    const result = text(coverage.result, `${id}.coverage.result`);
    if (!["compared", "configuration-rejected", "crash", "timeout", "uncovered"].includes(result)) fail(`${id} has an unknown coverage result`);
    const isUncovered = result === "uncovered";
    if (isUncovered ? !exactKeys(coverage, "result restored executed stage reason") : !exactKeys(coverage, "result restored executed")) {
      fail(`${id} coverage has unexpected or missing fields`);
    }
    if (typeof coverage.restored !== "boolean" || typeof coverage.executed !== "boolean") fail(`${id} coverage booleans are invalid`);
    const isRestored = coverage.restored as boolean;
    const isExecuted = coverage.executed as boolean;
    if (isExecuted && !isRestored) fail(`${id} executed without a restored input`);
    if (!isUncovered && (!isRestored || !isExecuted)) fail(`${id} non-uncovered result must be restored and executed`);
    restored += Number(isRestored);
    executed += Number(isExecuted);
    let stage: keyof UncoveredStageCounts | undefined;
    if (isUncovered) {
      const value = text(coverage.stage, `${id}.coverage.stage`) as keyof UncoveredStageCounts;
      if (!STAGES.includes(value)) fail(`${id} has an unknown uncovered stage`);
      if (text(coverage.reason, `${id}.coverage.reason`).length === 0) fail(`${id} uncovered row has no reason`);
      stage = value;
      byStage[value]++;
      uncovered++;
    } else if (result === "compared") compared++;
    else if (result === "configuration-rejected") rejected++;
    else if (result === "crash") crashed++;
    else timedOut++;
    if (kind === "js-projects-calibration" && result === "compared" && row.verdict !== "pass" && row.verdict !== "fail") {
      fail(`${id} has a ProjectRunner comparison without a verdict`);
    }
    if (Object.hasOwn(row, "verdict")) {
      const verdict = row.verdict;
      if (verdict !== null && verdict !== "pass" && verdict !== "fail") fail(`${id} has an unknown self-calibration verdict`);
      if (verdict !== null && result === "uncovered") fail(`${id} cannot carry a verdict without an execution result`);
    }
  }
  if (kind === "js-reference") {
    return {
      enumeratedInstances: rows.length,
      executedInstances: rows.length,
      referenceZero,
      referenceNonzero,
    };
  }
  if (kind === "js-projects-reference") {
    return { enumeratedInstances: rows.length };
  }
  if (kind === "transpile-reference") {
    return { enumeratedInstances: rows.length, comparedInstances: compared, uncoveredInstances: uncovered };
  }
  return {
    enumeratedInstances: 0,
    executionGatedInstances: 0,
    plannedInstances: rows.length,
    restoredInstances: restored,
    executedInstances: executed,
    comparedInstances: compared,
    configurationRejectedInstances: rejected,
    crashedInstances: crashed,
    timedOutInstances: timedOut,
    uncoveredInstances: uncovered,
    uncoveredByStage: byStage,
  };
}

function compareCounts(actual: OfficialCoverageCounts, expected: OfficialCoverageCounts, path: string): void {
  for (const [key, value] of Object.entries(expected)) {
    if (typeof value === "number") {
      if (actual[key] !== value) fail(`${path}.${key} must be ${value}`);
      continue;
    }
    const actualStages: Record<string, unknown> = actual[key] as Record<string, unknown>;
    if (!isRecord(actualStages)) fail(`${path}.${key} must be an object`);
    const expectedStages = value as UncoveredStageCounts;
    for (const stage of STAGES) {
      if (actualStages[stage] !== expectedStages[stage]) fail(`${path}.${key}.${stage} must be ${expectedStages[stage]}`);
    }
  }
}

function verifyRcProgramGaps(rows: readonly Row[]): void {
  const groups = [ts71rcProgramConfigGaps, ts71rcContentMapperGaps, ts71rcCheckOrderGaps];
  const expected = new Set<string>();
  for (const group of groups) {
    if (group.inventorySha256 !== referenceLock.rc.program.inventorySha256 || group.comparisonInstances !== 0) fail("RC Program gap evidence uses a different inventory");
    for (const entry of group.cases) {
      if (entry.status !== "uncovered" || !entry.reason || expected.has(entry.id)) fail("RC Program gap IDs are duplicated or lack a reason");
      expected.add(entry.id);
    }
  }
  const actual = new Set(rows.filter((row) => (row.coverage as Row).result === "uncovered").map((row) => String(row.id)));
  if (expected.size !== 275 || actual.size !== expected.size || [...expected].some((id) => !actual.has(id))) {
    fail("RC Program uncovered rows do not match the three locked gap ledgers");
  }
}

const publicReason = (value: string): string => value.replace(/(?:\/Users|\/private|\/tmp)\/[^\s"]+/g, "[local path]");

function verifyRcCliProjection(snapshot: OfficialCoverageSnapshot, rows: readonly Row[]): void {
  const { lock, inventory } = loadRcCliReference();
  const replay = lock.replay!;
  const layer = snapshot.cliLayers!;
  const summary = Object.fromEntries(Object.keys(replay.summary).map((key) => [key, layer[key as keyof OfficialCliLayers]]));
  if (!isDeepStrictEqual(summary, replay.summary) || layer.dispositionsSha256 !== replay.dispositions.sha256 ||
      layer.detailsSha256 !== replay.details.rawSha256 || layer.fixtureManifestSha256 !== replay.candidate.fixtureManifestSha256) {
    fail("RC CLI layers differ from the locked replay");
  }
  const dispositions = JSON.parse(readFileSync(new URL("../config/evidence/ts71rc/cli/dispositions.json", import.meta.url), "utf8")) as { cases: Row[] };
  const details = JSON.parse(gunzipSync(readFileSync(new URL("../config/evidence/ts71rc/cli/details.json.gz", import.meta.url)),
    { maxOutputLength: 64 * 1024 * 1024 }).toString("utf8")) as Row[];
  if (rows.length !== inventory.records.length || rows.length !== details.length || dispositions.cases.length !== rows.length) {
    fail("RC CLI publication does not retain the complete official inventory");
  }
  for (const [index, row] of rows.entries()) {
    const detail = details[index]!, disposition = dispositions.cases[index]!;
    const rawCoverage = detail.coverage as Row;
    const coverage = typeof rawCoverage.reason === "string" ? { ...rawCoverage, reason: publicReason(rawCoverage.reason) } : rawCoverage;
    if (row.id !== detail.id || row.id !== disposition.id || row.officialKind !== disposition.kind || row.disposition !== disposition.disposition ||
        !isDeepStrictEqual(row.coverage, coverage) ||
        (detail.coverage && (detail.coverage as Row).result === "compared"
          ? row.verdict !== (detail.comparison as Row).compatibility : row.verdict !== undefined)) {
      fail(`RC CLI projection differs at ${String(row.id)}`);
    }
  }
}

function verifyRcBuildProjection(snapshot: OfficialCoverageSnapshot, rows: readonly Row[]): void {
  const layer = snapshot.buildLayers!;
  const compressed = readFileSync(new URL("../config/evidence/ts71rc/build-watch/build-replay.json.gz", import.meta.url));
  const raw = gunzipSync(compressed, { maxOutputLength: 64 * 1024 * 1024 });
  if (sha256(raw) !== layer.rawEvidenceSha256 || sha256(compressed) !== layer.compressedSha256 ||
      layer.rawEvidenceSha256 !== buildLock.rc.replay.evidenceSha256 || layer.compressedSha256 !== buildLock.rc.replay.compressedSha256) {
    fail("RC Build publication does not use the locked replay");
  }
  const replay = JSON.parse(raw.toString("utf8")) as Row;
  const cases = replay.cases as Row[];
  if (cases.length !== rows.length) fail("RC Build publication does not retain every official case");
  for (const [index, source] of cases.entries()) {
    const id = String(source.id), row = rows[index]!;
    let expected: Row = {};
    if (source.status === "diagnostics-and-emit") {
      const pass = (source.diagnostics as Row).equal === true && (source.emit as Row).scopedEqual === true &&
        (source.buildSequence === undefined || (source.buildSequence as Row).observedPhasesEqual === true);
      expected = { id, coverage: { result: "compared", restored: true, executed: true }, verdict: pass ? "pass" : "fail" };
    } else if (source.status === "partial") {
      expected = { id, coverage: { result: "uncovered", stage: "diagnostics", restored: true, executed: true,
        reason: source.reason ?? source.emitGap ?? (source.diagnostics as Row).reason } };
    } else if (source.status === "uncovered") {
      expected = { id, coverage: { result: "uncovered", stage: "input", restored: false, executed: false, reason: source.reason } };
    } else fail(`Unsupported locked RC Build outcome ${String(source.status)}`);
    if (row.id !== id || !isDeepStrictEqual(row, expected)) fail(`RC Build projection differs at ${id}`);
  }
  const numeric = ["executed", "diagnosticsAndEmit", "partial", "buildSequencesExecuted", "buildSequencesMatchingObservedPhases",
    "diagnosticsCompared", "diagnosticsEqual", "scopedEmitEqual", "coherentScopedMatches"] as const;
  for (const key of numeric) if (layer[key] !== replay[key]) fail(`RC Build layer ${key} differs from the locked replay`);
  if (layer.inputGap !== replay.uncovered || layer.executed !== snapshot.counts.executedInstances ||
      layer.diagnosticsAndEmit !== snapshot.counts.comparedInstances ||
      layer.partial + layer.inputGap !== snapshot.counts.uncoveredInstances) fail("RC Build layers do not reconcile with snapshot counts");
}

function verifyRcWatchProjection(snapshot: OfficialCoverageSnapshot, rows: readonly Row[]): void {
  const layer = snapshot.watchLayers!;
  const reference = readPinnedWatchEvidence("rc");
  const startupBytes = readFileSync(new URL("../config/evidence/ts71rc/build-watch/watch-startup.json", import.meta.url));
  if (sha256(startupBytes) !== layer.startupEvidenceSha256 || layer.referenceEvidenceSha256 !== watchLock.rc.evidenceSha256 ||
      layer.referenceMatched !== reference.referenceMatched || layer.referencePhases !== reference.phases ||
      layer.referenceMatched !== watchLock.rc.officialInstances || layer.referencePhases !== watchLock.rc.phases) {
    fail("RC Watch layers differ from the locked reference");
  }
  const startup = JSON.parse(startupBytes.toString("utf8")) as Row;
  const records = startup.records as Row[];
  if (records.length !== rows.length) fail("RC Watch publication does not retain every official case");
  for (const [index, source] of records.entries()) {
    const id = String(source.id), row = rows[index]!;
    const expected: Row = source.status === "compared"
      ? { id, coverage: { result: "compared", restored: true, executed: true },
        verdict: source.equal === true && source.sameExit === true && source.sameTerminal === true && source.sameFiles === true ? "pass" : "fail" }
      : { id, coverage: { result: "uncovered", stage: "invocation", restored: false, executed: false, reason: source.reason } };
    if (row.id !== id || !isDeepStrictEqual(row, expected)) fail(`RC Watch projection differs at ${id}`);
  }
  if (layer.lifecycleCompared !== 0 || layer.startupCompared !== startup.compared || layer.uncovered !== startup.uncovered ||
      layer.startupCompared !== snapshot.counts.comparedInstances || layer.uncovered !== snapshot.counts.uncoveredInstances) {
    fail("RC Watch layers do not reconcile with startup evidence");
  }
}

function validateEvidence(snapshot: OfficialCoverageSnapshot, sourceDir: string): Buffer {
  const { bytes, rows: evidence } = readRows(snapshot, sourceDir);
  const rows = evidence.filter((entry) => !Object.hasOwn(object(entry, "evidence row"), "runnerExclusion"));
  const exclusions = evidence.filter((entry) => Object.hasOwn(object(entry, "evidence row"), "runnerExclusion")).map((entry) => {
    const row = object(entry, "official exclusion row");
    if (!exactKeys(row, "runnerExclusion")) fail("official exclusion row must not carry an execution outcome");
    return row.runnerExclusion;
  });
  if (snapshot.runnerExclusions) {
    const observed = verifyPinnedProgramScope(exclusions, rows, snapshot.categories, snapshot.version as "7.1.0-beta" | "7.1.1-rc");
    if (snapshot.executableCategories !== undefined && JSON.stringify(snapshot.executableCategories) !== JSON.stringify(observed.executableCategories)) {
      fail(`${snapshot.id} executable categories contradict official Program evidence`);
    }
    if (observed.sources !== snapshot.runnerExclusions.sources || observed.configurations !== snapshot.runnerExclusions.configurations ||
        observed.configurations !== snapshot.counts.executionGatedInstances) fail(`${snapshot.id} official exclusion counts contradict per-case evidence`);
  } else if (exclusions.length !== 0 || snapshot.executableCategories !== undefined) {
    fail(`${snapshot.id} official exclusions require declared Program metadata`);
  }
  const derived = deriveCounts(rows, snapshot.kind);
  if (snapshot.kind === "js-reference") {
    compareCounts(snapshot.counts, derived, "counts");
    if (snapshot.counts.executedInstances !== snapshot.counts.enumeratedInstances) fail(`${snapshot.id} must execute every enumerated reference instance`);
    const bySuite = new Map<string, number>();
    for (const entry of rows) {
      const row = object(entry, "evidence row");
      bySuite.set(String(row.suite), (bySuite.get(String(row.suite)) ?? 0) + 1);
    }
    for (const category of snapshot.categories) {
      if (bySuite.get(category.name) !== category.instances) fail(`${snapshot.id} category ${category.name} contradicts its evidence`);
    }
    if (snapshot.categories.length !== bySuite.size) fail(`${snapshot.id} categories do not match their evidence`);
    checkCategories(snapshot.categories, (snapshot.counts.enumeratedInstances as number));
    return bytes;
  }
  if (snapshot.kind === "js-projects-reference") {
    if (snapshot.counts.enumeratedInstances !== rows.length) fail(`${snapshot.id} counts.enumeratedInstances does not match evidence`);
    const checks = snapshot.referenceChecks;
    if (checks === null) fail(`${snapshot.id} requires referenceChecks`);
    let passed = 0, failed = 0, notRun = 0;
    for (const entry of rows) {
      const row = object(entry, "evidence row");
      const state = String(row.referenceCheck);
      if (state === "passed") passed++;
      else if (state === "failed") failed++;
      else if (state === "not-run") notRun++;
    }
    if (checks!.passed !== passed || checks!.failed !== failed ||
        checks!.notRun !== notRun || checks!.executed !== passed + failed) {
      fail(`${snapshot.id} referenceChecks do not match its per-case evidence`);
    }
    checkCategories(snapshot.categories, (snapshot.counts.enumeratedInstances as number));
    return bytes;
  }
  if (snapshot.kind === "transpile-reference") {
    const outcomes = snapshot.referenceOutcomes;
    if (snapshot.candidate !== null || snapshot.selfCalibration !== null || snapshot.referenceChecks !== null) {
      fail(`${snapshot.id} transpile reference cannot carry candidate or self-calibration evidence`);
    }
    if (snapshot.transpileSourceSha256 !== null && snapshot.source.commit !== PINS[snapshot.version].commit) {
      fail(`${snapshot.id} carries a TranspileBaselineRunner hash outside its TS7 corpus`);
    }
    if (snapshot.version === "7.1.0-beta") {
      const expected = OFFICIAL_TRANSPILE_REFERENCE["7.1.0-beta"].release;
      if (snapshot.release === null || snapshot.release.sourceBlob !== expected.sourceBlob ||
          snapshot.release.sourceSha256 !== expected.sourceSha256 ||
          snapshot.release.runId !== expected.runId || snapshot.release.artifactId !== expected.artifactId ||
          snapshot.release.artifactMember !== expected.artifactMember || snapshot.release.artifactZipSha256 !== expected.artifactZipSha256) {
        fail(`${snapshot.id} cached release provenance is not the pinned 0788bb0 reference artifact`);
      }
    } else if (snapshot.release !== null) {
      fail(`${snapshot.id} JS transpile-reference must not carry release provenance`);
    }
    if (snapshot.counts.enumeratedInstances !== rows.length ||
        snapshot.counts.comparedInstances !== 0 || snapshot.counts.uncoveredInstances !== rows.length) {
      fail(`${snapshot.id} transpile counts must preserve the full unexecuted denominator`);
    }
    const sourceHashes = new Map<string, string>();
    for (const entry of rows) {
      const row = object(entry, "evidence row");
      const source = text(row.source, `${String(row.id)}.source`);
      if (!/^transpile\/[A-Za-z0-9_.@+/-]+\.(?:ts|tsx)$/.test(source)) fail(`${String(row.id)} source is not a transpile case path`);
      const sourceSha256 = text(row.sourceSha256, `${String(row.id)}.sourceSha256`);
      const known = sourceHashes.get(source);
      if (known !== undefined && known !== sourceSha256) fail(`${String(row.id)} source hash contradicts another case for ${source}`);
      sourceHashes.set(source, sourceSha256);
    }
    if (snapshot.categories.length !== 1 || snapshot.categories[0]!.name !== "transpile") {
      fail(`${snapshot.id} transpile category must be exactly transpile`);
    }
    checkCategories(snapshot.categories, rows.length);
    let passed = 0, failed = 0, notRun = 0;
    for (const entry of rows) {
      const status = String(object(object(entry, "evidence row").referenceCheck, "referenceCheck").status);
      if (status === "passed") passed++;
      else if (status === "failed") failed++;
      else if (status === "not-verified") notRun++;
    }
    if (outcomes!.passed !== passed || outcomes!.failed !== failed || outcomes!.notRun !== notRun ||
        passed + failed + notRun !== rows.length) {
      fail(`${snapshot.id} referenceOutcomes do not match its per-case evidence`);
    }
    try {
      verifyOfficialTranspileDenominator(snapshot.version, rows.map((entry) => String(object(entry, "evidence row").id)),
        [...sourceHashes.keys()]);
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error));
    }
    if (snapshot.version === "7.1.0-beta" || snapshot.version === "7.1.1-rc") {
      const expectedProjection = (() => {
        try { return lockedTranspileProjectionSha256(snapshot.version as "7.1.0-beta" | "7.1.1-rc"); }
        catch (error) { return fail(error instanceof Error ? error.message : String(error)); }
      })();
      if (transpileProjectionSha256(rows as Row[]) !== expectedProjection) {
        fail(`${snapshot.id} cached release evidence is not the exact pinned projection`);
      }
      for (const entry of rows) {
        const row = object(entry, "evidence row");
        const status = object(row.referenceCheck, "referenceCheck").status;
        if (status === "passed" && row.baselineSha256 === null) fail(`${String(row.id)} passed without a baseline hash`);
      }
    }
    return bytes;
  }
  const enumerated = (snapshot.counts.enumeratedInstances as number);
  const gated = (snapshot.counts.executionGatedInstances as number);
  const planned = (snapshot.counts.plannedInstances as number);
  if (planned !== rows.length) fail(`${snapshot.id} plannedInstances does not match evidence`);
  if (enumerated - gated !== planned) fail(`${snapshot.id} enumerated - gated must equal planned instances`);
  compareCounts(snapshot.counts, { ...derived, enumeratedInstances: enumerated, executionGatedInstances: gated }, "counts");
  checkCategories(snapshot.categories, enumerated);
  const allRows = rows.map((entry) => object(entry, "evidence row"));
  if (snapshot.kind === "js-projects-calibration") {
    if (snapshot.version !== "5.9.3" && snapshot.version !== "6.0.3") return fail("ProjectRunner calibration has an invalid version");
    const pin = JS_PROJECT_CALIBRATION_PINS[snapshot.version];
    const ids = allRows.map((row) => String(row.id)).sort();
    if (gated !== 0 || planned !== pin.instances || snapshot.categories.length !== 1 || snapshot.categories[0]?.name !== "project" ||
        sha256(JSON.stringify(ids)) !== pin.idsSha256) fail("ProjectRunner calibration does not match the fixed official IDs");
    if (snapshot.selfCalibration?.status !== "verified") fail("ProjectRunner calibration requires verified verdicts");
    const outcomes = allRows.map((row) => ({ id: String(row.id), coverage: object(row.coverage, "coverage"), verdict: row.verdict }));
    if (jsProjectCalibrationProjectionSha256(outcomes) !== pin.projectionSha256) {
      fail(`${snapshot.id} ProjectRunner evidence does not match the pinned published projection`);
    }
  }
  if (snapshot.kind === JS_PROGRAM_CALIBRATION_KIND) {
    const version = snapshot.version as "5.9.3" | "6.0.3";
    const pin = JS_PROGRAM_CALIBRATION_PINS[version];
    if (gated !== 0 || planned !== pin.instances || enumerated !== pin.instances) {
      fail("JS Program calibration has an invalid denominator");
    }
    if (snapshot.candidate === null || snapshot.candidate.adapter !== "js-program-replay") fail("JS Program calibration requires its local compiler identity");
    if (snapshot.selfCalibration?.status !== "verified") fail("JS Program calibration requires verified verdicts");
    const parsed = verifyJsProgramCalibrationRows(version, allRows);
    if (jsProgramCalibrationRowsSha256(parsed as never) !== pin.rowsSha256) fail("JS Program calibration evidence does not match the pinned two origins");
  }
  if (snapshot.kind === TS71_LOCAL_PROGRAM_KIND || snapshot.kind === TS71RC_LOCAL_PROGRAM_KIND) {
    const projected = allRows.map((row) => ({ id: String(row.id), coverage: object(row.coverage, "coverage"), verdict: row.verdict }));
    const expected = snapshot.kind === TS71RC_LOCAL_PROGRAM_KIND ? TS71RC_LOCAL_PROGRAM.projectionSha256 : TS71_LOCAL_PROGRAM.projectionSha256;
    if (ts71LocalProgramProjectionSha256(projected) !== expected) {
      fail(`${snapshot.id} evidence does not match the fixed local Program replay`);
    }
    if (snapshot.kind === TS71RC_LOCAL_PROGRAM_KIND) verifyRcProgramGaps(allRows);
  }
  if (snapshot.kind === "ts7-cli-rc") verifyRcCliProjection(snapshot, allRows);
  if (snapshot.kind === "ts7-build-rc") verifyRcBuildProjection(snapshot, allRows);
  if (snapshot.kind === "ts7-watch-rc") verifyRcWatchProjection(snapshot, allRows);
  const compared = allRows.filter((row) => (row.coverage as Record<string, unknown>).result === "compared")
    .map((row) => ({ id: String(row.id), verdict: row.verdict as unknown }));
  const withVerdict = compared.filter(({ verdict }) => verdict !== null && verdict !== undefined);
  const calibration = snapshot.selfCalibration;
  if (withVerdict.length === 0) {
    if (calibration !== null && snapshot.kind !== "js-projects-calibration") {
      if (calibration.status !== "unverifiable") fail(`${snapshot.id} selfCalibration requires compared verdicts`);
      if (calibration.pass !== 0 || calibration.fail !== 0 || calibration.differences.length !== 0) {
        fail(`${snapshot.id} unverifiable selfCalibration must not claim compared verdicts`);
      }
      if (snapshot.candidate !== null) fail(`${snapshot.id} unverifiable selfCalibration requires no candidate identity`);
      const failures = allRows.filter((row) => {
        const result = (row.coverage as Record<string, unknown>).result;
        return result === "timeout" || result === "crash" || result === "configuration-rejected";
      }).map((row) => ({ id: String(row.id), result: String((row.coverage as Record<string, unknown>).result) }));
      if (JSON.stringify(failures) !== JSON.stringify(calibration.otherFailures.map(({ id, result }) => ({ id, result })))) {
        fail(`${snapshot.id} selfCalibration.otherFailures must list every non-diagnostic result`);
      }
    }
    if (snapshot.kind === "js-projects-calibration") {
      const failures = allRows.flatMap(({ id, coverage }) => {
        const result = (coverage as Row).result;
        return result === "timeout" || result === "crash" || result === "configuration-rejected" ? [{ id, result }] : [];
      });
      if (!calibration || calibration.pass !== 0 || calibration.fail !== 0 || calibration.differences.length !== 0 ||
          JSON.stringify(failures) !== JSON.stringify(calibration.otherFailures)) fail(`${snapshot.id} claims verdicts without diagnostic comparisons`);
    } else if (snapshot.candidate !== null) fail(`${snapshot.id} candidate identity requires compared verdicts`);
    return bytes;
  }
  if (withVerdict.length !== compared.length) fail(`${snapshot.id} has an incomplete set of self-calibration verdicts`);
  if (calibration === null || snapshot.candidate === null) fail(`${snapshot.id} requires candidate identity and a selfCalibration summary`);
  const currentCalibration = calibration!;
  if (currentCalibration.status !== "verified") fail(`${snapshot.id} verdict-bearing selfCalibration must be verified`);
  const pass = compared.filter(({ verdict }) => verdict === "pass").length;
  const failedIds = compared.filter(({ verdict }) => verdict === "fail").map(({ id }) => id).sort();
  if (currentCalibration.pass !== pass || currentCalibration.fail !== failedIds.length) {
    fail(`${snapshot.id} selfCalibration counts do not match its per-case verdicts`);
  }
  if (JSON.stringify(currentCalibration.differences.map(({ id }) => id).sort()) !== JSON.stringify(failedIds)) {
    fail(`${snapshot.id} selfCalibration.differences must list every failed verdict`);
  }
  const failures = allRows.filter((row) => {
    const result = (row.coverage as Record<string, unknown>).result;
    return result === "timeout" || result === "crash" || result === "configuration-rejected";
  }).map((row) => ({ id: String(row.id), result: String((row.coverage as Record<string, unknown>).result) }));
  if (JSON.stringify(failures) !== JSON.stringify(currentCalibration.otherFailures.map(({ id, result }) => ({ id, result })))) {
    fail(`${snapshot.id} selfCalibration.otherFailures must list every non-diagnostic result`);
  }
  return bytes;
}

function parseGaps(value: unknown): OfficialCoverageGap[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return fail("index.gaps must be an array");
  const seen = new Set<string>();
  return (value as unknown[]).map((entry: unknown, index: number) => {
    const gap = object(entry, `gaps[${index}]`);
    if (!exactKeys(gap, "kind version artifact reason")) fail(`gaps[${index}] has unexpected fields`);
    if (gap.kind !== "transpile-reference") fail(`gaps[${index}].kind is unknown`);
    const version = text(gap.version, `gaps[${index}].version`) as OfficialCoverageVersion;
    if (version !== "7.1.0-beta") fail(`gaps[${index}].version is not the TS7 transpile input`);
    const artifact = text(gap.artifact, `gaps[${index}].artifact`);
    if (!ARTIFACT.test(artifact) || artifact !== "official-ts71-transpile") fail(`gaps[${index}].artifact is not the fixed TS7 transpile artifact`);
    const reason = text(gap.reason, `gaps[${index}].reason`);
    if (reason.length === 0 || reason.length > 240) fail(`gaps[${index}].reason must be 1 through 240 characters`);
    const key = `${gap.kind}:${version}`;
    if (seen.has(key)) fail(`gaps has duplicate ${key}`);
    seen.add(key);
    return { kind: "transpile-reference", version, artifact, reason };
  });
}

function verifySnapshotBindings(snapshots: readonly OfficialCoverageSnapshot[]): void {
  const ids = new Map<string, string>();
  const files = new Map<string, string>();
  const combinations = new Set<string>();
  for (const snapshot of snapshots) {
    const combination = `${snapshot.kind}:${snapshot.version}`;
    const idOwner = ids.get(snapshot.id);
    if (idOwner !== undefined) fail(`duplicate snapshot ID ${snapshot.id} across ${idOwner} and ${combination}`);
    if (combinations.has(combination)) fail(`duplicate snapshot kind and version ${combination}`);
    const fileOwner = files.get(snapshot.evidence.file);
    if (fileOwner !== undefined) fail(`duplicate evidence file ${snapshot.evidence.file} across ${fileOwner} and ${combination}`);
    ids.set(snapshot.id, combination);
    files.set(snapshot.evidence.file, combination);
    combinations.add(combination);
  }
}

export function readOfficialCoverage(sourceDir: string): OfficialCoverageRead {
  const indexPath = join(sourceDir, "index.json");
  const indexStat = lstatSync(indexPath, { throwIfNoEntry: false });
  if (!indexStat || indexStat.isSymbolicLink() || !indexStat.isFile()) fail("official-coverage/index.json must be a regular file");
  let raw: unknown;
  try { raw = JSON.parse(readFileSync(indexPath, "utf8")); }
  catch { return fail("official-coverage/index.json is not JSON"); }
  const root = object(raw, "index");
  const optional = Object.hasOwn(root, "gaps") ? " gaps" : "";
  if (!exactKeys(root, `schemaVersion snapshots${optional}`)) return fail("index has unexpected or missing fields");
  if (root.schemaVersion !== OFFICIAL_COVERAGE_SCHEMA_VERSION) return fail("index.schemaVersion must be 1");
  const rawGaps: unknown = root.gaps;
  const gaps = parseGaps(rawGaps);
  const rawSnapshots: unknown = root.snapshots;
  if (!Array.isArray(rawSnapshots)) return fail("index.snapshots must be an array");
  if (rawSnapshots.length > MAX_SNAPSHOTS) return fail(`index contains more than ${MAX_SNAPSHOTS} snapshots`);
  const snapshots = (rawSnapshots as unknown[]).map(parseSnapshot);
  verifySnapshotBindings(snapshots);
  const evidence = snapshots.map((snapshot) => ({
    file: snapshot.evidence.file,
    bytes: validateEvidence(snapshot, sourceDir),
  }));
  const jsRunnerByBatch = new Map<string, { snapshot: OfficialCoverageSnapshot; runnerSha256: string }>();
  for (const snapshot of snapshots) {
    if (snapshot.kind !== "js-reference" && (snapshot.kind !== "transpile-reference" || snapshot.version === "7.1.0-beta")) continue;
    const producer = snapshot.producer;
    if (producer === null) continue;
    const key = `${snapshot.version}:${producer.runId}:${producer.runAttempt}`;
    const runnerSha256: string | null = snapshot.source.runnerSha256;
    if (runnerSha256 === null) fail(`${snapshot.id} requires its official runner SHA-256`);
    const sibling = jsRunnerByBatch.get(key);
    if (sibling !== undefined && sibling.runnerSha256 !== snapshot.source.runnerSha256) {
      fail(`${snapshot.id} and ${sibling.snapshot.id} are from the same producer batch but claim different runner SHA-256 values`);
    }
    jsRunnerByBatch.set(key, { snapshot, runnerSha256: runnerSha256! });
  }
  const expectedEvidence = new Set<string>(snapshots.map((snapshot) => snapshot.evidence.file.split("/").at(-1)!));
  const evidenceDir = join(sourceDir, "evidence");
  if (snapshots.length === 0) {
    if (existsSync(evidenceDir)) {
      const stat = lstatSync(evidenceDir);
      if (stat.isSymbolicLink() || !stat.isDirectory()) fail("evidence path must be a directory");
      if (readdirSync(evidenceDir).length !== 0) fail("empty index has unexpected evidence files");
    }
  } else {
    const stat = lstatSync(evidenceDir, { throwIfNoEntry: false });
    if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) fail("evidence path must be a regular directory");
    for (const name of readdirSync(evidenceDir)) if (!expectedEvidence.has(name)) fail(`unexpected evidence file ${name}`);
  }
  for (const name of readdirSync(sourceDir)) {
    if (name !== "index.json" && name !== "evidence") fail(`unexpected file in official-coverage: ${name}`);
  }
  for (const gap of gaps) {
    if (snapshots.some((snapshot) => snapshot.kind === gap.kind && snapshot.version === gap.version)) {
      fail(`index.gaps contains ${gap.kind}:${gap.version}, which is also present as evidence`);
    }
  }
  return { index: { schemaVersion: OFFICIAL_COVERAGE_SCHEMA_VERSION, snapshots, gaps }, evidence };
}

const SNAPSHOT_ORDER: Record<OfficialCoverageKind, number> = {
  "js-reference": 0,
  "js-projects-reference": 1,
  "js-projects-calibration": 2,
  [JS_PROGRAM_CALIBRATION_KIND]: 3,
  "transpile-reference": 4,
  "ts7-program": 5,
  [TS71_LOCAL_PROGRAM_KIND]: 6,
  "ts7-cli": 7,
  "ts7-cli-fixture": 8,
  [TS71RC_LOCAL_PROGRAM_KIND]: 9,
  "ts7-cli-rc": 10,
  "ts7-build-rc": 11,
  "ts7-watch-rc": 12,
};
const KIND_LABEL: Record<OfficialCoverageKind, string> = {
  "js-reference": "官方 JS 参考执行",
  "js-projects-reference": "官方 ProjectRunner 参考检查",
  "js-projects-calibration": "ProjectRunner 诊断自校准",
  [JS_PROGRAM_CALIBRATION_KIND]: "compiler/conformance 两来源自校准",
  "transpile-reference": "官方 TranspileRunner 输出基线（参考）",
  "ts7-program": "Program 自校准与测试器覆盖",
  [TS71_LOCAL_PROGRAM_KIND]: "本地 Program 诊断自校准",
  "ts7-cli": "真实 CLI 自校准与测试器覆盖",
  "ts7-cli-fixture": "真实 CLI：官方测试宿主的默认声明库",
  [TS71RC_LOCAL_PROGRAM_KIND]: "RC 本地 Program 诊断自校准",
  "ts7-cli-rc": "RC 真实 CLI 校准与完整调用清单",
  "ts7-build-rc": "RC Build 诊断、产物与序列回放",
  "ts7-watch-rc": "RC Watch 参考阶段与启动前命令",
};
const STAGE_LABEL: Record<keyof UncoveredStageCounts, string> = {
  input: "输入未还原",
  invocation: "调用未执行",
  reference: "缺少可核实参考结果",
  diagnostics: "诊断未能比较",
};

const numericCount = (snapshot: OfficialCoverageSnapshot, key: string): number => {
  const value = snapshot.counts[key];
  return typeof value === "number" ? value : fail(`${snapshot.id}.counts.${key} is not a number`);
};
const stageCounts = (snapshot: OfficialCoverageSnapshot): UncoveredStageCounts => {
  const value = snapshot.counts.uncoveredByStage;
  if (!isRecord(value)) return fail(`${snapshot.id}.counts.uncoveredByStage is not an object`);
  return Object.fromEntries(STAGES.map((stage) => [stage, Number(value[stage])])) as UncoveredStageCounts;
};
const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
const formatBytes = (bytes: number): string => bytes < 1024 ? `${bytes} B`
  : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KiB` : `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;

function snapshotCountsHtml(snapshot: OfficialCoverageSnapshot): string {
  if (snapshot.kind === "js-reference") {
    return `<ul>
<li>官方枚举并执行：${numericCount(snapshot, "enumeratedInstances")} / ${numericCount(snapshot, "executedInstances")} 个配置。</li>
<li>官方参考结果：verified zero ${numericCount(snapshot, "referenceZero")}，verified nonzero ${numericCount(snapshot, "referenceNonzero")}。</li>
<li><strong>外部候选比较：无。</strong> 此快照只有官方参考执行，没有候选兼容性结果、成功率或排名。</li>
</ul>`;
  }
  if (snapshot.kind === "js-projects-reference") {
    const checks = snapshot.referenceChecks!;
    return `<ul>
<li>官方枚举 ProjectRunner 配置：${numericCount(snapshot, "enumeratedInstances")}。</li>
<li>官方参考检查：执行 ${checks.executed}，通过 ${checks.passed}，失败 ${checks.failed}，未运行 ${checks.notRun}。</li>
<li><strong>外部候选比较：无。</strong> 这里的参考检查是单独口径；通过一项检查不表示该配置为零诊断。</li>
</ul>`;
  }
  if (snapshot.kind === "transpile-reference") {
    const outcomes = snapshot.referenceOutcomes!;
    const sourceCount = new Set(snapshot.categories.map(() => "transpile")).size === 1
      ? "（逐案源文件见下方下载证据）" : "";
    return `<p><strong>覆盖不完整。</strong> 这是官方 TranspileRunner 的输出基线核对，不是候选转译或诊断兼容率。</p><ul>
<li>官方配置记录：${numericCount(snapshot, "enumeratedInstances")} 条${sourceCount}；实际候选已比较 ${numericCount(snapshot, "comparedInstances")} 条。</li>
<li>官方输出基线：通过 ${outcomes.passed}，失败 ${outcomes.failed}，未完成核对 ${outcomes.notRun}。</li>
${snapshot.transpileSourceSha256 === null ? "" : `<li>官方 TranspileBaselineRunner 源文件 SHA-256：<code>${escapeHtml(snapshot.transpileSourceSha256)}</code></li>`}
${snapshot.release === null ? "" : `<li>缓存参考来源：仓库内 <code>${escapeHtml(snapshot.release.sourceBlob)}</code>，原 Actions run ${snapshot.release.runId}／artifact ${snapshot.release.artifactId}；ZIP SHA-256 <code>${escapeHtml(snapshot.release.artifactZipSha256)}</code>。这只是同一可信运行对既有官方记录的校验，不重新构建 Go。</li>`}
${snapshot.localRelease == null ? "" : `<li>RC 本地参考来源：仓库内 <code>${escapeHtml(snapshot.localRelease.sourceBlob)}</code>，压缩证据 SHA-256 <code>${escapeHtml(snapshot.localRelease.sourceSha256)}</code>。这是固定 RC 官方 runner 的本地证据，不是 Actions 工件。</li>`}
<li>未执行候选的输入阶段缺口：${numericCount(snapshot, "uncoveredInstances")} 条。未比较不等于通过。</li>
<li><strong>外部候选比较：无。</strong> 不能把这里的输出基线结果当作诊断兼容率、候选通过率或排名。</li>
</ul>`;
  }
  const stages = stageCounts(snapshot);
  const uncovered = numericCount(snapshot, "uncoveredInstances");
  if (snapshot.kind === JS_PROGRAM_CALIBRATION_KIND) {
    const evidence = snapshot.jsProgramCalibrationEvidence!;
    return `<p><strong>这不是一次同一提交的全量运行。</strong> 历史批次和缺口补测分别绑定来源；本快照只公布两段的可核对并集，不把它们改写成一次全量通过。</p><ul>
<li>官方 ${escapeHtml(snapshot.version)} compiler/conformance 实例：${numericCount(snapshot, "plannedInstances")}。</li>
<li>历史批次：比较 ${evidence.historical.compared}，缺口 ${evidence.historical.gaps}。</li>
<li>缺口补测：比较 ${evidence.supplement.compared}，剩余缺口 ${evidence.supplement.gaps}。</li>
<li>已还原/执行/比较：${numericCount(snapshot, "restoredInstances")} / ${numericCount(snapshot, "executedInstances")} / ${numericCount(snapshot, "comparedInstances")}；逐案 verdict 见下载证据。</li>
<li>当前逐案结果：通过 ${snapshot.selfCalibration!.pass}，失败 ${snapshot.selfCalibration!.fail}；失败项在下方单列。</li>
<li><strong>外部候选比较：无。</strong> 这是官方发布版自校准，不是第三方检查器通过率或排名。</li>
</ul>`;
  }
  if (snapshot.kind === "js-projects-calibration") {
    const compiler = snapshot.candidate as Extract<OfficialCandidateIdentity, { adapter: "js-project-runner" }>;
    return `<p><strong>${uncovered > 0 ? "ProjectRunner 诊断覆盖不完整。" : "本类别的官方实例均有核实结果。"}</strong> 此快照只核对 ProjectRunner 的诊断，不包括模块解析、产物或声明断言。</p><ul>
<li>本类别官方实例 ${numericCount(snapshot, "plannedInstances")}，已还原 ${numericCount(snapshot, "restoredInstances")}，已执行 ${numericCount(snapshot, "executedInstances")}，已比较 ${numericCount(snapshot, "comparedInstances")}。</li>
<li>配置拒绝 ${numericCount(snapshot, "configurationRejectedInstances")}，崩溃 ${numericCount(snapshot, "crashedInstances")}，超时 ${numericCount(snapshot, "timedOutInstances")}，测试器未覆盖 ${uncovered}。</li>
<li>未覆盖阶段：${STAGES.map((stage) => `${STAGE_LABEL[stage]} ${stages[stage]}`).join("、")}。</li>
<li>npm 编译器摘要：<code>${escapeHtml(compiler.compilerSha256)}</code>；无第三方候选结果。</li>
</ul>`;
  }
  return `${uncovered > 0 ? "<p><strong>覆盖不完整。</strong> 下面分别列出已还原、已执行、已比较和未覆盖的数量。</p>" : ""}<ul>
${isProgramKind(snapshot.kind)
    ? `<li><strong>官方可执行 Program 配置：${numericCount(snapshot, "plannedInstances")}。</strong> 官方另排除 ${numericCount(snapshot, "executionGatedInstances")} 个配置${snapshot.runnerExclusions ? `和 ${snapshot.runnerExclusions.sources} 个源用例（ID 与原因见下载中的 <code>runnerExclusion</code> 记录）` : "（此快照未提供逐条排除记录）"}；不计为测试器缺口。</li>`
    : `<li>官方调用清单：${numericCount(snapshot, "plannedInstances")} 条，包括各类别单独对账的调用。</li>`}
<li>已还原 ${numericCount(snapshot, "restoredInstances")}，已执行 ${numericCount(snapshot, "executedInstances")}，已比较 ${numericCount(snapshot, "comparedInstances")}（官方自校准）。</li>
<li>配置拒绝 ${numericCount(snapshot, "configurationRejectedInstances")}，崩溃 ${numericCount(snapshot, "crashedInstances")}，超时 ${numericCount(snapshot, "timedOutInstances")}，测试器未覆盖 ${numericCount(snapshot, "uncoveredInstances")}。</li>
<li>未覆盖阶段：${STAGES.map((stage) => `${STAGE_LABEL[stage]} ${stages[stage]}`).join("、")}。</li>
<li><strong>外部候选比较：无。</strong> 自校准和测试器覆盖不是第三方候选的兼容性结论。</li>
</ul>`;
}

function snapshotEvidenceHtml(snapshot: OfficialCoverageSnapshot): string {
  const evidence = snapshot.evidence;
  const download = `./${escapeHtml(evidence.file)}`;
  return `<p><a class="report-main" href="${download}" download>下载逐案证据（JSONL，gzip，${formatBytes(evidence.bytes)}，${evidence.records} 条）</a></p>
<p class="note">证据 SHA-256：<code>${escapeHtml(evidence.sha256)}</code> · <a href="./index.json">索引 JSON</a></p>`;
}

function snapshotCalibrationHtml(snapshot: OfficialCoverageSnapshot): string {
  if (!isProgramKind(snapshot.kind) && snapshot.kind !== "ts7-cli" && snapshot.kind !== "ts7-cli-fixture" && !isRcRunnerKind(snapshot.kind) && snapshot.kind !== "js-projects-calibration" && snapshot.kind !== JS_PROGRAM_CALIBRATION_KIND) return "";
  let fixtureNotice = "";
  if (snapshot.kind === "ts7-cli-rc") {
    fixtureNotice = `<h3>CLI 回放环境</h3><p>使用 RC 发布版原生 CLI 和官方测试宿主的固定声明库，不把该环境写成第三方候选或完整官方进程内 runner。fixture manifest SHA-256：<code>${escapeHtml(snapshot.cliLayers!.fixtureManifestSha256)}</code></p>`;
  }
  if (snapshot.kind === "ts7-cli-fixture") {
    const fixture = snapshot.fixture!;
    fixtureNotice = `<h3>默认声明库</h3><p><strong>不是原装 npm 编译环境。</strong> 使用同一 npm 原生 CLI，交付官方测试宿主的合成默认库。下方的结果只适用于实际完成比较的调用。</p>
<p>范围：${escapeHtml(fixture.scope)}</p>
<p>fixture-libs.json 原始 SHA-256：<code>${escapeHtml(fixture.rawManifestSha256)}</code> · 声明的 manifest SHA-256：<code>${escapeHtml(fixture.manifestSha256)}</code></p>
<p>synthetic lib SHA-256：<code>${escapeHtml(fixture.syntheticLibSha256)}</code> · 交付 ${fixture.delivered} 个库文件</p>`;
  }
  if (snapshot.kind === JS_PROGRAM_CALIBRATION_KIND) {
    const differences = snapshot.selfCalibration?.differences ?? [];
    return `<h3>两来源自校准</h3><p>历史批次与补测不是同一提交执行；各自来源和逐案 verdict 都保存在下载证据里。下面列出失败项，未比较或来源不可核实的用例不会变成通过。</p>
${differences.length ? `<ul>${differences.map(({ id }) => `<li><code>${escapeHtml(id)}</code></li>`).join("")}</ul>` : "<p>本次没有诊断比较失败项。</p>"}`;
  }
  if (snapshot.selfCalibration === null) {
    return `<h3>自校准口径</h3><p>本快照未携带逐案自校准 verdict。不能从覆盖数字推导候选通过或失败。</p>`;
  }
  if (snapshot.selfCalibration.status === "unverifiable") {
    return `<h3>自校准口径</h3><p><strong>自校准无法核验。</strong> 这份旧证据没有可检查的 <code>evidence.candidate</code> 身份；其中的 verdict 不作为自校准证据，也不并入候选兼容性。超时、崩溃和未覆盖仍按覆盖结果单列。</p>`;
  }
  const differences = snapshot.selfCalibration.differences;
  const shown = differences.slice(0, 100);
  const otherFailures = snapshot.selfCalibration.otherFailures;
  return `${fixtureNotice}<h3>自校准结果</h3>
<p>官方自校准（不是外部候选）：比较 verdict 通过 ${snapshot.selfCalibration.pass}，失败 ${snapshot.selfCalibration.fail}。失败项应作为测试器或官方自比差异继续核查，不解释为第三方检查器缺陷。</p>
${otherFailures.length ? `<p>非诊断比较结果单列，不与失败 verdict 合并：${otherFailures.map(({ id, result }) => `<code>${escapeHtml(id)}</code>（${result === "timeout" ? "超时" : result === "crash" ? "崩溃" : "配置拒绝"}）`).join("、")}。</p>` : ""}
${shown.length ? `<ul>${shown.map(({ id }) => `<li><code>${escapeHtml(id)}</code></li>`).join("")}</ul>` : ""}
${differences.length > shown.length ? `<p class="note">页面只列前 ${shown.length} 项；完整名单和逐案状态见上方下载证据。</p>` : ""}`;
}

function snapshotHtml(snapshot: OfficialCoverageSnapshot): string {
  const source = snapshot.source;
  const commitUrl = `https://github.com/${source.repository}/commit/${source.commit}`;
  const tag = source.tag === null ? "固定提交（无标签）"
    : `<a href="https://github.com/${source.repository}/tree/${encodeURIComponent(source.tag)}">${escapeHtml(source.tag)}</a>`;
  return `<article class="candidate-family" id="snapshot-${snapshot.id}">
<h2>${escapeHtml(snapshot.label)}</h2>
<p class="note">${escapeHtml(KIND_LABEL[snapshot.kind])} · TypeScript ${escapeHtml(snapshot.version)} · 生成时间 ${escapeHtml(snapshot.generatedAt)}</p>
<dl class="provenance">
<dt>官方提交</dt><dd><a href="${commitUrl}"><code>${escapeHtml(source.commit)}</code></a></dd>
<dt>标签</dt><dd>${tag}</dd>
${snapshot.executableCategories ? `<dt>分项可执行实例</dt><dd>${snapshot.executableCategories.map(({ name, instances }) => `${escapeHtml(name)} ${instances}`).join("、")}</dd>` : ""}
${snapshot.kind === JS_PROGRAM_CALIBRATION_KIND ? `<dt>历史批次</dt><dd>提交 <code>${escapeHtml(snapshot.jsProgramCalibrationEvidence!.historical.commit)}</code> · 批次 <code>${escapeHtml(snapshot.jsProgramCalibrationEvidence!.historical.batch)}</code> · ${snapshot.jsProgramCalibrationEvidence!.historical.shards} 片 · runner <code>${escapeHtml(snapshot.jsProgramCalibrationEvidence!.historical.runnerSha256.slice(0, 16))}…</code></dd>
<dt>缺口补测</dt><dd>提交 <code>${escapeHtml(snapshot.jsProgramCalibrationEvidence!.supplement.commit)}</code> · runner <code>${escapeHtml(snapshot.jsProgramCalibrationEvidence!.supplement.runnerSha256.slice(0, 16))}…</code></dd>` : ""}
<dt>${isProgramKind(snapshot.kind) ? "官方枚举类别（含排除配置）" : "官方类别"}</dt><dd>${snapshot.categories.map((category) => `${escapeHtml(category.name)} ${category.instances}`).join("、")}</dd>
${source.runnerSha256 === null ? "" : `<dt>官方运行器 SHA-256</dt><dd><code>${escapeHtml(source.runnerSha256)}</code></dd>`}
${snapshot.kind === TS71_LOCAL_PROGRAM_KIND || snapshot.kind === TS71RC_LOCAL_PROGRAM_KIND ? `<dt>生产来源</dt><dd>${escapeHtml(snapshot.version)} macOS arm64 本地重放；不是 CI 工件，不替换其他平台或其他版本快照。</dd>
<dt>本地汇总 SHA-256</dt><dd><code>${snapshot.kind === TS71RC_LOCAL_PROGRAM_KIND ? TS71RC_LOCAL_PROGRAM.summarySha256 : TS71_LOCAL_PROGRAM.summarySha256}</code></dd>`
    : isRcRunnerKind(snapshot.kind) || (snapshot.kind === "transpile-reference" && snapshot.version === "7.1.1-rc") ? `<dt>生产来源</dt><dd>固定 RC 官方参考与 macOS arm64 本地重放；不是 CI 工件，不改写 Beta 历史证据。</dd>`
    : snapshot.kind === JS_PROGRAM_CALIBRATION_KIND ? `<dt>生产来源</dt><dd>macOS arm64 本地诊断重放与补测；不是 CI 工件。</dd>`
    : snapshot.projectCalibrationEvidence ? `<dt>生产来源</dt><dd>已核验并固定的本地重放；不是 CI 工件。</dd>
<dt>官方捕获 SHA-256</dt><dd><code>${escapeHtml(snapshot.projectCalibrationEvidence.captureSha256)}</code></dd>
<dt>本地重放 SHA-256</dt><dd><code>${escapeHtml(snapshot.projectCalibrationEvidence.replaySha256)}</code></dd>`
    : snapshot.producer === null ? "<dt>生产来源</dt><dd>未记录（无法判断新旧）</dd>" : `<dt>生产来源</dt><dd>run ${snapshot.producer.runId} 第 ${snapshot.producer.runAttempt} 次尝试 · <code>${escapeHtml(snapshot.producer.createdAt)}</code></dd>`}
</dl>
${snapshotCountsHtml(snapshot)}
${snapshotCalibrationHtml(snapshot)}
<h3>逐案证据</h3>
${snapshotEvidenceHtml(snapshot)}
</article>`;
}

const scopeFiles = {
  cli: "ts71-cli-typecheck-scope.json",
  program: "ts71-program-embedded-config-gaps.json",
  overlay: "ts71-program-embedded-config-overlay.json",
  fourSlashRegistration: "js-fourslash-registration.json.gz",
  fourSlashLocal: "js-fourslash-local-replay.json.gz",
  fourSlashTs71: "ts71-fourslash-official-reference.json.gz",
  rcProgramEmbedded: "ts71rc-program-embedded-config-gaps.json",
  rcProgramContentMapper: "ts71rc-program-content-mapper-gaps.json",
  rcProgramCheckOrder: "ts71rc-program-check-order-gaps.json",
  rcOverlay: "ts71rc-program-embedded-config-overlay.json",
  rcCliDispositions: "ts71rc-cli-dispositions.json",
  rcWatchReference: "ts71rc-watch-reference.json.gz",
  rcWatchStartup: "ts71rc-watch-startup.json",
  fourSlashTs71Rc: "ts71rc-fourslash-official-reference.json.gz",
  fourSlashTs71RcLsp: "ts71rc-fourslash-lsp-observations.json",
} as const;

/** Scope annotations are maintained in the repository, not produced by a run. */
function scopeNotesHtml(overlay: ReturnType<typeof readPublishedOverlayLedger>["summary"],
  rcOverlay: ReturnType<typeof readPublishedRcOverlayLedger>["summary"]): string {
  const deferred = ts71CliScope.cases.filter(({ status }) => status === "deferred-non-typecheck");
  const byKind = (kind: string) => deferred.filter((row) => row.kind === kind).length;
  return `<section class="panel" aria-labelledby="ts71-scope-heading">
<h2 id="ts71-scope-heading">TS 7.1.0-beta：范围说明与待补用例</h2>
<p>这些逐案标注独立于下方各次运行的快照，不改变已执行数、比较数或官方排除数。</p>
<ul>
<li><strong>本项目暂缓 ${deferred.length} 条非类型检查用例。</strong> 单次 CLI ${byKind("check")}、构建 ${byKind("build")}、监听启动 ${byKind("watch")}。未标注的调用不自动暂缓。<a href="./${scopeFiles.cli}" download>下载 CLI／构建／监听逐案标注</a>。</li>
<li><strong>${ts71ProgramConfigGaps.cases.length} 个嵌入原始配置的 Program 实例未按官方原调用执行。</strong> 不是官方排除，也不是非类型检查。<a href="./${scopeFiles.program}" download>下载缺口 ID 与官方断言证据</a>。</li>
<li><strong>另有 28 个内容映射实例受发布版公开 API 限制。</strong> 发布版目前没有安全、精确还原官方映射宿主所需的注入入口。不能开启通用外部命令、换用源码构建参考或用虚拟配置抵扣；仅完成本仓剩余开发也不足以宣布 Program 完成。</li>
<li><strong>虚拟继承配置（macOS arm64 本地校准）：${overlay.verified}/${overlay.total} 条官方断言已核对。</strong> 另有 ${overlay.diagnosticsOnly} 条仅诊断相符、${overlay.diagnosticsDifferent} 条诊断不同、${overlay.beforeDiagnostics} 条在诊断前发现输入不等价。<a href="./${scopeFiles.overlay}" download>下载全部 ${overlay.total} 条虚拟配置结果</a>。本次没有按原调用执行，不冲抵原样执行缺口。</li>
</ul></section>
<section class="panel" aria-labelledby="ts71rc-scope-heading">
<h2 id="ts71rc-scope-heading">TS 7.1.1-rc：独立清单与待补用例</h2>
<p>RC 使用自己的清单、排除项和缺口账本；以下数字不修改 RC Program 快照的可执行分母，也不继承 Beta 缺口。</p>
<ul>
<li><strong>嵌入原始配置 ${ts71rcProgramConfigGaps.cases.length} 条、内容映射 ${ts71rcContentMapperGaps.cases.length} 条、非默认 checkOrder ${ts71rcCheckOrderGaps.cases.length} 条。</strong> 前两类需要官方进程内配置或映射宿主；checkOrder 在公开执行层 fail closed。逐案原因：<a href="./${scopeFiles.rcProgramEmbedded}" download>嵌入配置</a>、<a href="./${scopeFiles.rcProgramContentMapper}" download>内容映射</a>、<a href="./${scopeFiles.rcProgramCheckOrder}" download>checkOrder</a>。</li>
<li><strong>RC 虚拟继承配置：${rcOverlay.verified}/${rcOverlay.total} 条官方断言已核对。</strong> 另有 ${rcOverlay.diagnosticsOnly} 条仅诊断相符、${rcOverlay.diagnosticsDifferent} 条诊断不同、${rcOverlay.beforeDiagnostics} 条在诊断前发现输入不等价。<a href="./${scopeFiles.rcOverlay}" download>下载全部 ${rcOverlay.total} 条虚拟配置结果</a>。这不是原调用执行，不冲抵上述缺口。</li>
</ul></section>`;
}

function fourSlashNotesHtml(language: ReturnType<typeof readFourSlashPublication>): string {
  const { summary, ts71, ts71rc, ts71rcLsp } = language;
  return `<section class="panel" aria-labelledby="fourslash-scope-heading">
<h2 id="fourslash-scope-heading">FourSlash 语言服务：覆盖不完整</h2>
<p>登记数不是类型诊断分母。旧版用例的发行包重放与官方登记分别记录；Beta 与 RC 的官方参考分别保留，局部 LSP 观察不等于整案比较。</p>
<ul>${summary.map(({ version, ordinary, server, logs, matched, requests }) => `<li>TS ${escapeHtml(version)}：普通测试 ${ordinary} 条，Server 测试 ${server} 条，Server 日志 ${logs} 条；发布版实际核对 ${matched} 条普通用例的 ${requests} 次诊断请求。</li>`).join("\n")}
<li>TS 7.1.0-beta：官方登记和运行期实例 ${ts71.registered + ts71.subtests} 条，其中 ${ts71.skipped} 条官方跳过。${ts71.diagnosticCases} 条观察到 ${ts71.diagnosticRequests} 次文档诊断请求；候选执行和比较均为 ${ts71.compared}。</li>
<li>TS 7.1.1-rc：官方登记和运行期实例 ${ts71rc.registered + ts71rc.subtests} 条，其中 ${ts71rc.skipped} 条官方跳过。${ts71rc.diagnosticCases} 条观察到 ${ts71rc.diagnosticRequests} 次文档诊断请求；官方整案候选比较 ${ts71rc.compared} 条。另有 ${ts71rcLsp.rows.length} 条发布版 LSP 局部观察，不能抵扣整案覆盖。</li></ul>
<p><a href="./${scopeFiles.fourSlashRegistration}" download>下载旧版官方登记（JSON gzip）</a> · <a href="./${scopeFiles.fourSlashLocal}" download>下载旧版发布版诊断重放（JSON gzip）</a> · <a href="./${scopeFiles.fourSlashTs71}" download>下载 Beta 官方参考（JSON gzip）</a> · <a href="./${scopeFiles.fourSlashTs71Rc}" download>下载 RC 官方参考（JSON gzip）</a> · <a href="./${scopeFiles.fourSlashTs71RcLsp}" download>下载 RC LSP 局部观察</a></p>
</section>`;
}

export type CoverageCompletion = "not-started" | "partial" | "complete";

export interface CoverageTrackStatus {
  status: CoverageCompletion;
  completed: number | null;
  total: number | null;
  note: string;
}

export interface CoverageCategoryStatus {
  id: string;
  version: OfficialCoverageVersion;
  label: string;
  reference: CoverageTrackStatus;
  calibration: CoverageTrackStatus;
  candidate: CoverageTrackStatus;
}

export interface ThirdPartyCandidateReport {
  id: string;
  candidate: { id: string; name: string; version: string };
  reference?: { id: string; label: string };
  generatedAt: string;
  summary: {
    records: number;
    ran: number;
    skipped: number;
    executionFailures?: { crash: number; timeout: number };
  };
}

export interface OfficialCoverageStatusModel {
  overall: CoverageCompletion;
  categories: CoverageCategoryStatus[];
}

const notStarted = (note = "尚无已核实的类别结果"): CoverageTrackStatus =>
  ({ status: "not-started", completed: 0, total: null, note });

function trackStatus(completed: number, total: number | null, note: string, forcePartial = false): CoverageTrackStatus {
  const status = total !== null && total > 0 && completed === total && !forcePartial ? "complete"
    : completed > 0 ? "partial" : "not-started";
  return { status, completed, total, note };
}

function bestComparisonSnapshot(index: OfficialCoverageIndex, kinds: readonly OfficialCoverageKind[], version: OfficialCoverageVersion) {
  return index.snapshots.filter((snapshot) => kinds.includes(snapshot.kind) && snapshot.version === version)
    .sort((a, b) => numericCount(b, "comparedInstances") - numericCount(a, "comparedInstances") ||
      Date.parse(b.generatedAt) - Date.parse(a.generatedAt) || a.id.localeCompare(b.id))[0];
}

function comparisonTrack(snapshot: OfficialCoverageSnapshot | undefined, requireVerdicts = false, forcePartial = false): CoverageTrackStatus {
  if (snapshot === undefined) return notStarted("尚未发布同版本校准快照");
  const completed = numericCount(snapshot, "comparedInstances");
  const total = numericCount(snapshot, "plannedInstances");
  const verdictsVerified = snapshot.selfCalibration?.status === "verified";
  const status = trackStatus(completed, total, "", forcePartial || (requireVerdicts && !verdictsVerified));
  const remaining = Math.max(0, total - completed);
  return { ...status,
    note: `${completed.toLocaleString("zh-CN")} / ${total.toLocaleString("zh-CN")} 条完成比较${remaining ? `，剩余 ${remaining.toLocaleString("zh-CN")} 条` : ""}${requireVerdicts && !verdictsVerified && completed > 0 ? "；逐案自校准 verdict 不可核验" : ""}` };
}

function referenceTrack(snapshot: OfficialCoverageSnapshot | undefined): CoverageTrackStatus {
  if (snapshot === undefined) return notStarted("尚未发布官方参考快照");
  if (snapshot.kind === "js-reference") {
    const completed = numericCount(snapshot, "executedInstances");
    const total = numericCount(snapshot, "enumeratedInstances");
    return trackStatus(completed, total, `官方参考执行 ${completed.toLocaleString("zh-CN")} / ${total.toLocaleString("zh-CN")} 条`);
  }
  if (snapshot.kind === "js-projects-reference") {
    const checks = snapshot.referenceChecks!;
    const total = numericCount(snapshot, "enumeratedInstances");
    return trackStatus(checks.executed, total, `官方参考检查 ${checks.executed.toLocaleString("zh-CN")} / ${total.toLocaleString("zh-CN")} 条`);
  }
  if (snapshot.kind === "transpile-reference") {
    const outcomes = snapshot.referenceOutcomes!;
    const completed = outcomes.passed + outcomes.failed;
    const total = numericCount(snapshot, "enumeratedInstances");
    return trackStatus(completed, total, `官方输出基线核对 ${completed.toLocaleString("zh-CN")} / ${total.toLocaleString("zh-CN")} 条；不是候选转译结果`);
  }
  return notStarted("此快照不是独立官方参考证据");
}

export function thirdPartyCandidateStatus(reports: readonly ThirdPartyCandidateReport[], referenceId = "7.1.0-beta-official"): CoverageTrackStatus {
  const latest = new Map<string, { compared: number; generatedAt: string }>();
  for (const report of reports) {
    if ((report.reference?.id ?? "7.1.0-beta-official") !== referenceId) continue;
    const candidate = object(report.candidate, "candidate report.candidate");
    const id = text(candidate.id, "candidate report.candidate.id");
    const name = text(candidate.name, "candidate report.candidate.name");
    const version = text(candidate.version, "candidate report.candidate.version");
    if (!id || !name || !version || id === "typescript") fail("candidate report is not an identified third-party candidate");
    text(report.id, "candidate report.id");
    timestamp(report.generatedAt, "candidate report.generatedAt");
    const summary = object(report.summary, "candidate report.summary");
    const records = count(summary.records, "candidate report.summary.records");
    const compared = count(summary.ran, "candidate report.summary.ran");
    const skipped = count(summary.skipped, "candidate report.summary.skipped");
    const failures = summary.executionFailures === undefined ? { crash: 0, timeout: 0 }
      : object(summary.executionFailures, "candidate report.summary.executionFailures");
    const failed = count(failures.crash, "candidate report.summary.executionFailures.crash") +
      count(failures.timeout, "candidate report.summary.executionFailures.timeout");
    if (records === 0 || compared + skipped + failed !== records) {
      fail("candidate report records must equal compared + skipped + execution failures");
    }
    const key = `${id}\0${version}`;
    const previous = latest.get(key);
    if (previous === undefined || Date.parse(report.generatedAt) > Date.parse(previous.generatedAt)) {
      latest.set(key, { compared, generatedAt: report.generatedAt });
    }
  }
  if (latest.size === 0) return notStarted("尚无第三方候选的类别证据");
  const compared = Math.max(...[...latest.values()].map((report) => report.compared));
  return trackStatus(compared, null,
    `${latest.size} 个候选版本有公开报告；单份最多比较 ${compared.toLocaleString("zh-CN")} 条计划记录。计划分母未与官方 Program 清单对齐，不能形成类别通过率`);
}

function category(id: string, version: OfficialCoverageVersion, label: string,
  reference: CoverageTrackStatus, calibration: CoverageTrackStatus, candidate = notStarted()): CoverageCategoryStatus {
  return { id, version, label, reference, calibration, candidate };
}

export function buildOfficialCoverageStatus(index: OfficialCoverageIndex,
  language: ReturnType<typeof readFourSlashPublication>,
  candidateReports: readonly ThirdPartyCandidateReport[] = []): OfficialCoverageStatusModel {
  const categories: CoverageCategoryStatus[] = [];
  for (const version of ["5.9.3", "6.0.3"] as const) {
    const programReference = index.snapshots.find((snapshot) => snapshot.kind === "js-reference" && snapshot.version === version);
    const programCalibration = bestComparisonSnapshot(index, [JS_PROGRAM_CALIBRATION_KIND], version);
    const program = comparisonTrack(programCalibration, true);
    categories.push(category(`program-${version}`, version, "compiler / conformance Program（诊断）",
      referenceTrack(programReference), { ...program,
        note: programCalibration ? `${program.note}；两来源自校准，不合并成第三方结果` : program.note }));

    const projectReference = index.snapshots.find((snapshot) => snapshot.kind === "js-projects-reference" && snapshot.version === version);
    const projectCalibration = bestComparisonSnapshot(index, ["js-projects-calibration"], version);
    const project = comparisonTrack(projectCalibration, true);
    categories.push(category(`project-${version}`, version, "ProjectRunner（诊断口径）",
      referenceTrack(projectReference), { ...project,
        note: projectCalibration ? `${project.note}；不含模块解析、产物或声明断言` : project.note }));

    const transpile = index.snapshots.find((snapshot) => snapshot.kind === "transpile-reference" && snapshot.version === version);
    categories.push(category(`transpile-${version}`, version, "TranspileRunner（输出基线）",
      referenceTrack(transpile), transpile === undefined ? notStarted("尚无同版本转译比较")
        : trackStatus(numericCount(transpile, "comparedInstances"), numericCount(transpile, "enumeratedInstances"),
          `同版本转译比较 ${numericCount(transpile, "comparedInstances")} 条`)));

    const fourSlash = language.summary.find((entry) => entry.version === version)!;
    categories.push(category(`fourslash-${version}`, version, "FourSlash / Server（文档诊断）",
      { status: "partial", completed: null, total: null,
        note: `已登记普通 ${fourSlash.ordinary.toLocaleString("zh-CN")}、Server ${fourSlash.server.toLocaleString("zh-CN")} 条；日志另计，诊断分母未知` },
      trackStatus(fourSlash.matched, null,
        `发布版重放 ${fourSlash.matched} 条普通用例、${fourSlash.requests} 次请求；不代表整类完成`)));
  }

  const programCalibration = bestComparisonSnapshot(index, ["ts7-program", TS71_LOCAL_PROGRAM_KIND], "7.1.0-beta");
  const explicitProgramGaps = ts71ProgramConfigGaps.cases.some((entry) => entry.status === "uncovered");
  const ts7Program = comparisonTrack(programCalibration, true, explicitProgramGaps);
  categories.push(category("program-7.1.0-beta", "7.1.0-beta", "compiler / conformance Program（诊断）",
    comparisonTrack(programCalibration, false, explicitProgramGaps), { ...ts7Program,
      note: programCalibration ? `${ts7Program.note}；取最佳单个快照，不合并平台；虚拟继承配置不抵扣原调用缺口` : ts7Program.note },
    thirdPartyCandidateStatus(candidateReports)));

  const cliCalibration = bestComparisonSnapshot(index, ["ts7-cli", "ts7-cli-fixture"], "7.1.0-beta");
  const cli = comparisonTrack(cliCalibration, true);
  const cliNote = cliCalibration?.kind === "ts7-cli-fixture" ? `${cli.note}；使用官方测试宿主的默认声明库` : cli.note;
  categories.push(category("cli-7.1.0-beta", "7.1.0-beta", "CLI / Build / Watch（诊断）",
    comparisonTrack(cliCalibration), { ...cli, note: cliNote }));

  const transpile = index.snapshots.find((snapshot) => snapshot.kind === "transpile-reference" && snapshot.version === "7.1.0-beta");
  categories.push(category("transpile-7.1.0-beta", "7.1.0-beta", "TranspileBaselineRunner（输出基线）",
    referenceTrack(transpile), transpile === undefined ? notStarted("尚无同版本转译比较")
      : trackStatus(numericCount(transpile, "comparedInstances"), numericCount(transpile, "enumeratedInstances"),
        `同版本转译比较 ${numericCount(transpile, "comparedInstances")} 条`)));

  const fourSlash = language.ts71;
  categories.push(category("fourslash-7.1.0-beta", "7.1.0-beta", "FourSlash / Server（文档诊断）",
    { status: "partial", completed: null, total: null,
      note: `登记 ${(fourSlash.registered + fourSlash.subtests).toLocaleString("zh-CN")} 条（含官方跳过 ${fourSlash.skipped}）；${fourSlash.diagnosticCases} 条观察到诊断请求，完整诊断分母未知` },
    trackStatus(fourSlash.compared, null, `整案比较 ${fourSlash.compared} 条；局部请求观察不计入整案完成`)));

  const rcProgramCalibration = bestComparisonSnapshot(index, [TS71RC_LOCAL_PROGRAM_KIND], "7.1.1-rc");
  const rcProgram = comparisonTrack(rcProgramCalibration, true, true);
  const rcProgramTotal = rcProgramCalibration === undefined ? null : numericCount(rcProgramCalibration, "plannedInstances");
  categories.push(category("program-7.1.1-rc", "7.1.1-rc", "compiler / conformance Program（诊断）",
    rcProgramCalibration === undefined ? notStarted("尚未发布 RC 官方 Program 清单")
      : trackStatus(rcProgramTotal!, rcProgramTotal,
        `官方可执行清单 ${rcProgramTotal!.toLocaleString("zh-CN")} 条及参考 ID 已核对；官方排除另列，不是候选缺口`),
    { ...rcProgram, note: rcProgramCalibration ? `${rcProgram.note}；公开 API 自校准，${numericCount(rcProgramCalibration, "uncoveredInstances")} 条缺口逐案保留` : rcProgram.note },
    thirdPartyCandidateStatus(candidateReports, "7.1.1-rc-official")));

  const rcCliCalibration = bestComparisonSnapshot(index, ["ts7-cli-rc"], "7.1.1-rc");
  const rcCli = comparisonTrack(rcCliCalibration, true);
  categories.push(category("cli-7.1.1-rc", "7.1.1-rc", "CLI（诊断与命令）",
    rcCliCalibration === undefined ? notStarted("尚未发布 RC 官方 CLI 清单")
      : trackStatus(numericCount(rcCliCalibration, "plannedInstances"), numericCount(rcCliCalibration, "plannedInstances"),
        `官方 ${numericCount(rcCliCalibration, "plannedInstances")} 条调用清单完整保留；诊断比较不是全量通过率`),
    { ...rcCli, note: rcCliCalibration ? `${rcCli.note}；其中类型检查 ${rcCliCalibration.cliLayers!.typecheckCompared} 条，命令诊断 ${rcCliCalibration.cliLayers!.commandDiagnosticCompared} 条` : rcCli.note }));

  const rcBuildCalibration = bestComparisonSnapshot(index, ["ts7-build-rc"], "7.1.1-rc");
  const rcBuild = comparisonTrack(rcBuildCalibration, true);
  categories.push(category("build-7.1.1-rc", "7.1.1-rc", "Build（诊断、产物与序列）",
    rcBuildCalibration === undefined ? notStarted("尚未发布 RC 官方 Build 清单")
      : trackStatus(numericCount(rcBuildCalibration, "plannedInstances"), numericCount(rcBuildCalibration, "plannedInstances"),
        `官方 ${numericCount(rcBuildCalibration, "plannedInstances")} 条 Build 调用完整保留`),
    { ...rcBuild, note: rcBuildCalibration ? `${rcBuild.note}；另有 ${rcBuildCalibration.buildLayers!.partial} 条部分执行和 ${rcBuildCalibration.buildLayers!.inputGap} 条输入缺口` : rcBuild.note }));

  const rcWatchCalibration = bestComparisonSnapshot(index, ["ts7-watch-rc"], "7.1.1-rc");
  const rcWatch = comparisonTrack(rcWatchCalibration, true, true);
  categories.push(category("watch-7.1.1-rc", "7.1.1-rc", "Watch（生命周期与启动前命令）",
    rcWatchCalibration === undefined ? notStarted("尚未发布 RC 官方 Watch 参考")
      : trackStatus(rcWatchCalibration.watchLayers!.referenceMatched, numericCount(rcWatchCalibration, "plannedInstances"),
        `官方 ${rcWatchCalibration.watchLayers!.referenceMatched} 条、${rcWatchCalibration.watchLayers!.referencePhases} 个阶段已核对`),
    { ...rcWatch, note: rcWatchCalibration ? `${rcWatch.note}；只计启动前命令，生命周期比较为 0` : rcWatch.note }));

  const rcTranspile = index.snapshots.find((snapshot) => snapshot.kind === "transpile-reference" && snapshot.version === "7.1.1-rc");
  categories.push(category("transpile-7.1.1-rc", "7.1.1-rc", "TranspileBaselineRunner（输出基线）",
    referenceTrack(rcTranspile), rcTranspile === undefined ? notStarted("尚无 RC 转译比较")
      : trackStatus(numericCount(rcTranspile, "comparedInstances"), numericCount(rcTranspile, "enumeratedInstances"),
        `RC 转译比较 ${numericCount(rcTranspile, "comparedInstances")} 条；${numericCount(rcTranspile, "enumeratedInstances")} 条仅参考记录不缩减`)));

  const rcFourSlash = language.ts71rc;
  const rcFourSlashTotal = rcFourSlash.registered + rcFourSlash.subtests;
  categories.push(category("fourslash-7.1.1-rc", "7.1.1-rc", "FourSlash / Server / LSP",
    trackStatus(rcFourSlashTotal, rcFourSlashTotal,
      `官方登记 ${rcFourSlashTotal.toLocaleString("zh-CN")} 条（含官方跳过 ${rcFourSlash.skipped}）；登记数不是诊断分母`),
    trackStatus(rcFourSlash.compared, null,
      `官方整案候选比较 ${rcFourSlash.compared} 条；${language.ts71rcLsp.rows.length} 条局部 LSP 观察不抵扣整案覆盖`)));

  const tracks = categories.flatMap((entry) => [entry.reference, entry.calibration, entry.candidate]);
  const overall = tracks.every((track) => track.status === "complete") ? "complete"
    : tracks.some((track) => track.status !== "not-started") ? "partial" : "not-started";
  return { overall, categories };
}

function publicCandidateReports(data: string): ThirdPartyCandidateReport[] {
  return readIndex(data).reports.filter((report) => report.candidate.id !== "typescript" && report.suite.id === "full");
}

function rcThreeLayerHtml(index: OfficialCoverageIndex, language: ReturnType<typeof readFourSlashPublication>): string {
  const format = (value: number) => value.toLocaleString("zh-CN");
  const card = (id: string, title: string, layers: readonly string[]) => `<article class="candidate-family" id="rc-layers-${id}">
<h3>${escapeHtml(title)}</h3><ul>${layers.map((layer) => `<li>${layer}</li>`).join("")}</ul></article>`;
  const cards: string[] = [];
  const program = index.snapshots.find((snapshot) => snapshot.kind === TS71RC_LOCAL_PROGRAM_KIND);
  if (program) {
    const total = numericCount(program, "plannedInstances");
    cards.push(card("program", "TypeScript 7.1.1-rc · Program", [
      `<strong>完整官方清单／参考：</strong>枚举 ${format(numericCount(program, "enumeratedInstances"))} 条，官方门控 ${format(numericCount(program, "executionGatedInstances"))} 条，可执行 ${format(total)} 条；另排除 ${program.runnerExclusions?.sources ?? 0} 个源用例。可执行 ID 与参考清单已核对。`,
      `<strong>公开 API 可比较覆盖：</strong>实际比较 ${format(numericCount(program, "comparedInstances"))}／${format(total)} 条；通过 ${program.selfCalibration?.pass ?? 0}，差异 ${program.selfCalibration?.fail ?? 0}，崩溃 ${numericCount(program, "crashedInstances")}，超时 ${numericCount(program, "timedOutInstances")}。未覆盖 ${format(numericCount(program, "uncoveredInstances"))} 条仍在原分母中。`,
      `<strong>仅内部 runner／公开接口缺口：</strong>嵌入配置 ${ts71rcProgramConfigGaps.cases.length} 条、内容映射 ${ts71rcContentMapperGaps.cases.length} 条需要官方进程内宿主；非默认 checkOrder ${ts71rcCheckOrderGaps.cases.length} 条由公开执行层 fail closed。虚拟 overlay 和单例回放不抵扣这些原调用缺口。`,
    ]));
  }
  const cli = index.snapshots.find((snapshot) => snapshot.kind === "ts7-cli-rc");
  if (cli) {
    const layers = cli.cliLayers!;
    cards.push(card("cli", "TypeScript 7.1.1-rc · CLI", [
      `<strong>完整官方清单／参考：</strong>${format(numericCount(cli, "plannedInstances"))} 条调用全部保留（${cli.categories.map(({ name, instances }) => `${name} ${instances}`).join("、")}）。<a href="./${scopeFiles.rcCliDispositions}" download>下载完整 disposition 与原因</a>。`,
      `<strong>公开 CLI 可比较覆盖：</strong>诊断比较 ${layers.diagnosticCompared} 条，其中类型检查 ${layers.typecheckCompared} 条、命令诊断 ${layers.commandDiagnosticCompared} 条；已还原 ${layers.restored}、执行 ${layers.executed}，崩溃 ${numericCount(cli, "crashedInstances")}，超时 ${numericCount(cli, "timedOutInstances")}。这些口径都不等于全量类型检查通过率。`,
      `<strong>内部 runner／非类型检查／接口缺口：</strong>command-only ${layers.commandOnly} 条（其中 ${layers.commandDiagnosticCompared} 条只有命令诊断比较），runner-only ${layers.runnerOnly} 条，public-interface-gap ${layers.publicInterfaceGap} 条；另有 ${numericCount(cli, "uncoveredInstances")} 条未比较。分类可重叠说明证据性质，不能用来缩小官方 ${format(numericCount(cli, "plannedInstances"))} 条清单。`,
    ]));
  }
  const build = index.snapshots.find((snapshot) => snapshot.kind === "ts7-build-rc");
  if (build) {
    const layers = build.buildLayers!;
    cards.push(card("build", "TypeScript 7.1.1-rc · Build", [
      `<strong>完整官方清单／参考：</strong>${format(numericCount(build, "plannedInstances"))} 条 Build 调用。<a href="./evidence/ts7-build-rc.jsonl.gz" download>下载不含本机路径的逐案回放投影</a>。`,
      `<strong>公开 CLI 可比较覆盖：</strong>执行 ${layers.executed} 条；完整诊断与 emit 比较 ${layers.diagnosticsAndEmit} 条，通过 ${build.selfCalibration?.pass ?? 0}、差异 ${build.selfCalibration?.fail ?? 0}；多阶段序列 ${layers.buildSequencesMatchingObservedPhases}/${layers.buildSequencesExecuted} 条匹配。崩溃 ${numericCount(build, "crashedInstances")}，超时 ${numericCount(build, "timedOutInstances")}。`,
      `<strong>部分与未覆盖：</strong>${layers.partial} 条已执行但缺少完整 Program／产物证据，${layers.inputGap} 条输入阶段未还原；两者合计 ${numericCount(build, "uncoveredInstances")} 条，均保留在官方分母并附逐案原因。诊断总比较 ${layers.diagnosticsCompared}、相等 ${layers.diagnosticsEqual}，不把不同阶段压成一个通过率。`,
    ]));
  }
  const watch = index.snapshots.find((snapshot) => snapshot.kind === "ts7-watch-rc");
  if (watch) {
    const layers = watch.watchLayers!;
    cards.push(card("watch", "TypeScript 7.1.1-rc · Watch", [
      `<strong>完整官方参考：</strong>${layers.referenceMatched} 条调用、${layers.referencePhases} 个阶段已核对。<a href="./${scopeFiles.rcWatchReference}" download>下载官方阶段证据</a>。`,
      `<strong>公开 CLI 可比较覆盖：</strong>只有 ${layers.startupCompared} 条进入 Watch 前的命令完成退出状态、终端输出和文件效果比较；通过 ${watch.selfCalibration?.pass ?? 0}，崩溃 ${numericCount(watch, "crashedInstances")}，超时 ${numericCount(watch, "timedOutInstances")}。生命周期比较仍为 ${layers.lifecycleCompared}。`,
      `<strong>仅内部 runner 的生命周期缺口：</strong>${layers.uncovered} 条需要官方模拟文件事件、构建周期和 watcher 注册宿主，逐案保留原因。<a href="./${scopeFiles.rcWatchStartup}" download>下载启动前命令与生命周期缺口</a>。`,
    ]));
  }
  const transpile = index.snapshots.find((snapshot) => snapshot.kind === "transpile-reference" && snapshot.version === "7.1.1-rc");
  if (transpile) {
    const outcomes = transpile.referenceOutcomes!;
    cards.push(card("transpile", "TypeScript 7.1.1-rc · Transpile", [
      `<strong>完整官方清单／参考：</strong>${numericCount(transpile, "enumeratedInstances")} 条输出记录；官方基线通过 ${outcomes.passed}、失败 ${outcomes.failed}、未核对 ${outcomes.notRun}。`,
      `<strong>公开 CLI／API 可比较覆盖：</strong>候选比较 ${numericCount(transpile, "comparedInstances")} 条，未把官方输出基线当作候选结果。`,
      `<strong>仅参考：</strong>${numericCount(transpile, "uncoveredInstances")} 条都保留输入阶段原因；参考记录完整不等于候选转译覆盖完成。`,
    ]));
  }
  const fs = language.ts71rc;
  cards.push(card("fourslash", "TypeScript 7.1.1-rc · FourSlash／LSP", [
    `<strong>完整官方登记／参考：</strong>${fs.registered + fs.subtests} 条（含官方跳过 ${fs.skipped}）；通过 ${fs.passed}。${fs.diagnosticCases} 条观察到 ${fs.diagnosticRequests} 次诊断请求，登记数不是类型诊断分母。`,
    `<strong>公开 API 可比较覆盖：</strong>发布版 LSP 局部观察 ${language.ts71rcLsp.rows.length} 条，整案候选比较 ${fs.compared} 条；局部请求观察不抵扣整案覆盖。<a href="./${scopeFiles.fourSlashTs71RcLsp}" download>下载局部观察及限制</a>。`,
    `<strong>仅内部 runner／未覆盖：</strong>官方进程内虚拟宿主、完整能力和会话状态没有由公开客户端复现；剩余实例不能通过简单相减改写成公开可比较分母。`,
  ]));
  return `<section class="panel" aria-labelledby="rc-three-layer-heading"><h2 id="rc-three-layer-heading">RC 三层公开口径</h2>
<p>第一层保留完整官方清单或参考；第二层只报告公开 CLI／API 实际完成的比较；第三层列出内部 runner、仅参考和公开接口缺口及原因。三层分别对账，不用第二层替换第一层分母。</p>
${cards.join("\n")}</section>`;
}

const COMPLETION_LABEL: Record<CoverageCompletion, string> = {
  "not-started": "未开始",
  partial: "部分完成",
  complete: "已完成",
};

function trackStatusHtml(track: CoverageTrackStatus): string {
  return `<span class="status status-${track.status}">${COMPLETION_LABEL[track.status]}</span><span class="status-detail">${escapeHtml(track.note)}</span>`;
}

function categoryStatusHtml(model: OfficialCoverageStatusModel): string {
  const betaProgram = model.categories.find((entry) => entry.id === "program-7.1.0-beta")!;
  const rcProgram = model.categories.find((entry) => entry.id === "program-7.1.1-rc")!;
  const thirdPartyComplete = model.categories.some((entry) => entry.candidate.status === "complete");
  return `<section class="panel" aria-labelledby="category-status-heading">
<h2 id="category-status-heading">总体与类别完成状态</h2>
<p><strong>整体：${COMPLETION_LABEL[model.overall]}。</strong> 完成只适用于表内某个类别和证据口径，不合并成跨类别总百分比。Beta Program 同版本校准为「${COMPLETION_LABEL[betaProgram.calibration.status]}」：${escapeHtml(betaProgram.calibration.note)}。RC Program 公开 API 校准为「${COMPLETION_LABEL[rcProgram.calibration.status]}」：${escapeHtml(rcProgram.calibration.note)}。</p>
<p>${thirdPartyComplete ? "第三方候选已在部分类别形成完整证据，具体范围见下表。" : "第三方候选尚未在任何类别形成完整结论；已有报告只说明实际完成的比较子集。"}</p>
<div class="table-scroll"><table class="coverage-status"><thead><tr><th scope="col">固定版本与官方类别</th><th scope="col">官方参考</th><th scope="col">同版本校准</th><th scope="col">第三方候选</th></tr></thead>
<tbody>${model.categories.map((entry) => `<tr><th scope="row">TypeScript ${escapeHtml(entry.version)}<span class="status-detail">${escapeHtml(entry.label)}</span></th><td>${trackStatusHtml(entry.reference)}</td><td>${trackStatusHtml(entry.calibration)}</td><td>${trackStatusHtml(entry.candidate)}</td></tr>`).join("\n")}</tbody></table></div>
<ul>
<li><strong>未开始</strong>：没有已核实的比较结果；<strong>部分完成</strong>：已有结果，但类别未闭合或分母未对齐；<strong>已完成</strong>：该类别、该口径的登记实例全部完成核对。</li>
<li>完成覆盖不等于零差异。诊断不同是比较结果；未执行、跳过、超时、崩溃、配置拒绝和明确缺口都不能算作完成。</li>
<li>官方参考只核对上游结果；同版本校准检查测试器和官方发布版，不是第三方通过率。第三方报告按候选和版本独立解读。</li>
<li>状态表不把不同日期或平台的快照相加。下方保留全部历史快照、来源和逐案证据。</li>
</ul>
<p><a href="../#candidate-overview">查看第三方候选公开报告</a> · <a href="./index.json">下载官方快照索引</a></p>
</section>`;
}

export function renderOfficialCoveragePage(index: OfficialCoverageIndex, overlay = readPublishedOverlayLedger().summary,
  language = readFourSlashPublication(), candidateReports: readonly ThirdPartyCandidateReport[] = [],
  rcOverlay = readPublishedRcOverlayLedger().summary): string {
  const status = buildOfficialCoverageStatus(index, language, candidateReports);
  const snapshots = [...index.snapshots].sort((a, b) =>
    SNAPSHOT_ORDER[a.kind] - SNAPSHOT_ORDER[b.kind] || a.version.localeCompare(b.version) || a.id.localeCompare(b.id));
  const cards = snapshots.map(snapshotHtml).join("\n");
  return `<!doctype html>
<html lang="zh-Hans"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="TypeScript 官方测试的总体与类别完成状态，区分官方参考、同版本校准和第三方候选证据。">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; base-uri 'none'; form-action 'none'">
<title>项目完成状态与官方覆盖证据 · tsc-compa</title><link rel="stylesheet" href="../styles.css"></head>
<body><header class="shell masthead"><a class="brand" href="../">tsc-compa</a><a href="#category-status-heading">查看类别状态</a></header>
<main class="shell">
<header class="intro"><h1>项目完成状态与官方覆盖证据</h1>
<p>这里是从已发布、可逐案核验证据生成的项目状态首页。先按官方类别查看完成程度，再进入历史快照和下载记录；Issue 用于跟踪任务，不承担状态汇总。</p></header>
${categoryStatusHtml(status)}
${rcThreeLayerHtml(index, language)}
<section class="panel" aria-labelledby="scope-heading"><h2 id="scope-heading">证据与快照规则</h2>
<ul>
<li>TS 5.9.3／6.0.3 的 compiler/conformance 参考快照不运行候选；ProjectRunner 的官方参考和发布版诊断自校准分开列出。缺少快照表示尚未发布，不能按 0 计。</li>
<li>TS 7.1.0-beta 的 Program 和真实 CLI 分开记录。TS 7.1.1-rc 的 Program、CLI、Build、Watch 和 Transpile 也各自使用独立清单；它们都是官方自校准和测试器覆盖，不是第三方候选兼容性结论。</li>
<li>参考检查通过、候选配置拒绝、自校准失败和测试器未覆盖是不同口径，不能合并成候选通过率或诊断命中率。</li>
<li>零诊断只接受快照内明确记录的官方 verified-zero 结果；单项参考检查通过不等于零诊断。</li>
<li>逐案证据已复制到 Pages；这里不依赖会过期的 Actions artifact 或运行 URL。</li>
</ul></section>
${scopeNotesHtml(overlay, rcOverlay)}
${fourSlashNotesHtml(language)}
${(index.gaps ?? []).length ? `<section class="panel" aria-labelledby="gaps-heading"><h2 id="gaps-heading">本次缺失的可选输入</h2><ul>${(index.gaps ?? []).map((gap) => `<li><code>${escapeHtml(gap.artifact)}</code>（TypeScript ${escapeHtml(gap.version)}）：${escapeHtml(gap.reason)}。这不表示 0 条通过；已有旧快照若仍存在会另行保留。</li>`).join("")}</ul></section>` : ""}
${snapshots.length ? `<section aria-labelledby="snapshots-heading"><h2 id="snapshots-heading">已发布快照</h2>${cards}</section>`
    : `<section class="panel" aria-labelledby="snapshots-heading"><h2 id="snapshots-heading">已发布快照</h2><p>尚未发布固定版本官方覆盖快照。发布工作流已接入 staging；数据分支出现有效的 <code>official-coverage/index.json</code> 后，本页会列出快照和逐案下载。</p></section>`}
<p class="note"><a href="./index.json">索引 JSON</a> · <a href="../">返回公开报告目录</a></p>
</main></body></html>
`;
}

function normalizeIndex(index: OfficialCoverageIndex): OfficialCoverageIndex {
  return {
    schemaVersion: OFFICIAL_COVERAGE_SCHEMA_VERSION,
    snapshots: [...index.snapshots].sort((a, b) =>
      SNAPSHOT_ORDER[a.kind] - SNAPSHOT_ORDER[b.kind] || a.version.localeCompare(b.version) || a.id.localeCompare(b.id)),
    gaps: [...index.gaps].sort((a, b) => `${a.kind}:${a.version}`.localeCompare(`${b.kind}:${b.version}`)),
  };
}

/** Newer means a higher producer order; missing producers are never treated as newer. */
export function producerOrder(snapshot: OfficialCoverageSnapshot): { runId: number; runAttempt: number; createdAt: string; headSha: string } | null {
  if (snapshot.producer === null) return null;
  return { runId: snapshot.producer.runId, runAttempt: snapshot.producer.runAttempt,
    createdAt: snapshot.producer.createdAt, headSha: snapshot.producer.headSha };
}

function compareProducer(a: OfficialCoverageSnapshot, b: OfficialCoverageSnapshot): number {
  const left = producerOrder(a);
  const right = producerOrder(b);
  if (left === null || right === null) return 0;
  return left.runId - right.runId || left.runAttempt - right.runAttempt || left.createdAt.localeCompare(right.createdAt);
}

const LOCAL_EVIDENCE_KINDS = new Set<OfficialCoverageKind>(["js-projects-calibration", JS_PROGRAM_CALIBRATION_KIND, TS71_LOCAL_PROGRAM_KIND,
  TS71RC_LOCAL_PROGRAM_KIND, "ts7-cli-rc", "ts7-build-rc", "ts7-watch-rc"]);
/** Fixed local evidence has no producer ID; a rebuild with different bytes is still a replacement. */
function localEvidenceIdentity(snapshot: OfficialCoverageSnapshot): string | null {
  return LOCAL_EVIDENCE_KINDS.has(snapshot.kind) ? snapshot.evidence.sha256 : null;
}

/**
 * Merge a newly built snapshot set into existing public data.
 *
 * - A kind+version can never be replaced by an older producer run.
 * - Snapshots omitted from the new set are preserved (no accidental deletion
 *   when one independent worker is temporarily absent).
 * - Snapshots without producer identity cannot prove order; they are kept but
 *   may not overwrite a producer-identified snapshot of the same kind+version.
 */
export function mergeOfficialCoverage(existing: OfficialCoverageIndex, incoming: OfficialCoverageIndex): OfficialCoverageIndex {
  const merged = new Map<string, OfficialCoverageSnapshot>();
  const gaps = new Map((existing.gaps ?? []).map((gap) => [`${gap.kind}:${gap.version}`, gap]));
  for (const snapshot of existing.snapshots) merged.set(`${snapshot.kind}:${snapshot.version}`, snapshot);
  for (const snapshot of incoming.snapshots) {
    const key = `${snapshot.kind}:${snapshot.version}`;
    gaps.delete(key);
    const current = merged.get(key);
    if (current === undefined) { merged.set(key, snapshot); continue; }
    const order = compareProducer(snapshot, current);
    if (order < 0) fail(`${key} cannot be replaced by an older producer run`);
    if (order === 0 && snapshot.producer === null && current.producer !== null) fail(`${key} cannot be replaced by producer-less evidence`);
    if (snapshot.producer === null && current.producer === null && JSON.stringify(snapshot) !== JSON.stringify(current) &&
        localEvidenceIdentity(snapshot) !== localEvidenceIdentity(current)) {
      fail(`${key} cannot replace different fixed local evidence without explicit review`);
    }
    merged.set(key, snapshot);
  }
  for (const gap of incoming.gaps ?? []) gaps.set(`${gap.kind}:${gap.version}`, gap);
  for (const key of merged.keys()) gaps.delete(key);
  const result = { schemaVersion: OFFICIAL_COVERAGE_SCHEMA_VERSION, snapshots: [...merged.values()],
    gaps: [...gaps.values()].sort((a, b) => `${a.kind}:${a.version}`.localeCompare(`${b.kind}:${b.version}`)) };
  verifySnapshotBindings(result.snapshots);
  return result;
}

function writeSnapshotEvidence(targetDir: string, index: OfficialCoverageIndex,
  incoming: { index: OfficialCoverageIndex; evidence: { file: string; bytes: Buffer }[] },
  existing: OfficialCoverageRead | null): void {
  mkdirSync(join(targetDir, "evidence"), { recursive: true });
  const incomingBytes = new Map(incoming.evidence.map((item) => [item.file, item.bytes]));
  for (const snapshot of index.snapshots) {
    let bytes = incomingBytes.get(snapshot.evidence.file);
    if (bytes === undefined) {
      if (existing === null) fail(`${snapshot.id} has no evidence for the preserved snapshot`);
      const old = existing!.evidence.find((item) => item.file === snapshot.evidence.file);
      if (old === undefined) fail(`${snapshot.id} evidence is absent from both incoming and existing data`);
      bytes = old!.bytes;
    }
    if (bytes.byteLength !== snapshot.evidence.bytes || sha256(bytes) !== snapshot.evidence.sha256) {
      fail(`${snapshot.id} evidence does not match the merged index`);
    }
    writeFileSync(join(targetDir, snapshot.evidence.file), bytes);
  }
  writeFileSync(join(targetDir, "index.json"), json(index));
}

/**
 * Write a merged snapshot set while preserving evidence of snapshots omitted
 * from the incoming producer run. The output must not already exist.
 */
export function writeMergedOfficialCoverage(output: string, incoming: { index: OfficialCoverageIndex;
  evidence: { file: string; bytes: Buffer }[] }, existingDir: string | null): OfficialCoverageIndex {
  if (output === existingDir) fail("merged output must be a fresh directory");
  if (existingDir !== null) {
    const directory = lstatSync(existingDir);
    if (!directory.isDirectory()) fail("previous official coverage must be a regular directory");
  }
  const existing = existingDir === null ? null : readOfficialCoverage(existingDir);
  // Keep the exact existing snapshot objects instead of reserializing them
  // through the current parser. A partial producer must be additive; adding a
  // new kind must not rewrite older snapshots into a newer field shape.
  const merged = mergeOfficialCoverage(existing?.index ?? { schemaVersion: 1, snapshots: [], gaps: [] }, incoming.index);
  const rawExisting = existingDir === null ? null : JSON.parse(readFileSync(join(existingDir, "index.json"), "utf8")) as {
    snapshots?: { kind: string; version: string }[];
  };
  const preserved = new Map((rawExisting?.snapshots ?? []).map((snapshot) => [`${snapshot.kind}:${snapshot.version}`, snapshot]));
  const updates = new Set(incoming.index.snapshots.map(({ kind, version }) => `${kind}:${version}`));
  const index = normalizeIndex({ ...merged, snapshots: merged.snapshots.map((snapshot) => {
    const key = `${snapshot.kind}:${snapshot.version}`;
    return updates.has(key) ? snapshot : (preserved.get(key) ?? snapshot) as typeof snapshot;
  }) });
  const destination = resolve(output);
  const current = lstatSync(destination, { throwIfNoEntry: false });
  if (current !== undefined && (current.isSymbolicLink() || !current.isDirectory())) fail("merged output must be a directory");
  if (current !== undefined && readdirSync(destination).length !== 0) fail("merged output must be empty");
  writeSnapshotEvidence(destination, index, incoming, existing);
  return index;
}

const rcPublicationDir = fileURLToPath(new URL("../config/evidence/ts71rc/publication/", import.meta.url));

function verifyEvidenceBytes(snapshot: OfficialCoverageSnapshot, bytes: Buffer): void {
  if (bytes.byteLength !== snapshot.evidence.bytes || sha256(bytes) !== snapshot.evidence.sha256) {
    fail(`${snapshot.id} staged evidence length or SHA-256 does not match the index`);
  }
}

export function verifyStagedOfficialCoverageEvidence(index: OfficialCoverageIndex, destination: string): void {
  for (const snapshot of index.snapshots) verifyEvidenceBytes(snapshot, readFileSync(join(destination, snapshot.evidence.file)));
}

export function stagePublicOfficialCoverage(data: string, output: string): StageOfficialCoverageResult {
  const sourceDir = join(data, "official-coverage");
  let verified: OfficialCoverageRead = {
    index: { schemaVersion: OFFICIAL_COVERAGE_SCHEMA_VERSION, snapshots: [], gaps: [] }, evidence: [],
  };
  if (existsSync(sourceDir)) {
    const stat = lstatSync(sourceDir);
    if (stat.isSymbolicLink() || !stat.isDirectory()) fail("official-coverage must be a regular directory");
    verified = readOfficialCoverage(sourceDir);
  }
  const rcPublication = readOfficialCoverage(rcPublicationDir);
  const index = normalizeIndex(mergeOfficialCoverage(rcPublication.index, verified.index));
  const publishedEvidence = new Map([...rcPublication.evidence, ...verified.evidence].map((item) => [item.file, item.bytes]));
  const overlay = readPublishedOverlayLedger();
  const rcOverlay = readPublishedRcOverlayLedger();
  const language = readFourSlashPublication();
  const destination = join(output, "official-coverage");
  rmSync(destination, { recursive: true, force: true });
  mkdirSync(join(destination, "evidence"), { recursive: true });
  writeFileSync(join(destination, "index.json"), json(index));
  for (const snapshot of index.snapshots) {
    const bytes = publishedEvidence.get(snapshot.evidence.file)!;
    if (bytes === undefined) fail(`${snapshot.id} has no staged evidence bytes`);
    verifyEvidenceBytes(snapshot, bytes);
    writeFileSync(join(destination, snapshot.evidence.file), bytes);
  }
  verifyStagedOfficialCoverageEvidence(index, destination);
  writeFileSync(join(destination, "index.html"), renderOfficialCoveragePage(index, overlay.summary, language, publicCandidateReports(data), rcOverlay.summary));
  writeFileSync(join(destination, scopeFiles.cli), json(ts71CliScope));
  writeFileSync(join(destination, scopeFiles.program), json(ts71ProgramConfigGaps));
  writeFileSync(join(destination, scopeFiles.overlay), json({ ...overlay.report, publication: overlayPublication }));
  writeFileSync(join(destination, scopeFiles.fourSlashRegistration), gzipFourSlashEvidence(language.registration));
  writeFileSync(join(destination, scopeFiles.fourSlashLocal), gzipFourSlashEvidence(language.localReplay));
  writeFileSync(join(destination, scopeFiles.fourSlashTs71), gzipFourSlashEvidence(language.ts71Reference));
  writeFileSync(join(destination, scopeFiles.rcProgramEmbedded), json(ts71rcProgramConfigGaps));
  writeFileSync(join(destination, scopeFiles.rcProgramContentMapper), json(ts71rcContentMapperGaps));
  writeFileSync(join(destination, scopeFiles.rcProgramCheckOrder), json(ts71rcCheckOrderGaps));
  writeFileSync(join(destination, scopeFiles.rcOverlay), json({ ...rcOverlay.report, publication: rcOverlayPublication }));
  const rcCli = index.snapshots.find((snapshot) => snapshot.kind === "ts7-cli-rc");
  if (rcCli !== undefined) {
    const bytes = publishedEvidence.get(rcCli.evidence.file)!;
    const rows = gunzipSync(bytes, { maxOutputLength: MAX_UNCOMPRESSED_BYTES }).toString("utf8").trimEnd().split("\n")
      .map((line) => JSON.parse(line) as Row);
    writeFileSync(join(destination, scopeFiles.rcCliDispositions), json({
      schema: "tsc-compa-public-cli-dispositions", version: 1, runnerCommit: rcCli.source.commit,
      dispositionsSha256: rcCli.cliLayers!.dispositionsSha256, detailsSha256: rcCli.cliLayers!.detailsSha256,
      categories: rcCli.categories, cases: rows,
    }));
  }
  copyFileSync(new URL("../config/evidence/ts71rc/build-watch/watch-exact-phases.json.gz", import.meta.url), join(destination, scopeFiles.rcWatchReference));
  copyFileSync(new URL("../config/evidence/ts71rc/build-watch/watch-startup.json", import.meta.url), join(destination, scopeFiles.rcWatchStartup));
  writeFileSync(join(destination, scopeFiles.fourSlashTs71Rc), gzipFourSlashEvidence(language.ts71rcReference));
  writeFileSync(join(destination, scopeFiles.fourSlashTs71RcLsp), json(language.ts71rcLsp));
  return {
    snapshots: index.snapshots.length,
    records: index.snapshots.reduce((total, snapshot) => total + snapshot.evidence.records, 0),
  };
}

export function officialCoverageOutcomeLines(index: OfficialCoverageIndex): string[] {
  return index.snapshots.filter((snapshot) => isProgramKind(snapshot.kind) || isRcRunnerKind(snapshot.kind)).map((snapshot) => {
    const total = numericCount(snapshot, "plannedInstances");
    return `- TypeScript ${snapshot.version} · ${snapshot.id}：计划 ${total.toLocaleString("zh-CN")}，已比较 ${numericCount(snapshot, "comparedInstances").toLocaleString("zh-CN")}，未覆盖 ${numericCount(snapshot, "uncoveredInstances").toLocaleString("zh-CN")}，崩溃 ${numericCount(snapshot, "crashedInstances")}，超时 ${numericCount(snapshot, "timedOutInstances")}。`;
  });
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args[0] === "merge" && args.length === 4) {
    const [, incoming, current, output] = args as [string, string, string, string];
    const currentDir = join(current, "official-coverage");
    const incomingData = readOfficialCoverage(join(incoming, "official-coverage"));
    const merged = writeMergedOfficialCoverage(output, incomingData,
      lstatSync(currentDir, { throwIfNoEntry: false }) === undefined ? null : currentDir);
    console.log(`已核对 ${merged.snapshots.length} 个公开覆盖快照`);
    process.exit(0);
  }
  const [data, output] = args;
  if (!data || !output || process.argv.length !== 4) {
    throw new Error("Expected stage-public-reports-official <data-checkout> <site-root>");
  }
  const result = stagePublicOfficialCoverage(data, output);
  const currentIndex = JSON.parse(readFileSync(join(output, "official-coverage", "index.json"), "utf8")) as OfficialCoverageIndex;
  const outcomeLines = officialCoverageOutcomeLines(currentIndex);
  const summary = [
    "### 固定版本官方覆盖证据 staging",
    "",
    result.snapshots === 0
      ? "数据分支尚无 `official-coverage/index.json`；已发布可验证的空白索引，未引用 Actions artifact。"
      : `已暂存 ${result.snapshots} 个快照、${result.records} 条逐案证据；未执行 producer、候选或 Go 构建。`,
    ...outcomeLines,
    "",
  ].join("\n");
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  console.log(summary);
}
