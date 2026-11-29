# TS 5.9.3 / 6.0.3 official JS runner inventory

`official-js-runner-summary-5.9.3.json` and `official-js-runner-summary-6.0.3.json`
are compact summaries of inventories generated from the official JavaScript test
runner at the commits pinned by the npm releases (`v5.9.3` = `c63de15`,
`v6.0.3` = `050880ce`). The full generated inventories stay under `.cache`.

These snapshots now include full execution evidence. Every registered
configuration was run through that tag's official `compilerRunner`, the exact
input units were captured, and the official errors-baseline comparison passed.
`execution` is `complete` in both files:

| corpus | instances | verified zero | verified nonzero |
|---|---:|---:|---:|
| 5.9.3 | 13,737 | 7,360 | 6,377 |
| 6.0.3 | 14,973 | 5,918 | 9,055 |

`inventorySha256` identifies the full generated inventory kept outside the
repository. The summaries contain counts only, not per-instance diagnostics or
input content. Regenerate them with
`bun scripts/official-js-execution.ts <version> <runner-root> <output> --inventory=<inventory>`
and verify the inventory before trusting the counts. The pinned runner checkout
must have run `node_modules/.bin/hereby dts` first; several API-sample cases read
the generated `/.ts/typescript.d.ts` and `tsserverlibrary.d.ts` bundles.
