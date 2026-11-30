import { expect, test } from "bun:test";
import { replayJsFourSlash, replayStaticJsFourSlash } from "../scripts/official-js-fourslash-replay.ts";

for (const [version, files] of [["5.9.3", 4], ["6.0.3", 83]] as const) {
  test(`${version}: release replays all observed requests with the official ordered source tree`, () => {
    const result = replayStaticJsFourSlash(version);
    expect(result.verdict).toBe("pass");
    expect(result.loadedSourcesMatch).toBe(true);
    expect(result.filesLoaded).toHaveLength(files);
    expect(result.requests).toHaveLength(4);
    for (const { matched, actual } of result.requests) {
      expect(matched).toBe(true);
      expect(actual).toHaveLength(1);
      expect(actual[0]).toMatchObject({ file: "/tests/cases/fourslash/squiggleIllegalInterfaceExtension.ts", code: 2840, start: 32, length: 6 });
    }
  });
}

for (const version of ["5.9.3", "6.0.3"] as const) {
  test(`${version}: one language service consumes the official edit and refreshes the type diagnostic`, () => {
    const result = replayJsFourSlash(version, "edit");
    expect(result.verdict).toBe("pass");
    expect(result.loadedSourcesMatch).toBe(true);
    expect(result.edits.map(({ start, end, text, version }) => [start, end, text, version])).toEqual([[25, 25, "", 2], [25, 25, " ", 3]]);
    expect(result.changeRangeRequests).toContainEqual({ from: 1, to: 3, span: { start: 25, length: 0 }, newLength: 1 });
    expect(result.requests.map(({ scriptVersion, actual, matched, loadedSourcesMatch }) => ({ scriptVersion,
      codes: actual.map(({ code }) => code), matched, loadedSourcesMatch }))).toEqual([
      { scriptVersion: 1, codes: [2304], matched: true, loadedSourcesMatch: true },
      { scriptVersion: 3, codes: [], matched: true, loadedSourcesMatch: true },
    ]);
  });
}
