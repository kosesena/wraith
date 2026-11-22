// Requirement 2: which tests cite which requirement, read from the TypeScript AST (never run).
import ts from 'typescript';
import { compareIds } from './requirements.js';
import type { CitationResult, TestCitation } from './types.js';

const NAME_GROUP = /\[(R\d+\.\d+(?:\s*,\s*R\d+\.\d+)*)\]/g;
const VALIDATES = /Validates:\s*Requirements?\s+((?:\d+\.\d+)(?:\s*(?:,|&|\band\b)\s*\d+\.\d+)*)/gi;
const TEST_FNS = new Set(['it', 'test']);
const SUITE_FNS = new Set(['describe', 'suite']);
const MODIFIERS = new Set(['only', 'skip', 'concurrent', 'todo', 'fails', 'sequential']);

/** `it`, `it.only`, `test.concurrent.skip` ... -> base name, or null */
function calleeBase(expr: ts.Expression): string | null {
  if (ts.isIdentifier(expr)) return expr.text;
  if (ts.isPropertyAccessExpression(expr) && MODIFIERS.has(expr.name.text)) return calleeBase(expr.expression);
  return null;
}

function staticTitle(node: ts.Expression | undefined): string | null {
  if (!node) return null;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  return null;
}

export function idsInName(name: string): string[] {
  const ids: string[] = [];
  for (const m of name.matchAll(NAME_GROUP)) {
    for (const part of (m[1] as string).split(',')) ids.push(part.trim().slice(1));
  }
  return ids;
}

export function idsInComment(text: string): string[] {
  const ids: string[] = [];
  for (const m of text.matchAll(VALIDATES)) {
    for (const part of (m[1] as string).split(/\s*(?:,|&|\band\b)\s*/i)) if (part) ids.push(part.trim());
  }
  return ids;
}

function commentsOf(node: ts.Node, sf: ts.SourceFile): string {
  const text = sf.getFullText();
  const parts: string[] = [];
  // comments directly above the statement holding the call
  let stmt: ts.Node = node;
  while (stmt.parent && !ts.isExpressionStatement(stmt) && !ts.isSourceFile(stmt.parent)) stmt = stmt.parent;
  for (const r of ts.getLeadingCommentRanges(text, stmt.getFullStart()) ?? []) parts.push(text.slice(r.pos, r.end));
  // and every comment inside the test callback
  const cb = (node as ts.CallExpression).arguments[1];
  if (cb) {
    const body = text.slice(cb.getFullStart(), cb.getEnd());
    for (const m of body.matchAll(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g)) parts.push(m[0]);
  }
  return parts.join('\n');
}

export function parseCitations(files: { path: string; text: string }[]): CitationResult {
  const citations: TestCitation[] = [];
  const warnings: string[] = [];

  for (const file of files) {
    const sf = ts.createSourceFile(file.path, file.text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const walk = (node: ts.Node, suites: string[]): void => {
      if (ts.isCallExpression(node)) {
        const base = calleeBase(node.expression);
        if (base && (TEST_FNS.has(base) || SUITE_FNS.has(base))) {
          const title = staticTitle(node.arguments[0]);
          if (title === null) {
            warnings.push(`${file.path}: dynamic ${base} title at line ${sf.getLineAndCharacterOfPosition(node.getStart()).line + 1}; it cannot cite a requirement`);
            return;
          }
          if (SUITE_FNS.has(base)) {
            for (const arg of node.arguments.slice(1)) walk(arg, [...suites, title]);
            return;
          }
          const fullName = [...suites, title].join(' ');
          const ids = [...new Set([...idsInName(fullName), ...idsInComment(commentsOf(node, sf))])].sort(compareIds);
          citations.push({ file: file.path, fullName, ids });
          return;
        }
      }
      ts.forEachChild(node, (child) => walk(child, suites));
    };
    walk(sf, []);
  }
  return { citations, warnings };
}
