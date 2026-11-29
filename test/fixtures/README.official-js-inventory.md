# TS 5.9.3 / 6.0.3 official JS runner inventory

`official-js-runner-summary-5.9.3.json` and `official-js-runner-summary-6.0.3.json`
are compact summaries of inventories generated from the official JavaScript test
runner at the commits pinned by the npm releases (`v5.9.3` = `c63de15`,
`v6.0.3` = `050880ce`). The full generated inventories stay under `.cache`.

These snapshots prove only which source files and concrete configurations the
official `compilerRunner` registers, plus what reference artifacts exist. They do
**not** prove that any configuration was executed or that it had zero diagnostics.
`verifiedZero` is always 0, and missing `.errors.txt` entries stay `inferred-zero`
even when a same-configuration `.js`/`.types` artifact exists.
