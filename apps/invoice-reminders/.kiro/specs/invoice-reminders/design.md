# Design: Invoice reminders

## Shape
One pure function, no I/O, no clock, no state. The caller passes `today`.

```ts
export type InvoiceStatus = 'open' | 'paid' | 'disputed';

export interface Invoice {
  id: string;
  clientId: string;
  clientEmail: string;
  accountManagerEmail: string;
  status: InvoiceStatus;
  dueDate: string;   // 'YYYY-MM-DD', calendar date, no time zone
}

export type Stage = 'first' | 'second';

export interface EmailPlan {
  clientId: string;
  to: string;
  stage: Stage;          // firmest stage among invoiceIds
  cc: string[];          // [accountManagerEmail] for second, else []
  invoiceIds: string[];  // ascending
}

export interface CallPlan {
  invoiceId: string;
  clientId: string;
  daysOverdue: number;
}

export interface ReminderPlan {
  emails: EmailPlan[];   // ordered by clientId
  calls: CallPlan[];     // ordered by invoiceId
}

export function planReminders(invoices: readonly Invoice[], today: string): ReminderPlan;
```

Dates are strings; they are parsed to UTC day numbers (`Date.UTC(y, m-1, d) / 86_400_000`) and validated by round-trip, so time zones and DST never matter.

## Algorithm
1. Validate `today` and each invoice's `dueDate`; reject duplicate ids (R8).
2. `weekday(today)` is Saturday or Sunday: return empty plan (R6.1).
3. Let `window` = `[0]` on Tuesday to Friday, `[0, 1, 2]` on Monday (today and the two days before it, R6.2 to R6.4).
4. For each invoice with status `open` (R4): `d = daysOverdue`. It triggers threshold `T` in {7, 21, 45} when `d - k === T` for some `k` in `window`. The thresholds are 14 and 24 days apart, so at most one matches.
5. Threshold 7 gives a first-stage item, 21 a second-stage item, 45 a call.
6. Group email items by `clientId`. Per group: stage = `second` if any item is second else `first`; cc = unique account manager emails of second-stage items; `to` = clientEmail of the first invoice by id; ids sorted.
7. Sort emails by clientId, calls by invoiceId (R7.4).

A 45-day invoice is never an email item (R3.2): the thresholds in step 4 are the only way into an email, and 45 maps only to a call.

## Edge cases
| Case | Behaviour |
|---|---|
| Due date in the future, or `d` < 0 | Not due, ignored |
| Monday, threshold hit on Saturday (d = T+2) | Due Monday |
| Monday, threshold hit on Sunday (d = T+1) | Due Monday |
| Monday, threshold hit on Friday (d = T+3) | Not due (sent Friday) |
| Weekday threshold, following Monday | Not due again |
| Threshold day falls on Monday itself | Due once (k = 0) |
| Two invoices of one client at 7 and 21 days | One `second` email with both ids, cc manager |
| Client with 45-day invoice and 7-day invoice | Call for the first, email for the second |
| Same client, different account managers | cc holds each second-stage invoice's manager, de-duplicated |
| Same client, different `clientEmail` values | Uses the email of the lowest invoice id (deterministic) |
| Disputed or paid invoice | Ignored at every age |
| Leap day, month ends, year ends | Handled by UTC day numbers |
| Empty list | `{ emails: [], calls: [] }` |
| Invalid date such as `2025-02-30` | Throws (R8.1) |

## Correctness properties
The test oracle for each property is independent of `planReminders`: a naive reference that walks calendar days with `Date` and counts, written inside the test, or hand-computed constants.

- P1 (validates 1.1, 2.1, 3.1): for a lone open invoice on a Tuesday to Friday, the plan is non-empty exactly when `d` is 7, 21 or 45, and the kind is first, second, call respectively.
- P2 (validates 1.2, 2.3): for a lone open invoice on a Tuesday to Friday with `d` outside {7, 21, 45}, the plan is empty.
- P3 (validates 1.3, 2.2): `cc` is empty iff the email's stage is `first`; otherwise it contains the account manager of a second-stage invoice.
- P4 (validates 3.2, 3.3): no invoice with `d >= 45` appears in an email; a call exists only for `d` = 45 (or Monday catch-up 46 or 47).
- P5 (validates 4.1, 4.2, 4.3): changing any invoice's status to `paid` or `disputed` removes it from the plan and leaves other invoices' entries unchanged.
- P6 (validates 5.1, 5.2, 5.3): over arbitrary invoice lists, each `clientId` appears in at most one email, and the union of email invoice ids equals the set of eligible email invoices computed by the reference.
- P7 (validates 5.4): a client with an eligible call invoice and an eligible email invoice gets both.
- P8 (validates 6.1): for any invoices, a Saturday or Sunday gives an empty plan.
- P9 (validates 6.2, 6.3, 6.4): for any invoice and any Monday, due iff `d` in {T, T+1, T+2}; for any Tuesday to Friday, due iff `d` = T.
- P10 (validates 6.2, 6.4): over any seven consecutive days, an invoice is due for each threshold exactly once across the run days.
- P11 (validates 7.1, 7.2, 7.3, 7.4): shape and ordering hold; output is invariant under shuffling the input.
- P12 (validates 7.5): input deep-equals a copy taken before the call.
- P13 (validates 8.1, 8.2): invalid dates and duplicate ids throw, naming the id.

Boundary tests (examples with hand-computed dates) cover 6, 7, 8 / 20, 21, 22 / 44, 45, 46 days, month and year rollover, and a leap day.

## Files
- `src/planReminders.ts`: the function and types.
- `test/planReminders.test.ts`: examples and properties, test names end with `[R x.y]`.
