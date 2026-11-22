import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { readReport, sliceSource } from '../src/report.js';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/demo/report.json', import.meta.url), 'utf8'));

describe('readReport', () => {
  it('normalises mutants and tests from a schema 1 report [R3.1]', () => {
    const r = readReport(fixture, 'report.json');
    expect(r.mutants).toHaveLength(8);
    expect(r.mutants[2]).toEqual({
      id: '3', file: 'src/cart.ts', mutator: 'EqualityOperator', status: 'Survived', replacement: 'count <= 10',
      original: 'count < 10', start: { line: 5, column: 10 }, end: { line: 5, column: 20 }, coveredBy: ['1', '2'], killedBy: [],
    });
    expect(r.mutants[6]?.coveredBy).toEqual([]);
  });

  it('resolves test ids to names and files from testFiles [R3.2]', () => {
    const r = readReport(fixture, 'report.json');
    expect([...r.tests.entries()]).toEqual([
      ['0', { name: 'cart adds a price to the total [R1.1]', file: 'test/cart.test.ts', failed: false }],
      ['1', { name: 'cart allows a ninth item', file: 'test/cart.test.ts', failed: false }],
      ['2', { name: 'cart module loads [infra]', file: 'test/cart.test.ts', failed: false }],
    ]);
  });

  it('marks a test reported as Failed [R3.2]', () => {
    const json = { ...fixture, testFiles: { 't.ts': { tests: [{ id: '9', name: 'x', status: 'Failed' }] } } };
    expect(readReport(json, 'r.json').tests.get('9')).toEqual({ name: 'x', file: 't.ts', failed: true });
  });

  it('rejects an unsupported schemaVersion naming found and supported versions [R3.3]', () => {
    expect(() => readReport({ ...fixture, schemaVersion: '2.0' }, 'r.json')).toThrow('r.json: unsupported schemaVersion "2.0"; supported major version is 1');
    expect(() => readReport({ ...fixture, schemaVersion: undefined }, 'r.json')).toThrow('unsupported schemaVersion ""');
  });

  it('rejects something that is not a report object [R3.4]', () => {
    expect(() => readReport([], 'list.json')).toThrow('list.json: not a mutation report');
    expect(() => readReport(null, 'null.json')).toThrow('null.json: not a mutation report');
    expect(() => readReport({ schemaVersion: '1.0' }, 'nofiles.json')).toThrow('nofiles.json: report has no "files"');
  });

  it('requires coveredBy on counted mutants: perTest coverage [R3.5]', () => {
    const files = JSON.parse(JSON.stringify(fixture.files));
    delete files['src/cart.ts'].mutants[0].coveredBy;
    expect(() => readReport({ ...fixture, files }, 'r.json')).toThrow('r.json: mutant 1 has no coveredBy data; run Stryker with coverageAnalysis: "perTest"');
  });

  it('does not require coveredBy on NoCoverage, Ignored or CompileError mutants [R3.5]', () => {
    const files = JSON.parse(JSON.stringify(fixture.files));
    files['src/cart.ts'].mutants = [
      { id: 'a', status: 'Ignored', replacement: 'x', location: { start: { line: 1, column: 1 }, end: { line: 1, column: 2 } } },
      { id: 'b', status: 'CompileError', replacement: 'y', location: { start: { line: 1, column: 1 }, end: { line: 1, column: 2 } } },
    ];
    expect(readReport({ ...fixture, files }, 'r.json').mutants.map((m) => [m.id, m.coveredBy])).toEqual([['a', []], ['b', []]]);
  });

  it('slices the original code by 1-based, end-exclusive location [R3.6]', () => {
    const src = 'line one\n  return a + b;\nend';
    expect(sliceSource(src, { line: 2, column: 10 }, { line: 2, column: 15 })).toBe('a + b');
    expect(sliceSource(src, { line: 1, column: 6 }, { line: 3, column: 2 })).toBe('one\n  return a + b;\ne');
    expect(sliceSource('a\nb\nc\nd', { line: 1, column: 1 }, { line: 4, column: 2 })).toBe('a\nb\nc\nd');
    const r = readReport(fixture, 'report.json');
    expect(r.mutants[0]?.original).toBe('total + price');
  });

  it('uses forward slashes in file paths [R5.2]', () => {
    const json = JSON.parse(JSON.stringify(fixture));
    json.files = { 'src\\win\\cart.ts': json.files['src/cart.ts'] };
    json.testFiles = { 'test\\cart.test.ts': json.testFiles['test/cart.test.ts'] };
    const r = readReport(json, 'r.json');
    expect(r.mutants[0]?.file).toBe('src/win/cart.ts');
    expect(r.tests.get('0')?.file).toBe('test/cart.test.ts');
  });
});
