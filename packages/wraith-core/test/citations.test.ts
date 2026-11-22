import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { idsInComment, idsInName, parseCitations } from '../src/citations.js';

const one = (text: string) => parseCitations([{ path: 'test/a.test.ts', text }]);

describe('parseCitations', () => {
  it('reads [R1.2] and [R1.2, R3.1] groups in test names [R2.1]', () => {
    const { citations } = one(`it('first [R1.2]', () => {});\ntest('both [R1.2, R3.1]', () => {});`);
    expect(citations).toEqual([
      { file: 'test/a.test.ts', fullName: 'first [R1.2]', ids: ['1.2'] },
      { file: 'test/a.test.ts', fullName: 'both [R1.2, R3.1]', ids: ['1.2', '3.1'] },
    ]);
  });

  it('reads "Validates: Requirements" comments above and inside a test [R2.2]', () => {
    const { citations } = one(`// Validates: Requirements 1.2, 1.5
it('above', () => {});
it('inside', () => {
  /* Validates: Requirement 2.1 and 2.3 & 2.4 */
});`);
    expect(citations.map((c) => c.ids)).toEqual([['1.2', '1.5'], ['2.1', '2.3', '2.4']]);
  });

  it('unions name and comment citations, de-duplicated and in numeric order [R2.3]', () => {
    const { citations } = one(`// Validates: Requirements 1.10, 1.2
it('mix [R1.2, R1.3]', () => {});`);
    expect(citations[0]?.ids).toEqual(['1.2', '1.3', '1.10']);
  });

  it('records [infra] and uncited tests with no IDs [R2.4]', () => {
    const { citations } = one(`it('setup [infra]', () => {});\nit('plain', () => {});`);
    expect(citations.map((c) => c.ids)).toEqual([[], []]);
  });

  it('joins describe titles and the test title with single spaces [R2.5]', () => {
    const { citations } = one(`describe('loans', () => {
  describe.skip('fees', () => {
    it.only('late [R1.1]', () => {});
  });
  suite('holds', () => { test.concurrent(\`expire [R2.1]\`, () => {}); });
});`);
    expect(citations.map((c) => c.fullName)).toEqual(['loans fees late [R1.1]', 'loans holds expire [R2.1]']);
  });

  it('warns about a dynamic title and records no citation for it [R2.6]', () => {
    const { citations, warnings } = one(`const n = 3;\nit(\`case \${n} [R1.1]\`, () => {});\nit('ok [R1.1]', () => {});`);
    expect(citations.map((c) => c.fullName)).toEqual(['ok [R1.1]']);
    expect(warnings).toEqual(['test/a.test.ts: dynamic it title at line 2; it cannot cite a requirement']);
  });

  it('parses source without running it, so syntax a runtime would reject still parses [R2.8]', () => {
    const { citations } = one(`it('never runs [R4.1]', () => { throw new Error('boom'); });\nundefinedFn();`);
    expect(citations).toEqual([{ file: 'test/a.test.ts', fullName: 'never runs [R4.1]', ids: ['4.1'] }]);
  });

  it('ignores calls that are not tests [R2.1]', () => {
    const { citations } = one(`expect('x [R1.1]').toBe(1);\nfoo.it('nope [R1.2]', () => {});\nit.each([1])('each [R1.3]', () => {});`);
    expect(citations).toEqual([]);
  });

  it('extracts ids from names and comments directly [R2.1, R2.2]', () => {
    expect(idsInName('a [R1.2] b [R3.4, R5.6]')).toEqual(['1.2', '3.4', '5.6']);
    expect(idsInName('no [r1.2] [R1] citations')).toEqual([]);
    expect(idsInComment('x Validates: Requirement 7.1 y validates: requirements 8.2,8.3')).toEqual(['7.1', '8.2', '8.3']);
    expect(idsInComment('Validates 1.2')).toEqual([]);
  });

  // Property 10: any ID set written into a name or a comment comes back sorted and de-duplicated
  it('property: citation round trip [R2.1, R2.2, R2.3]', () => {
    const id = fc.tuple(fc.integer({ min: 1, max: 30 }), fc.integer({ min: 1, max: 30 })).map(([a, b]) => `${a}.${b}`);
    fc.assert(fc.property(fc.array(id, { minLength: 1, maxLength: 5 }), fc.array(id, { minLength: 1, maxLength: 5 }), (inName, inComment) => {
      const text = `// Validates: Requirements ${inComment.join(', ')}\nit('t [${inName.map((x) => `R${x}`).join(', ')}]', () => {});`;
      const expected = [...new Set([...inName, ...inComment])].sort((a, b) => {
        const [a1, a2] = a.split('.').map(Number) as [number, number];
        const [b1, b2] = b.split('.').map(Number) as [number, number];
        return a1 - b1 || a2 - b2;
      });
      expect(one(text).citations[0]?.ids).toEqual(expected);
    }));
  });
});
