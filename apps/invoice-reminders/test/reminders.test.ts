import { describe, expect, test } from 'vitest';
import fc from 'fast-check';
import { planReminders, type EmailPlan, type CallPlan, type Invoice, type ReminderPlan } from '../src/reminders.js';

// ---------------------------------------------------------------------------
// Helpers (test-only; nothing here calls planReminders to compute expectations)
// ---------------------------------------------------------------------------

function inv(id: string, dueDate: string, extra: Partial<Invoice> = {}): Invoice {
  return {
    id,
    clientId: 'C1',
    clientEmail: 'c1@client.test',
    accountManagerEmail: 'am1@studio.test',
    status: 'open',
    dueDate,
    ...extra,
  };
}

const EMPTY: ReminderPlan = { emails: [], calls: [] };

// Hand-computed calendar (2025): Mon 2025-03-10, Tue 2025-03-11, Fri 2025-03-07,
// Sat 2025-03-08, Sun 2025-03-09.
const TUE = '2025-03-11';
const MON = '2025-03-10';

// ---------------------------------------------------------------------------
// Independent reference: walks calendar days with Date, no day-number arithmetic
// shared with the implementation.
// ---------------------------------------------------------------------------

function addDays(s: string, n: number): string {
  const d = new Date(`${s}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function dow(s: string): number {
  return new Date(`${s}T00:00:00Z`).getUTCDay();
}
/** Whole days from `from` to `to` by stepping one calendar day at a time. */
function walkDays(from: string, to: string): number {
  let n = 0;
  let cur = from;
  while (cur < to) {
    cur = addDays(cur, 1);
    n++;
  }
  while (cur > to) {
    cur = addDays(cur, -1);
    n--;
  }
  return n;
}

type Kind = 'first' | 'second' | 'call';
function refKind(i: Invoice, today: string): Kind | null {
  if (i.status !== 'open') return null;
  const wd = dow(today);
  if (wd === 0 || wd === 6) return null;
  const table: [number, Kind][] = [
    [7, 'first'],
    [21, 'second'],
    [45, 'call'],
  ];
  for (const [t, kind] of table) {
    const trigger = addDays(i.dueDate, t);
    if (trigger === today) return kind;
    if (wd === 1 && (trigger === addDays(today, -1) || trigger === addDays(today, -2))) return kind;
  }
  return null;
}

function refPlan(list: readonly Invoice[], today: string): ReminderPlan {
  const by = new Map<string, { i: Invoice; k: Kind }[]>();
  const calls: CallPlan[] = [];
  for (const i of list) {
    const k = refKind(i, today);
    if (k === null) continue;
    if (k === 'call') {
      calls.push({ invoiceId: i.id, clientId: i.clientId, daysOverdue: walkDays(i.dueDate, today) });
    } else {
      by.set(i.clientId, [...(by.get(i.clientId) ?? []), { i, k }]);
    }
  }
  const emails: EmailPlan[] = [];
  for (const [clientId, items] of by) {
    items.sort((a, b) => (a.i.id < b.i.id ? -1 : 1));
    const second = items.filter((x) => x.k === 'second');
    emails.push({
      clientId,
      to: items[0]!.i.clientEmail,
      stage: second.length ? 'second' : 'first',
      cc: [...new Set(second.map((x) => x.i.accountManagerEmail))].sort(),
      invoiceIds: items.map((x) => x.i.id),
    });
  }
  emails.sort((a, b) => (a.clientId < b.clientId ? -1 : 1));
  calls.sort((a, b) => (a.invoiceId < b.invoiceId ? -1 : 1));
  return { emails, calls };
}

// ---------------------------------------------------------------------------
// Arbitraries
// ---------------------------------------------------------------------------

const MONDAY0 = '2024-01-01'; // a Monday
/** Run date with a chosen weekday (0 = Sunday ... 6 = Saturday). */
const todayWith = (days: readonly number[]) =>
  fc
    .tuple(fc.integer({ min: 0, max: 110 }), fc.constantFrom(...days))
    .map(([w, d]) => addDays(MONDAY0, 7 * w + ((d + 6) % 7)));
const anyToday = todayWith([0, 1, 2, 3, 4, 5, 6]);
const mondays = todayWith([1]);
const weekdaysTueFri = todayWith([2, 3, 4, 5]);
const weekends = todayWith([0, 6]);

const statusArb = fc.constantFrom<Invoice['status']>('open', 'open', 'open', 'paid', 'disputed');
/** Ages chosen to hit thresholds and their neighbours often. */
const ageArb = fc.oneof(
  fc.constantFrom(5, 6, 7, 8, 9, 10, 20, 21, 22, 23, 24, 44, 45, 46, 47, 48),
  fc.integer({ min: -5, max: 70 }),
);

const invoiceSpecArb = fc.record({
  client: fc.integer({ min: 0, max: 3 }),
  status: statusArb,
  age: ageArb,
  am: fc.integer({ min: 0, max: 2 }),
  emailVariant: fc.integer({ min: 0, max: 2 }),
});

type Spec = { client: number; status: Invoice['status']; age: number; am: number; emailVariant: number };

function build(specs: Spec[], today: string): Invoice[] {
  return specs.map((s, idx) => ({
    id: `INV-${String(idx).padStart(2, '0')}`,
    clientId: `CL-${s.client}`,
    clientEmail: `cl${s.client}-v${s.emailVariant}@client.test`,
    accountManagerEmail: `am${s.am}@studio.test`,
    status: s.status,
    dueDate: addDays(today, -s.age),
  }));
}

const casesArb = (todayArb: fc.Arbitrary<string>, maxLen = 12) =>
  fc
    .tuple(todayArb, fc.array(invoiceSpecArb, { maxLength: maxLen }))
    .map(([today, specs]) => ({ today, list: build(specs, today) }));

const RUNS = { numRuns: 300 };

// ===========================================================================
// Mutation-hunt additions: pin exact messages, sort order, strict parsing
// ===========================================================================
describe('Hunted survivors', () => {
  const permutations = <T,>(xs: T[]): T[][] =>
    xs.length <= 1 ? [xs] : xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p]));

  test('invalid due date message is exactly "Invalid due date for invoice X: <value>" [R8.1]', () => {
    expect(() => planReminders([inv('X-9', '2025-02-30')], TUE)).toThrow(new Error('Invalid due date for invoice X-9: 2025-02-30'));
  });

  test('invalid today message is exactly "Invalid date for today: <value>" [R8.1]', () => {
    expect(() => planReminders([], '2025-02-30')).toThrow(new Error('Invalid date for today: 2025-02-30'));
  });

  test('duplicate id message is exactly "Duplicate invoice id: <id>" [R8.2]', () => {
    expect(() => planReminders([inv('D-1', '2025-03-04'), inv('D-1', '2025-03-04')], TUE)).toThrow(new Error('Duplicate invoice id: D-1'));
  });

  test('a due date with a prefix before a valid date is invalid (regex anchored at the start) [R8.1]', () => {
    expect(() => planReminders([inv('P', 'x2025-03-04')], TUE)).toThrow(/P/);
    expect(() => planReminders([inv('P', '12025-03-04')], TUE)).toThrow(/P/);
  });

  test('a due date with a suffix after a valid date is invalid (regex anchored at the end) [R8.1]', () => {
    expect(() => planReminders([inv('P', '2025-03-04x')], TUE)).toThrow(/P/);
  });

  test('a non-string due date is invalid even if it stringifies to a valid date [R8.1]', () => {
    const arr = ['2025-03-04'] as unknown as string;
    expect(() => planReminders([inv('ARR', arr)], TUE)).toThrow(/ARR/);
  });

  test('a non-string today is invalid even if it stringifies to a valid date [R8.1]', () => {
    const arr = [TUE] as unknown as string;
    expect(() => planReminders([], arr)).toThrow(/today/);
  });

  test('a status that is neither paid nor disputed nor open is not reminded [R4.1, R4.2]', () => {
    // 2025-03-04 is 7 days before Tue 2025-03-11.
    const odd = inv('ODD', '2025-03-04', { status: 'cancelled' as unknown as Invoice['status'] });
    expect(planReminders([odd], TUE)).toEqual(EMPTY);
  });

  test('emails are ordered by client id ascending for every input order [R7.4]', () => {
    for (const order of permutations(['A', 'B', 'C'])) {
      const list = order.map((c) => inv(`I-${c}`, '2025-03-04', { clientId: c, clientEmail: `${c.toLowerCase()}@x.test` }));
      expect(planReminders(list, TUE).emails.map((e) => e.clientId)).toEqual(['A', 'B', 'C']);
    }
  });

  test('calls are ordered by invoice id ascending for every input order [R7.4]', () => {
    // 2025-01-25 is 45 days before 2025-03-11.
    for (const order of permutations(['A', 'B', 'C'])) {
      const list = order.map((id) => inv(id, '2025-01-25'));
      expect(planReminders(list, TUE).calls.map((c) => c.invoiceId)).toEqual(['A', 'B', 'C']);
    }
  });

  test('invoice ids inside one email are ascending for every input order [R7.4]', () => {
    for (const order of permutations(['A', 'B', 'C'])) {
      const list = order.map((id) => inv(id, '2025-03-04'));
      expect(planReminders(list, TUE).emails[0]?.invoiceIds).toEqual(['A', 'B', 'C']);
    }
  });

  test('cc addresses are ascending for every input order [R2.2, R7.4]', () => {
    // 2025-02-18 is 21 days before 2025-03-11.
    for (const order of permutations(['a', 'b', 'c'])) {
      const list = order.map((m) => inv(`I-${m}`, '2025-02-18', { accountManagerEmail: `${m}@studio.test` }));
      expect(planReminders(list, TUE).emails[0]?.cc).toEqual(['a@studio.test', 'b@studio.test', 'c@studio.test']);
    }
  });

  test('the recipient comes from the lowest invoice id regardless of input order [R5.1]', () => {
    const a = inv('A', '2025-03-04', { clientEmail: 'first@client.test' });
    const b = inv('B', '2025-03-04', { clientEmail: 'second@client.test' });
    expect(planReminders([b, a], TUE).emails[0]?.to).toBe('first@client.test');
    expect(planReminders([a, b], TUE).emails[0]?.to).toBe('first@client.test');
  });

  test('120 clients given in a scrambled order come out sorted by client id, and 120 calls by invoice id [R7.4]', () => {
    // 120 is coprime to 7, so i*7 mod 120 visits every residue 0..119 once, in scrambled order.
    const ids = Array.from({ length: 120 }, (_, i) => String((i * 7) % 120).padStart(3, '0'));
    const sortedIds = Array.from({ length: 120 }, (_, i) => String(i).padStart(3, '0'));
    const emailsIn = ids.map((n) => inv(`I${n}`, '2025-03-04', { clientId: `C${n}` }));
    expect(planReminders(emailsIn, TUE).emails.map((e) => e.clientId)).toEqual(sortedIds.map((n) => `C${n}`));
    const callsIn = ids.map((n) => inv(`I${n}`, '2025-01-25', { clientId: `C${n}` }));
    expect(planReminders(callsIn, TUE).calls.map((c) => c.invoiceId)).toEqual(sortedIds.map((n) => `I${n}`));
    const oneClient = ids.map((n) => inv(`I${n}`, '2025-03-04'));
    expect(planReminders(oneClient, TUE).emails[0]?.invoiceIds).toEqual(sortedIds.map((n) => `I${n}`));
    const ccIn = ids.map((n) => inv(`I${n}`, '2025-02-18', { accountManagerEmail: `m${n}@studio.test` }));
    expect(planReminders(ccIn, TUE).emails[0]?.cc).toEqual(sortedIds.map((n) => `m${n}@studio.test`));
  });

  test('a lone 7-day invoice yields stage "first" exactly [R1.1]', () => {
    expect(planReminders([inv('A', '2025-03-04')], TUE).emails).toEqual([
      { clientId: 'C1', to: 'c1@client.test', stage: 'first', cc: [], invoiceIds: ['A'] },
    ]);
  });
});

// ===========================================================================
// ===========================================================================
// Requirement 1
// ===========================================================================
describe('Requirement 1: first reminder', () => {
  test('7 days overdue on a Tuesday gives a first-stage email with no cc [R1.1, R1.3]', () => {
    expect(planReminders([inv('A', '2025-03-04')], TUE)).toEqual({
      emails: [{ clientId: 'C1', to: 'c1@client.test', stage: 'first', cc: [], invoiceIds: ['A'] }],
      calls: [],
    });
  });

  test('7 days overdue on Friday 2025-03-07 (due 2025-02-28) is a first-stage email [R1.1]', () => {
    const plan = planReminders([inv('A', '2025-02-28')], '2025-03-07');
    expect(plan.emails).toEqual([
      { clientId: 'C1', to: 'c1@client.test', stage: 'first', cc: [], invoiceIds: ['A'] },
    ]);
  });

  test('6 days overdue (due 2025-03-05) yields nothing [R1.2]', () => {
    expect(planReminders([inv('A', '2025-03-05')], TUE)).toEqual(EMPTY);
  });

  test('8 days overdue (due 2025-03-03) yields nothing on a Tuesday [R1.2, R2.3]', () => {
    expect(planReminders([inv('A', '2025-03-03')], TUE)).toEqual(EMPTY);
  });

  test('due today (0 days) and due tomorrow (not yet due) yield nothing [R1.2]', () => {
    expect(planReminders([inv('A', TUE), inv('B', '2025-03-12'), inv('C', '2026-01-01')], TUE)).toEqual(EMPTY);
  });

  test('a first-stage email never copies the account manager, even with several invoices [R1.3]', () => {
    const plan = planReminders(
      [inv('A', '2025-03-04', { accountManagerEmail: 'x@s.test' }), inv('B', '2025-03-04', { accountManagerEmail: 'y@s.test' })],
      TUE,
    );
    expect(plan.emails).toHaveLength(1);
    expect(plan.emails[0]!.stage).toBe('first');
    expect(plan.emails[0]!.cc).toEqual([]);
  });
});

// ===========================================================================
// Requirement 2
// ===========================================================================
describe('Requirement 2: second reminder', () => {
  test('21 days overdue on a Tuesday gives a second-stage email [R2.1]', () => {
    expect(planReminders([inv('A', '2025-02-18')], TUE).emails).toEqual([
      { clientId: 'C1', to: 'c1@client.test', stage: 'second', cc: ['am1@studio.test'], invoiceIds: ['A'] },
    ]);
  });

  test('second-stage email copies the account manager of that invoice [R2.2]', () => {
    const plan = planReminders([inv('A', '2025-02-18', { accountManagerEmail: 'boss@studio.test' })], TUE);
    expect(plan.emails[0]!.cc).toEqual(['boss@studio.test']);
  });

  test('20 and 22 days overdue yield nothing on a Tuesday [R2.3]', () => {
    expect(planReminders([inv('A', '2025-02-19'), inv('B', '2025-02-17')], TUE)).toEqual(EMPTY);
  });

  test('8, 14, 30 and 44 days overdue yield nothing on a Tuesday [R2.3]', () => {
    // 8 = Mar 3, 14 = Feb 25, 30 = Feb 9, 44 = Jan 26
    const list = [inv('A', '2025-03-03'), inv('B', '2025-02-25'), inv('C', '2025-02-09'), inv('D', '2025-01-26')];
    expect(planReminders(list, TUE)).toEqual(EMPTY);
  });
});

// ===========================================================================
// Requirement 3
// ===========================================================================
describe('Requirement 3: phone call at 45 days', () => {
  test('45 days overdue on a Tuesday gives a call and no email [R3.1, R3.2]', () => {
    expect(planReminders([inv('A', '2025-01-25')], TUE)).toEqual({
      emails: [],
      calls: [{ invoiceId: 'A', clientId: 'C1', daysOverdue: 45 }],
    });
  });

  test('44 days overdue (due 2025-01-26) yields nothing [R3.1, R3.3]', () => {
    expect(planReminders([inv('A', '2025-01-26')], TUE)).toEqual(EMPTY);
  });

  test('46 days overdue (due 2025-01-24) yields no call and no email [R3.2, R3.3]', () => {
    expect(planReminders([inv('A', '2025-01-24')], TUE)).toEqual(EMPTY);
  });

  test('invoices 60, 90 and 365 days overdue never appear anywhere [R3.2, R3.3]', () => {
    // 60 = Jan 10, 90 = Dec 11 2024, 365 = 2024-03-11
    const list = [inv('A', '2025-01-10'), inv('B', '2024-12-11'), inv('C', '2024-03-11')];
    expect(planReminders(list, TUE)).toEqual(EMPTY);
  });

  test('a 45-day invoice is not in the email of a client whose other invoice is 21 days late [R3.2]', () => {
    const plan = planReminders([inv('A', '2025-01-25'), inv('B', '2025-02-18')], TUE);
    expect(plan.emails.map((e) => e.invoiceIds)).toEqual([['B']]);
    expect(plan.calls.map((c) => c.invoiceId)).toEqual(['A']);
  });

  test('on the next Monday a 45-day Tuesday call is not flagged again [R3.3, R6.4]', () => {
    // due 2025-01-25 is 45 on Tue Mar 11; on Mon Mar 17 it is 51.
    expect(planReminders([inv('A', '2025-01-25')], '2025-03-17')).toEqual(EMPTY);
  });
});

// ===========================================================================
// Requirement 4
// ===========================================================================
describe('Requirement 4: paid and disputed', () => {
  const ages: [number, string][] = [
    [7, '2025-03-04'],
    [21, '2025-02-18'],
    [45, '2025-01-25'],
  ];

  test.each(ages)('a paid invoice %i days overdue is ignored [R4.1]', (_age, due) => {
    expect(planReminders([inv('A', due, { status: 'paid' })], TUE)).toEqual(EMPTY);
  });

  test.each(ages)('a disputed invoice %i days overdue is ignored [R4.2]', (_age, due) => {
    expect(planReminders([inv('A', due, { status: 'disputed' })], TUE)).toEqual(EMPTY);
  });

  test('paid and disputed invoices on a Monday catch-up are ignored [R4.1, R4.2, R6.2]', () => {
    // 2025-03-01 is 9 days before Mon Mar 10: threshold 7 reached on Saturday.
    const list = [inv('A', '2025-03-01', { status: 'paid' }), inv('B', '2025-03-01', { status: 'disputed' })];
    expect(planReminders(list, MON)).toEqual(EMPTY);
  });

  test('a disputed invoice next to an eligible one is not mentioned; the eligible one is [R4.3]', () => {
    const plan = planReminders(
      [inv('A', '2025-03-04', { status: 'disputed' }), inv('B', '2025-03-04'), inv('C', '2025-03-04', { status: 'paid' })],
      TUE,
    );
    expect(plan).toEqual({
      emails: [{ clientId: 'C1', to: 'c1@client.test', stage: 'first', cc: [], invoiceIds: ['B'] }],
      calls: [],
    });
  });

  test('a disputed second-stage invoice does not make the email second-stage or add cc [R4.3, R5.3]', () => {
    const plan = planReminders(
      [inv('A', '2025-02-18', { status: 'disputed', accountManagerEmail: 'zed@s.test' }), inv('B', '2025-03-04')],
      TUE,
    );
    expect(plan.emails).toEqual([
      { clientId: 'C1', to: 'c1@client.test', stage: 'first', cc: [], invoiceIds: ['B'] },
    ]);
  });
});

// ===========================================================================
// Requirement 5
// ===========================================================================
describe('Requirement 5: one email per client', () => {
  test('two invoices of one client at 7 days produce one email listing both [R5.1, R5.2]', () => {
    const plan = planReminders([inv('B', '2025-03-04'), inv('A', '2025-03-04')], TUE);
    expect(plan.emails).toEqual([
      { clientId: 'C1', to: 'c1@client.test', stage: 'first', cc: [], invoiceIds: ['A', 'B'] },
    ]);
  });

  test('7-day and 21-day invoices of one client give one second-stage email with the manager copied [R5.1, R5.3]', () => {
    const plan = planReminders(
      [inv('A', '2025-03-04'), inv('B', '2025-02-18', { accountManagerEmail: 'mgr@s.test' })],
      TUE,
    );
    expect(plan.emails).toEqual([
      { clientId: 'C1', to: 'c1@client.test', stage: 'second', cc: ['mgr@s.test'], invoiceIds: ['A', 'B'] },
    ]);
  });

  test('cc holds only managers of second-stage invoices, de-duplicated and sorted [R5.3, R2.2]', () => {
    const plan = planReminders(
      [
        inv('A', '2025-02-18', { accountManagerEmail: 'b@s.test' }),
        inv('B', '2025-02-18', { accountManagerEmail: 'a@s.test' }),
        inv('C', '2025-02-18', { accountManagerEmail: 'b@s.test' }),
        inv('D', '2025-03-04', { accountManagerEmail: 'first-only@s.test' }),
      ],
      TUE,
    );
    expect(plan.emails[0]!.cc).toEqual(['a@s.test', 'b@s.test']);
  });

  test('different clients get separate emails ordered by client id [R5.1, R7.4]', () => {
    const plan = planReminders(
      [
        inv('1', '2025-03-04', { clientId: 'Z', clientEmail: 'z@c.test' }),
        inv('2', '2025-03-04', { clientId: 'A', clientEmail: 'a@c.test' }),
      ],
      TUE,
    );
    expect(plan.emails.map((e) => [e.clientId, e.to, e.invoiceIds])).toEqual([
      ['A', 'a@c.test', ['2']],
      ['Z', 'z@c.test', ['1']],
    ]);
  });

  test('differing clientEmail values use the email of the lowest invoice id [R5.2]', () => {
    const plan = planReminders(
      [inv('B', '2025-03-04', { clientEmail: 'b@c.test' }), inv('A', '2025-03-04', { clientEmail: 'a@c.test' })],
      TUE,
    );
    expect(plan.emails[0]!.to).toBe('a@c.test');
  });

  test('a client with a 45-day and a 7-day invoice gets a call for the first and an email for the second [R5.4, R3.1]', () => {
    const plan = planReminders([inv('A', '2025-01-25'), inv('B', '2025-03-04')], TUE);
    expect(plan).toEqual({
      emails: [{ clientId: 'C1', to: 'c1@client.test', stage: 'first', cc: [], invoiceIds: ['B'] }],
      calls: [{ invoiceId: 'A', clientId: 'C1', daysOverdue: 45 }],
    });
  });
});

// ===========================================================================
// Requirement 6
// ===========================================================================
describe('Requirement 6: weekends', () => {
  test('Saturday 2025-03-08 returns an empty plan even with invoices at 7, 21, 45 days [R6.1]', () => {
    // 7 = Mar 1, 21 = Feb 15, 45 = Jan 22
    const list = [inv('A', '2025-03-01'), inv('B', '2025-02-15'), inv('C', '2025-01-22')];
    expect(planReminders(list, '2025-03-08')).toEqual(EMPTY);
  });

  test('Sunday 2025-03-09 returns an empty plan even with invoices at 7, 21, 45 days [R6.1]', () => {
    // 7 = Mar 2, 21 = Feb 16, 45 = Jan 23
    const list = [inv('A', '2025-03-02'), inv('B', '2025-02-16'), inv('C', '2025-01-23')];
    expect(planReminders(list, '2025-03-09')).toEqual(EMPTY);
  });

  test('Monday catch-up: first stage reached Saturday (9 days overdue) is due [R6.2]', () => {
    expect(planReminders([inv('A', '2025-03-01')], MON).emails).toEqual([
      { clientId: 'C1', to: 'c1@client.test', stage: 'first', cc: [], invoiceIds: ['A'] },
    ]);
  });

  test('Monday catch-up: first stage reached Sunday (8 days overdue) is due [R6.2]', () => {
    expect(planReminders([inv('A', '2025-03-02')], MON).emails.map((e) => e.invoiceIds)).toEqual([['A']]);
  });

  test('Monday catch-up: second stage reached Saturday and Sunday (23, 22 days) is due [R6.2]', () => {
    const plan = planReminders([inv('A', '2025-02-15'), inv('B', '2025-02-16')], MON);
    expect(plan.emails).toEqual([
      { clientId: 'C1', to: 'c1@client.test', stage: 'second', cc: ['am1@studio.test'], invoiceIds: ['A', 'B'] },
    ]);
  });

  test('Monday catch-up: call reached Saturday (47) and Sunday (46) is flagged with real days overdue [R6.2, R3.1]', () => {
    const plan = planReminders([inv('A', '2025-01-22'), inv('B', '2025-01-23')], MON);
    expect(plan).toEqual({
      emails: [],
      calls: [
        { invoiceId: 'A', clientId: 'C1', daysOverdue: 47 },
        { invoiceId: 'B', clientId: 'C1', daysOverdue: 46 },
      ],
    });
  });

  test('Monday: threshold reached on Monday itself (7 days) is due exactly once [R6.2, R6.4]', () => {
    expect(planReminders([inv('A', '2025-03-03')], MON).emails.map((e) => e.invoiceIds)).toEqual([['A']]);
  });

  test('Monday: threshold reached on Friday (10, 24, 48 days overdue) is not due [R6.3]', () => {
    // 10 = Feb 28, 24 = Feb 14, 48 = Jan 21
    const list = [inv('A', '2025-02-28'), inv('B', '2025-02-14'), inv('C', '2025-01-21')];
    expect(planReminders(list, MON)).toEqual(EMPTY);
  });

  test('Monday: threshold reached on an earlier weekday (Thursday, 11 days) is not due [R6.3]', () => {
    expect(planReminders([inv('A', '2025-02-27')], MON)).toEqual(EMPTY);
  });

  test('a Friday trigger is due on Friday and not on the following Monday [R6.4, R6.3]', () => {
    const list = [inv('A', '2025-02-28')]; // 7 days overdue on Fri 2025-03-07
    expect(planReminders(list, '2025-03-07').emails.map((e) => e.invoiceIds)).toEqual([['A']]);
    expect(planReminders(list, MON)).toEqual(EMPTY);
  });

  test('a Wednesday trigger is not repeated the next Monday [R6.4]', () => {
    // due 2025-02-26: 7 days on Wed Mar 5; 12 days on Mon Mar 10
    expect(planReminders([inv('A', '2025-02-26')], '2025-03-05').emails).toHaveLength(1);
    expect(planReminders([inv('A', '2025-02-26')], MON)).toEqual(EMPTY);
  });

  test('on Tuesday the Saturday and Sunday triggers are not caught up [R6.2, R6.4]', () => {
    // due 2025-03-01 / 2025-03-02 are 10 / 9 days overdue on Tue Mar 11
    expect(planReminders([inv('A', '2025-03-01'), inv('B', '2025-03-02')], TUE)).toEqual(EMPTY);
  });
});

// ===========================================================================
// Requirement 7
// ===========================================================================
describe('Requirement 7: output', () => {
  test('no invoices gives empty emails and calls lists [R7.1]', () => {
    expect(planReminders([], TUE)).toEqual({ emails: [], calls: [] });
  });

  test('an invoice list with nothing due gives empty lists, not undefined [R7.1]', () => {
    const plan = planReminders([inv('A', '2025-03-05')], TUE);
    expect(plan.emails).toEqual([]);
    expect(plan.calls).toEqual([]);
  });

  test('an email carries clientId, to, stage, cc and invoiceIds with exactly these keys [R7.2]', () => {
    const plan = planReminders(
      [inv('A', '2025-02-18', { clientId: 'K9', clientEmail: 'k9@c.test', accountManagerEmail: 'm@s.test' })],
      TUE,
    );
    expect(Object.keys(plan.emails[0]!).sort()).toEqual(['cc', 'clientId', 'invoiceIds', 'stage', 'to']);
    expect(plan.emails[0]).toEqual({
      clientId: 'K9',
      to: 'k9@c.test',
      stage: 'second',
      cc: ['m@s.test'],
      invoiceIds: ['A'],
    });
  });

  test('a call carries invoiceId, clientId and daysOverdue with exactly these keys [R7.3]', () => {
    const plan = planReminders([inv('A', '2025-01-25', { clientId: 'K9' })], TUE);
    expect(Object.keys(plan.calls[0]!).sort()).toEqual(['clientId', 'daysOverdue', 'invoiceId']);
    expect(plan.calls[0]).toEqual({ invoiceId: 'A', clientId: 'K9', daysOverdue: 45 });
  });

  test('emails are ordered by client id, calls by invoice id, invoice ids ascending [R7.4]', () => {
    const list = [
      inv('9', '2025-01-25', { clientId: 'B' }),
      inv('3', '2025-01-25', { clientId: 'A' }),
      inv('7', '2025-03-04', { clientId: 'B', clientEmail: 'b@c.test' }),
      inv('5', '2025-03-04', { clientId: 'B', clientEmail: 'b@c.test' }),
      inv('8', '2025-03-04', { clientId: 'A', clientEmail: 'a@c.test' }),
    ];
    const plan = planReminders(list, TUE);
    expect(plan.emails.map((e) => [e.clientId, e.invoiceIds])).toEqual([
      ['A', ['8']],
      ['B', ['5', '7']],
    ]);
    expect(plan.calls.map((c) => c.invoiceId)).toEqual(['3', '9']);
  });

  test('identical input in a different order gives an identical plan [R7.4]', () => {
    const list = [inv('A', '2025-03-04'), inv('B', '2025-02-18'), inv('C', '2025-01-25', { clientId: 'D' })];
    expect(planReminders([...list].reverse(), TUE)).toEqual(planReminders(list, TUE));
  });

  test('the input array and its invoices are not modified [R7.5]', () => {
    const list = [inv('B', '2025-03-04'), inv('A', '2025-02-18'), inv('C', '2025-01-25')];
    const copy = structuredClone(list);
    planReminders(list, TUE);
    expect(list).toEqual(copy);
    expect(list.map((i) => i.id)).toEqual(['B', 'A', 'C']);
  });

  test('a returned plan does not share mutable state with the input [R7.5]', () => {
    const list = [inv('A', '2025-02-18')];
    const plan = planReminders(list, TUE);
    plan.emails[0]!.invoiceIds.push('ZZ');
    plan.emails[0]!.cc.push('zz');
    expect(list).toEqual([inv('A', '2025-02-18')]);
    expect(planReminders(list, TUE).emails[0]!.invoiceIds).toEqual(['A']);
  });
});

// ===========================================================================
// Requirement 8
// ===========================================================================
describe('Requirement 8: invalid input', () => {
  test.each(['2025-02-30', '2025-13-01', '2025-00-10', '2025-04-31', '2023-02-29', '2025-1-01', '25-01-01', '', 'tomorrow', '2025-01-01T00:00:00Z', '2025-01-32'])(
    'invalid due date %j throws naming the invoice id [R8.1]',
    (bad) => {
      expect(() => planReminders([inv('A', '2025-03-04'), inv('BAD-7', bad)], TUE)).toThrow(/BAD-7/);
    },
  );

  test.each(['2025-02-30', '2025-13-01', 'nonsense', '', '2025-3-1'])(
    'invalid today %j throws naming "today" [R8.1]',
    (bad) => {
      expect(() => planReminders([inv('A', '2025-03-04')], bad)).toThrow(/today/);
    },
  );

  test('an invalid due date throws even for a paid invoice [R8.1]', () => {
    expect(() => planReminders([inv('P1', '2025-02-30', { status: 'paid' })], TUE)).toThrow(/P1/);
  });

  test('leap day 2024-02-29 is accepted as a due date and today [R8.1]', () => {
    // 2024-02-29 is a Thursday; due 2024-02-22 is 7 days overdue.
    expect(planReminders([inv('A', '2024-02-22')], '2024-02-29').emails.map((e) => e.invoiceIds)).toEqual([['A']]);
  });

  test('duplicate invoice ids throw an error naming the id [R8.2]', () => {
    expect(() => planReminders([inv('DUP-3', '2025-03-04'), inv('X', '2025-03-04'), inv('DUP-3', '2025-02-18')], TUE)).toThrow(/DUP-3/);
  });

  test('duplicate ids throw even when statuses differ and nothing is due [R8.2]', () => {
    expect(() => planReminders([inv('D', '2025-03-10'), inv('D', '2025-03-10', { status: 'paid' })], TUE)).toThrow(/D/);
  });
});

// ===========================================================================
// Boundary and calendar examples (tasks 13), hand-computed dates
// ===========================================================================
describe('Boundaries and calendar rollover', () => {
  const dueFor: [string, number, string][] = [
    // [label, daysOverdue on Tue 2025-03-11, dueDate]
    ['6', 6, '2025-03-05'],
    ['8', 8, '2025-03-03'],
    ['20', 20, '2025-02-19'],
    ['22', 22, '2025-02-17'],
    ['44', 44, '2025-01-26'],
    ['46', 46, '2025-01-24'],
  ];
  test.each(dueFor)('%s days overdue on a Tuesday yields nothing [R1.2, R2.3, R3.3]', (_l, _d, due) => {
    expect(planReminders([inv('A', due)], TUE)).toEqual(EMPTY);
  });

  test('year rollover: Tue 2025-01-07 with due 2024-12-31 is 7 days overdue [R1.1]', () => {
    expect(planReminders([inv('A', '2024-12-31')], '2025-01-07').emails.map((e) => e.invoiceIds)).toEqual([['A']]);
  });

  test('year rollover: Tue 2025-01-07 with due 2024-12-17 is 21 days overdue [R2.1]', () => {
    expect(planReminders([inv('A', '2024-12-17')], '2025-01-07').emails.map((e) => e.stage)).toEqual(['second']);
  });

  test('year rollover: Tue 2025-01-07 with due 2024-11-23 is 45 days overdue [R3.1]', () => {
    // 7 days to Dec 31, 31 days to Nov 30 => Nov 23 is 7 + 31 + 7 = 45 days before Jan 7.
    expect(planReminders([inv('A', '2024-11-23')], '2025-01-07').calls).toEqual([
      { invoiceId: 'A', clientId: 'C1', daysOverdue: 45 },
    ]);
  });

  test('leap day: Thu 2024-03-07 with due 2024-02-29 is 7 days overdue [R1.1]', () => {
    expect(planReminders([inv('A', '2024-02-29')], '2024-03-07').emails.map((e) => e.stage)).toEqual(['first']);
  });

  test('leap day: Thu 2024-03-07 with due 2024-01-22 is 45 days overdue across Feb 29 [R3.1]', () => {
    expect(planReminders([inv('A', '2024-01-22')], '2024-03-07').calls).toEqual([
      { invoiceId: 'A', clientId: 'C1', daysOverdue: 45 },
    ]);
  });

  test('non-leap February: Tue 2025-03-11 with due 2025-02-18 is 21 days overdue [R2.1]', () => {
    expect(planReminders([inv('A', '2025-02-18')], TUE).emails.map((e) => e.stage)).toEqual(['second']);
  });

  test('Monday after month end: Mon 2025-03-03 catches up due 2025-02-22 (9 days, Sat trigger) [R6.2]', () => {
    // 2025-02-22 + 7 = Saturday 2025-03-01
    expect(planReminders([inv('A', '2025-02-22')], '2025-03-03').emails.map((e) => e.invoiceIds)).toEqual([['A']]);
  });

  test('Monday after year end: Mon 2025-01-06 catches up Sunday trigger due 2024-12-15 (22 days second) [R6.2]', () => {
    // 2024-12-15 + 21 = Sunday 2025-01-05; Monday 2025-01-06 catches it up (22 days).
    expect(planReminders([inv('A', '2024-12-15')], '2025-01-06').emails.map((e) => e.stage)).toEqual(['second']);
  });
});

// ===========================================================================
// Property tests with an independent calendar-walking reference
// ===========================================================================
describe('Properties', () => {
  test('P1: a lone open invoice on Tue-Fri is planned exactly at 7/21/45 days with the matching kind [R1.1, R2.1, R3.1]', () => {
    fc.assert(
      fc.property(weekdaysTueFri, fc.integer({ min: -10, max: 80 }), (today, age) => {
        const plan = planReminders([inv('A', addDays(today, -age))], today);
        if (age === 7) {
          expect(plan.calls).toEqual([]);
          expect(plan.emails.map((e) => [e.stage, e.invoiceIds])).toEqual([['first', ['A']]]);
        } else if (age === 21) {
          expect(plan.calls).toEqual([]);
          expect(plan.emails.map((e) => [e.stage, e.invoiceIds])).toEqual([['second', ['A']]]);
        } else if (age === 45) {
          expect(plan.emails).toEqual([]);
          expect(plan.calls).toEqual([{ invoiceId: 'A', clientId: 'C1', daysOverdue: 45 }]);
        } else {
          expect(plan).toEqual(EMPTY);
        }
      }),
      RUNS,
    );
  });

  test('P2: a lone open invoice on Tue-Fri outside {7, 21, 45} days gives an empty plan [R1.2, R2.3]', () => {
    fc.assert(
      fc.property(
        weekdaysTueFri,
        fc.integer({ min: -30, max: 120 }).filter((a) => a !== 7 && a !== 21 && a !== 45),
        (today, age) => {
          expect(planReminders([inv('A', addDays(today, -age))], today)).toEqual(EMPTY);
        },
      ),
      RUNS,
    );
  });

  test('P3: cc is empty iff stage is first, otherwise holds the manager of a second-stage invoice [R1.3, R2.2]', () => {
    fc.assert(
      fc.property(casesArb(anyToday), ({ today, list }) => {
        const byId = new Map(list.map((i) => [i.id, i]));
        for (const e of planReminders(list, today).emails) {
          if (e.stage === 'first') {
            expect(e.cc).toEqual([]);
          } else {
            expect(e.cc.length).toBeGreaterThan(0);
            for (const addr of e.cc) {
              const owners = e.invoiceIds.filter(
                (id) => byId.get(id)!.accountManagerEmail === addr && refKind(byId.get(id)!, today) === 'second',
              );
              expect(owners.length).toBeGreaterThan(0);
            }
          }
        }
      }),
      RUNS,
    );
  });

  test('P4: no invoice aged 45+ is in an email; calls only for 45 (Monday catch-up 46, 47) [R3.2, R3.3]', () => {
    fc.assert(
      fc.property(casesArb(anyToday), ({ today, list }) => {
        const plan = planReminders(list, today);
        const age = (id: string) => walkDays(list.find((i) => i.id === id)!.dueDate, today);
        for (const e of plan.emails) for (const id of e.invoiceIds) expect(age(id)).toBeLessThan(45);
        const allowed = dow(today) === 1 ? [45, 46, 47] : [45];
        for (const c of plan.calls) {
          expect(allowed).toContain(c.daysOverdue);
          expect(c.daysOverdue).toBe(age(c.invoiceId));
        }
      }),
      RUNS,
    );
  });

  test('P5: setting any invoice to paid or disputed removes it and leaves the rest unchanged [R4.1, R4.2, R4.3]', () => {
    fc.assert(
      fc.property(
        casesArb(anyToday, 10),
        fc.nat(),
        fc.constantFrom<Invoice['status']>('paid', 'disputed'),
        ({ today, list }, pick, status) => {
          fc.pre(list.length > 0);
          const idx = pick % list.length;
          const target = list[idx]!;
          const changed = list.map((i, n) => (n === idx ? { ...i, status } : i));
          const without = list.filter((_, n) => n !== idx);
          const plan = planReminders(changed, today);
          const text = JSON.stringify(plan);
          expect(plan.emails.some((e) => e.invoiceIds.includes(target.id))).toBe(false);
          expect(plan.calls.some((c) => c.invoiceId === target.id)).toBe(false);
          expect(text).not.toContain(`"${target.id}"`);
          expect(plan).toEqual(refPlan(without, today));
        },
      ),
      RUNS,
    );
  });

  test('P6: at most one email per client, and email invoice ids equal the reference eligible set [R5.1, R5.2, R5.3]', () => {
    fc.assert(
      fc.property(casesArb(anyToday), ({ today, list }) => {
        const plan = planReminders(list, today);
        const clients = plan.emails.map((e) => e.clientId);
        expect(new Set(clients).size).toBe(clients.length);
        const got = plan.emails.flatMap((e) => e.invoiceIds).sort();
        const want = list
          .filter((i) => {
            const k = refKind(i, today);
            return k === 'first' || k === 'second';
          })
          .map((i) => i.id)
          .sort();
        expect(got).toEqual(want);
        // stage and cc against the reference
        const ref = refPlan(list, today);
        expect(plan.emails.map((e) => [e.clientId, e.stage, e.cc])).toEqual(
          ref.emails.map((e) => [e.clientId, e.stage, e.cc]),
        );
      }),
      RUNS,
    );
  });

  test('P7: a client with an eligible call invoice and an eligible email invoice gets both [R5.4]', () => {
    fc.assert(
      fc.property(weekdaysTueFri, fc.constantFrom(7, 21), (today, emailAge) => {
        const list = [
          inv('A', addDays(today, -45)),
          inv('B', addDays(today, -emailAge)),
        ];
        const plan = planReminders(list, today);
        expect(plan.calls.map((c) => c.invoiceId)).toEqual(['A']);
        expect(plan.emails.map((e) => e.invoiceIds)).toEqual([['B']]);
      }),
      RUNS,
    );
  });

  test('P8: any invoices on a Saturday or Sunday give an empty plan [R6.1]', () => {
    fc.assert(
      fc.property(casesArb(weekends), ({ today, list }) => {
        expect(planReminders(list, today)).toEqual(EMPTY);
      }),
      RUNS,
    );
  });

  test('P9: Monday due iff age in {T, T+1, T+2}; Tue-Fri due iff age = T [R6.2, R6.3, R6.4]', () => {
    const kindOf = (plan: ReminderPlan): string | null =>
      plan.calls.length ? 'call' : plan.emails.length ? plan.emails[0]!.stage : null;
    const expectedKind: Record<number, string> = { 7: 'first', 21: 'second', 45: 'call' };
    fc.assert(
      fc.property(anyToday, fc.integer({ min: -3, max: 60 }), (today, age) => {
        const wd = dow(today);
        const plan = planReminders([inv('A', addDays(today, -age))], today);
        let want: string | null = null;
        for (const t of [7, 21, 45]) {
          const hit = wd === 1 ? age >= t && age <= t + 2 : wd >= 2 && wd <= 5 ? age === t : false;
          if (hit) want = expectedKind[t]!;
        }
        expect(kindOf(plan)).toBe(want);
      }),
      { numRuns: 500 },
    );
  });

  test('P10: over seven consecutive run days from the trigger date, each threshold fires exactly once [R6.2, R6.4]', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 700 }),
        fc.constantFrom<[number, string]>([7, 'first'], [21, 'second'], [45, 'call']),
        (offset, [t, kind]) => {
          const trigger = addDays(MONDAY0, offset);
          const due = addDays(trigger, -t);
          let fired = 0;
          for (let n = 0; n < 7; n++) {
            const run = addDays(trigger, n);
            const plan = planReminders([inv('A', due)], run);
            const k = plan.calls.length ? 'call' : plan.emails.length ? plan.emails[0]!.stage : null;
            if (k !== null) {
              expect(k).toBe(kind);
              fired++;
            }
          }
          expect(fired).toBe(1);
        },
      ),
      RUNS,
    );
  });

  test('P11: shape and ordering hold, and output equals the reference and is invariant under shuffling [R7.1, R7.2, R7.3, R7.4]', () => {
    fc.assert(
      fc.property(casesArb(anyToday), fc.array(fc.integer(), { minLength: 12, maxLength: 12 }), ({ today, list }, keys) => {
        const plan = planReminders(list, today);
        expect(plan).toEqual(refPlan(list, today));
        expect(Array.isArray(plan.emails)).toBe(true);
        expect(Array.isArray(plan.calls)).toBe(true);
        const cids = plan.emails.map((e) => e.clientId);
        expect(cids).toEqual([...cids].sort());
        const iids = plan.calls.map((c) => c.invoiceId);
        expect(iids).toEqual([...iids].sort());
        for (const e of plan.emails) expect(e.invoiceIds).toEqual([...e.invoiceIds].sort());
        const shuffled = list
          .map((i, n) => ({ i, k: keys[n % keys.length]!, n }))
          .sort((a, b) => a.k - b.k || a.n - b.n)
          .map((x) => x.i);
        expect(planReminders(shuffled, today)).toEqual(plan);
      }),
      RUNS,
    );
  });

  test('P12: the input deep-equals a copy taken before the call [R7.5]', () => {
    fc.assert(
      fc.property(casesArb(anyToday), ({ today, list }) => {
        const copy = structuredClone(list);
        planReminders(list, today);
        expect(list).toEqual(copy);
      }),
      RUNS,
    );
  });

  test('P13: invalid dates throw naming the id (or today); duplicate ids throw naming the id [R8.1, R8.2]', () => {
    const badDate = fc.oneof(
      fc.tuple(fc.integer({ min: 2000, max: 2030 }), fc.integer({ min: 13, max: 99 }), fc.integer({ min: 1, max: 28 })).map(
        ([y, m, d]) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      ),
      fc.tuple(fc.integer({ min: 2000, max: 2030 }), fc.integer({ min: 1, max: 12 })).map(
        ([y, m]) => `${y}-${String(m).padStart(2, '0')}-32`,
      ),
      fc.constantFrom('2025-02-29', '2025-02-30', '2025-04-31', '2023-02-29', '1900-02-29', 'abc', '', '2025/01/01'),
    );
    const idArb = fc.stringMatching(/^[A-Z]{3}-[0-9]{4}$/);
    fc.assert(
      fc.property(idArb, badDate, anyToday, (id, bad, today) => {
        expect(() => planReminders([inv(id, bad)], today)).toThrow(id);
        expect(() => planReminders([inv('OK-0001', addDays(today, -3))], bad)).toThrow(/today/);
        expect(() => planReminders([inv(id, addDays(today, -3)), inv(id, addDays(today, -9))], today)).toThrow(id);
      }),
      RUNS,
    );
  });
});

