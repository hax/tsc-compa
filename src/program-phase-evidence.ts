import { basename, posix } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { ApiDiagnosticResponse, ApiFormatHost } from "./adapters/ts7-api.ts";
import { formatBlock, mapDiagnostic } from "./adapters/project-async.ts";
import { officialDiagnosticCollectionPlan } from "./official-harness-conditions.ts";
import { sortApiDiagnostics, type OfficialProgramDiagnosticResult } from "./official-program.ts";
import { programReceiptHash } from "./program-receipt.ts";
import { sha256 } from "./provenance.ts";
import type { CaseOutcome, Diagnostic, ProgramGroupReceipt, ProgramRawDiagnosticReceipt } from "./types.ts";

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const HASH = /^[a-f0-9]{64}$/;

/**
 * Keep raw responses once per case, including duplicate/order information via
 * indices. An exact selected response already lives in actual[].raw; referencing
 * it avoids copying sourceLines/message chains yet again into both passes.
 * These are consistency receipts, not signatures from a trusted checker.
 */
export function programPhaseEvidence(
  evidence: OfficialProgramDiagnosticResult<ApiDiagnosticResponse>,
  actual: readonly Diagnostic[],
  knownLibraries: readonly string[] = [],
): Pick<NonNullable<CaseOutcome["programEvidence"]>, "pre" | "post" | "rawDiagnostics" | "sdkLibraryFiles" | "postEmit"> {
  const rawDiagnostics: ProgramRawDiagnosticReceipt[] = [];
  const interned = new Map<string, number>();
  const actualRaw = new Map(actual.flatMap((diagnostic, index) =>
    diagnostic.raw === undefined ? [] : [[programReceiptHash(diagnostic.raw), index] as const]));
  const libraryReferences = new Set<string>();
  const visit = (diagnostic: ApiDiagnosticResponse): void => {
    if (diagnostic.fileName !== undefined && knownLibraries.includes(diagnostic.fileName)) libraryReferences.add(diagnostic.fileName);
    if (diagnostic.fileName?.startsWith("bundled:///libs/")) {
      for (const library of knownLibraries) if (basename(library) === diagnostic.fileName.slice("bundled:///libs/".length)) libraryReferences.add(library);
    }
    diagnostic.messageChain?.forEach(visit);
    diagnostic.relatedInformation?.forEach(visit);
  };
  const intern = (diagnostic: ApiDiagnosticResponse): number => {
    visit(diagnostic);
    const hash = programReceiptHash(diagnostic);
    const existing = interned.get(hash);
    if (existing !== undefined) return existing;
    const index = rawDiagnostics.length;
    const actualIndex = actualRaw.get(hash);
    rawDiagnostics.push(actualIndex === undefined ? { diagnostic: structuredClone(diagnostic) } : { actualIndex });
    interned.set(hash, index);
    return index;
  };
  const group = ({ group, diagnostics }: { group: string; diagnostics: readonly ApiDiagnosticResponse[] }): ProgramGroupReceipt => ({
    group, count: diagnostics.length, sha256: programReceiptHash(diagnostics), diagnosticIndices: diagnostics.map(intern),
  });
  const pre = evidence.pre.groups.map(group);
  const post = evidence.post.groups.map(group);
  const emit = evidence.post.emitResult;
  const emitDiagnostics = isObject(emit) && Array.isArray(emit.diagnostics) ? emit.diagnostics as ApiDiagnosticResponse[] : [];
  const postEmit = { completed: true as const,
    ...(isObject(emit) && Array.isArray(emit.diagnostics) && typeof emit.emitSkipped === "boolean" ? { emitSkipped: emit.emitSkipped } : {}),
    count: emitDiagnostics.length, sha256: programReceiptHash(emitDiagnostics), diagnosticIndices: emitDiagnostics.map(intern) };
  return { pre, post, rawDiagnostics, sdkLibraryFiles: [...libraryReferences].sort(), postEmit };
}

/** SDK JSON responses, including recursively nested messages and related info. */
function isApiDiagnostic(value: unknown): value is ApiDiagnosticResponse {
  if (!isObject(value) || !Number.isSafeInteger(value.code) || (value.code as number) <= 0 ||
      !Number.isSafeInteger(value.category) || (value.category as number) < 0 || (value.category as number) > 3 ||
      !Number.isSafeInteger(value.pos) || !Number.isSafeInteger(value.end) || typeof value.text !== "string" ||
      (value.fileName !== undefined && typeof value.fileName !== "string") ||
      (value.source !== undefined && typeof value.source !== "string") ||
      [value.reportsUnnecessary, value.reportsDeprecated].some((flag) => flag !== undefined && typeof flag !== "boolean")) return false;
  for (const position of [value.startPosition, value.endPosition]) {
    if (position !== undefined && (!isObject(position) || !Number.isSafeInteger(position.line) ||
        !Number.isSafeInteger(position.character) || (position.line as number) < 0 || (position.character as number) < 0)) return false;
  }
  return [value.messageChain, value.relatedInformation].every((children) =>
    children === undefined || Array.isArray(children) && children.every(isApiDiagnostic));
}

/** Equivalent to the pinned SDK's non-pretty formatDiagnostics (no context). */
function formatSdkDiagnostics(diagnostics: readonly ApiDiagnosticResponse[], host: ApiFormatHost): string {
  const newline = host.getNewLine();
  const message = (d: ApiDiagnosticResponse, depth = 0): string =>
    `${depth ? newline + "  ".repeat(depth) : ""}${d.text}` + (d.messageChain?.map((child) => message(child, depth + 1)).join("") ?? "");
  return diagnostics.map((d) => {
    const file = d.fileName === undefined ? "" : posix.isAbsolute(d.fileName)
      ? posix.relative(host.getCurrentDirectory(), d.fileName) : d.fileName;
    const location = file && d.startPosition ? `${file}(${d.startPosition.line + 1},${d.startPosition.character + 1}): ` : "";
    return `${location}${["warning", "error", "suggestion", "message"][d.category]} ${d.source || "TS"}${d.code}: ${message(d)}${newline}`;
  }).join("");
}

/**
 * Rebuild the candidate result from retained SDK groups, not normalized
 * row.actual fields or self-reported distinct counts. The caller separately verifies the official
 * reference and actual snapshot/VFS receipts. SDK library paths here are only
 * normalization context, not proof of mounted file contents.
 */
export function verifyProgramPhaseEvidence(
  proof: unknown,
  actual: readonly Diagnostic[],
  actualOutput: string,
  options: { emitDeclarations: boolean; captureSuggestions: boolean; projectFiles?: readonly string[] },
): void {
  if (!isObject(proof) || !Array.isArray(proof.rawDiagnostics) || !Array.isArray(proof.sdkLibraryFiles)) {
    throw new Error("lacks a complete Program diagnostic receipt with retained SDK responses");
  }
  const libraries = proof.sdkLibraryFiles;
  if (libraries.some((file) => typeof file !== "string" || !posix.isAbsolute(file) ||
      !/^lib(?:\.[a-z0-9._-]+)?\.d\.ts$/i.test(posix.basename(file)) ||
      options.projectFiles?.some((path) => posix.resolve("/", path) === file)) || new Set(libraries).size !== libraries.length) {
    throw new Error("invalid Program SDK library normalization context");
  }
  const pool = proof.rawDiagnostics.map((value) => {
    if (!isObject(value)) throw new Error("invalid Program SDK response table entry");
    let diagnostic: unknown;
    if (Object.keys(value).length === 1 && Object.hasOwn(value, "actualIndex")) {
      const index = value.actualIndex;
      if (!Number.isSafeInteger(index) || (index as number) < 0 || (index as number) >= actual.length) throw new Error("invalid Program actual raw reference");
      diagnostic = actual[index as number]!.raw;
    } else if (Object.keys(value).length === 1 && Object.hasOwn(value, "diagnostic")) diagnostic = value.diagnostic;
    else throw new Error("invalid Program SDK response table entry");
    if (!isApiDiagnostic(diagnostic)) throw new Error("invalid retained Program SDK diagnostic");
    return diagnostic;
  });
  const usedIndices = new Set<number>();
  const groupDiagnostics = (value: unknown, label: string): ApiDiagnosticResponse[] => {
    if (!isObject(value) || !Number.isSafeInteger(value.count) || (value.count as number) < 0 ||
        typeof value.sha256 !== "string" || !HASH.test(value.sha256) || !Array.isArray(value.diagnosticIndices) || value.count !== value.diagnosticIndices.length) {
      throw new Error(`incomplete ${label} Program diagnostic groups`);
    }
    const diagnostics = value.diagnosticIndices.map((index) => {
      if (!Number.isSafeInteger(index) || index < 0 || index >= pool.length) throw new Error(`invalid ${label} Program diagnostic index`);
      usedIndices.add(index);
      return pool[index]!;
    });
    if (programReceiptHash(diagnostics) !== value.sha256) throw new Error(`${label} Program diagnostic group hash contradicts retained SDK responses`);
    return diagnostics;
  };
  const plan = officialDiagnosticCollectionPlan(options);
  const prePost = (["pre", "post"] as const).map((field, passIndex) => {
    const groups = proof[field];
    const expectedGroups = plan.passes[passIndex]!.groups;
    if (!Array.isArray(groups) || groups.length !== expectedGroups.length || groups.some((group, index) =>
        !isObject(group) || group.group !== expectedGroups[index])) throw new Error(`incomplete ${field} Program diagnostic groups`);
    return sortApiDiagnostics(groups.flatMap((group) => groupDiagnostics(group, field)));
  });
  if (!isObject(proof.postEmit) || proof.postEmit.completed !== true || typeof proof.postEmit.emitSkipped !== "boolean") {
    throw new Error("lacks the completed post Program Emit response");
  }
  // Emit diagnostics are kept for evidence; compileFilesWithHost does not append
  // them to its explicitly queried diagnostic groups.
  groupDiagnostics(proof.postEmit, "post Emit");
  if (usedIndices.size !== pool.length) throw new Error("Program SDK response table contains unused evidence");
  const [pre, post] = prePost as [ApiDiagnosticResponse[], ApiDiagnosticResponse[]];
  const selectedPass = post.length <= pre.length ? "post-emit" : "pre-emit";
  if (proof.preDistinct !== pre.length || proof.postDistinct !== post.length || proof.selected !== selectedPass) {
    throw new Error("Program distinct counts or selected pass contradict retained diagnostic groups");
  }
  if (pre.length !== post.length) throw new Error("Program count mismatch cannot support a compared result without the official ad-hoc diagnostic");
  const host: ApiFormatHost = { getCurrentDirectory: () => "/", getCanonicalFileName: (file) => file, getNewLine: () => "\n" };
  const rebuilt = (selectedPass === "post-emit" ? post : pre).map((d) => ({
    ...mapDiagnostic(d, "/", d, libraries as string[]), fullText: formatBlock(d, "/", formatSdkDiagnostics, host),
  }));
  if (!isDeepStrictEqual(actual, rebuilt) || actualOutput !== rebuilt.map((d) => d.fullText).join("\n") ||
      proof.diagnosticsSha256 !== sha256(JSON.stringify(rebuilt))) {
    throw new Error("final Program diagnostics or output contradict retained SDK phase evidence");
  }
}
