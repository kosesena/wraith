export type InvoiceStatus = 'open' | 'paid' | 'disputed';

export interface Invoice {
  id: string;
  clientId: string;
  clientEmail: string;
  accountManagerEmail: string;
  status: InvoiceStatus;
  dueDate: string; // 'YYYY-MM-DD', calendar date, no time zone
}

export type Stage = 'first' | 'second';

export interface EmailPlan {
  clientId: string;
  to: string;
  stage: Stage;
  cc: string[];
  invoiceIds: string[];
}

export interface CallPlan {
  invoiceId: string;
  clientId: string;
  daysOverdue: number;
}

export interface ReminderPlan {
  emails: EmailPlan[];
  calls: CallPlan[];
}

const MS_PER_DAY = 86_400_000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** UTC day number of a 'YYYY-MM-DD' date, or null if not a real calendar date. */
function parseDay(s: unknown): number | null {
  const m = DATE_RE.exec(s as string);
  if (!m) return null;
  const dt = new Date(0);
  dt.setUTCFullYear(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  // The strict comparison also rejects non-strings, which the regex would coerce.
  if (dt.toISOString().slice(0, 10) !== s) return null;
  return Math.round(dt.getTime() / MS_PER_DAY);
}

/** 0 = Sunday ... 6 = Saturday. Day 0 (1970-01-01) was a Thursday. */
function weekday(day: number): number {
  return (((day + 4) % 7) + 7) % 7;
}

export function planReminders(invoices: readonly Invoice[], today: string): ReminderPlan {
  const todayDay = parseDay(today);
  if (todayDay === null) throw new Error(`Invalid date for today: ${String(today)}`);

  const seen = new Set<string>();
  const due = new Map<string, number>();
  for (const inv of invoices) {
    if (seen.has(inv.id)) throw new Error(`Duplicate invoice id: ${inv.id}`);
    seen.add(inv.id);
    const day = parseDay(inv.dueDate);
    if (day === null) throw new Error(`Invalid due date for invoice ${inv.id}: ${String(inv.dueDate)}`);
    due.set(inv.id, day);
  }

  const wd = weekday(todayDay);
  if (wd === 0 || wd === 6) return { emails: [], calls: [] };
  const window = wd === 1 ? [0, 1, 2] : [0];

  const groups = new Map<string, { inv: Invoice; second: boolean }[]>();
  const calls: CallPlan[] = [];

  for (const inv of invoices) {
    if (inv.status !== 'open') continue;
    const d = todayDay - (due.get(inv.id) as number);
    const hit = (t: number): boolean => window.some((k) => d - k === t);
    if (hit(45)) {
      calls.push({ invoiceId: inv.id, clientId: inv.clientId, daysOverdue: d });
    } else if (hit(21) || hit(7)) {
      const list = groups.get(inv.clientId) ?? [];
      list.push({ inv, second: hit(21) });
      groups.set(inv.clientId, list);
    }
  }

  const emails: EmailPlan[] = [];
  for (const clientId of [...groups.keys()].sort()) {
    const byId = new Map((groups.get(clientId) as { inv: Invoice; second: boolean }[]).map((i) => [i.inv.id, i]));
    const sorted = [...byId.keys()].sort().map((id) => byId.get(id) as { inv: Invoice; second: boolean });
    const seconds = sorted.filter((i) => i.second);
    const cc = [...new Set(seconds.map((i) => i.inv.accountManagerEmail))].sort();
    emails.push({
      clientId,
      to: (sorted[0] as { inv: Invoice }).inv.clientEmail,
      stage: seconds.length > 0 ? 'second' : 'first',
      cc,
      invoiceIds: sorted.map((i) => i.inv.id),
    });
  }

  const callById = new Map(calls.map((c) => [c.invoiceId, c]));
  const sortedCalls = [...callById.keys()].sort().map((id) => callById.get(id) as CallPlan);
  return { emails, calls: sortedCalls };
}
