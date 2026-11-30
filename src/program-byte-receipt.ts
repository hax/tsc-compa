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

/**
 * Resolve the installed TS 7.1 beta distribution and verify its immutable
 * package identity. Returns undefined for every other SDK/backend; callers
 * must treat that as an unsupported byte-transport gap before delivery.
 */
export function pinnedTs7RawByteTransport(): RawByteTransportIdentity | undefined {
  try {
    const manifestPath = realpathSync(Bun.resolveSync("typescript-7-1/package.json", REPO_ROOT));
    const packageDir = dirname(manifestPath);
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as PinnedSdkPackage;
    if (manifest.name !== "typescript" || manifest.version !== PINNED_TS71_VERSION || manifest.gitHead !== PINNED_TS71_COMMIT) {
      return undefined;
    }
    const modulePath = realpathSync(Bun.resolveSync("typescript-7-1/async", REPO_ROOT));
    if (!inside(packageDir, modulePath)) return undefined;

    const platformPackage = `@typescript/typescript-${process.platform}-${process.arch}`;
    const platformManifestPath = realpathSync(Bun.resolveSync(`${platformPackage}/package.json`, packageDir));
    const platformManifest = JSON.parse(readFileSync(platformManifestPath, "utf8")) as PinnedSdkPackage;
    if (platformManifest.name !== platformPackage || platformManifest.version !== PINNED_TS71_VERSION ||
        platformManifest.gitHead !== PINNED_TS71_COMMIT) return undefined;
    const nativePath = realpathSync(join(dirname(platformManifestPath), "lib", process.platform === "win32" ? "tsc.exe" : "tsc"));
    if (!inside(dirname(platformManifestPath), nativePath)) return undefined;

    return {
      kind: "pinned-ts7-host-mount-v1",
      sdkSha256: sha256(readFileSync(modulePath)),
      nativeSha256: sha256(readFileSync(nativePath)),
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

function safeOffset(view: DataView, offset: number, size = 4): boolean {
  return Number.isSafeInteger(offset) && offset >= 0 && offset + size <= view.byteLength;
}

/**
 * Extract the exact source-unit bytes from the pinned binary SourceFile
 * response. The source file's `text` getter is never consulted. Every layout
 * fact is checked; an unfamiliar SDK yields undefined rather than a guess.
 */
export function extractPinnedSourceFileBytes(source: unknown): Uint8Array | undefined {
  const file = object(source);
  if (file === undefined || (file._sourceFile !== undefined && file._sourceFile !== source)) return undefined;
  const view = file.view;
  if (!(view instanceof DataView) || view.byteLength < 64) return undefined;
  if ((view.getUint32(0, true) >>> 24) !== PINNED_SOURCE_FILE_PROTOCOL) return undefined;
  if (file.kind !== PINNED_SOURCE_FILE_KIND) return undefined;
  if (!uint32(file.data) || (file.data & NODE_DATA_TYPE_EXTENDED) === 0) return undefined;
  if (!uint32(file._offsetStringTableOffsets) || !uint32(file._offsetStringTable) || !uint32(file._offsetExtendedData)) return undefined;
  const extended = file._offsetExtendedData;
  const offsets = file._offsetStringTableOffsets;
  const strings = file._offsetStringTable;
  if (!safeOffset(view, extended) || !safeOffset(view, offsets) || !safeOffset(view, strings)) return undefined;
  if (!uint32(file._offsetNodes) || file._offsetNodes < 64) return undefined;
  if (!Array.isArray(file.nodes) || file.nodes.length === 0 || file.nodes[1] !== source) return undefined;
  const index = view.getUint32(extended + (file.data & NODE_EXTENDED_DATA_MASK), true);
  if (!safeOffset(view, offsets + index * 4, 8)) return undefined;
  const start = view.getUint32(offsets + index * 4, true);
  const end = view.getUint32(offsets + (index + 1) * 4, true);
  if (start > end || !safeOffset(view, strings + start, end - start)) return undefined;
  return new Uint8Array(view.buffer, view.byteOffset + strings + start, end - start).slice();
}

/** The SDK's 128-bit source content hash, retained only as native evidence. */
export function pinnedSourceFileContentHash(source: unknown): string | undefined {
  const file = object(source);
  const value = file?.contentHash;
  return typeof value === "string" && /^[a-f0-9]{32}$/.test(value) ? value : undefined;
}
