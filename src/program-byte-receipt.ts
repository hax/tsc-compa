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

export const PINNED_TS71_VERSION = "7.1.0-beta";
export const PINNED_TS71_COMMIT = "3e9236361fa97a9e6c685f4833ac457ae2d8c50a";
export const PINNED_SOURCE_FILE_PROTOCOL = 9;
export const PINNED_SOURCE_FILE_KIND = 308;
const NODE_DATA_TYPE_EXTENDED = 0x80000000;
const NODE_EXTENDED_DATA_MASK = 0x00ff_ffff;

/** Identity of the only backend allowed to receive a raw-byte Program input. */
export interface RawByteTransportIdentity {
  kind: "pinned-ts7-host-mount-v1";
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

// SHA-256 of members in the 7.1.0-beta npm archives verified against bun.lock's
// SHA-512 integrity entries. Allow only the pinned local and Actions platform binaries.
const sdkFiles = {
  "dist/api/async/api.js": "d28f34c05665541d61360752231611263d60097fbc2039d383d85b352b03fc4f",
  "dist/api/async/client.js": "9ed26427f75ab5f5daa23c1c2397f1ecdd5293c229bd6ca54dcffc7793d1e75b",
  "dist/api/fs.js": "465a4873dedf12e8f98a5341f2e6d0a6505d6326b6a1678ed56d7049399e6f29",
  "dist/api/node/node.js": "f2fc3d984d8dc0b9f85c5689d2274009cb96493316cf0e1137766081806cebe6",
  "lib/getExePath.js": "5d0997c7466b0fe3b4e7c5a8f378bfc625e0dc39de49dee8fee6bb6234b294d7",
} as const;
const nativeDigests = new Map([
  ["darwin-arm64", "29f5eb8daa5c8cf6ef1c0cb79fbcf47c0cfdf26edabdf148bb779d0b2d56cebc"],
  ["linux-x64", "a183b1956edbe7e7d98f2249858eedf2d8a9790809cc4909db1276e202faaa70"],
]);

export function isPinnedRawByteTransport(sdk: unknown, native: unknown): boolean {
  return sdk === sdkFiles["dist/api/async/api.js"] && [...nativeDigests.values()].some((digest) => digest === native);
}

/** Check the SDK files used by this byte reader and the installed native executable. */
export function pinnedTs7RawByteTransport(): RawByteTransportIdentity | undefined {
  try {
    const manifestPath = realpathSync(Bun.resolveSync("typescript-7-1/package.json", REPO_ROOT));
    const packageDir = dirname(manifestPath);
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as PinnedSdkPackage;
    if (manifest.name !== "typescript" || manifest.version !== PINNED_TS71_VERSION || manifest.gitHead !== PINNED_TS71_COMMIT) {
      return undefined;
    }
    const modulePath = realpathSync(Bun.resolveSync("typescript-7-1/async", REPO_ROOT));
    if (modulePath !== join(packageDir, "dist/api/async/api.js")) return undefined;
    for (const [file, expected] of Object.entries(sdkFiles)) {
      const path = realpathSync(join(packageDir, file));
      if (!inside(packageDir, path) || sha256(readFileSync(path)) !== expected) return undefined;
    }

    const platform = `${process.platform}-${process.arch}`;
    const expectedNative = nativeDigests.get(platform);
    if (expectedNative === undefined) return undefined;
    const platformPackage = `@typescript/typescript-${platform}`;
    const platformManifestPath = realpathSync(Bun.resolveSync(`${platformPackage}/package.json`, packageDir));
    const platformManifest = JSON.parse(readFileSync(platformManifestPath, "utf8")) as PinnedSdkPackage;
    if (platformManifest.name !== platformPackage || platformManifest.version !== PINNED_TS71_VERSION ||
        platformManifest.gitHead !== PINNED_TS71_COMMIT) return undefined;
    const nativePath = realpathSync(join(dirname(platformManifestPath), "lib", process.platform === "win32" ? "tsc.exe" : "tsc"));
    if (!inside(dirname(platformManifestPath), nativePath) || sha256(readFileSync(nativePath)) !== expectedNative) return undefined;

    return {
      kind: "pinned-ts7-host-mount-v1",
      sdkSha256: sdkFiles["dist/api/async/api.js"],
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
export function extractPinnedSourceFileBytes(source: unknown): Uint8Array | undefined {
  const file = object(source);
  if (file === undefined || file._sourceFile !== source) return undefined;
  const view = file.view;
  if (!(view instanceof DataView) || view.byteLength < 64) return undefined;
  if ((view.getUint32(0, true) >>> 24) !== PINNED_SOURCE_FILE_PROTOCOL) return undefined;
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
  if (view.getUint32(nodes + 28, true) !== PINNED_SOURCE_FILE_KIND) return undefined;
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
