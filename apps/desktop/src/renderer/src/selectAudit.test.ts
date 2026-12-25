import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * The audit that keeps one kind of dropdown in the window (U.28): every choice
 * goes through `Select`, never a native `<select>`, whose button and popup are
 * Chromium's own.
 */

const HERE = import.meta.dirname;

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) && !name.includes('.test.') ? [path] : [];
  });
}

/** Where a file makes a native select: in JSX, or by name. */
function nativeSelects(path: string, source = readFileSync(path, 'utf8')): string[] {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    const jsx =
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      node.tagName.getText() === 'select';
    const made =
      ts.isCallExpression(node) &&
      /\bcreateElement$/.test(node.expression.getText()) &&
      node.arguments[0]?.getText().slice(1, -1) === 'select';
    if (jsx || made) {
      const line = file.getLineAndCharacterOfPosition(node.getStart()).line + 1;
      found.push(`${relative(HERE, path)}:${String(line)}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

describe('the interface’s dropdowns', () => {
  it('are all `Select`, none a native <select>', () => {
    expect(sources(HERE).flatMap((path) => nativeSelects(path))).toEqual([]);
  });

  it('would find one written in JSX or made by name', () => {
    const jsx = `<div>\n  <select value={a} />\n</div>;\ndocument.createElement('select');`;
    expect(nativeSelects(join(HERE, 'probe.tsx'), jsx)).toEqual(['probe.tsx:2', 'probe.tsx:4']);
  });
});
