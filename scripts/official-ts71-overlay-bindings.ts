// Assertions for bounded AST shapes; unsupported source is left unverified.
// More complicated syntax must not silently inherit this projection.
import { isDeepStrictEqual } from "node:util";
import { posix } from "node:path";
import type { Project } from "typescript-7-1/async";
import { SyntaxKind, type Node, type SourceFile } from "typescript-7-1/ast";
import { isExportAssignment, isInterfaceDeclaration, isPropertySignatureDeclaration, isIdentifier, isImportDeclaration, isLiteralTypeNode, isNamedImports, isNumericLiteral, isStringLiteral, isVariableStatement } from "typescript-7-1/ast/is";

export interface BindingBaselineSection { file: string; rows: string[] }

export function bindingBaselineSections(text: string): BindingBaselineSection[] {
  const sections: BindingBaselineSection[] = [];
  const seen = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith("=== ")) {
      const match = /^=== (.+) ===$/.exec(line);
      if (!match?.[1] || seen.has(match[1])) throw new Error("类型或符号基线的文件段重复或格式错误");
      seen.add(match[1]);
      sections.push({ file: match[1], rows: [] });
    } else if (line.startsWith(">")) {
      if (!sections.length) throw new Error("类型或符号基线缺少文件段");
      sections.at(-1)!.rows.push(line);
    }
  }
  if (!sections.length) throw new Error("类型或符号基线缺少文件段");
  return sections;
}

export interface BindingFile { path: string; label: string }
export interface BindingResolution { importer: string; specifier: string; target: string }

export async function checkOverlayBindings(project: Project, files: readonly BindingFile[], resolution: BindingResolution | null,
  reference: { types: string; symbols: string }) {
  const sourceFiles = new Map<string, SourceFile>();
  const types: BindingBaselineSection[] = [], symbols: BindingBaselineSection[] = [];
  let resolved: BindingResolution | null = null;
  for (const { path } of files) {
    const file = await project.program.getSourceFile(path);
    if (!file || file.fileName !== path) throw new Error(`未加载类型或符号基线文件：${path}`);
    if (sourceFiles.has(path)) throw new Error(`类型或符号基线文件重复：${path}`);
    sourceFiles.set(path, file);
  }
  for (const { path, label } of files) {
    const file = sourceFiles.get(path)!;
    const typeRows: string[] = [], symbolRows: string[] = [];
    const nodes: Node[] = [];
    const symbolOnly = new Set<Node>();
    const qualifiedSymbol = new Set<Node>();
    for (const statement of file.statements) {
      if (isImportDeclaration(statement)) {
        const clause = statement.importClause, bindings = clause?.namedBindings, specifier = statement.moduleSpecifier;
        if (clause?.name || !bindings || !isNamedImports(bindings) || !specifier || !isStringLiteral(specifier) ||
            bindings.elements.some(({ propertyName, isTypeOnly }) => propertyName !== undefined || isTypeOnly)) {
          throw new Error(`未支持的导入断言：${path}`);
        }
        if (!resolution || path !== resolution.importer || specifier.text !== resolution.specifier || resolved) {
          throw new Error(`导入不符合已审读的模块解析断言：${path}`);
        }
        const actual = await project.program.getResolvedModuleFromModuleSpecifier(specifier, path);
        if (actual?.resolvedFileName !== resolution.target) throw new Error(`模块解析目标不同：${specifier.text}`);
        resolved = { importer: path, specifier: specifier.text, target: actual.resolvedFileName };
        nodes.push(...bindings.elements.map(({ name }) => name));
      } else if (isVariableStatement(statement)) {
        const [declaration] = statement.declarationList.declarations;
        if (statement.declarationList.declarations.length !== 1 || !declaration || !isIdentifier(declaration.name)) {
          throw new Error(`未支持的变量断言：${path}`);
        }
        if (declaration.type) {
          // The official type walker includes the declared name but excludes
          // the literal in a type annotation. Only the audited numeric form
          // without an initializer is supported here.
          if (declaration.initializer || !isLiteralTypeNode(declaration.type) || !isNumericLiteral(declaration.type.literal)) {
            throw new Error(`未支持的变量类型断言：${path}`);
          }
          nodes.push(declaration.name);
        } else {
          const initializer = declaration.initializer;
          if (!initializer || !(isIdentifier(initializer) || isNumericLiteral(initializer))) throw new Error(`未支持的变量初始值：${path}`);
          nodes.push(declaration.name, initializer);
        }
      } else if (isInterfaceDeclaration(statement)) {
        if (statement.typeParameters?.length || statement.heritageClauses?.length) throw new Error(`未支持的接口断言：${path}`);
        nodes.push(statement.name);
        symbolOnly.add(statement.name);
        for (const member of statement.members) {
          if (!isPropertySignatureDeclaration(member) || !isIdentifier(member.name) || member.type?.kind !== SyntaxKind.NumberKeyword) {
            throw new Error(`未支持的接口属性断言：${path}`);
          }
          nodes.push(member.name);
          qualifiedSymbol.add(member.name);
        }
      } else if (isExportAssignment(statement) && !statement.isExportEquals && isIdentifier(statement.expression)) {
        nodes.push(statement.expression);
      } else throw new Error(`未支持的语法，不能核实完整基线：${path}`);
    }
    const checker = project.checker;
    const actualTypes = await checker.getTypeAtLocation(nodes);
    const actualSymbols = await checker.getSymbolAtLocation(nodes);
    for (const [index, node] of nodes.entries()) {
      const text = node.getText(file);
      if (!symbolOnly.has(node)) typeRows.push(`>${text} : ${await checker.typeToString(actualTypes[index]!, node.parent)}`);
      const symbol = actualSymbols[index];
      if (!symbol) continue;
      const declarations = [];
      for (const handle of symbol.declarations) {
        const owner = sourceFiles.get(String(handle.path));
        const target = owner && await handle.resolve(project);
        if (!owner || !target) throw new Error(`未核实的符号声明文件：${handle.path}`);
        const { line, character } = owner.getLineAndCharacterOfPosition(target.pos);
        declarations.push(`Decl(${posix.basename(owner.fileName)}, ${line}, ${character})`);
      }
      const name = qualifiedSymbol.has(node) ? await checker.getFullyQualifiedName(symbol) : symbol.name;
      symbolRows.push(`>${text} : Symbol(${[name, ...declarations].join(", ")})`);
    }
    types.push({ file: label, rows: typeRows });
    symbols.push({ file: label, rows: symbolRows });
  }
  if (resolution !== null && !resolved) throw new Error("未观察到要求核对的导入");
  for (const [kind, actual] of [["types", types], ["symbols", symbols]] as const) {
    if (!isDeepStrictEqual(bindingBaselineSections(reference[kind]), actual)) throw new Error(`官方 ${kind} 基线的逐文件断言不同：${JSON.stringify(actual)}`);
  }
  return { types, symbols, resolution: resolved };
}
