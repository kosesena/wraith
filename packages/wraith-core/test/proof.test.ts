import { describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, readFile, writeFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderProof } from '../src/proof.js';
import { main } from '../src/cli.js';
import type { RequirementVerdict, VerdictsFile } from '../src/types.js';

const guarded: RequirementVerdict = { id: '1.1', title: 'WHEN a sweet is caught THE SYSTEM SHALL add 10 points.', verdict: 'guarded', tests: ['catch adds ten [R1.1]', 'streak doubles [R1.1, R2.1]'], mutants: { total: 12, killed: 12 }, survivors: [] };
const haunted: RequirementVerdict = { id: '2.1', title: 'IF a bat touches the ghost THEN lose a life.', verdict: 'haunted', tests: ['bat hit [R2.1]'], mutants: { total: 5, killed: 4 }, survivors: [{ file: 'src/engine.ts', line: 42, original: 'lives - 1', mutated: 'lives + 1', tests: ['bat hit [R2.1]'] }] };
const untested: RequirementVerdict = { id: '3.1', title: 'Pause stops time.', verdict: 'untested', tests: [], mutants: { total: 0, killed: 0 }, survivors: [] };
const all = (reqs: RequirementVerdict[]): VerdictsFile => ({ spec: 'lantern-night', generatedAt: '2026-11-22T19:00:00.000Z', requirements: reqs });

const io = () => {
  const out: string[] = [], err: string[] = [];
  return { out, err, io: { out: { write: (s: string) => out.push(s) }, err: { write: (s: string) => err.push(s) }, env: { NO_COLOR: '1' } } };
};
async function project(file: VerdictsFile): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'wraith-proof-'));
  await mkdir(join(root, '.wraith'));
  await writeFile(join(root, '.wraith', 'verdicts.json'), JSON.stringify(file));
  return root;
}

describe('renderProof', () => {
  it('states the spec, the scan time and the three counts [R11.2]', () => {
    const html = renderProof(all([guarded, haunted, untested]));
    expect(html).toContain('<h1>lantern-night</h1>');
    expect(html).toContain('1 guarded · 1 haunted · 1 untested · scanned 2026-11-22T19:00:00.000Z');
  });

  it('headlines N of N when every requirement is guarded [R11.4]', () => {
    const html = renderProof(all([guarded, { ...guarded, id: '1.2' }]));
    expect(html).toContain('<div class="badge ok">2 of 2 requirements guarded</div>');
    expect(html).not.toContain('Not proven');
  });

  it('headlines Not proven and lists every survivor when one requirement is haunted [R11.4]', () => {
    const html = renderProof(all([guarded, haunted]));
    expect(html).toContain('<div class="badge no">Not proven: 1 of 2 requirements guarded</div>');
    expect(html).toContain('<li><code>src/engine.ts:42</code> <code>lives - 1</code> &rarr; <code>lives + 1</code></li>');
  });

  it('headlines Not proven when a requirement is only untested [R11.4]', () => {
    expect(renderProof(all([guarded, untested]))).toContain('Not proven: 1 of 2 requirements guarded');
  });

  it('lists every requirement in file order with id, text, verdict, caught of covered and citing tests [R11.3]', () => {
    const html = renderProof(all([haunted, guarded, untested]));
    const at = (s: string) => html.indexOf(s);
    expect(at('<span class="id">R2.1</span>')).toBeGreaterThan(0);
    expect(at('<span class="id">R2.1</span>')).toBeLessThan(at('<span class="id">R1.1</span>'));
    expect(at('<span class="id">R1.1</span>')).toBeLessThan(at('<span class="id">R3.1</span>'));
    expect(html).toContain('<section class="req guarded"><header><span class="id">R1.1</span><span class="verdict">Guarded</span><span class="count">12 of 12 planted bugs caught</span></header><p class="text">WHEN a sweet is caught THE SYSTEM SHALL add 10 points.</p><ul class="tests"><li>catch adds ten [R1.1]</li><li>streak doubles [R1.1, R2.1]</li></ul></section>');
    expect(html).toContain('<span class="verdict">Untested</span><span class="count">0 of 0 planted bugs caught</span></header><p class="text">Pause stops time.</p><p class="none">No test cites it.</p>');
  });

  it('escapes text from the spec, the tests and the code [R11.5]', () => {
    const evil: RequirementVerdict = { ...haunted, title: `<script>alert("x")</script> & 'q'`, tests: ['a < b [R2.1]'], survivors: [{ file: 'src/<x>.ts', line: 1, original: 'a && b', mutated: '"x"', tests: [] }] };
    const html = renderProof({ ...all([evil]), spec: '<b>s</b>' });
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;q&#39;');
    expect(html).toContain('<li>a &lt; b [R2.1]</li>');
    expect(html).toContain('<code>src/&lt;x&gt;.ts:1</code> <code>a &amp;&amp; b</code> &rarr; <code>&quot;x&quot;</code>');
    expect(html).toContain('<h1>&lt;b&gt;s&lt;/b&gt;</h1>');
  });

  it('is self-contained: no external script, stylesheet, image or font [R11.1]', () => {
    const html = renderProof(all([guarded, haunted]));
    expect(html).not.toMatch(/<script|<link|src=|url\(|@import/);
  });

  it('gives byte-identical pages for the same verdicts [R11.7]', () => {
    const f = all([guarded, haunted, untested]);
    expect(renderProof(f)).toBe(renderProof(JSON.parse(JSON.stringify(f))));
  });
});

describe('wraith proof', () => {
  it('writes .wraith/proof.html by default and says where [R11.1]', async () => {
    const root = await project(all([guarded]));
    const t = io();
    expect(await main(['proof', '--root', root], t.io)).toBe(0);
    const page = await readFile(join(root, '.wraith', 'proof.html'), 'utf8');
    expect(page).toBe(renderProof(all([guarded])));
    expect(t.out.join('')).toBe(`wrote ${join(root, '.wraith', 'proof.html')}\n`);
  });

  it('writes to --out, relative to the root, creating folders [R11.1]', async () => {
    const root = await project(all([guarded]));
    expect(await main(['proof', '--root', root, '--out', 'dist/deep/proof.html'], io().io)).toBe(0);
    expect(await readFile(join(root, 'dist', 'deep', 'proof.html'), 'utf8')).toContain('1 of 1 requirements guarded');
  });

  it('refuses sample data with exit 2 and writes no page [R11.6]', async () => {
    const root = await project({ ...all([guarded]), sample: true });
    const t = io();
    expect(await main(['proof', '--root', root], t.io)).toBe(2);
    expect(t.err.join('')).toBe('wraith: verdicts.json holds sample data, which proves nothing; run wraith scan\n');
    await expect(access(join(root, '.wraith', 'proof.html'))).rejects.toThrow();
  });
});
