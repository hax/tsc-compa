import { createHash } from "node:crypto";

// The 16 darwin/arm64 shards were re-aggregated against the fixed TypeScript
// checkout and official receipt. This is local release evidence, not an
// Actions producer. Pin both the aggregate bytes and its public projection.
export const TS71_LOCAL_PROGRAM_KIND = "ts7-program-local";
export const TS71_LOCAL_PROGRAM_SOURCE = "local-ts71-program-replay";
export const TS71_LOCAL_PROGRAM = {
  platform: "darwin/arm64",
  summarySha256: "e1496d8e6740b8392d3d2b158f684a02642dcf43a1e287016c8929f9ee0629f7",
  projectionSha256: "54735f14e1d050e5fda817c5016fc970f2629b43ac69265218a421b699671cac",
  candidate: {
    adapter: "ts7-api", version: "7.1.0-beta",
    wrapperSha256: "2219f428a7e55aaf1f7ad85b9b0f0cf5078aeb76ccc9a7c6036c92d48f492ffd",
    sdkSha256: "d28f34c05665541d61360752231611263d60097fbc2039d383d85b352b03fc4f",
    nativeSha256: "29f5eb8daa5c8cf6ef1c0cb79fbcf47c0cfdf26edabdf148bb779d0b2d56cebc",
  },
} as const;

export function ts71LocalProgramProjectionSha256(rows: readonly {
  id: string; coverage: Record<string, unknown>; verdict?: unknown;
}[]): string {
  const projection = [...rows].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0).map(({ id, coverage, verdict }) =>
    [id, coverage.result, coverage.restored, coverage.executed, coverage.stage ?? null, coverage.reason ?? null, verdict ?? null]);
  return createHash("sha256").update(JSON.stringify(projection)).digest("hex");
}
