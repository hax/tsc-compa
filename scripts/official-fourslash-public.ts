// Existing official registrations and candidate probe results are different evidence.
// Pages must not start a language service or regenerate the historical references.
import { readFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { OFFICIAL_JS_CORPORA, type OfficialJsVersion } from "../src/official-js-inventory.ts";
import { sha256 } from "../src/provenance.ts";
import { officialJsFourSlashInventory } from "./official-js-fourslash-inventory.ts";
import { readPinnedFourSlashReference } from "./official-ts71-fourslash.ts";
import { readPinnedRcFourSlashLspObservations } from "./official-ts71-fourslash-lsp.ts";

const localReplay = { harnessCommit: "b037fb5031e140e48fe761c5de2cf2fe895d6c1d", platform: "darwin/arm64",
  rawSha256: "2e1272446d0082422c01e936b9d2ba998a23de3b4b886590ffb9ff6a8100b1b8" } as const;
const rawFile = new URL("../config/evidence/js-fourslash/local-diagnostic-replay.json.gz", import.meta.url);
function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("Invalid local FourSlash record");
  return value as Record<string, unknown>;
}

export function readFourSlashPublication(raw = gunzipSync(readFileSync(rawFile), { maxOutputLength: 256 * 1024 })) {
  if (sha256(raw) !== localReplay.rawSha256) throw new Error("Local FourSlash replay SHA-256 differs");
  const legacy = (Object.keys(OFFICIAL_JS_CORPORA) as OfficialJsVersion[]).map(officialJsFourSlashInventory);
  const replay = record(JSON.parse(raw.toString("utf8")));
  if (replay.coverageComplete !== false || replay.scope !== "two-native-fourslash-cases-per-version" || !Array.isArray(replay.rows)) {
    throw new Error("Invalid local FourSlash replay scope");
  }
  const replayed = new Set<string>();
  const summary = legacy.map(({ version, corpus, runnerSha256, categories }) => {
    const byTitle = new Map(categories[0]!.rows.map((row) => [row.fullTitle, row]));
    const rows = replay.rows as unknown[];
    let matched = 0, requests = 0;
    for (const value of rows) {
      const row = record(value);
      if (row.version !== version) continue;
      const source = typeof row.officialAssertion === "string" ? byTitle.get(row.officialAssertion) : undefined;
      if (!source || source.status !== "registered-only" || source.source !== row.id || source.sourceSha256 !== row.sourceHash ||
          replayed.has(`${version}/${source.id}`) || row.corpus !== corpus || row.runnerSha256 !== runnerSha256 ||
          row.verdict !== "pass" || !Array.isArray(row.requests) || !row.requests.length ||
          !row.requests.every((item: unknown) => record(item).matched === true)) throw new Error("FourSlash replay does not match a unique official test");
      replayed.add(`${version}/${source.id}`);
      matched++;
      requests += row.requests.length;
    }
    if (matched !== 2 || requests !== 6) throw new Error(`Local FourSlash replay counts differ for ${version}`);
    return { version, ordinary: categories[0]!.testBodies, server: categories[1]!.testBodies, logs: categories[1]!.serverLogs, matched, requests };
  });
  if (replayed.size !== replay.rows.length) throw new Error("Local FourSlash replay contains an unrecognized version");
  const ts71 = readPinnedFourSlashReference("beta");
  const ts71rc = readPinnedFourSlashReference("rc");
  const ts71rcLsp = readPinnedRcFourSlashLspObservations();
  return { summary, ts71: ts71.totals, ts71rc: ts71rc.totals,
    registration: { schema: "tsc-compa-js-fourslash-registration", version: 1, inventories: legacy },
    localReplay: { ...replay, publication: localReplay }, ts71Reference: ts71, ts71rcReference: ts71rc, ts71rcLsp };
}

export function gzipFourSlashEvidence(value: unknown) {
  return gzipSync(JSON.stringify(value) + "\n");
}
