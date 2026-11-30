import { createHash } from "node:crypto";

// These locks identify two previously verified local runs, not a CI producer.
// Capture and replay hashes cover the original files. The projection is pinned
// independently from the exact reports, not from the generated Pages files:
// reconcile official IDs and captured reference.items against replay.expected,
// compare actual diagnostics, then hash the sorted coverage/verdict tuples.
export const JS_PROJECT_CALIBRATION_SOURCE = "local-projectrunner-replay";
export const JS_PROJECT_CALIBRATION_PINS = {
  "5.9.3": { instances: 634, idsSha256: "698bbd4afcf3690013ca7b483b7e055b8aedbed22f5e36c95801a792d2d86652",
    runnerSha256: "92ae18d1f98e800faca8a79e13e257809b02258fe0495237dc33a309b04d61ca",
    compilerSha256: "3ae902c92cc44dace175c0e69e13a4b0899f6983c6121d76b9ab8dd5795e7675",
    captureSha256: "f0dd134d16ae30592cc5bfbfda6a2b91d64a0601e117aaff661df7a1e4d69b22",
    replaySha256: "435d74349ade4c8ee79a5cf5da4047c57aa7234a5f5ec76b95ec0ce4c0bb1dea",
    projectionSha256: "6d4c28b2d78306e6a8152b397c32d407ecb0e7e39214c504fb644659dc06f5e3" },
  "6.0.3": { instances: 632, idsSha256: "93c945d91a31e2f7507adaed43cb747779105014bc10ccfac995ec03677fbdba",
    runnerSha256: "5f599342d964cb22e339f12f0d5f6310f7eb819646d44ab9ddbeeadb6aa890a1",
    compilerSha256: "569177652966bd528c319171c7dd22860dbf72bde116cbc4f644f1d02bb12e39",
    captureSha256: "246f1b676efafd346610e03292ada879b615a50122931d3318158c8a04e72199",
    replaySha256: "e55db7ba6aa9afbca3cdceea6929dbe1925b61068fec640a3e9577f4a24e2478",
    projectionSha256: "25922825e141f5cf9f678a9c0c6594143e487a0aa1d74e4eeea1e733b12790ad" },
} as const;
export type JsProjectCalibrationVersion = keyof typeof JS_PROJECT_CALIBRATION_PINS;

/** Independent of JSON key order, row order, and gzip encoding. Call after row shape validation. */
export function jsProjectCalibrationProjectionSha256(rows: readonly {
  id: string; coverage: Record<string, unknown>; verdict?: unknown;
}[]): string {
  const projection = [...rows].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0).map(({ id, coverage, verdict }) =>
    [id, coverage.result, coverage.restored, coverage.executed, coverage.stage ?? null, coverage.reason ?? null, verdict ?? null]);
  return createHash("sha256").update(JSON.stringify(projection)).digest("hex");
}
