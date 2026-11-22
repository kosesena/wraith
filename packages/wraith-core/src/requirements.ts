// Requirement 1: one entry per numbered acceptance criterion of a Kiro requirements.md.
import { WraithError } from './errors.js';
import type { Requirement } from './types.js';

const HEADING = /^#{2,4}\s+Requirement\s+(\d+)\b/i;
const CRITERIA = /^#{2,6}\s+Acceptance Criteria\s*$/i;
const ANY_HEADING = /^#{1,6}\s/;
const ITEM = /^\s*(\d+)\.\s+(.*\S)\s*$/;
// a criterion written with its full ID right under the requirement heading: `1.2. WHEN ...` (1.8)
const FULL_ITEM = /^\s*(\d+)\.(\d+)\.?\s+(.*\S)\s*$/;

export function parseRequirements(markdown: string, path: string): Requirement[] {
  const out: Requirement[] = [];
  const seen = new Set<string>();
  let req: number | null = null;
  let inCriteria = false;
  let expected = 1;

  for (const line of markdown.split(/\r?\n/)) {
    const h = HEADING.exec(line);
    if (h) {
      req = Number(h[1]);
      inCriteria = false;
      expected = 1;
      continue;
    }
    if (CRITERIA.test(line)) {
      inCriteria = req !== null;
      expected = 1;
      continue;
    }
    if (ANY_HEADING.test(line)) {
      inCriteria = false;
      continue;
    }
    if (req === null) continue;
    const full = FULL_ITEM.exec(line);
    if (full) {
      const [r, n] = [Number(full[1]), Number(full[2])];
      if (r !== req) throw new WraithError(`${path}: criterion ${r}.${n} sits under Requirement ${req}`);
      if (n !== expected) throw new WraithError(`${path}: Requirement ${req} criterion numbered ${n}, expected ${expected}`);
      expected++;
      const id = `${req}.${n}`;
      if (seen.has(id)) throw new WraithError(`${path}: duplicate requirement ID ${id}`);
      seen.add(id);
      out.push({ id, title: full[3] as string });
      continue;
    }
    if (!inCriteria) continue;
    const m = ITEM.exec(line);
    if (!m) continue;
    const n = Number(m[1]);
    if (n !== expected) {
      throw new WraithError(`${path}: Requirement ${req} criterion numbered ${n}, expected ${expected}`);
    }
    expected++;
    const id = `${req}.${n}`;
    if (seen.has(id)) throw new WraithError(`${path}: duplicate requirement ID ${id}`);
    seen.add(id);
    out.push({ id, title: m[2] as string });
  }

  if (out.length === 0) throw new WraithError(`${path}: no requirements found (no numbered acceptance criteria)`);
  return out;
}

/** numeric order for dotted IDs: 1.2 < 1.10 < 2.1 */
export function compareIds(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}
