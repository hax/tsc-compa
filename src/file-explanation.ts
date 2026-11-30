import { createHash } from "node:crypto";
import type { FileExplanationEvidence, FileExplanationComparison } from "./types.ts";

export function fileExplanationSha256(evidence: FileExplanationEvidence): string {
  return createHash("sha256").update(JSON.stringify(evidence.files.map(({ file, reasons }) => [file, reasons]))).digest("hex");
}

/** Compare file identities, inclusion reasons and their order across both sides. */
export function compareFileExplanation(official: FileExplanationEvidence, candidate: FileExplanationEvidence):
  { status: "equal" } | { status: "different"; reason: string } {
  const left = fileExplanationSha256(official), right = fileExplanationSha256(candidate);
  return left === right ? { status: "equal" } : { status: "different", reason: `${left} -> ${right}` };
}

export function fileExplanationComparison(official: FileExplanationEvidence | null, candidate: FileExplanationEvidence | null): FileExplanationComparison {
  if (official === null || candidate === null) {
    return { status: "uncovered", official, candidate, reason: "官方或候选没有可核实的 --explainFiles 文件解释证据" };
  }
  const compared = compareFileExplanation(official, candidate);
  return compared.status === "equal"
    ? { status: "equal", official, candidate }
    : { status: "different", official, candidate, reason: compared.reason };
}
