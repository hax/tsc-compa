export const pins: Readonly<Record<'5.9.3' | '6.0.3', readonly [commit: string, runnerSha256: string, sources: number]>>;
export const testsMount: '/.src/tests';
export function bytesOf(bytes: Buffer): { base64: string; sha256: string };
export function expectedIds(root: string, count: number): Set<string>;
export function builtTreeHash(root: string): string;
export function assertCleanWorkingTree(root: string): void;
export function projectLocation(root: string, projectRoot: string): { hostRoot: string | null; cwd: string };
export function projectTree(root: string, hostRoot: string | null, cwd: string): Array<{
  path: string;
  kind: 'file' | 'directory';
  hostMode: number | null;
  hostLink: string | null;
  vfsMode: number;
  hostSha256?: string;
  vfsSha256?: string;
}>;
export function registration(title: string, tests: string[]): { id: string; source: string; module: 'commonjs' | 'amd'; diagnostic: string };
export function verifyCapture<T>(data: T, context: {
  authority: { root: string; packageVersion: string; commit: string; runnerSha256: string };
  ids: ReadonlySet<string>;
}): T;

export function decode(bytes: Buffer): string;
export function authorityOf(root: string, version: '5.9.3' | '6.0.3'): { root: string; packageVersion: string; commit: string; runnerSha256: string };
