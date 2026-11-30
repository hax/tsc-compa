import { expect, test } from "bun:test";
import { replayStaticJsFourSlash } from "../scripts/official-js-fourslash-replay.ts";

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
