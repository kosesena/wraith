import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { compareIds, parseRequirements } from '../src/requirements.js';
import { WraithError } from '../src/errors.js';

const doc = `# Requirements

### Requirement 1: Loans

**User Story:** As a member...

#### Acceptance Criteria

1. WHEN a member borrows a book, THE SYSTEM SHALL record the loan.
2. THE SYSTEM SHALL set the due date 14 days later.

### Requirement 2: Fees

#### Acceptance Criteria

1. IF fees exceed 10, THEN THE SYSTEM SHALL refuse loans.
`;

describe('parseRequirements', () => {
  it('returns one entry per numbered criterion with id and title [R1.1]', () => {
    expect(parseRequirements(doc, 'r.md')).toEqual([
      { id: '1.1', title: 'WHEN a member borrows a book, THE SYSTEM SHALL record the loan.' },
      { id: '1.2', title: 'THE SYSTEM SHALL set the due date 14 days later.' },
      { id: '2.1', title: 'IF fees exceed 10, THEN THE SYSTEM SHALL refuse loans.' },
    ]);
  });

  it('numbers criteria 1..n in order and rejects a gap [R1.2]', () => {
    const gap = '### Requirement 3: X\n\n#### Acceptance Criteria\n\n1. a\n3. b\n';
    expect(() => parseRequirements(gap, 'gap.md')).toThrow('gap.md: Requirement 3 criterion numbered 3, expected 2');
  });

  it('takes N from the "### Requirement N:" heading [R1.3]', () => {
    const md = '### Requirement 7: Seven\n\n#### Acceptance Criteria\n\n1. only one\n';
    expect(parseRequirements(md, 'x.md')).toEqual([{ id: '7.1', title: 'only one' }]);
  });

  it('ignores numbered lists outside an Acceptance Criteria section [R1.3]', () => {
    const md = '### Requirement 1: A\n\n1. not a criterion\n\n#### Acceptance Criteria\n\n1. real\n\n## Notes\n\n2. also not\n';
    expect(parseRequirements(md, 'x.md')).toEqual([{ id: '1.1', title: 'real' }]);
  });

  it('fails when there are no numbered acceptance criteria [R1.5]', () => {
    expect(() => parseRequirements('# Nothing here\n', 'empty.md')).toThrow(WraithError);
    expect(() => parseRequirements('# Nothing here\n', 'empty.md')).toThrow('empty.md: no requirements found');
  });

  it('fails naming a duplicate ID [R1.6]', () => {
    const dup = '### Requirement 1: A\n\n#### Acceptance Criteria\n\n1. a\n\n### Requirement 1: again\n\n#### Acceptance Criteria\n\n1. b\n';
    expect(() => parseRequirements(dup, 'dup.md')).toThrow('dup.md: duplicate requirement ID 1.1');
  });

  it('keeps document order even when requirement numbers do not ascend [R1.7]', () => {
    const md = '### Requirement 2: B\n\n#### Acceptance Criteria\n\n1. b\n\n### Requirement 1: A\n\n#### Acceptance Criteria\n\n1. a\n';
    expect(parseRequirements(md, 'o.md').map((r) => r.id)).toEqual(['2.1', '1.1']);
  });

  // Property 11: for any shape, IDs are i.j for every criterion, in order
  it('property: ids follow the document shape [R1.1, R1.2, R1.3, R1.7]', () => {
    fc.assert(fc.property(fc.array(fc.integer({ min: 1, max: 5 }), { minLength: 1, maxLength: 6 }), (shape) => {
      const md = shape.map((k, i) => `### Requirement ${i + 1}: r\n\n#### Acceptance Criteria\n\n${Array.from({ length: k }, (_, j) => `${j + 1}. c${i}-${j}`).join('\n')}\n`).join('\n');
      const expected = shape.flatMap((k, i) => Array.from({ length: k }, (_, j) => `${i + 1}.${j + 1}`));
      expect(parseRequirements(md, 'p.md').map((r) => r.id)).toEqual(expected);
    }));
  });

  it('orders dotted IDs numerically [R1.7]', () => {
    expect(['2.1', '1.10', '1.2', '10.1'].sort(compareIds)).toEqual(['1.2', '1.10', '2.1', '10.1']);
    expect(compareIds('1.2', '1.2')).toBe(0);
    expect(compareIds('1', '1.1')).toBeLessThan(0);
  });
});

describe('criteria written with their full ID', () => {
  const doc = [
    '### Requirement 1: Friendly reminder',
    '',
    '**User story:** As the studio, I want a nudge.',
    '',
    '1.1. WHEN an invoice is 7 days late, THE SYSTEM SHALL remind.',
    '1.2 THE SYSTEM SHALL NOT copy the manager.',
    '',
    '### Requirement 2: Firm reminder',
    '2.1. WHEN an invoice is 21 days late, THE SYSTEM SHALL remind firmly.',
  ].join('\n');

  it('reads `1.2.` lines under a requirement heading without an Acceptance Criteria heading [R1.8]', () => {
    expect(parseRequirements(doc, 'r.md')).toEqual([
      { id: '1.1', title: 'WHEN an invoice is 7 days late, THE SYSTEM SHALL remind.' },
      { id: '1.2', title: 'THE SYSTEM SHALL NOT copy the manager.' },
      { id: '2.1', title: 'WHEN an invoice is 21 days late, THE SYSTEM SHALL remind firmly.' },
    ]);
  });

  it('fails when a full ID names another requirement than its heading [R1.8]', () => {
    expect(() => parseRequirements('### Requirement 2: X\n3.1. THE SYSTEM SHALL work.\n', 'r.md')).toThrow('r.md: criterion 3.1 sits under Requirement 2');
  });

  it('fails when full IDs skip a number [R1.8, R1.2]', () => {
    expect(() => parseRequirements('### Requirement 1: X\n1.1. A.\n1.3. B.\n', 'r.md')).toThrow('r.md: Requirement 1 criterion numbered 3, expected 2');
  });

  it('fails on a repeated full ID [R1.8, R1.6]', () => {
    expect(() => parseRequirements('### Requirement 1: X\n1.1. A.\n#### Acceptance Criteria\n1. B.\n', 'r.md')).toThrow('duplicate requirement ID 1.1');
  });

  it('ignores a full-ID line before any requirement heading [R1.8]', () => {
    expect(parseRequirements('1.1. Not a criterion.\n### Requirement 1: X\n1.1. A.\n', 'r.md')).toEqual([{ id: '1.1', title: 'A.' }]);
  });
});
