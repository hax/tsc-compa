// Build the pinned synthetic default-lib delivery for the official TS7 CLI
// replay. Run in CI right before the CLI suite; the suite then executes the
// delivery's own copy of the pinned npm native binary.
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { deliverFixtureLibs, pinnedNpmNative } from "./fixture-lib-candidate.ts";

function arg(args: readonly string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

const args = process.argv.slice(2);
const corpus = arg(args, "--corpus");
const out = arg(args, "--out");
if (corpus === undefined || out === undefined) {
  throw new Error("用法：bun scripts/official-cli-fixture-libs.ts --corpus <pinned tsc checkout> --out <directory>");
}
const pinned = pinnedNpmNative();
const delivery = deliverFixtureLibs({ nativeBinary: pinned.native.path, corpusRoot: resolve(corpus), directory: resolve(out) });
mkdirSync(resolve(out), { recursive: true });
writeFileSync(resolve(out, "delivery-summary.json"), `${JSON.stringify({
  manifestSha256: delivery.manifest.manifestSha256,
  syntheticLibSha256: delivery.syntheticLibSha256,
  delivered: delivery.manifest.delivered.length,
  wrapper: delivery.wrapper,
  native: delivery.manifest.native,
}, null, 2)}\n`);
process.stdout.write(`${JSON.stringify({ out: resolve(out), manifest: delivery.manifest.manifestSha256,
  synthetic: delivery.syntheticLibSha256, delivered: delivery.manifest.delivered.length }, null, 2)}\n`);
