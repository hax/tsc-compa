## TS6 / TS7 版本差异探针

官方锚点：TS 6.0.3 / 7.1.1-rc；校准通过。

| 探针 | TS6 | TS7 | 校准 |
| --- | --- | --- | --- |
| recursive-mixin | `recursive-mixin.ts:4:48 error TS2345` | 无诊断 | 通过 |
| mapped-key-constraint | `mapped-key-constraint.ts:3:8 error TS2345` | `mapped-key-constraint.ts:3:8 error TS2741` | 通过 |
| unused-type-parameter | `unused-type-parameter.ts:1:11 error TS6133` | `unused-type-parameter.ts:1:12 error TS6196` | 通过 |
| merged-member-kind | `merged-member-kind.ts:5:5 error TS2717` | `merged-member-kind.ts:2:5 error TS2300`；`merged-member-kind.ts:5:5 error TS2300` | 通过 |
