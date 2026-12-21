import { isBuiltin } from "node:module";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

function restricted(name) {
  return isBuiltin(name) || /^(electron|openclaw|@openclaw)(\/|$)/.test(name)
    || /^@capsule\/(?!(shared|ui)(\/|$))/.test(name)
    || /(^|\/)packages\/(?!(shared|ui)\/)/.test(name);
}

it("keeps runtime imports in the renderer on the public side of IPC", () => {
  const root = "apps/desktop/src/renderer/src";
  const violations = [];
  for (const path of readdirSync(root, { recursive: true })) {
    if (!/\.tsx?$/.test(path) || /\.(test|d)\.tsx?$/.test(path)) continue;
    const file = ts.createSourceFile(path, readFileSync(join(root, path), "utf8"), ts.ScriptTarget.Latest);
    function inspect(node) {
      let target;
      if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly) target = node.moduleSpecifier;
      if (ts.isExportDeclaration(node) && !node.isTypeOnly) target = node.moduleSpecifier;
      if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) && node.expression.text === "require"))) target = node.arguments[0];
      if (target && ts.isStringLiteral(target) && restricted(target.text)) violations.push([path, target.text]);
      ts.forEachChild(node, inspect);
    }
    inspect(file);
  }
  expect(violations).toEqual([]);
}, 30000);
