// Pin-specific receipts for the official Program's raw source bytes.
//
// The TS7 async API exposes `SourceFile.text`, which replaces invalid UTF-8
// bytes with U+FFFD. That text is useful for diagnostics but is not evidence
// for the program input. The pinned SDK's binary SourceFile response keeps the
// original string-table bytes. This module reads only the pinned layout and
// fails closed when any header, node type, or bounds check is unfamiliar.

import { readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { REPO_ROOT } from "./baselines.ts";
import { sha256 } from "./provenance.ts";

export interface Ts71RawByteLayout {
  npmVersion: string;
  commit: string;
  packageAlias: "typescript-7-1-beta" | "typescript-7-1";
  sourceFileProtocol: number;
  sourceFileKind: number;
  sdkFiles: Readonly<Record<string, string>>;
  nativeDigests: Readonly<Record<string, string>>;
}

export const TS71_RAW_BYTE_LAYOUTS = {
  beta: {
    npmVersion: "7.1.0-beta",
    commit: "3e9236361fa97a9e6c685f4833ac457ae2d8c50a",
    packageAlias: "typescript-7-1-beta",
    sourceFileProtocol: 9,
    sourceFileKind: 308,
    sdkFiles: {
      "dist/api/async/api.js": "d28f34c05665541d61360752231611263d60097fbc2039d383d85b352b03fc4f",
      "dist/api/async/client.js": "9ed26427f75ab5f5daa23c1c2397f1ecdd5293c229bd6ca54dcffc7793d1e75b",
      "dist/api/fs.js": "465a4873dedf12e8f98a5341f2e6d0a6505d6326b6a1678ed56d7049399e6f29",
      "dist/api/node/node.js": "f2fc3d984d8dc0b9f85c5689d2274009cb96493316cf0e1137766081806cebe6",
      "lib/getExePath.js": "5d0997c7466b0fe3b4e7c5a8f378bfc625e0dc39de49dee8fee6bb6234b294d7",
    },
    nativeDigests: {
      "darwin-arm64": "29f5eb8daa5c8cf6ef1c0cb79fbcf47c0cfdf26edabdf148bb779d0b2d56cebc",
      "linux-x64": "a183b1956edbe7e7d98f2249858eedf2d8a9790809cc4909db1276e202faaa70",
    },
  },
  rc: {
    npmVersion: "7.1.1-rc",
    commit: "75280642094620aaa7fa01077be1f456d0178655",
    packageAlias: "typescript-7-1",
    sourceFileProtocol: 9,
    sourceFileKind: 307,
    sdkFiles: {
      "dist/api/async/api.js": "08b62e5c36ffacbd4bd0ff52174e99bbf00e75d7eff0deb76934c632b132cb8d",
      "dist/api/async/client.js": "51ffd31c602e0653d05ba62857a42bc995f16596ab49db21c59781e6a6cb341a",
      "dist/api/fs.js": "5ea1f859ba1e006258b9dcfc2453cac1aa178037ab94bb6e668c41df6e98d162",
      "dist/api/node/node.js": "7d2f43fa9aca34ae68ad3d9bc9f9be0290617488965514ef47b56f85da422c07",
      "lib/getExePath.js": "27e608361c7835db670c15b700f9776695d5d9105425af4bb6667800f2b7e060",
    },
    nativeDigests: {
      "darwin-arm64": "3d4f852fc740f1895fcd66602190e5ef202c20d38749a09e5b5e70d237fde469",
      "linux-x64": "b34bea8d87f300167c81ea51a689e2dba95ffd2a381fbc7b6c4c0f187514eaea",
    },
  },
} as const satisfies Record<string, Ts71RawByteLayout>;

export type Ts71RawByteRelease = keyof typeof TS71_RAW_BYTE_LAYOUTS;
const NODE_DATA_TYPE_EXTENDED = 0x80000000;
const NODE_EXTENDED_DATA_MASK = 0x00ff_ffff;

/** Identity of the only backend allowed to receive a raw-byte Program input. */
export interface RawByteTransportIdentity {
  kind: "pinned-ts7-host-mount-v1";
  release: Ts71RawByteRelease;
  /** Pinned `dist/api/async/api.js` digest. */
  sdkSha256: string;
  /** Pinned platform-native tsc digest. */
  nativeSha256: string;
}

interface PinnedSdkPackage {
  name: string;
  version: string;
  gitHead: string;
}

function inside(parent: string, child: string): boolean {
  const prefix = parent.endsWith("/") ? parent : `${parent}/`;
  return child.startsWith(prefix);
}

export function isPinnedRawByteTransport(sdk: unknown, native: unknown): boolean {
  return Object.values(TS71_RAW_BYTE_LAYOUTS).some((layout) =>
    sdk === layout.sdkFiles["dist/api/async/api.js"] && Object.values(layout.nativeDigests).some((digest) => digest === native));
}

/** Check one explicitly selected SDK release and its installed native executable. */
export function pinnedTs7RawByteTransport(release: Ts71RawByteRelease): RawByteTransportIdentity | undefined {
  const layout = TS71_RAW_BYTE_LAYOUTS[release] as Ts71RawByteLayout | undefined;
  if (layout === undefined) return undefined;
  try {
    const manifestPath = realpathSync(Bun.resolveSync(`${layout.packageAlias}/package.json`, REPO_ROOT));
    const packageDir = dirname(manifestPath);
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as PinnedSdkPackage;
    if (manifest.name !== "typescript" || manifest.version !== layout.npmVersion || manifest.gitHead !== layout.commit) {
      return undefined;
    }
    const modulePath = realpathSync(Bun.resolveSync(`${layout.packageAlias}/async`, REPO_ROOT));
    if (modulePath !== join(packageDir, "dist/api/async/api.js")) return undefined;
    for (const [file, expected] of Object.entries(layout.sdkFiles)) {
      const path = realpathSync(join(packageDir, file));
      if (!inside(packageDir, path) || sha256(readFileSync(path)) !== expected) return undefined;
    }

    const platform = `${process.platform}-${process.arch}`;
    const expectedNative = layout.nativeDigests[platform];
    if (expectedNative === undefined) return undefined;
    const platformPackage = `@typescript/typescript-${platform}`;
    const platformManifestPath = realpathSync(Bun.resolveSync(`${platformPackage}/package.json`, packageDir));
    const platformManifest = JSON.parse(readFileSync(platformManifestPath, "utf8")) as PinnedSdkPackage;
    if (platformManifest.name !== platformPackage || platformManifest.version !== layout.npmVersion ||
        platformManifest.gitHead !== layout.commit) return undefined;
    const nativePath = realpathSync(join(dirname(platformManifestPath), "lib", process.platform === "win32" ? "tsc.exe" : "tsc"));
    if (!inside(dirname(platformManifestPath), nativePath) || sha256(readFileSync(nativePath)) !== expectedNative) return undefined;

    return {
      kind: "pinned-ts7-host-mount-v1",
      release,
      sdkSha256: layout.sdkFiles["dist/api/async/api.js"],
      nativeSha256: expectedNative,
    };
  } catch {
    return undefined;
  }
}

function object(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null ? value as Record<string, unknown> : undefined;
}

function uint32(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= 0xffff_ffff;
}

/**
 * Extract the exact source-unit bytes from the pinned binary SourceFile
 * response. The source file's `text` getter is never consulted. Every layout
 * fact is checked; an unfamiliar SDK yields undefined rather than a guess.
 */
export function extractPinnedSourceFileBytes(source: unknown, release: Ts71RawByteRelease): Uint8Array | undefined {
  const layout = TS71_RAW_BYTE_LAYOUTS[release] as Ts71RawByteLayout | undefined;
  if (layout === undefined) return undefined;
  const file = object(source);
  if (file === undefined || file._sourceFile !== source) return undefined;
  const view = file.view;
  if (!(view instanceof DataView) || view.byteLength < 64) return undefined;
  if ((view.getUint32(0, true) >>> 24) !== layout.sourceFileProtocol) return undefined;
  const offsets = view.getUint32(24, true);
  const strings = view.getUint32(28, true);
  const extended = view.getUint32(32, true);
  const structured = view.getUint32(36, true);
  const nodes = view.getUint32(40, true);
  // Protocol 9: header, string offsets (including end sentinel), strings,
  // extended data, structured data, nodes. Node 0 is nil, node 1 is the root.
  if (offsets !== 64 || strings < offsets + 8 || (strings - offsets) % 4 !== 0 ||
      extended < strings || structured < extended || nodes < structured || nodes + 56 > view.byteLength ||
      file._offsetStringTableOffsets !== offsets || file._offsetStringTable !== strings ||
      file._offsetExtendedData !== extended || file._offsetNodes !== nodes ||
      !Array.isArray(file.nodes) || file.nodes[1] !== source) return undefined;
  if (view.getUint32(nodes + 28, true) !== layout.sourceFileKind) return undefined;
  const data = view.getUint32(nodes + 28 + 20, true);
  if (!uint32(file.data) || file.data !== data || ((data & 0xc000_0000) >>> 0) !== NODE_DATA_TYPE_EXTENDED) return undefined;
  const cursor = extended + (data & NODE_EXTENDED_DATA_MASK);
  if (cursor + 4 > structured) return undefined;
  const index = view.getUint32(cursor, true);
  const slot = offsets + index * 4;
  if (slot + 8 > strings) return undefined;
  const start = view.getUint32(slot, true);
  const end = view.getUint32(slot + 4, true);
  if (start > end || strings + end > extended) return undefined;
  return new Uint8Array(view.buffer, view.byteOffset + strings + start, end - start).slice();
}

/** The SDK's 128-bit source content hash, retained only as native evidence. */
export function pinnedSourceFileContentHash(source: unknown): string | undefined {
  const file = object(source);
  const value = file?.contentHash;
  return typeof value === "string" && /^[a-f0-9]{32}$/.test(value) ? value : undefined;
}
