import { createHash } from "node:crypto";
import { canonicalJson } from "../src/official-js-program.ts";

// The 5.9/6.0 compiler/conformance evidence has two origins: a historical full
// batch and a bounded re-check of that batch's gaps under a later harness. They
// are never merged into a claim of one same-commit full run.
export const JS_PROGRAM_CALIBRATION_KIND = "js-program-calibration";
export const JS_PROGRAM_CALIBRATION_SOURCE = "local-js-program-replay";

export interface JsProgramCalibrationHistoricalPin {
  commit: string;
  batch: string;
  shards: number;
  inventorySha256: string;
  runnerSha256: string;
  compilerSha256: string;
  compared: number;
  gaps: number;
  receiptProjectionSha256: string;
  detailsProjectionSha256: string;
}
export interface JsProgramCalibrationSupplementPin {
  commit: string;
  inventorySha256: string;
  runnerSha256: string;
  compilerSha256: string;
  compared: number;
  gaps: 0;
  evidenceProjectionSha256: string;
  detailsProjectionSha256: string;
}
export interface JsProgramCalibrationPin {
  instances: number;
  inventorySha256: string;
  idsSha256: string;
  historical: JsProgramCalibrationHistoricalPin;
  supplement: JsProgramCalibrationSupplementPin;
  rowsSha256: string;
}

export const JS_PROGRAM_CALIBRATION_PINS: Record<"5.9.3" | "6.0.3", JsProgramCalibrationPin> = {
  "5.9.3": {
    instances: 13737,
    inventorySha256: "c1093111784424be28de7b88e787ede84d3b7606dc606f73a8b06521d75e7e64",
    idsSha256: "442de03cf81e664501134a41bd953075e78d6f7ea272ffcc24bcd71a0dee7cfa",
    historical: {
      commit: "f1ce26fac0c36f3cb476ff0b04d87982daf54db6",
      batch: "8b4e1c5e8c7e5c7d697591be56c813867336ffbfe2c82ac330c186111ab0f494",
      shards: 280,
      inventorySha256: "b2380d3d29c195f5229bc46ebe4c0c63f5528a5f074466a3653d122a63a4c0b6",
      runnerSha256: "92ae18d1f98e800faca8a79e13e257809b02258fe0495237dc33a309b04d61ca",
      compilerSha256: "3ae902c92cc44dace175c0e69e13a4b0899f6983c6121d76b9ab8dd5795e7675",
      compared: 13620,
      gaps: 117,
      receiptProjectionSha256: "fd6c2bfbf8f120957a660b7070028f4d8458093721d44a51eb13f1bff89eddbd",
      detailsProjectionSha256: "1cd6d23bb8e9c62fd9073c3c33476e6fd720cbabfae077261479153aa38e1cc6",
    },
    supplement: {
      commit: "72685667f2ef01f0c71d8137f3756365b9dd0ea4",
      inventorySha256: "b2380d3d29c195f5229bc46ebe4c0c63f5528a5f074466a3653d122a63a4c0b6",
      runnerSha256: "92ae18d1f98e800faca8a79e13e257809b02258fe0495237dc33a309b04d61ca",
      compilerSha256: "3ae902c92cc44dace175c0e69e13a4b0899f6983c6121d76b9ab8dd5795e7675",
      compared: 117,
      gaps: 0,
      evidenceProjectionSha256: "74f36b17ee1b00af1d31a297cc64e6df8530a6c8fb211e5792fc6ce66cefb14a",
      detailsProjectionSha256: "9d934b4250cfb65d115479a01887d3787d5aa39cb50223774e34811598b31af4",
    },
    rowsSha256: "69945389cd22451988aa4cdbe0993fcc91a9979f6202c6e82ec7afffd08dda8b",
  },
  "6.0.3": {
    instances: 14973,
    inventorySha256: "02fda36ab3f261ac09e3c652cc5da2fdfb80afd0732953517f045b2f093f79b7",
    idsSha256: "581d3b37408aa1ca1e59f2c91f4d3eef1a06cd76bba053f3de8d4bcf061b8848",
    historical: {
      commit: "f1ce26fac0c36f3cb476ff0b04d87982daf54db6",
      batch: "fcc40570dde60af22b43bd943ef8be976a02ffa1c3fa10b13ea526793cdd3ac2",
      shards: 300,
      inventorySha256: "76b67e9e61e198f811291cb1a971a543b2341b5b664f7501c0adc5eeed5dbff3",
      runnerSha256: "5f599342d964cb22e339f12f0d5f6310f7eb819646d44ab9ddbeeadb6aa890a1",
      compilerSha256: "569177652966bd528c319171c7dd22860dbf72bde116cbc4f644f1d02bb12e39",
      compared: 14950,
      gaps: 23,
      receiptProjectionSha256: "af52e31f5bd0de9f4443d9ddb10ae4bdb703667e877c91b018c987cffe843d99",
      detailsProjectionSha256: "625df5e081ceea4af73e8a11a90ebdf124c47d0dfef26bc654dcfaf24c73cb48",
    },
    supplement: {
      commit: "72685667f2ef01f0c71d8137f3756365b9dd0ea4",
      inventorySha256: "76b67e9e61e198f811291cb1a971a543b2341b5b664f7501c0adc5eeed5dbff3",
      runnerSha256: "5f599342d964cb22e339f12f0d5f6310f7eb819646d44ab9ddbeeadb6aa890a1",
      compilerSha256: "569177652966bd528c319171c7dd22860dbf72bde116cbc4f644f1d02bb12e39",
      compared: 23,
      gaps: 0,
      evidenceProjectionSha256: "903944c516b24244d6ec7694d6cd04e6b4ccd73f6c3e1e77fcedaec863e1b497",
      detailsProjectionSha256: "5b33e82d7e6243fc7a76f8f158e02dc47b2ae4826269117e68861fe960b5fa5f",
    },
    rowsSha256: "4e65b62c02efc1448ea87b2eef929955602aaa4ce4d44a8d13812a16e86bd24b",
  },
};
export type JsProgramCalibrationVersion = keyof typeof JS_PROGRAM_CALIBRATION_PINS;

export type JsProgramCalibrationOrigin =
  | { kind: "historical"; batch: string; shard: string; receiptSha256: string }
  | { kind: "supplement"; commit: string; captureSha256: string; detailsSha256: string };
export interface JsProgramCalibrationRow {
  id: string;
  origin: JsProgramCalibrationOrigin;
  coverage: { result: "compared"; restored: true; executed: true };
  verdict: "pass" | "fail";
}
export interface JsProgramCalibrationEvidence {
  inventorySha256: string;
  idsSha256: string;
  historical: JsProgramCalibrationHistoricalPin;
  supplement: JsProgramCalibrationSupplementPin;
  rowsSha256: string;
}

export function jsProgramCalibrationRowsSha256(rows: readonly JsProgramCalibrationRow[]): string {
  const projection = [...rows].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0).map(({ id, origin, coverage, verdict }) =>
    origin.kind === "historical"
      ? [id, "historical", origin.batch, origin.shard, origin.receiptSha256, coverage.result, coverage.restored, coverage.executed, verdict]
      : [id, "supplement", origin.commit, origin.captureSha256, origin.detailsSha256, coverage.result, coverage.restored, coverage.executed, verdict]);
  return createHash("sha256").update(canonicalJson(projection)).digest("hex");
}
export function jsProgramCalibrationDetailsSha256(rows: readonly { id: string; coverage: Record<string, unknown>; verdict: unknown }[]): string {
  const projection = [...rows].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0).map(({ id, coverage, verdict }) =>
    [id, coverage.result, coverage.restored, coverage.executed, coverage.stage ?? null, coverage.reason ?? null, verdict ?? null]);
  return createHash("sha256").update(JSON.stringify(projection)).digest("hex");
}
export function jsProgramCalibrationOriginListSha256(entries: readonly (readonly string[])[]): string {
  return createHash("sha256").update(canonicalJson([...entries].sort((a, b) => a.join("\u0000") < b.join("\u0000") ? -1 : 1))).digest("hex");
}
