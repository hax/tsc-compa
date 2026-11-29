// Fixed official TranspileRunner denominators shared by the publisher and Pages stager.
//
// The ID digest is SHA-256 over JSON.stringify(ids sorted lexicographically).
// It is not derived from a producer summary, so a truncated artifact cannot be
// made publishable by lowering its row, source or pass counts consistently.
import { createHash } from "node:crypto";

export const OFFICIAL_TRANSPILE_REFERENCE = {
  "5.9.3": {
    instances: 37,
    sources: 22,
    idsSha256: "8c30e665d4ae509a966f33e9e144b78c08711502f4007c6de2fade411e281229",
    release: null,
  },
  "6.0.3": {
    instances: 37,
    sources: 22,
    idsSha256: "8c30e665d4ae509a966f33e9e144b78c08711502f4007c6de2fade411e281229",
    release: null,
  },
  "7.1.0-beta": {
    instances: 41,
    sources: 25,
    idsSha256: "74f93a794798efc258c8a42bfd23cf6bea61fcad316d4fcbdc28617708127ff7",
    release: Object.freeze({
      sourceBlob: "config/evidence/ts71/transpile.json.gz",
      sourceSha256: "84381544f1ba7532f3f20ff7167beccd3eea3828824cf8fe04015ce00d9a3d8e",
      runId: 46288892782,
      artifactId: 15321232046,
      artifactMember: "transpile-inventory.json",
      artifactZipSha256: "b37a3983bedbf75397b56af29ea7cc3ddf7f4f31c53dde7902bb5291a4aede4f",
    }),
  },
} as const;

export type OfficialTranspileReferenceVersion = keyof typeof OFFICIAL_TRANSPILE_REFERENCE;

/** Exact official IDs, copied from the producer's pinned registration output. */
export const OFFICIAL_TRANSPILE_IDS: Record<OfficialTranspileReferenceVersion, readonly string[]> = {
  "5.9.3": [
    "transpile/declarationAsyncAndGeneratorFunctions.ts#default:declaration",
    "transpile/declarationAsyncAndGeneratorFunctions.ts#default:js",
    "transpile/declarationBasicSyntax.ts#declarationMap=false:declaration",
    "transpile/declarationBasicSyntax.ts#declarationMap=false:js",
    "transpile/declarationBasicSyntax.ts#declarationMap=true:declaration",
    "transpile/declarationBasicSyntax.ts#declarationMap=true:js",
    "transpile/declarationComputedPropertyNames.ts#default:declaration",
    "transpile/declarationCrossFileInferences.ts#default:declaration",
    "transpile/declarationCrossFileInferences.ts#default:js",
    "transpile/declarationEmitPartialNodeReuse.ts#default:declaration",
    "transpile/declarationFunctionDeclarations.ts#default:declaration",
    "transpile/declarationFunctionDeclarations.ts#default:js",
    "transpile/declarationLinkedAliases.ts#default:declaration",
    "transpile/declarationLinkedAliases.ts#default:js",
    "transpile/declarationLocalAliasOfImportAlias.ts#default:declaration",
    "transpile/declarationLocalAliasOfImportAlias.ts#default:js",
    "transpile/declarationNotInScopeTypes.ts#default:declaration",
    "transpile/declarationNotInScopeTypes.ts#default:js",
    "transpile/declarationPartialNodeReuseTypeOf.ts#default:declaration",
    "transpile/declarationRestParameters.ts#default:declaration",
    "transpile/declarationSelfReferentialConstraint.ts#default:declaration",
    "transpile/declarationSingleFileHasErrors.ts#default:declaration",
    "transpile/declarationSingleFileHasErrors.ts#default:js",
    "transpile/declarationSingleFileHasErrorsReported.ts#default:declaration",
    "transpile/declarationSingleFileHasErrorsReported.ts#default:js",
    "transpile/declarationTypeParameterConstraint.ts#default:declaration",
    "transpile/declarationTypeParameterConstraint.ts#default:js",
    "transpile/declarationTypeWithComputedName.ts#default:declaration",
    "transpile/declarationUnresolvedGlobalReferencesNoErrors.ts#default:declaration",
    "transpile/declarationUnresolvedTypeReference.ts#default:declaration",
    "transpile/declarationUnresolvedTypeReference2.ts#default:declaration",
    "transpile/declarationsSimple.ts#default:declaration",
    "transpile/declarationsSimple.ts#default:js",
    "transpile/jsWithInlineSourceMapBasic.ts#inlineSourceMap=false:js",
    "transpile/jsWithInlineSourceMapBasic.ts#inlineSourceMap=true:js",
    "transpile/jsWithSourceMapBasic.ts#sourceMap=false:js",
    "transpile/jsWithSourceMapBasic.ts#sourceMap=true:js",
  ],
  "6.0.3": [
    "transpile/declarationAsyncAndGeneratorFunctions.ts#default:declaration",
    "transpile/declarationAsyncAndGeneratorFunctions.ts#default:js",
    "transpile/declarationBasicSyntax.ts#declarationMap=false:declaration",
    "transpile/declarationBasicSyntax.ts#declarationMap=false:js",
    "transpile/declarationBasicSyntax.ts#declarationMap=true:declaration",
    "transpile/declarationBasicSyntax.ts#declarationMap=true:js",
    "transpile/declarationComputedPropertyNames.ts#default:declaration",
    "transpile/declarationCrossFileInferences.ts#default:declaration",
    "transpile/declarationCrossFileInferences.ts#default:js",
    "transpile/declarationEmitPartialNodeReuse.ts#default:declaration",
    "transpile/declarationFunctionDeclarations.ts#default:declaration",
    "transpile/declarationFunctionDeclarations.ts#default:js",
    "transpile/declarationLinkedAliases.ts#default:declaration",
    "transpile/declarationLinkedAliases.ts#default:js",
    "transpile/declarationLocalAliasOfImportAlias.ts#default:declaration",
    "transpile/declarationLocalAliasOfImportAlias.ts#default:js",
    "transpile/declarationNotInScopeTypes.ts#default:declaration",
    "transpile/declarationNotInScopeTypes.ts#default:js",
    "transpile/declarationPartialNodeReuseTypeOf.ts#default:declaration",
    "transpile/declarationRestParameters.ts#default:declaration",
    "transpile/declarationSelfReferentialConstraint.ts#default:declaration",
    "transpile/declarationSingleFileHasErrors.ts#default:declaration",
    "transpile/declarationSingleFileHasErrors.ts#default:js",
    "transpile/declarationSingleFileHasErrorsReported.ts#default:declaration",
    "transpile/declarationSingleFileHasErrorsReported.ts#default:js",
    "transpile/declarationTypeParameterConstraint.ts#default:declaration",
    "transpile/declarationTypeParameterConstraint.ts#default:js",
    "transpile/declarationTypeWithComputedName.ts#default:declaration",
    "transpile/declarationUnresolvedGlobalReferencesNoErrors.ts#default:declaration",
    "transpile/declarationUnresolvedTypeReference.ts#default:declaration",
    "transpile/declarationUnresolvedTypeReference2.ts#default:declaration",
    "transpile/declarationsSimple.ts#default:declaration",
    "transpile/declarationsSimple.ts#default:js",
    "transpile/jsWithInlineSourceMapBasic.ts#inlineSourceMap=false:js",
    "transpile/jsWithInlineSourceMapBasic.ts#inlineSourceMap=true:js",
    "transpile/jsWithSourceMapBasic.ts#sourceMap=false:js",
    "transpile/jsWithSourceMapBasic.ts#sourceMap=true:js",
  ],
  "7.1.0-beta": [
    "transpile/declarationAsyncAndGeneratorFunctions.ts#declarationAsyncAndGeneratorFunctions:declaration",
    "transpile/declarationAsyncAndGeneratorFunctions.ts#declarationAsyncAndGeneratorFunctions:js",
    "transpile/declarationBasicSyntax.ts#declarationBasicSyntax(declarationMap=false):declaration",
    "transpile/declarationBasicSyntax.ts#declarationBasicSyntax(declarationMap=false):js",
    "transpile/declarationBasicSyntax.ts#declarationBasicSyntax(declarationMap=true):declaration",
    "transpile/declarationBasicSyntax.ts#declarationBasicSyntax(declarationMap=true):js",
    "transpile/declarationComputedPropertyNames.ts#declarationComputedPropertyNames:declaration",
    "transpile/declarationCrossFileInferences.ts#declarationCrossFileInferences:declaration",
    "transpile/declarationCrossFileInferences.ts#declarationCrossFileInferences:js",
    "transpile/declarationEmitPartialNodeReuse.ts#declarationEmitPartialNodeReuse:declaration",
    "transpile/declarationFunctionDeclarations.ts#declarationFunctionDeclarations:declaration",
    "transpile/declarationFunctionDeclarations.ts#declarationFunctionDeclarations:js",
    "transpile/declarationLinkedAliases.ts#declarationLinkedAliases:declaration",
    "transpile/declarationLinkedAliases.ts#declarationLinkedAliases:js",
    "transpile/declarationLocalAliasOfImportAlias.ts#declarationLocalAliasOfImportAlias:declaration",
    "transpile/declarationLocalAliasOfImportAlias.ts#declarationLocalAliasOfImportAlias:js",
    "transpile/declarationNotInScopeTypes.ts#declarationNotInScopeTypes:declaration",
    "transpile/declarationNotInScopeTypes.ts#declarationNotInScopeTypes:js",
    "transpile/declarationPartialNodeReuseTypeOf.ts#declarationPartialNodeReuseTypeOf:declaration",
    "transpile/declarationRestParameters.ts#declarationRestParameters:declaration",
    "transpile/declarationSelfReferentialConstraint.ts#declarationSelfReferentialConstraint:declaration",
    "transpile/declarationSingleFileHasErrors.ts#declarationSingleFileHasErrors:declaration",
    "transpile/declarationSingleFileHasErrors.ts#declarationSingleFileHasErrors:js",
    "transpile/declarationSingleFileHasErrorsReported.ts#declarationSingleFileHasErrorsReported:declaration",
    "transpile/declarationSingleFileHasErrorsReported.ts#declarationSingleFileHasErrorsReported:js",
    "transpile/declarationTypeParameterConstraint.ts#declarationTypeParameterConstraint:declaration",
    "transpile/declarationTypeParameterConstraint.ts#declarationTypeParameterConstraint:js",
    "transpile/declarationTypeWithComputedName.ts#declarationTypeWithComputedName:declaration",
    "transpile/declarationUnresolvedGlobalReferencesNoErrors.ts#declarationUnresolvedGlobalReferencesNoErrors:declaration",
    "transpile/declarationUnresolvedTypeReference.ts#declarationUnresolvedTypeReference:declaration",
    "transpile/declarationUnresolvedTypeReference2.ts#declarationUnresolvedTypeReference2:declaration",
    "transpile/declarationsSimple.ts#declarationsSimple:declaration",
    "transpile/declarationsSimple.ts#declarationsSimple:js",
    "transpile/jsWithInlineSourceMapBasic.ts#jsWithInlineSourceMapBasic(inlineSourceMap=false):js",
    "transpile/jsWithInlineSourceMapBasic.ts#jsWithInlineSourceMapBasic(inlineSourceMap=true):js",
    "transpile/jsWithSourceMapBasic.ts#jsWithSourceMapBasic(sourceMap=false):js",
    "transpile/jsWithSourceMapBasic.ts#jsWithSourceMapBasic(sourceMap=true):js",
    "transpile/noModuleResolution.ts#noModuleResolution:declaration",
    "transpile/noModuleResolution.ts#noModuleResolution:js",
    "transpile/nodeModulesSelfImport.ts#nodeModulesSelfImport:js",
    "transpile/syntheticImports.tsx#syntheticImports:js",
  ],
};

export function transpileIdsSha256(ids: readonly string[]): string {
  return createHash("sha256").update(JSON.stringify([...ids].sort())).digest("hex");
}

export function verifyOfficialTranspileDenominator(
  version: OfficialTranspileReferenceVersion,
  ids: readonly string[],
  sources: readonly string[],
): void {
  const pin = OFFICIAL_TRANSPILE_REFERENCE[version];
  const sortedUnique = [...new Set(ids)].sort();
  if (ids.length !== pin.instances || sortedUnique.length !== pin.instances) {
    throw new Error(`transpile reference denominator is not the pinned ${pin.instances} instances`);
  }
  if (JSON.stringify(sortedUnique) !== JSON.stringify(OFFICIAL_TRANSPILE_IDS[version]) ||
      transpileIdsSha256(ids) !== pin.idsSha256) {
    throw new Error("transpile reference IDs are not the pinned official ID set");
  }
  if (new Set(sources).size !== pin.sources) {
    throw new Error(`transpile reference sources are not the pinned ${pin.sources} sources`);
  }
}
