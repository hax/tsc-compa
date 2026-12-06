// Standalone release calibration. A derived config is not the exact official
// Program invocation; these results never enter its coverage counter.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join, posix } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { gunzipSync } from "node:zlib";
import type { Project, Snapshot } from "typescript-7-1/async";
import { isIdentifier, isImportDeclaration, isNumericLiteral, isStringLiteral, isVariableStatement } from "typescript-7-1/ast/is";
import pin from "../config/official-ts71-reference.json" with { type: "json" };
import embeddedScope from "../config/evidence/ts71/embedded-config-gaps.json" with { type: "json" };
import { executableEntries, OFFICIAL_REFERENCE_ROOT, verifyOfficialInventory, type OfficialInventoryEntry } from "../src/official-inventory.ts";
import { collectOfficialProgramDiagnostics, officialProgramSource, officialPostProgramSource, sortApiDiagnostics } from "../src/official-program.ts";
import { virtualProgramPath } from "../src/program-receipt.ts";
import { validateProjectInput, type ProjectInput } from "../src/project-input.ts";
import type { ApiDiagnosticResponse, ApiProgramLike } from "../src/adapters/ts7-api.ts";
import { sha256 } from "../src/provenance.ts";
import { sdkLibraryFiles } from "../src/adapters/project-async.ts";
import { officialProjectCase } from "./official-project-suite.ts";
import { checkOverlayBindings, type BindingFile, type BindingResolution } from "./official-ts71-overlay-bindings.ts";
import { TS71_PROGRAM_RELEASES, ts71ProgramRelease, type Ts71ProgramRelease } from "./official-ts71-local-program-pins.ts";

const target = { target: "es2015" } as const;
const defaults = { newLine: "crlf", skipDefaultLibCheck: true, noErrorTruncation: true } as const;
const emitCase = "compiler/declarationEmitJsReExportDefault.ts#default";
const typesCase = "compiler/tsconfigSimpleTest.ts#default";
const sideEffectCase = "compiler/sideEffectImports2.ts";
const sideEffectBaseline = "e3f8f2693616e9d4db3ea7eef4f8c72cecf94bbd983aae6c07fb9212f5936bf1";
const declarationBaseline = "59e3f99e06ecb93ce1cc4053492bfcea5f49beef7f6d06d3d6354d19f0f175cf";
const variants = [false, true].flatMap((noImplicitAny) => [false, true].map((noUncheckedSideEffectImports) => ({
  id: `${sideEffectCase}#noimplicitany=${noImplicitAny},nouncheckedsideeffectimports=${noUncheckedSideEffectImports}`,
  options: { ...target, module: "nodenext", noEmit: true, noImplicitAny, noUncheckedSideEffectImports },
})));
const typedBaselines = {
  errors: "f0573b9819a85901e22e2ac166e4adcbb1f57d6e1d145b72ec50b576c7a0854a",
  types: "71e1b5ac1495153b098641ed26d4915f6e5aef5c3a3d97019b5549c6709f1a75",
  symbols: "e1c4876eb1a2d865fea5310fef967424f6a2ce4b0911d72d2a1cdcd6c71ef0b3",
  js: "ba7e473361ad946786750fc0c3c562ecdb97a8114e6c5c931e446900698eea98",
} as const;
const multiEmitCases = {
  "compiler/pathMappingWithoutBaseUrl2.ts#default": {
    options: target, baseline: "pathMappingWithoutBaseUrl2.js", sha256: "037c77f58e8904ec8f07ed51ef91e3f1239c5fc74a45dd3a0431f7245d32bdbf",
    outputs: [
      { path: "/other/lib/p1/index.js", source: "/other/lib/p1/index.ts" },
      { path: "/project/index.js", source: "/project/index.ts" },
    ],
  },
  "compiler/selfNameAndImportsEmitInclusion.ts#default": {
    options: target, baseline: "selfNameAndImportsEmitInclusion.js", sha256: "8ac0a1ba5df2d43bc3e8c910a62526b2b94ad48928d46b77c97c427a9e1f9f39",
    outputs: [
      { path: "/dist/indirect1.js", source: "/src/indirect1.ts" },
      { path: "/dist/indirect2.js", source: "/src/indirect2.ts" },
      { path: "/dist/main.js", source: "/src/main.ts" },
    ],
  },
  "compiler/symlinkedPackageReachedRelativelyIsNotExternalLibrary.ts#default": {
    options: {}, baseline: "symlinkedPackageReachedRelativelyIsNotExternalLibrary.js", sha256: "f9c21167f7b4d745b35ee8f9ec22f84b8894fa36f88df62d0c0886ecff782cb1",
    outputs: [
      { path: "/src/out/lib/util.js", source: "/src/lib/util.ts" },
      { path: "/src/out/lib/index.js", source: "/src/lib/index.ts" },
      { path: "/src/out/a.js", source: "/src/a.ts" },
      { path: "/src/out/b.js", source: "/src/b.ts" },
    ],
  },
} satisfies Record<string, { options: Readonly<Record<string, unknown>>; baseline: string; sha256: string;
  outputs: { path: string; source: string }[] }>;
const diagnosticCases = {
  "compiler/tsconfigExtendsPackageJsonExportsWildcard.ts#default": {
    options: { ...target, noEmit: true }, baseline: "tsconfigExtendsPackageJsonExportsWildcard.errors.txt",
    sha256: "bd96bc7bf19a94aab78890df64f81ca850fc79d5040b29ece428aae9d8a8d9e2",
  },
  "compiler/packageJsonImportsWildcardTsExtensionError.ts#default": {
    options: { noEmit: true }, baseline: "packageJsonImportsWildcardTsExtensionError.errors.txt",
    sha256: "4ad3be48752cc03526d854e355449f5fe1d940e4668324e802fb02e1b3db17dc",
    resolution: { from: "/.src/src/index.ts", specifier: "#/foo.ts.omg", target: "/.src/src/foo.ts" },
  },
  "compiler/packageJsonImportsWildcardNoCrash.ts#default": {
    options: { noEmit: true }, baseline: null, sha256: null,
    resolution: { from: "/.src/src/a.ts", specifier: "#/b.", target: "/.src/src/b.ts" },
  },
} satisfies Record<string, { options: Readonly<Record<string, unknown>>; baseline: string | null; sha256: string | null;
  resolution?: { from: string; specifier: string; target: string } }>;
const tripleSlashCases = {
  "conformance/moduleResolution/resolutionModeTripleSlash1.ts#default": {
    options: target, baseline: "resolutionModeTripleSlash1.errors.txt",
    sha256: "919b746f24df43b3f159de837d42429938183aa2933c17a7c319a80fd86b3cb1",
    target: "/node_modules/@types/foo/index.d.mts",
  },
  "conformance/moduleResolution/resolutionModeTripleSlash2.ts#default": {
    options: target, baseline: "resolutionModeTripleSlash2.errors.txt",
    sha256: "949386808dcda7ff20fcaf075e906e51c81d2bc10ed97a09f779db0f10055f16",
    target: "/node_modules/@types/foo/index.d.cts",
    declaration: { path: "/app.d.ts", baseline: "resolutionModeTripleSlash2.js",
      sha256: "cb52d1ceb18ee23814b29c032436b1752ec6de0f89b1bbb03973447ab90bbae7" },
  },
  "conformance/moduleResolution/resolutionModeTripleSlash3.ts#default": {
    options: target, baseline: "resolutionModeTripleSlash3.errors.txt",
    sha256: "5f984204ea7042dedce78bd36d412ce90dc89ddce7ad12711893e62a9178a42c",
    target: "/node_modules/@types/foo/index.d.mts",
  },
} satisfies Record<string, { options: Readonly<Record<string, unknown>>; baseline: string; sha256: string; target: string;
  declaration?: { path: string; baseline: string; sha256: string } }>;
const noEmitCases = {
  "compiler/noEmitAndComposite.ts#default": {
    name: "noEmitAndComposite", options: target,
    types: "ff7a822209dd290f728f17fd01188c738db7aee44145ebbe33ab230266421b64",
    symbols: "0bf8081a4b6d95eae87a857502084133f69714d217679a809f5042dd26616600",
  },
  "compiler/noEmitAndIncremental.ts#default": {
    name: "noEmitAndIncremental", options: target,
    types: "82ef1c3cbe76be27987bade943396fbbf770df28702df7ec9c68bba6c8c7a2bc",
    symbols: "b5cf0801d6ec28835560108b5532ccdebb94c8c2a3783c5ef4e60eee2b3eeaf2",
  },
};
const fooFiles = [{ path: "/index.ts", label: "/index.ts" },
  { path: "/node_modules/foo/index.d.ts", label: "/node_modules/foo/index.d.ts" }];
const fooResolution = { importer: "/index.ts", specifier: "foo", target: "/node_modules/foo/index.d.ts" };
const bindingCases = {
  "compiler/incrementalConfig.ts#default": {
    name: "incrementalConfig", options: { ...target, incremental: true }, files: [{ path: "/a.ts", label: "/a.ts" }], resolution: null,
    hashes: { types: "3c949fd7cfbe97d8319d16457e95bcee8589939af93106540399c214fe7aea43",
      symbols: "fc98263b6084c357bd67a176640d8b5687077a261ae366854469436c20f835f8" },
    emit: { hash: "d4812f24859c1de2406564120c52365069cebda51f73a31a267573beb0e21167", path: "/a.js", source: "/a.ts" },
  },
  "compiler/processingDiagnosticSkipLibCheck.ts#default": {
    name: "processingDiagnosticSkipLibCheck", options: {}, files: fooFiles, resolution: fooResolution,
    hashes: { types: "a40842728c30eee58215a936ed8fafe37d18fb42b701420aa5d7c577a14d0f6f",
      symbols: "0eaed5997349cac8874838ea3b83c96ccfec571826b65040a3b4ba89f77bac31" },
    emit: { hash: "fc1241bdc25d212bd18b3f7f38655dda0262024f374430d3d26bf63d0fd85d64", path: "/index.js", source: "/index.ts" },
  },
  "compiler/processingDiagnosticTsIgnore.ts#default": {
    name: "processingDiagnosticTsIgnore", options: {}, files: fooFiles, resolution: fooResolution,
    hashes: { types: "f688645b7a1432e95584119ef4862649bfafc419a91c1df326c8810b747a7db7",
      symbols: "72ae0b6c89a3fb375c74e7dca87da8d48f16c12d42d1978e7f24e2e685346f59" },
    emit: { hash: "5967c78c06209b169d79a93bf6eb336735310552fc4db9b1873437b269c8678c", path: "/index.js", source: "/index.ts" },
  },
  "compiler/pathsEntryReferencesDtsViaTsExtensionNoCrash.ts#default": {
    name: "pathsEntryReferencesDtsViaTsExtensionNoCrash", options: { module: "preserve", moduleResolution: "bundler", noEmit: true },
    files: [{ path: "/.src/named-import.ts", label: "named-import.ts" }, { path: "/.src/some-path/index.d.ts", label: "some-path/index.d.ts" }],
    resolution: { importer: "/.src/named-import.ts", specifier: "some-path", target: "/.src/some-path/index.d.ts" },
    hashes: { types: "16ac4a097668a79f9794fc5e7a8d02546570cad022d96cbd736f28f966a07ca0",
      symbols: "8ab927521643f9b2bd3f10c1a102ff3b7f16d1ee295aa149b2d2a2dfea36da17" },
    emit: null,
  },
} satisfies Record<string, { name: string; options: Readonly<Record<string, unknown>>; files: readonly BindingFile[];
  resolution: BindingResolution | null; hashes: { types: string; symbols: string }; emit: { hash: string; path: string; source: string } | null }>;
const compositeEmitCases = {
  "compiler/declarationEmitWithComposite.ts#default": {
    name: "declarationEmitWithComposite", options: { ...target, module: "commonjs", composite: true },
    hashes: { types: "69d3ae793a222eb1d0d435c78ac3b135a516aa88305390290b42c3adc63b4020",
      symbols: "48ee49f275fa38b67ce8ddf894d1916d35c5fa998325c63ee7ec81546ef3345f",
      js: "d71a8de2c5fc28f890aeaa262837197c52c7a29dbffec26fd3bc706a3469a9ca" },
    jsPath: "/foo/out/test.js", fullPaths: true,
  },
  "compiler/declarationEmitToDeclarationDirWithCompositeOption.ts#default": {
    name: "declarationEmitToDeclarationDirWithCompositeOption", options: { ...target, module: "commonjs", composite: true },
    hashes: { types: "dd7c66b3226ccd703c9c6066f1c879e29f19c279a86d86d7fa39f1d166d25308",
      symbols: "d79668d64a548b89bd0c060e1ea55b72152465bd9e85ae16c14b6bc4ee6fff83",
      js: "81c11c361fa0ce8d028510e9e0e4bfd1dd40ab6798027b85f00f45cbe6e21d36" },
    jsPath: "/foo/test.js", fullPaths: false,
  },
};
const deprecatedConfigCases = [
  { name: "deprecatedCompilerOptions1", options: {},
    types: "e1b5786b4d3a1f2eac0f715c014368e926f5b16cca613dd6141925125cf06b02",
    symbols: "8b09c1425a8a80e2b19abb2dc28fdbaedbd294e9691ce0481ae6b0d0fb28ba8f",
    js: "c74ad6c8006b881d21cc0a03b2ebee81fedd0db539ba0988b2f97ea10b4a92df",
    errors: "9927d81d3f01467dd19984c5358018d25f3bb5862751a020be93261c08e39783" },
  { name: "deprecatedCompilerOptions2", options: target,
    types: "12ff21cd3fb2954037336b863aa9ef551358427a76307dc57786bea85885eace",
    symbols: "b98504bcc9517b8ff873e5e6265d175e13821ca6d44fa837861ca8b6004d54ce",
    js: "7657603a553263ccbaa9e048dd5995aa97e73f45ab9cf641e6c17d4785c00279",
    errors: "fd2fae6b9fd75f6cd9a462ec35bc261d7fbab04c8d93d2cdbfb6470670ea59bd" },
  { name: "deprecatedCompilerOptions3", options: {},
    types: "95697ea89d66ae19ef6d30841bcfc81ca6896210ee7a91f6d8e3cc1f488a9826",
    symbols: "b0b148ba51548c923f0ae4a19db571d50242197d33880ba5a4f72ac4d36dedba",
    js: "9f0950edfe6eb5a76ef3f591e43f2b59a4d21b39ff976e6e2531c71ffec94c98",
    errors: "8cb10c17328829c6475b83eef42ff69e14ac983053f1ba2b0f5c78a673edbebb" },
  { name: "deprecatedCompilerOptions4", options: {},
    types: "4fd2cf20ae2ad9d438d959f24d1e75c702b7a10c9b6214063f9431aaf617d9eb",
    symbols: "eeb436b37d3dcf935de79e9ed52ffe07600f911087b23c1119cbc3e4f06a2fc7",
    js: "ca78e2116b955443e3b29c01f518c9f357c7d85086fb6d85c5fe557e7466ca56",
    errors: "d4a13903977293633749acd7fc462460c5ebe1624f61e2678d67a3c987ae42f4" },
  { name: "deprecatedCompilerOptions5", options: {},
    types: "474264573434f44f98179ffb1f2c3a3199d738cc644f5b7c11fbb68cdaea8065",
    symbols: "3244c0644970bd33df0eec03a6ce7b58d15172ebba8f0be9234c5711130373ef",
    js: "6e8b1527e47965c2a7fb459293ca031c3a2268df1b98224d34f14aa0dfa42b8f",
    errors: "d4a13903977293633749acd7fc462460c5ebe1624f61e2678d67a3c987ae42f4" },
  { name: "deprecatedCompilerOptions6", options: {},
    types: "df42587dacbaea7afa909f4017b4d7488d3004a5a2a40e5485f1178cdae51343",
    symbols: "fec80ca6fe161051fa6a89566718a7cf7996f05de1e7547216fd116042c537ab",
    js: "ddf7c9bc9eaa82a565ab3a2ba02d3caf2fd938a79ad1df1a387ea022aad1b981",
    errors: "afda436c89457f980dcc0c2d3b9b6215b278e76f6b4fdb44743004a1f69f693d" },
] as const;
const deprecatedById = new Map(deprecatedConfigCases.map((row) => [`compiler/${row.name}.ts#default` as string, row]));
const reviewed = [...variants, ...[...deprecatedById].map(([id, { options }]) => ({ id, options })), { id: emitCase, options: target }, { id: typesCase, options: {} },
  ...Object.entries({ ...diagnosticCases, ...multiEmitCases, ...tripleSlashCases, ...noEmitCases, ...bindingCases, ...compositeEmitCases }).map(([id, { options }]) => ({ id, options }))];

export async function officialTs71AsyncModule(release: Ts71ProgramRelease) {
  return (release === "rc" ? await import("typescript-7-1/async") : await import("typescript-7-1-beta/async")) as typeof import("typescript-7-1/async");
}

export async function officialTs71FsModule(release: Ts71ProgramRelease) {
  return (release === "rc" ? await import("typescript-7-1/fs") : await import("typescript-7-1-beta/fs")) as typeof import("typescript-7-1/fs");
}

export function officialTs71EmbeddedScope(release: Ts71ProgramRelease): typeof embeddedScope {
  if (release === "beta") return embeddedScope;
  return JSON.parse(readFileSync(new URL("../config/evidence/ts71rc/embedded-config-gaps.json", import.meta.url), "utf8")) as typeof embeddedScope;
}

export function officialTs71Pin(release: Ts71ProgramRelease) {
  return release === "rc" ? pin.rc : pin;
}

const directiveNames: Readonly<Record<string, string>> = {
  allowjs: "allowJs", composite: "composite", declaration: "declaration", incremental: "incremental", jsx: "jsx",
  libreplacement: "libReplacement", listfilesonly: "listFilesOnly", module: "module", moduleresolution: "moduleResolution",
  noemit: "noEmit", noimplicitany: "noImplicitAny", nouncheckedsideeffectimports: "noUncheckedSideEffectImports",
  strict: "strict", target: "target", traceresolution: "traceResolution", types: "types",
};
const harnessOnly = new Set(["currentdirectory", "filename", "fullemitpaths", "link", "noimplicitreferences", "notypesandsymbols", "symlink", "typescriptversion"]);
const overlayEnums = new Set(["jsx", "module", "moduleresolution", "target"]);

// Only translate explicit test directives. The original config is parsed by
// the candidate; the official receipt is a comparison, not input options.
export function overlayOptionsFromSettings(settings: Readonly<Record<string, string>>) {
  const options: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(settings)) {
    if (harnessOnly.has(name)) continue;
    if (!Object.hasOwn(directiveNames, name)) throw new Error(`虚拟配置未支持官方指令 @${name}`);
    let parsed: unknown;
    if (name === "types") parsed = value.split(",").map((item) => item.trim()).filter(Boolean);
    else if (overlayEnums.has(name)) parsed = value.toLowerCase();
    else if (/^(true|false)$/i.test(value)) parsed = value.toLowerCase() === "true";
    else throw new Error(`官方指令 @${name} 不是布尔值`);
    options[directiveNames[name]!] = parsed;
  }
  return options;
}

/** Compare observable fields, not transport-only formatting or unknown internals. */
export function diagnosticProjection(d: ApiDiagnosticResponse, libraryAliases: ReadonlyMap<string, string>): unknown {
  return { file: d.fileName === undefined ? null : libraryAliases.get(d.fileName) ?? d.fileName,
    pos: d.pos, end: d.end, code: d.code, category: d.category, source: d.source ?? null, text: d.text,
    chain: (d.messageChain ?? []).map((child) => diagnosticProjection(child, libraryAliases)),
    related: (d.relatedInformation ?? []).map((child) => diagnosticProjection(child, libraryAliases)) };
}

// Only exact SDK paths with byte-equal counterparts in the pinned corpus are aliases.
// Avoid mapping project files with the same basename into the bundled namespace.
async function overlayLibraryAliases(checkout: string, release: Ts71ProgramRelease = "beta") {
  const aliases = new Map<string, string>(), hashes: Record<string, string> = {};
  const { createFileSystemWithLib } = await officialTs71FsModule(release);
  const mounts = createFileSystemWithLib([]).symlinks ?? {};
  for (const path of Object.keys(mounts).filter(isAbsolute).flatMap(sdkLibraryFiles)) {
    const name = posix.basename(path);
    if (name !== "lib.scripthost.d.ts") continue;
    const actual = sha256(readFileSync(path));
    const expected = sha256(readFileSync(join(checkout, "tsc/internal/bundled/libs", name)));
    if (actual === expected) {
      const identity = `bundled:///libs/${name}`;
      aliases.set(path, identity);
      hashes[identity] = expected;
    }
  }
  return { aliases, hashes };
}

export function virtualInheritedConfig(input: ProjectInput, options: Readonly<Record<string, unknown>>) {
  // This is a verified virtual project, not a materialized CLI project. A
  // drive-rooted path already admitted by restoration stays on that drive.
  const validation = validateProjectInput(input, { stagedOfficialConfig: true });
  if (!validation.ok) throw new Error(`原项目文件树不合法：${validation.issues.map(({ message }) => message).join("；")}`);
  if (input.invocation.kind !== "project" || input.program !== undefined) throw new Error("必须提供原始项目配置");
  const originalPath = input.invocation.configPath;
  const original = input.files.find(({ path }) => path === originalPath);
  if (!original || original.kind === "symlink") throw new Error("原始配置不是项目中的普通文件");
  const path = posix.join(posix.dirname(originalPath), "tsconfig-cli.json");
  const normalized = path.toLowerCase();
  if (input.files.some(({ path }) => path.toLowerCase() === normalized || path.toLowerCase().startsWith(`${normalized}/`))) {
    throw new Error("虚拟配置路径与原项目冲突");
  }
  const text = JSON.stringify({ extends: `./${posix.basename(originalPath)}`, compilerOptions: options }, null, 2) + "\n";
  return { path, text, originalPath, originalSha256: sha256(original.text), sha256: sha256(text) };
}

function baseline(checkout: string, path: string, expectedBetaHash: string, suite = "compiler") {
  const bytes = readFileSync(join(checkout, OFFICIAL_REFERENCE_ROOT, suite, path));
  const actual = sha256(bytes);
  if (actual !== expectedBetaHash) {
    const head = execFileSync("git", ["-C", checkout, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    if (head !== pin.rc.typescriptCommit) throw new Error(`官方基线不符：${path}`);
  }
  return bytes.toString("utf8");
}

export function officialBaselineSha256(checkout: string, path: string, expectedBetaHash: string, suite = "compiler") {
  baseline(checkout, path, expectedBetaHash, suite);
  return sha256(readFileSync(join(checkout, OFFICIAL_REFERENCE_ROOT, suite, path)));
}

// Reference output headers use only basenames. Keep their occurrences in order,
// and independently require the audited full path and originating source.
export function checkEmitSections(baselineText: string, expected: readonly { path: string; source: string }[],
  emitted: ReadonlyMap<string, { text: string; sourceFileName?: string }>) {
  const headers = [...baselineText.matchAll(/^\/\/\/\/ \[([^\]\r\n]+\.js)\]\r\n/gm)];
  if (headers.length !== expected.length || emitted.size !== expected.length || new Set(expected.map(({ path }) => path)).size !== expected.length) {
    throw new Error("JS 输出文件数与官方基线不同");
  }
  const entries = expected.map(({ path, source }, index) => {
    const header = headers[index]!;
    const text = baselineText.slice(header.index + header[0].length, headers[index + 1]?.index);
    const actual = emitted.get(path);
    if (header[1] !== posix.basename(path) || actual?.sourceFileName !== source || actual.text !== text) {
      throw new Error(`JS 文件路径、源或字节与官方基线不同：${path}`);
    }
    return { path, source, sha256: sha256(actual.text) };
  });
  return { entries, outputSha256: sha256(JSON.stringify(entries)) };
}

// The runner inserts exactly two CRLFs between JS and declaration groups.
// Do not trim the emitted file's own trailing bytes or accept a DTS error
// section whose independent recheck this helper has not reproduced.
export function checkCompositeEmit(baselineText: string, paths: readonly [string, string], source: string, fullPaths: boolean,
  emitted: ReadonlyMap<string, { text: string; sourceFileName?: string }>) {
  const headers = [...baselineText.matchAll(/^\/\/\/\/ \[([^\]\r\n]+)\]\r\n/gm)];
  const [js, dts] = headers.slice(1);
  if (paths[0] === paths[1] || !/\.[cm]?js$/.test(paths[0]) || !/\.d\.[cm]?ts$/.test(paths[1]) || headers.length !== 3 || headers[0]?.[1] !== posix.basename(source) || !js || !dts || emitted.size !== 2) {
    throw new Error(`组合输出段与官方基线不同：${[...emitted.keys()].join(", ")}`);
  }
  const jsSegment = baselineText.slice(js.index + js[0].length, dts.index);
  if (!jsSegment.endsWith("\r\n\r\n")) throw new Error("组合输出组间分隔符不符");
  const texts = [jsSegment.slice(0, -4), baselineText.slice(dts.index + dts[0].length)];
  return paths.map((path, index) => {
    const actual = emitted.get(path);
    if ([js, dts][index]?.[1] !== (fullPaths ? path : posix.basename(path)) || !actual ||
        actual.sourceFileName !== source || actual.text !== texts[index]) throw new Error(`组合输出路径、来源或字节不同：${path}`);
    return { path, source, sha256: sha256(actual.text) };
  });
}

export async function checkTypedBaseline(checkout: string, project: Project, emitted: Awaited<ReturnType<Project["program"]["emitToString"]>>["outputFiles"]) {
  const hashes = {
    errors: officialBaselineSha256(checkout, "tsconfigSimpleTest.errors.txt", typedBaselines.errors),
    types: officialBaselineSha256(checkout, "tsconfigSimpleTest.types", typedBaselines.types),
    symbols: officialBaselineSha256(checkout, "tsconfigSimpleTest.symbols", typedBaselines.symbols),
    js: officialBaselineSha256(checkout, "tsconfigSimpleTest.js", typedBaselines.js),
  };
  const types = baseline(checkout, "tsconfigSimpleTest.types", typedBaselines.types);
  const symbols = baseline(checkout, "tsconfigSimpleTest.symbols", typedBaselines.symbols);
  const js = baseline(checkout, "tsconfigSimpleTest.js", typedBaselines.js).split("//// [foo.js]\r\n");
  const file = await project.program.getSourceFile("/.src/foo.ts");
  const statement = file?.statements.find(isVariableStatement);
  const declaration = statement?.declarationList.declarations[0];
  if (!file || !declaration || !isIdentifier(declaration.name) || !declaration.initializer || !isIdentifier(declaration.initializer)) {
    throw new Error("未找到官方类型和符号基线中的两个标识符");
  }
  const nodes = [declaration.name, declaration.initializer];
  const typeRows: string[] = [];
  const symbolRows: string[] = [];
  const annotations = (text: string) => text.split(/\r?\n/).filter((line) => line.startsWith(">"));
  for (const node of nodes) {
    const type = await project.checker.getTypeAtLocation(node);
    typeRows.push(`>${node.text} : ${await project.checker.typeToString(type, declaration)}`);
    const symbol = await project.checker.getSymbolAtLocation(node);
    if (!symbol) throw new Error("未找到基线中的符号");
    const decls: string[] = [];
    for (const handle of symbol.declarations) {
      const target = await handle.resolve(project);
      if (!target || String(handle.path) !== file.fileName) throw new Error("符号声明文件与基线不同");
      const { line, character } = file.getLineAndCharacterOfPosition(target.pos);
      decls.push(`Decl(${posix.basename(file.fileName)}, ${line}, ${character})`);
    }
    symbolRows.push(`>${node.text} : Symbol(${[symbol.name, ...decls].join(", ")})`);
  }
  if (!isDeepStrictEqual(typeRows, annotations(types)) || !isDeepStrictEqual(symbolRows, annotations(symbols))) {
    throw new Error("类型或符号断言与官方基线不同");
  }
  const text = [...emitted].find(([name]) => name === "/.src/foo.js")?.[1].text;
  if (js.length !== 2 || emitted.size !== 1 || text === undefined || text !== js[1]) throw new Error("JS 输出与官方基线不同");
  return { assertion: "types-symbols-js-exact", baselines: hashes, types: typeRows, symbols: symbolRows,
    emit: { path: "/.src/foo.js", sha256: sha256(text) } } as const;
}

async function runCase(checkout: string, entry: OfficialInventoryEntry, options: Readonly<Record<string, unknown>>,
  probeOnly: boolean, librariesForRun: () => ReturnType<typeof overlayLibraryAliases>, release: Ts71ProgramRelease = "beta") {
  const [{ API }, { createFileSystemWithLib }] = await Promise.all([officialTs71AsyncModule(release), officialTs71FsModule(release)]);
  const restored = officialProjectCase(checkout, entry, { requireRunnerInput: true }).restore();
  const receipt = entry.configuration?.runnerInput;
  if (!(restored instanceof Promise) && restored.status !== "ok") throw new Error(restored.reason);
  if (restored instanceof Promise || restored.status !== "ok" || !restored.blockedInvocation || !receipt || receipt.compilerOptions.runExternalCode) {
    throw new Error("未核实嵌入配置与原始文件树");
  }
  const input = restored.input;
  const compilerOptions = { ...defaults, ...options };
  const pre = virtualInheritedConfig(input, { ...compilerOptions, traceResolution: false });
  const post = virtualInheritedConfig(input, compilerOptions);
  const activePath = virtualProgramPath(post.path);
  const files: [string, string][] = [];
  const symlinks: Record<string, { target: string }> = {};
  for (const file of input.files) {
    const path = virtualProgramPath(file.path);
    if (file.kind === "symlink") symlinks[path] = { target: posix.resolve(posix.dirname(path), file.target) };
    else files.push([path, file.text]);
  }
  let roots: readonly string[] | undefined;
  let compilerOptionsMatch = false;
  let diagnosticsExecuted = false;
  let optionDifferences: { name: string; expected?: unknown; actual?: unknown }[] = [];
  const api = new API({ cwd: receipt.cwd, useCaseSensitiveFileNames: receipt.caseSensitive });
  const snapshots: Snapshot[] = [];
  try {
    const open = async (config: typeof post, isPre: boolean, noCheck = false) => {
      const snapshot = await api.createSnapshot({ openProjects: [activePath], ensurePrograms: true,
        fileSystem: createFileSystemWithLib([...files, [activePath, config.text]], { symlinks }) });
      snapshots.push(snapshot);
      const project = snapshot.getConfiguredProject(activePath);
      if (!project) throw new Error("发布版没有打开虚拟继承配置对应的项目");
      roots = project.parsedCommandLine.fileNames;
      if (!isDeepStrictEqual(roots, receipt.rootFiles)) throw new Error("实际项目入口与官方不同（含顺序）");
      const { configFilePath, ...actual } = project.program.getCompilerOptions();
      const { configFilePath: original, ...expected } = receipt.compilerOptions;
      const expectedOptions = { ...expected, ...(isPre ? { traceResolution: false } : {}), ...(noCheck ? { noCheck: true } : {}), configFilePath: activePath };
      const actualOptions = { ...actual, configFilePath };
      optionDifferences = [...new Set([...Object.keys(expectedOptions), ...Object.keys(actualOptions)])].sort().flatMap((name) => {
        const want = (expectedOptions as Record<string, unknown>)[name], got = (actualOptions as Record<string, unknown>)[name];
        return isDeepStrictEqual(want, got) ? [] : [{ name, expected: want, actual: got }];
      });
      compilerOptionsMatch = original === virtualProgramPath(post.originalPath) && isDeepStrictEqual(actualOptions, expectedOptions);
      if (!compilerOptionsMatch) throw new Error("实际编译选项与官方不同");
      return project;
    };
    const preProgram = (await open(pre, true)).program;
    let postProject: Awaited<ReturnType<typeof open>> | undefined;
    // SDK diagnostics are structurally the same; our adapter type adds an open index signature.
    const diagnostics = await collectOfficialProgramDiagnostics({ pre: async () => officialProgramSource(preProgram as unknown as ApiProgramLike), post: async () => {
      postProject = await open(post, false);
      return officialPostProgramSource(postProject.program as unknown as ApiProgramLike);
    } }, { emitDeclarations: receipt.compilerOptions.declaration === true || receipt.compilerOptions.composite === true,
      captureSuggestions: receipt.captureSuggestions, sortAndDeduplicate: sortApiDiagnostics });
    diagnosticsExecuted = true;
    if (!postProject || snapshots.length !== 2 || snapshots[0]!.id === snapshots[1]!.id) throw new Error("未获得两个独立的项目快照");
    const postProgram = postProject.program;
    const audited = diagnosticCases[entry.id as keyof typeof diagnosticCases];
    const reference = entry.reference;
    const expected = reference.runnerDiagnostics ?? [];
    const libraries = probeOnly || entry.id in tripleSlashCases ? await librariesForRun() : { aliases: new Map<string, string>(), hashes: {} };
    const actualDiagnostics = diagnostics.selected.map((d) => diagnosticProjection(d, libraries.aliases));
    const expectedDiagnostics = sortApiDiagnostics(expected).map((d) => diagnosticProjection(d, new Map()));
    const referencePresent = expected.length === reference.runnerDiagnosticCount &&
      (expected.length === 0 ? reference.status === "official-run-zero" : reference.status === "baseline-file");
    const diagnosticsMatch = referencePresent && !diagnostics.countMismatch && isDeepStrictEqual(actualDiagnostics, expectedDiagnostics);
    if (probeOnly) {
      return { id: entry.id, status: "unverified" as const,
        reason: !referencePresent ? "缺少可核实官方诊断" : !diagnosticsMatch ? "诊断与官方不同" : "诊断相符；尚未核对本案其他官方断言",
        original: { path: post.originalPath, sha256: post.originalSha256 }, overlays: { pre, post },
        roots, compilerOptionsMatch, diagnosticsExecuted: true, diagnosticsMatch,
        expectedDiagnostics, actualDiagnostics };
    }
    if (!diagnosticsMatch) throw new Error(`诊断未对上：${diagnostics.selected.map(({ code }) => code).join(", ")}`);
    const emitted = (diagnostics.post.emitResult as Awaited<ReturnType<typeof postProgram.emitToString>>).outputFiles;
    if (audited) {
      const baselineSha256 = audited.baseline === null ? null : officialBaselineSha256(checkout, audited.baseline, audited.sha256!);
      if (audited.baseline !== null) {
        if (expected.length === 0 || reference.path !== `compiler/${audited.baseline}` || reference.sha256 !== baselineSha256) {
          throw new Error("官方诊断基线与清单不符");
        }
      } else if (expected.length !== 0) throw new Error("无基线的用例未证实零诊断");
      if (emitted.size !== 0) throw new Error("noEmit 仍生成了文件");
      const resolution = "resolution" in audited ? audited.resolution : null;
      if (resolution) {
        const file = await postProgram.getSourceFile(resolution.from);
        const declaration = file?.statements.find(isImportDeclaration);
        const specifier = declaration?.moduleSpecifier;
        if (!file || !specifier || !isStringLiteral(specifier) || specifier.text !== resolution.specifier ||
            (await postProgram.getResolvedModuleFromModuleSpecifier(specifier, file.fileName))?.resolvedFileName !== resolution.target) {
          throw new Error("包导入未解析到该用例要求的项目内文件");
        }
      }
      return { id: entry.id, status: "verified-with-overlay", original: { path: post.originalPath, sha256: post.originalSha256 },
        overlays: { pre, post }, roots: receipt.rootFiles, diagnostics: diagnostics.selected.length,
        checks: { assertion: "diagnostics-exact", baselineSha256, resolution,
          diagnostics: actualDiagnostics } } as const;
    }
    const tripleSlash = tripleSlashCases[entry.id as keyof typeof tripleSlashCases];
    if (tripleSlash) {
      const { baseline: file, sha256: hash, target } = tripleSlash;
      const actualHash = officialBaselineSha256(checkout, file, hash, "conformance");
      if (expected.length === 0 || reference.path !== `conformance/${file}` || reference.sha256 !== actualHash) {
        throw new Error("官方三斜线诊断基线与清单不符");
      }
      const source = await postProgram.getSourceFile("/app.ts");
      const [directive] = source?.typeReferenceDirectives ?? [];
      const resolved = source && directive && await postProgram.getResolvedTypeReferenceDirectiveFromTypeReferenceDirective(directive, source.fileName);
      if (!source || source.typeReferenceDirectives.length !== 1 || directive?.fileName !== "foo" || resolved?.resolvedFileName !== target) {
        throw new Error("三斜线类型引用未解析到预期的声明文件");
      }
      let declaration: { path: string; sha256: string; baselineSha256: string } | null = null;
      if ("declaration" in tripleSlash) {
        const want = tripleSlash.declaration;
        const sections = baseline(checkout, want.baseline, want.sha256, "conformance").split(`//// [${posix.basename(want.path)}]\r\n`);
        const actual = [...emitted].find(([name]) => name === want.path)?.[1];
        if (emitted.size !== 1 || sections.length !== 2 || !actual || actual.sourceFileName !== source.fileName || actual.text !== sections[1]) {
          throw new Error("三斜线用例的声明产物不符");
        }
        declaration = { path: want.path, sha256: sha256(actual.text),
          baselineSha256: officialBaselineSha256(checkout, want.baseline, want.sha256, "conformance") };
      } else if (emitted.size !== 0) throw new Error("noEmit 仍生成了文件");
      return { id: entry.id, status: "verified-with-overlay", original: { path: post.originalPath, sha256: post.originalSha256 },
        overlays: { pre, post }, roots: receipt.rootFiles, diagnostics: diagnostics.selected.length,
        checks: { assertion: "triple-slash-resolution", baselineSha256: actualHash, resolvedFile: resolved.resolvedFileName, declaration, sdkLibrarySha256: libraries.hashes,
          diagnostics: actualDiagnostics } } as const;
    }
    const noEmitAudit = noEmitCases[entry.id as keyof typeof noEmitCases];
    if (noEmitAudit) {
      if (expected.length || emitted.size) throw new Error("noEmit 用例有意外诊断或生成文件");
      const file = await postProgram.getSourceFile("/a.ts");
      const statement = file?.statements[0];
      const declaration = statement && isVariableStatement(statement) ? statement.declarationList.declarations[0] : undefined;
      if (!file || !declaration || !isIdentifier(declaration.name) || !declaration.initializer || !isNumericLiteral(declaration.initializer)) {
        throw new Error("未找到 noEmit 用例的已核实标识符和数值节点");
      }
      const checker = postProject.checker;
      const nodes = [declaration.name, declaration.initializer];
      const types = await Promise.all(nodes.map(async (node) => `>${node.text} : ${await checker.typeToString(await checker.getTypeAtLocation(node), declaration)}`));
      const symbol = await checker.getSymbolAtLocation(declaration.name);
      if (!symbol || symbol.declarations.length !== 1) throw new Error("noEmit 用例未返回唯一符号声明");
      const handle = symbol.declarations[0]!;
      const target = await handle.resolve(postProject);
      if (!target || String(handle.path) !== file.fileName) throw new Error("noEmit 用例的符号声明未解析到当前文件");
      const { line, character } = file.getLineAndCharacterOfPosition(target.pos);
      const symbols = [`>${declaration.name.text} : Symbol(${symbol.name}, Decl(${posix.basename(file.fileName)}, ${line}, ${character}))`];
      for (const [kind, actual] of [["types", types], ["symbols", symbols]] as const) {
        const rows = baseline(checkout, `${noEmitAudit.name}.${kind}`, noEmitAudit[kind]).split(/\r?\n/).filter((line) => line.startsWith(">"));
        if (!isDeepStrictEqual(rows, actual)) throw new Error(`noEmit 用例的 ${kind} 断言不同`);
      }
      return { id: entry.id, status: "verified-with-overlay", original: { path: post.originalPath, sha256: post.originalSha256 },
        overlays: { pre, post }, roots: receipt.rootFiles, diagnostics: 0, checks: { assertion: "no-emit-types-symbols", types, symbols,
          emitted: emitted.size,
          typesSha256: officialBaselineSha256(checkout, `${noEmitAudit.name}.types`, noEmitAudit.types),
          symbolsSha256: officialBaselineSha256(checkout, `${noEmitAudit.name}.symbols`, noEmitAudit.symbols) } } as const;
    }
    const bindingAudit = bindingCases[entry.id as keyof typeof bindingCases];
    if (bindingAudit) {
      if (expected.length) throw new Error("本用例应为零诊断");
      const { name, files, resolution, hashes, emit } = bindingAudit;
      const actualHashes = {
        types: officialBaselineSha256(checkout, `${name}.types`, hashes.types),
        symbols: officialBaselineSha256(checkout, `${name}.symbols`, hashes.symbols),
        js: emit === null ? null : officialBaselineSha256(checkout, `${name}.js`, emit.hash),
      };
      const bindings = await checkOverlayBindings(postProject, files, resolution, {
        types: baseline(checkout, `${name}.types`, hashes.types), symbols: baseline(checkout, `${name}.symbols`, hashes.symbols),
      });
      if (emit === null && emitted.size !== 0) throw new Error("noEmit 仍生成了文件");
      const outputs = emit === null ? null : checkEmitSections(baseline(checkout, `${name}.js`, emit.hash), [emit], emitted);
      return { id: entry.id, status: "verified-with-overlay", original: { path: post.originalPath, sha256: post.originalSha256 },
        overlays: { pre, post }, roots: receipt.rootFiles, diagnostics: 0,
        checks: { assertion: "bindings-types-symbols-emit", baselines: actualHashes, ...bindings, outputs } } as const;
    }
    const deprecated = deprecatedById.get(entry.id);
    if (deprecated) {
      const { name, types, symbols, js, errors } = deprecated;
      const actualHashes = {
        types: officialBaselineSha256(checkout, `${name}.types`, types),
        symbols: officialBaselineSha256(checkout, `${name}.symbols`, symbols),
        js: officialBaselineSha256(checkout, `${name}.js`, js),
        errors: officialBaselineSha256(checkout, `${name}.errors.txt`, errors),
      };
      if (expected.length === 0 || reference.path !== `compiler/${name}.errors.txt` || reference.sha256 !== actualHashes.errors) {
        throw new Error("过时选项用例的官方诊断基线与清单不同");
      }
      const source = "/foo/a.ts";
      const bindings = await checkOverlayBindings(postProject, [{ path: source, label: source }], null, {
        types: baseline(checkout, `${name}.types`, types), symbols: baseline(checkout, `${name}.symbols`, symbols),
      });
      const emitBaseline = baseline(checkout, `${name}.js`, js);
      const expectedOutputs = [{ path: "/foo/a.js", source }];
      const outputs = checkEmitSections(emitBaseline, expectedOutputs, emitted);
      const noCheck = virtualInheritedConfig(input, { ...compilerOptions, noCheck: true });
      const unchecked = await (await open(noCheck, false, true)).program.emitToString();
      if (unchecked.emitSkipped) throw new Error("noCheck 未生成过时选项用例的产物");
      const uncheckedOutputs = checkEmitSections(emitBaseline, expectedOutputs, unchecked.outputFiles);
      return { id: entry.id, status: "verified-with-overlay", original: { path: post.originalPath, sha256: post.originalSha256 },
        overlays: { pre, post, noCheck }, roots: receipt.rootFiles, diagnostics: expected.length,
        checks: { assertion: "deprecated-config-types-symbols-emit", baselines: actualHashes, ...bindings,
          diagnostics: actualDiagnostics, outputs, uncheckedOutputs } } as const;
    }
    const composite = compositeEmitCases[entry.id as keyof typeof compositeEmitCases];
    if (composite) {
      if (expected.length || receipt.compilerOptions.declaration === true) throw new Error("该组合输出核对只支持无需独立重编译声明的 composite 用例");
      const { name, hashes, jsPath, fullPaths } = composite;
      const actualHashes = {
        types: officialBaselineSha256(checkout, `${name}.types`, hashes.types),
        symbols: officialBaselineSha256(checkout, `${name}.symbols`, hashes.symbols),
        js: officialBaselineSha256(checkout, `${name}.js`, hashes.js),
      };
      const source = "/foo/test.ts";
      const bindings = await checkOverlayBindings(postProject, [{ path: source, label: source }], null, {
        types: baseline(checkout, `${name}.types`, hashes.types), symbols: baseline(checkout, `${name}.symbols`, hashes.symbols),
      });
      const emitBaseline = baseline(checkout, `${name}.js`, hashes.js);
      const outputs = checkCompositeEmit(emitBaseline, [jsPath, "/foo/out/test.d.ts"], source, fullPaths, emitted);
      const noCheck = virtualInheritedConfig(input, { ...compilerOptions, noCheck: true });
      const unchecked = await (await open(noCheck, false, true)).program.emitToString();
      if (unchecked.emitSkipped || unchecked.diagnostics.length) throw new Error("noCheck 未成功生成产物");
      const uncheckedOutputs = checkCompositeEmit(emitBaseline, [jsPath, "/foo/out/test.d.ts"], source, fullPaths, unchecked.outputFiles);
      if (!isDeepStrictEqual(outputs, uncheckedOutputs)) throw new Error("noCheck 输出与完整检查不同");
      return { id: entry.id, status: "verified-with-overlay", original: { path: post.originalPath, sha256: post.originalSha256 },
        overlays: { pre, post, noCheck }, roots: receipt.rootFiles, diagnostics: 0,
        checks: { assertion: "composite-js-declaration-emit", baselines: actualHashes, ...bindings, outputs, uncheckedOutputs } } as const;
    }
    const emitAudit = multiEmitCases[entry.id as keyof typeof multiEmitCases];
    if (emitAudit) {
      if (expected.length !== 0) throw new Error("本用例应为零诊断");
      const { entries, outputSha256 } = checkEmitSections(baseline(checkout, emitAudit.baseline, emitAudit.sha256), emitAudit.outputs, emitted);
      return { id: entry.id, status: "verified-with-overlay", original: { path: post.originalPath, sha256: post.originalSha256 },
        overlays: { pre, post }, roots: receipt.rootFiles, diagnostics: 0,
        checks: { assertion: "multi-js-exact", baselineSha256: officialBaselineSha256(checkout, emitAudit.baseline, emitAudit.sha256), entries, outputSha256 } } as const;
    }
    if (entry.id === typesCase) {
      const errorsHash = officialBaselineSha256(checkout, "tsconfigSimpleTest.errors.txt", typedBaselines.errors);
      if (expected.length === 0 || reference.path !== "compiler/tsconfigSimpleTest.errors.txt" || reference.sha256 !== errorsHash) {
        throw new Error("官方诊断基线与清单不符");
      }
      const checks = await checkTypedBaseline(checkout, postProject, emitted);
      return { id: entry.id, status: "verified-with-overlay", original: { path: post.originalPath, sha256: post.originalSha256 },
        overlays: { pre, post }, roots: receipt.rootFiles, diagnostics: diagnostics.selected.length,
        checks: { ...checks, diagnostics: actualDiagnostics } } as const;
    }
    if (expected.length !== 0) throw new Error("本用例应为零诊断");
    const checks = entry.id === emitCase ? (() => {
      const source = baseline(checkout, "declarationEmitJsReExportDefault.js", declarationBaseline).split("//// [index.d.mts]\r\n");
      const path = "/index.d.mts" as const;
      const text = [...emitted].find(([name]) => name === path)?.[1].text;
      if (source.length !== 2 || emitted.size !== 1 || text === undefined || text !== source[1]) throw new Error("声明输出与官方基线不同");
      return { assertion: "declaration-exact", path, sha256: sha256(text),
        baselineSha256: officialBaselineSha256(checkout, "declarationEmitJsReExportDefault.js", declarationBaseline) };
    })() : await (async () => {
      const stem = posix.basename(entry.configuration!.configuredName, ".ts");
      baseline(checkout, `${stem}.types`, sideEffectBaseline);
      baseline(checkout, `${stem}.symbols`, sideEffectBaseline);
      // The pinned baselines contain only the source line, no annotated type or symbol.
      const file = await postProgram.getSourceFile(receipt.rootFiles[0]!);
      const statement = file?.statements[0];
      if (!file || !statement || !isImportDeclaration(statement) || statement.importClause || !statement.moduleSpecifier ||
          !isStringLiteral(statement.moduleSpecifier)) throw new Error("未读取官方副作用导入");
      const specifier = statement.moduleSpecifier;
      const resolved = await postProgram.getResolvedModuleFromModuleSpecifier(specifier, file.fileName);
      const expected = "/.src/node_modules/source-map-support/register.js";
      if (specifier.text !== "source-map-support/register" || resolved?.resolvedFileName !== expected || emitted.size !== 0) {
        throw new Error("副作用导入没有解析到用例内的 JS，或 noEmit 仍生成了文件");
      }
      return { assertion: "side-effect-import", specifier: specifier.text, resolved: expected,
        baselineSha256: officialBaselineSha256(checkout, `${stem}.types`, sideEffectBaseline) };
    })();
    return { id: entry.id, status: "verified-with-overlay", original: { path: post.originalPath, sha256: post.originalSha256 },
      overlays: { pre, post }, roots: receipt.rootFiles, diagnostics: 0, checks } as const;
  } catch (error) {
    if (!probeOnly) throw error;
    return { id: entry.id, status: "unverified" as const, reason: error instanceof Error ? error.message : String(error),
      original: { path: post.originalPath, sha256: post.originalSha256 }, overlays: { pre, post },
      roots: roots ?? null, expectedRoots: receipt.rootFiles, compilerOptionsMatch, optionDifferences, diagnosticsExecuted, diagnosticsMatch: null };
  } finally {
    try { await Promise.all(snapshots.map((snapshot) => snapshot.dispose())); } finally { await api.close(); }
  }
}

async function main(args: string[]) {
  const [checkout, output, ...options] = args;
  let full = false;
  let releaseKey: Ts71ProgramRelease = "beta";
  for (const option of options) {
    if (option === "--all-embedded") full = true;
    else if (option.startsWith("--release=")) releaseKey = ts71ProgramRelease(option.slice("--release=".length));
    else throw new Error(`未知参数：${option}`);
  }
  if (!checkout || !output) {
    throw new Error("用法：bun scripts/official-ts71-config-overlay.ts <固定 TypeScript 检出> <report.json> [--all-embedded] [--release=beta|rc]");
  }
  const currentPin = officialTs71Pin(releaseKey);
  const currentScope = officialTs71EmbeddedScope(releaseKey);
  const descriptor = TS71_PROGRAM_RELEASES[releaseKey];
  if (execFileSync("git", ["-C", checkout, "rev-parse", "HEAD"], { encoding: "utf8" }).trim() !== currentPin.typescriptCommit) {
    throw new Error("TypeScript 检出不是锁定提交");
  }
  const raw = gunzipSync(readFileSync(new URL(`../config/evidence/${descriptor.evidenceDirectory}/program.json.gz`, import.meta.url)), { maxOutputLength: 64 * 1024 * 1024 });
  if (sha256(raw) !== currentPin.program.inventorySha256) throw new Error("官方清单摘要不同");
  const entries = new Map(executableEntries(verifyOfficialInventory(JSON.parse(raw.toString("utf8")), releaseKey)).map((row) => [row.id, row]));
  const overlayById = new Map(reviewed.map(({ id, options }) => [id, options]));
  const scope = [...entries.values()].filter(({ configuration }) => {
    const options = configuration?.runnerInput?.compilerOptions;
    return typeof options?.configFilePath === "string" && options.runExternalCode !== true;
  });
  const scopeById = new Map(currentScope.cases.map((row) => [row.id, row]));
  if (currentScope.inventorySha256 !== currentPin.program.inventorySha256 || currentScope.runnerCommit !== currentPin.typescriptCommit ||
      scopeById.size !== currentScope.cases.length || scopeById.size !== scope.length || scope.some(({ id }) => !scopeById.has(id)) ||
      overlayById.size !== reviewed.length || reviewed.some(({ id }) => !scopeById.has(id))) {
    throw new Error("嵌入配置范围与固定官方清单不符");
  }
  const ids = full ? scope.map(({ id }) => id) : reviewed.map(({ id }) => id);
  let libraries: ReturnType<typeof overlayLibraryAliases> | undefined;
  const librariesForRun = () => libraries ??= overlayLibraryAliases(checkout, releaseKey);
  const rows = [];
  for (const id of ids) {
    const entry = entries.get(id)!;
    const audited = overlayById.get(id);
    const baselineKinds = scopeById.get(id)!.officialBaselineKinds;
    try {
      const result = await runCase(checkout, entry, audited ?? overlayOptionsFromSettings(entry.configuration!.settings), audited === undefined, librariesForRun, releaseKey);
      rows.push({ ...result, officialBaselineKinds: baselineKinds });
    } catch (error) {
      rows.push({ id, status: "unverified", reason: error instanceof Error ? error.message : String(error), officialBaselineKinds: baselineKinds });
    }
  }
  const verified = rows.filter(({ status }) => status === "verified-with-overlay").length;
  const coverageComplete = verified === scope.length;
  const diagnosticsExecuted = rows.filter((row) => row.status === "verified-with-overlay" || ("diagnosticsExecuted" in row && row.diagnosticsExecuted)).length;
  const diagnosticsMatched = rows.filter((row) => row.status === "verified-with-overlay" || ("diagnosticsMatch" in row && row.diagnosticsMatch === true)).length;
  const release = { version: descriptor.version, adapter: descriptor.reportAdapter };
  writeFileSync(output, JSON.stringify({ mode: "virtual-inherited-config", release, runnerCommit: currentPin.typescriptCommit,
    inventorySha256: currentPin.program.inventorySha256, officialInstances: scope.length, coverageComplete, originalInvocation: false,
    verified, selected: rows.length, diagnosticsExecuted, diagnosticsMatched, rows }, null, 2) + "\n", { flag: "wx" });
  console.log(`${coverageComplete ? "虚拟配置断言已核对" : "覆盖不完整"}｜虚拟继承配置验证 ${verified}/${scope.length}；本次尝试 ${rows.length} 条（不计为官方原样执行）`);
  // The command succeeds when the ledger is produced and the reviewed assertions still pass, even while coverage is incomplete.
  if (verified !== reviewed.length) process.exitCode = 1;
}

if (import.meta.main) await main(process.argv.slice(2));
