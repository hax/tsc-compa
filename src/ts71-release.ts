export interface Ts71ReleaseDescriptor {
  key: "beta" | "rc";
  npmVersion: string;
  gitHead: string;
  officialCorpusCommit: string;
  packageAlias: string;
  baselineId: string;
  officialBaselineId: string;
}

export const TS71_RELEASES = {
  beta: {
    key: "beta",
    npmVersion: "7.1.0-beta",
    gitHead: "3e9236361fa97a9e6c685f4833ac457ae2d8c50a",
    officialCorpusCommit: "3e9236361fa97a9e6c685f4833ac457ae2d8c50a",
    packageAlias: "typescript-7-1-beta",
    baselineId: "7.1.0-beta",
    officialBaselineId: "7.1.0-beta-official",
  },
  rc: {
    key: "rc",
    npmVersion: "7.1.1-rc",
    gitHead: "75280642094620aaa7fa01077be1f456d0178655",
    officialCorpusCommit: "75280642094620aaa7fa01077be1f456d0178655",
    packageAlias: "typescript-7-1",
    baselineId: "7.1.1-rc",
    officialBaselineId: "7.1.1-rc-official",
  },
} as const satisfies Record<"beta" | "rc", Ts71ReleaseDescriptor>;

export type Ts71Release = (typeof TS71_RELEASES)[keyof typeof TS71_RELEASES];

export const ACTIVE_TS71_RELEASE = TS71_RELEASES.rc;

export function ts71ReleaseForBaseline(id: string | undefined): Ts71Release | undefined {
  return Object.values(TS71_RELEASES).find((release) => release.baselineId === id || release.officialBaselineId === id);
}

export function isTs71OfficialBaseline(id: string | undefined): boolean {
  return Object.values(TS71_RELEASES).some((release) => release.officialBaselineId === id);
}

export function ts71AsyncModule(release: Ts71Release): string {
  return `${release.packageAlias}/async`;
}
