import { isDeepStrictEqual } from "node:util";
import type { OfficialJsProgramDiagnostic, OfficialJsProgramInput } from "./official-js-program.ts";
import type { Verdict } from "./comparison.ts";
import type { MessageChain } from "./types.ts";

export interface JsPhaseDiagnostic extends OfficialJsProgramDiagnostic {
  messageChain: MessageChain | null;
  attributes: Record<string, unknown>;
  canonicalHead?: { code: number; message: string };
  related: JsPhaseDiagnostic[];
}

interface FileHash { file: string; sha256: string }
interface ProgramFileHash extends FileHash { redirect?: { target: string; ownFile: string; ownSha256: string } }
interface JsPhasePass {
  name: "pre" | "post";
  cwd: string;
  roots: string[];
  traceResolution: boolean | null;
  options: Record<string, unknown>;
  declarations: boolean;
  defaultLib: string;
  configSource?: FileHash;
  sources: ProgramFileHash[];
  groups: { name: string; diagnostics: JsPhaseDiagnostic[] }[];
  sorted: JsPhaseDiagnostic[];
  diagnostics: JsPhaseDiagnostic[];
  emit?: { skipped: boolean; diagnostics: JsPhaseDiagnostic[]; files: FileHash[] };
}

export interface JsPhasesObserved {
  status: "observed";
  version: 1;
  captureSuggestions: boolean;
  events: string[];
  pre: JsPhasePass | null;
  post: JsPhasePass;
  selection: "post" | "pre-plus-note" | "post-plus-note";
  diagnostics: JsPhaseDiagnostic[];
}

export type JsPhaseEvidence = JsPhasesObserved | { status: "uncovered"; reason: string };

function requireEvidence(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

/** The old baseline contract is flattened; phase evidence retains the structure separately. */
function baselineShape(d: JsPhaseDiagnostic): OfficialJsProgramDiagnostic {
  const item = ({ file, start, length, code, category, message }: JsPhaseDiagnostic) => ({ file, start, length, code, category, message });
  return { ...item(d), related: d.related.map(item) };
}

const sha = /^[0-9a-f]{64}$/;
const natural = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0;
function fileHashes(value: FileHash[]) {
  requireEvidence(Array.isArray(value) && value.every((item) => typeof item.file === "string" && sha.test(item.sha256)), "invalid phase file hashes");
}
function strings(value: unknown): value is string[] { return Array.isArray(value) && value.every((s) => typeof s === "string"); }
function validateChain(value: MessageChain): void {
  requireEvidence(typeof value.text === "string" && natural(value.code) && natural(value.category), "invalid diagnostic message chain");
  if (value.children !== undefined) { requireEvidence(Array.isArray(value.children), "invalid diagnostic chain children"); value.children.forEach(validateChain); }
}
function validateDiagnostics(items: JsPhaseDiagnostic[], allowNote = false): void {
  requireEvidence(Array.isArray(items), "missing phase diagnostics");
  for (const d of items) {
    requireEvidence((natural(d.code) || (allowNote && d.code === -1 && d.category === 1 && d.file === null)) &&
      natural(d.category) && d.category <= 3 && (d.file === null || typeof d.file === "string") &&
      (d.start === null || natural(d.start)) && (d.length === null || natural(d.length)) && typeof d.message === "string" &&
      d.attributes !== null && typeof d.attributes === "object" && !Array.isArray(d.attributes), "invalid phase diagnostic");
    if (d.messageChain !== null) validateChain(d.messageChain);
    if (d.canonicalHead !== undefined) requireEvidence(natural(d.canonicalHead.code) &&
      typeof d.canonicalHead.message === "string", "invalid canonical diagnostic head");
    validateDiagnostics(d.related, allowNote && d.code === -1);
  }
}

function validatePass(pass: JsPhasePass, name: "pre" | "post", suggestions: boolean) {
  requireEvidence(pass.name === name && typeof pass.cwd === "string" && strings(pass.roots) &&
    typeof pass.defaultLib === "string" && (pass.traceResolution === null || typeof pass.traceResolution === "boolean") &&
    typeof pass.declarations === "boolean" && pass.options !== null && typeof pass.options === "object" &&
    !Array.isArray(pass.options) && pass.traceResolution === (pass.options.traceResolution ?? null), `invalid ${name} phase metadata`);
  if (name === "pre") requireEvidence(pass.traceResolution === false && pass.emit === undefined, "invalid pre-emit phase");
  else {
    requireEvidence(pass.emit && typeof pass.emit.skipped === "boolean", "missing post-Program emit");
    validateDiagnostics(pass.emit.diagnostics);
    fileHashes(pass.emit.files);
  }
  fileHashes(pass.sources);
  for (const source of pass.sources) {
    const redirect = source.redirect;
    if (redirect === undefined) continue;
    requireEvidence(redirect !== null && typeof redirect.target === "string" && typeof redirect.ownFile === "string" &&
      redirect.target !== source.file && sha.test(redirect.ownSha256) &&
      pass.sources.some((target) => target.file === redirect.target && target.redirect === undefined && target.sha256 === source.sha256),
    "invalid phase package redirection");
  }
  if (pass.configSource !== undefined) fileHashes([pass.configSource]);
  const plan = ["config", "options", "syntactic", "global", "semantic", ...(pass.declarations ? ["declaration"] : []),
    ...(suggestions ? ["suggestion"] : [])];
  requireEvidence(isDeepStrictEqual(pass.groups.map(({ name }) => name), plan), `invalid ${name} diagnostic group order`);
  for (const group of pass.groups) validateDiagnostics(group.diagnostics);
  validateDiagnostics(pass.sorted);
  validateDiagnostics(pass.diagnostics);
  // JS deduplication keys on file/span and canonical code/head text (not
  // full chains, related information, or attributes). A surviving diagnostic
  // must still be an actual native group member, not a synthetic replacement.
  const key = (d: JsPhaseDiagnostic) => JSON.stringify([d.file, d.start, d.length,
    d.canonicalHead?.code ?? d.code, d.canonicalHead?.message ?? d.messageChain?.text ?? d.message]);
  const beforeSort = pass.groups.flatMap((g) => g.name === "suggestion" ? [] : g.diagnostics);
  const members = new Map<string, JsPhaseDiagnostic[]>();
  for (const d of beforeSort) {
    const k = key(d), list = members.get(k) ?? [];
    list.push(d);
    members.set(k, list);
  }
  for (const d of pass.sorted) {
    const membersWithKey = members.get(key(d));
    requireEvidence(membersWithKey?.some((item) => isDeepStrictEqual(item, d)), `${name} sorted diagnostics contradict group membership`);
    members.delete(key(d));
  }
  requireEvidence(members.size === 0, `${name} diagnostic lost during collection`);
  const suggestionsObserved = suggestions ? pass.groups.at(-1)!.diagnostics : [];
  requireEvidence(isDeepStrictEqual(pass.diagnostics, [...pass.sorted, ...suggestionsObserved]), `inconsistent ${name} suggestion append`);
}

export function validateJsPhaseTrace(value: unknown): JsPhasesObserved {
  const trace = value as JsPhasesObserved;
  requireEvidence(trace?.status === "observed" && trace.version === 1 && typeof trace.captureSuggestions === "boolean", "missing JS phase observation");
  const order = [...(trace.pre === null ? [] : ["pre", "pre-diagnostics"]), "post", "emit", "post-diagnostics"];
  requireEvidence(isDeepStrictEqual(trace.events, order), "wrong Program/emit/diagnostic order");
  if (trace.pre !== null) validatePass(trace.pre, "pre", trace.captureSuggestions);
  validatePass(trace.post, "post", trace.captureSuggestions);
  if (trace.pre !== null) requireEvidence(isDeepStrictEqual(trace.pre.options, { ...trace.post.options, traceResolution: false }),
    "pre/post options differ beyond traceResolution");
  validateDiagnostics(trace.diagnostics, true);
  const a = trace.pre?.diagnostics;
  const b = trace.post.diagnostics;
  const choice = a === undefined || a.length === b.length ? "post" : a.length < b.length ? "pre-plus-note" : "post-plus-note";
  requireEvidence(trace.selection === choice, "wrong old-JS diagnostic selection");
  const selected = choice === "pre-plus-note" ? a! : b;
  requireEvidence(isDeepStrictEqual(trace.diagnostics.slice(0, selected.length), selected), "selected diagnostics contradict the recorded pass");
  const note = trace.diagnostics[selected.length];
  if (choice === "post") requireEvidence(note === undefined, "unexpected TS-1 selection note");
  else {
    requireEvidence(trace.diagnostics.length === selected.length + 1 && note?.code === -1 && note.start === null && note.length === null &&
      note.message.startsWith(`Pre-emit (${a!.length}) and post-emit (${b.length}) diagnostic counts do not match!`) &&
      note.related[0]?.code === -1 && note.related[0].file === null && note.related[0].start === null && note.related[0].length === null &&
      note.related[0].message === "The excess diagnostics are:", "missing or invalid TS-1 selection note");
    const longer = choice === "pre-plus-note" ? b : a!;
    // The runner appends the longer pass's excess in its native diagnostic
    // order. Membership is checked without using the append as a verdict.
    let cursor = 0;
    for (const extra of note.related.slice(1)) {
      requireEvidence(extra.code >= 0, "non-compiler diagnostic in the TS-1 excess list");
      const index = longer.findIndex((d, i) => i >= cursor && isDeepStrictEqual(d, extra));
      requireEvidence(index >= 0, "TS-1 excess is not a member of the longer pass");
      cursor = index + 1;
    }
    // Reference membership in the official baseline is also checked by
    // officialJsPhaseEvidence. Compare complete pre/post lists independently;
    // the synthetic note cannot hide a real diagnostic missing in either pass.
  }
  return trace;
}

/** A difference in either of the official checks cannot be hidden by the shorter selected list. */
export function combinedJsPhaseVerdict(selected: Verdict, pre: Verdict | undefined, post: Verdict): Verdict {
  const verdicts = pre === undefined ? [selected, post] : [selected, pre, post];
  return verdicts.includes("fail") ? "fail" : verdicts.includes("unknown") ? "unknown" : "pass";
}

/** Invalid optional phase data never discards a verified input or reference. */
export function officialJsPhaseEvidence(value: unknown, input: Pick<OfficialJsProgramInput,
  "vfsCwd" | "programRoots" | "options" | "reference">): JsPhaseEvidence {
  if (value === undefined) return { status: "uncovered", reason: "official capture has no diagnostic stage evidence" };
  if (value !== null && typeof value === "object" && "status" in value && value.status === "uncovered" &&
      "reason" in value && typeof value.reason === "string" && value.reason.trim()) return { status: "uncovered", reason: value.reason };
  try {
    const trace = validateJsPhaseTrace(value);
    const skipPre = input.programRoots.length >= 100 || !!input.options.effective.skipLibCheck && !!input.options.effective.declaration;
    requireEvidence((trace.pre === null) === skipPre && trace.captureSuggestions === (input.options.harness.captureSuggestions === "true"),
      "observed branches disagree with the official invocation");
    for (const pass of [trace.pre, trace.post]) if (pass) {
      requireEvidence(pass.cwd === input.vfsCwd && isDeepStrictEqual(pass.roots, input.programRoots), "phase cwd/roots disagree with the official input");
      requireEvidence(pass.declarations === (!!input.options.effective.declaration || !!input.options.effective.composite),
        "phase declaration diagnostics disagree with the official input");
    }
    const config = input.options.configFile;
    if (input.options.configInput !== undefined) for (const pass of [trace.pre, trace.post]) if (pass) {
      requireEvidence(config !== null && pass.configSource?.file === config.fileName && pass.configSource.sha256 === config.sha256,
        "phase config source differs from the original parsed config");
    }
    requireEvidence(isDeepStrictEqual(trace.post.options, input.options.effective), "phase options disagree with the observed Program options");
    requireEvidence(isDeepStrictEqual(trace.diagnostics.map(baselineShape), input.reference.diagnostics), "selected diagnostics disagree with the actual baseline input");
    return trace;
  } catch (error) { return { status: "uncovered", reason: `invalid official diagnostic phases: ${String(error)}` }; }
}
