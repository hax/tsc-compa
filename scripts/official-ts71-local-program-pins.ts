import { createHash } from "node:crypto";

export const TS71_PROGRAM_RELEASES = {
  beta: {
    key: "beta", version: "7.1.0-beta", evidenceDirectory: "ts71",
    asyncModule: "typescript-7-1-beta/async", fsModule: "typescript-7-1-beta/fs",
    reportAdapter: "typescript-7-1/async",
  },
  rc: {
    key: "rc", version: "7.1.1-rc", evidenceDirectory: "ts71rc",
    asyncModule: "typescript-7-1/async", fsModule: "typescript-7-1/fs",
    reportAdapter: "typescript-7-1/async",
  },
} as const;
export type Ts71ProgramRelease = keyof typeof TS71_PROGRAM_RELEASES;

export function ts71ProgramRelease(value = "beta"): Ts71ProgramRelease {
  if (value !== "beta" && value !== "rc") throw new Error(`Unknown TS7.1 Program release: ${value}`);
  return value;
}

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

export const TS71RC_PROGRAM_CANDIDATE = {
  adapter: "ts7-api", version: "7.1.1-rc",
  wrapperSha256: "2219f428a7e55aaf1f7ad85b9b0f0cf5078aeb76ccc9a7c6036c92d48f492ffd",
  sdkSha256: "08b62e5c36ffacbd4bd0ff52174e99bbf00e75d7eff0deb76934c632b132cb8d",
  nativeSha256: "3d4f852fc740f1895fcd66602190e5ef202c20d38749a09e5b5e70d237fde469",
} as const;

export const TS71RC_LOCAL_PROGRAM_KIND = "ts7-program-local-rc";
export const TS71RC_LOCAL_PROGRAM_SOURCE = "local-ts71rc-program-replay";
export const TS71RC_LOCAL_PROGRAM = {
  platform: "darwin/arm64",
  harnessBaseCommit: "d27d614effffb19b0e3e19b1053acc68891429e7",
  suiteScriptSha256: "13cde3ae5cfa5446019ba113e8166dc38ee2637b4efd86692380ce7e36373855",
  aggregateScriptSha256: "790e762db11e64bcb354b915d7ed8d11569b87fbf7257a9079f8036a781ea2b7",
  summarySha256: "38193944b0457a0277f46ee0127761e407c8819c9bd41bf961c4925c5928567d",
  compressedSha256: "9962fec20bd9345960411428c6253a55d7b9d8def58c4d532d518efd6689c2f8",
  projectionSha256: "ca7926c3ba9fbb539a896154021fbd4f02a3720f7b3a177059bdfca82c02ed44",
  candidate: TS71RC_PROGRAM_CANDIDATE,
} as const;

export function ts71LocalProgramProjectionSha256(rows: readonly {
  id: string; coverage: Record<string, unknown>; verdict?: unknown;
}[]): string {
  const projection = [...rows].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0).map(({ id, coverage, verdict }) =>
    [id, coverage.result, coverage.restored, coverage.executed, coverage.stage ?? null, coverage.reason ?? null, verdict ?? null]);
  return createHash("sha256").update(JSON.stringify(projection)).digest("hex");
}
