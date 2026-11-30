export const MAX_JS_PROGRAM_SHARD_SIZE = 50;

/** Partition the authoritative inventory, not the subset we managed to capture. */
export function officialJsProgramShard<T>(entries: readonly T[], spec: string): T[] {
  const match = /^([1-9]\d*)\/([1-9]\d*)$/.exec(spec);
  if (match === null) throw new Error(`Invalid official Program shard: ${spec}`);
  const index = Number(match[1]);
  const total = Number(match[2]);
  if (!Number.isSafeInteger(total) || index > total || total > Math.min(entries.length, 1024)) {
    throw new Error(`Invalid official Program shard: ${spec}`);
  }
  if (Math.ceil(entries.length / total) > MAX_JS_PROGRAM_SHARD_SIZE) throw new Error(`Official JS Program requires at most ${MAX_JS_PROGRAM_SHARD_SIZE} instances per shard`);
  return entries.filter((_entry, offset) => offset % total === index - 1);
}

export function officialJsProgramSuiteTitle(entry: { suite: string; source: string; label: string }) {
  return `${entry.suite} tests for tests/cases/${entry.source}${entry.label === "" ? "" : ` (${entry.label})`}`;
}
