import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { main, type IO } from '../src/cli.js';
import { handleMessage, packageVersion, serve, type McpContext } from '../src/mcp.js';
import { scan } from '../src/pipeline.js';
import type { RequirementVerdict, VerdictsFile } from '../src/types.js';
import { CLI, copyOf, DEMO_FIXTURE, stubStryker } from './helpers.js';

const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')) as { version: string; dependencies: Record<string, string> };

const ctx: McpContext = { version: '1.2.3', scan, log: () => {} };
const failingCtx: McpContext = { ...ctx, scan: async () => { throw new Error('Stryker finished but wrote no report'); } };

async function call(method: string, params: unknown, id: number | string | null = 1, c: McpContext = ctx): Promise<any> {
  const out = await handleMessage(JSON.stringify({ jsonrpc: '2.0', id, method, params }), c);
  expect(out).toBeDefined();
  expect(out).not.toContain('\n');
  return JSON.parse(out as string);
}
const tool = (name: string, args: unknown, c: McpContext = ctx) => call('tools/call', { name, arguments: args }, 1, c);

/** a project with the demo fixture already scanned from its report, so .wraith/verdicts.json exists */
async function scanned(): Promise<string> {
  const root = await copyOf(DEMO_FIXTURE);
  const r = await tool('wraith_scan', { root, report: 'report.json' });
  expect(r.result.isError).toBeUndefined();
  return root;
}

describe('handleMessage protocol', () => {
  it('answers initialize with the id, server name, version, tools capability and protocol version [R13.2]', async () => {
    expect(await call('initialize', { protocolVersion: '2024-11-05' }, 5)).toEqual({
      jsonrpc: '2.0', id: 5,
      result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'wraith', version: '1.2.3' } },
    });
    expect((await call('initialize', { protocolVersion: '1999-01-01' }, 'a')).result.protocolVersion).toBe('2025-06-18');
    expect((await call('initialize', {}, 'a')).id).toBe('a');
  });

  it('reports the version in package.json [R13.2]', () => {
    expect(packageVersion()).toBe(pkg.version);
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('writes no response for a notification, even one with an unknown method [R13.3]', async () => {
    expect(await handleMessage('{"jsonrpc":"2.0","method":"notifications/initialized"}', ctx)).toBeUndefined();
    expect(await handleMessage('{"jsonrpc":"2.0","method":"nope/nothing","params":{}}', ctx)).toBeUndefined();
  });

  it('answers an unknown method with -32601 and the request id [R13.4]', async () => {
    const r = await call('resources/list', {}, 7);
    expect(r.id).toBe(7);
    expect(r.error.code).toBe(-32601);
    expect(r.result).toBeUndefined();
  });

  it('answers invalid JSON with -32700 and a null id [R13.5]', async () => {
    const r = JSON.parse((await handleMessage('{ not json', ctx)) as string);
    expect(r).toEqual({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } });
  });

  it('answers a tool that is not listed with -32602 [R13.12]', async () => {
    const r = await tool('wraith_delete', { root: '/' });
    expect(r.error.code).toBe(-32602);
    expect(r.id).toBe(1);
    expect((await call('tools/call', {})).error.code).toBe(-32602);
  });
});

describe('tools/list', () => {
  it('lists exactly the three tools [R13.6]', async () => {
    const r = await call('tools/list', undefined);
    expect(r.result.tools.map((t: { name: string }) => t.name)).toEqual(['wraith_scan', 'wraith_gate', 'wraith_survivors']);
    for (const t of r.result.tools) {
      expect(typeof t.description).toBe('string');
      expect(t.description.length).toBeGreaterThan(0);
      expect(t.inputSchema.type).toBe('object');
    }
  });

  it('declares the required and optional inputs of each tool [R13.7]', async () => {
    const tools = (await call('tools/list', undefined)).result.tools as { name: string; inputSchema: { properties: Record<string, { type: string }>; required: string[] } }[];
    const by = (n: string) => tools.find((t) => t.name === n)!.inputSchema;
    expect(Object.keys(by('wraith_scan').properties)).toEqual(['root', 'spec', 'report']);
    expect(by('wraith_scan').required).toEqual(['root']);
    expect(Object.keys(by('wraith_gate').properties)).toEqual(['root', 'req']);
    expect(by('wraith_gate').required).toEqual(['root']);
    expect(Object.keys(by('wraith_survivors').properties)).toEqual(['root', 'req']);
    expect(by('wraith_survivors').required).toEqual(['root', 'req']);
    for (const t of tools) for (const p of Object.values(t.inputSchema.properties)) expect(p.type).toBe('string');
  });
});

describe('tools on the demo fixture', () => {
  it('wraith_scan returns the tally and one line per requirement, and writes verdicts.json [R13.8]', async () => {
    const root = await copyOf(DEMO_FIXTURE);
    const r = await tool('wraith_scan', { root, report: 'report.json' });
    expect(r.result.content).toEqual([{ type: 'text', text: 'Guarded: 1, Haunted: 1, Untested: 1\n1.1 guarded 3/3\n1.2 haunted 1/3\n1.3 untested 0/0' }]);
    expect(r.result.isError).toBeUndefined();
    const written = JSON.parse(await readFile(join(root, '.wraith', 'verdicts.json'), 'utf8')) as VerdictsFile;
    expect(written.requirements.map((x) => x.verdict)).toEqual(['guarded', 'haunted', 'untested']);
  });

  it('wraith_scan passes spec to the scan [R13.8]', async () => {
    const root = await copyOf(DEMO_FIXTURE);
    const seen: unknown[] = [];
    const spyCtx: McpContext = { ...ctx, scan: (o) => { seen.push(o); return scan(o); } };
    await tool('wraith_scan', { root, spec: 'demo', report: 'report.json' }, spyCtx);
    expect(seen).toMatchObject([{ root, spec: 'demo', report: 'report.json' }]);
  });

  it('wraith_gate blocks on haunted and untested requirements, as text and structuredContent [R13.9]', async () => {
    const root = await scanned();
    const r = await tool('wraith_gate', { root });
    expect(r.result.content).toEqual([{ type: 'text', text: 'gate blocked by 1.2 (haunted), 1.3 (untested)' }]);
    expect(r.result.structuredContent).toEqual({ passed: false, blocking: [{ id: '1.2', verdict: 'haunted' }, { id: '1.3', verdict: 'untested' }] });
  });

  it('wraith_gate passes when the listed requirements are guarded [R13.9]', async () => {
    const root = await scanned();
    const r = await tool('wraith_gate', { root, req: 'R1.1' });
    expect(r.result.content).toEqual([{ type: 'text', text: 'gate passed' }]);
    expect(r.result.structuredContent).toEqual({ passed: true, blocking: [] });
  });

  it('wraith_gate blocks an ID that is not in the verdicts with verdict unknown [R13.9]', async () => {
    const root = await scanned();
    const r = await tool('wraith_gate', { root, req: '1.1, 9.9' });
    expect(r.result.structuredContent).toEqual({ passed: false, blocking: [{ id: '9.9', verdict: 'unknown' }] });
    expect(r.result.content[0].text).toBe('gate blocked by 9.9 (unknown)');
  });

  it('wraith_survivors lists the survivors of a haunted requirement [R13.10]', async () => {
    const root = await scanned();
    const r = await tool('wraith_survivors', { root, req: '1.2' });
    expect(r.result.content[0].text).toBe(
      'src/cart.ts:5 count < 10 -> count <= 10 [cart allows a ninth item]\nsrc/cart.ts:5 count < 10 -> true [cart allows a ninth item]',
    );
    expect(r.result.structuredContent).toEqual({
      survivors: [
        { file: 'src/cart.ts', line: 5, original: 'count < 10', mutated: 'count <= 10', tests: ['cart allows a ninth item'] },
        { file: 'src/cart.ts', line: 5, original: 'count < 10', mutated: 'true', tests: ['cart allows a ninth item'] },
      ],
    });
  });

  it('wraith_survivors returns an empty list for a guarded or untested requirement [R13.10]', async () => {
    const root = await scanned();
    for (const req of ['1.1', '1.3']) {
      const r = await tool('wraith_survivors', { root, req });
      expect(r.result.content[0].text).toBe('no survivors');
      expect(r.result.structuredContent).toEqual({ survivors: [] });
      expect(r.result.isError).toBeUndefined();
    }
  });
});

describe('tool errors', () => {
  const text = (r: any): string => r.result.content[0].text;

  it('reports a root that is not a directory [R13.11]', async () => {
    const root = await copyOf(DEMO_FIXTURE);
    const file = join(root, 'report.json');
    for (const name of ['wraith_scan', 'wraith_gate']) {
      const r = await tool(name, { root: file, req: '1.1' });
      expect(r.result.isError).toBe(true);
      expect(text(r)).toBe(`root is not a directory: ${file}`);
    }
    expect(text(await tool('wraith_gate', { root: join(root, 'missing') }))).toBe(`root is not a directory: ${join(root, 'missing')}`);
  });

  it('reports a missing verdicts.json [R13.11]', async () => {
    const root = await copyOf(DEMO_FIXTURE);
    const r = await tool('wraith_gate', { root });
    expect(r.result.isError).toBe(true);
    expect(text(r)).toBe(`${join(root, '.wraith', 'verdicts.json')} not found; run wraith scan first`);
  });

  it('reports sample data, for the gate and for survivors [R13.11]', async () => {
    const root = await copyOf(DEMO_FIXTURE);
    await mkdir(join(root, '.wraith'));
    await writeFile(join(root, '.wraith', 'verdicts.json'), JSON.stringify({ spec: 's', generatedAt: 'x', sample: true, requirements: [] }));
    const g = await tool('wraith_gate', { root });
    expect(g.result.isError).toBe(true);
    expect(text(g)).toContain('sample data');
    const s = await tool('wraith_survivors', { root, req: '1.1' });
    expect(s.result.isError).toBe(true);
    expect(text(s)).toContain('sample data');
  });

  it('reports a req that is not in the verdicts file [R13.11]', async () => {
    const root = await scanned();
    const r = await tool('wraith_survivors', { root, req: '7.7' });
    expect(r.result.isError).toBe(true);
    expect(text(r)).toBe('requirement 7.7 is not in verdicts.json');
  });

  it('reports a failed scan [R13.11]', async () => {
    const root = await copyOf(DEMO_FIXTURE);
    const r = await tool('wraith_scan', { root }, failingCtx);
    expect(r.result.isError).toBe(true);
    expect(text(r)).toBe('Stryker finished but wrote no report');
  });

  it('reports missing and wrongly typed arguments [R13.11]', async () => {
    const root = await copyOf(DEMO_FIXTURE);
    expect(text(await tool('wraith_scan', {}))).toBe('missing argument "root"');
    expect(text(await tool('wraith_survivors', { root }))).toBe('missing argument "req"');
    expect(text(await tool('wraith_gate', { root: 5 }))).toBe('argument "root" must be a string');
    expect(text(await tool('wraith_gate', { root, req: ['1.1'] }))).toBe('argument "req" must be a string');
    expect(text(await tool('wraith_scan', { root, spec: 1 }))).toBe('argument "spec" must be a string');
    expect(text(await tool('wraith_scan', 'nope'))).toBe('arguments must be an object');
    for (const args of [{}, { root: 5 }, 'nope']) expect((await tool('wraith_gate', args)).result.isError).toBe(true);
  });
});

function session(lines: string[], c: McpContext = ctx): Promise<string[]> {
  const input = Readable.from(lines.map((l) => `${l}\n`));
  const output = new PassThrough();
  let text = '';
  output.on('data', (d) => { text += d; });
  return serve(input, output, c).then(() => text.split('\n').filter((l) => l !== ''));
}

describe('serve', () => {
  it('runs a full session over in-memory streams, in order, and ends at end of input [R13.1, R13.14]', async () => {
    const root = await copyOf(DEMO_FIXTURE);
    const out = await session([
      '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26"}}',
      '{"jsonrpc":"2.0","method":"notifications/initialized"}',
      '{"jsonrpc":"2.0","id":2,"method":"tools/list"}',
      `{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"wraith_scan","arguments":{"root":${JSON.stringify(root)},"report":"report.json"}}}`,
    ]);
    expect(out).toHaveLength(3);
    const msgs = out.map((l) => JSON.parse(l));
    expect(msgs.map((m) => m.id)).toEqual([1, 2, 3]);
    expect(msgs[0].result.serverInfo).toEqual({ name: 'wraith', version: '1.2.3' });
    expect(msgs[1].result.tools).toHaveLength(3);
    expect(msgs[2].result.content[0].text).toBe('Guarded: 1, Haunted: 1, Untested: 1\n1.1 guarded 3/3\n1.2 haunted 1/3\n1.3 untested 0/0');
  });

  it('keeps serving after an invalid line and skips blank lines [R13.5]', async () => {
    const out = await session(['{ bad', '', '{"jsonrpc":"2.0","id":9,"method":"tools/list"}']);
    expect(out.map((l) => JSON.parse(l).id)).toEqual([null, 9]);
  });

  // Property 19, oracle: the number and ids of the answers follow from how each generated line was built
  it('answers each request and each invalid line once, and no notification [R13.1, R13.3, R13.4, R13.5]', async () => {
    const lineArb = fc.oneof(
      fc.integer({ min: 0, max: 1000 }).map((id) => ({ kind: 'request', id, line: JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/list' }) })),
      fc.integer({ min: 0, max: 1000 }).map((id) => ({ kind: 'request', id, line: JSON.stringify({ jsonrpc: '2.0', id, method: 'who/knows' }) })),
      fc.integer({ min: 0, max: 1000 }).map((id) => ({ kind: 'request', id, line: JSON.stringify({ jsonrpc: '2.0', id, method: 'initialize', params: {} }) })),
      fc.constantFrom('notifications/initialized', 'notifications/cancelled', 'whatever').map((method) => ({ kind: 'notification', id: 0, line: JSON.stringify({ jsonrpc: '2.0', method }) })),
      fc.constantFrom('{bad', 'not json', '{"a":', '[1,').map((line) => ({ kind: 'invalid', id: 0, line })),
    );
    await fc.assert(fc.asyncProperty(fc.array(lineArb, { maxLength: 15 }), async (items) => {
      const out = (await session(items.map((i) => i.line))).map((l) => JSON.parse(l));
      const want = items.filter((i) => i.kind !== 'notification').map((i) => (i.kind === 'invalid' ? null : i.id));
      expect(out.map((m) => m.id)).toEqual(want);
      for (const m of out) {
        expect(m.jsonrpc).toBe('2.0');
        expect(('result' in m) !== ('error' in m)).toBe(true);
      }
    }), { numRuns: 40 });
  });

  // Property 20: any arguments, then a tools/list that must still be answered
  it('answers every tools/call with a result and keeps serving, whatever the arguments [R13.11, R13.3]', async () => {
    const argsArb = fc.oneof(fc.jsonValue(), fc.record({ root: fc.jsonValue(), req: fc.jsonValue(), spec: fc.jsonValue(), report: fc.jsonValue() }, { requiredKeys: [] }));
    await fc.assert(fc.asyncProperty(fc.constantFrom('wraith_scan', 'wraith_gate', 'wraith_survivors'), argsArb, async (name, args) => {
      const out = (await session([
        JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
        JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
      ], failingCtx)).map((l) => JSON.parse(l));
      expect(out.map((m) => m.id)).toEqual([1, 2]);
      expect(out[0].result).toBeDefined();
      if (out[0].result.isError) expect(out[0].result.content[0].text.length).toBeGreaterThan(0);
      expect(out[1].result.tools).toHaveLength(3);
    }), { numRuns: 60 });
  });
});

describe('tools agree with the CLI', () => {
  // Property 21. Oracle: the CLI gate's own printed failures, parsed from its output
  it('wraith_gate passes exactly when wraith gate exits 0, and blocks the IDs it prints [R13.9, R13.10]', async () => {
    const root = await mkdtemp(join(tmpdir(), 'wraith-p21-'));
    await mkdir(join(root, '.wraith'));
    const verdictArb = fc.constantFrom('guarded', 'haunted', 'untested');
    await fc.assert(fc.asyncProperty(
      fc.array(verdictArb, { minLength: 1, maxLength: 5 }),
      fc.option(fc.uniqueArray(fc.integer({ min: 1, max: 7 }), { minLength: 1, maxLength: 4 }), { nil: undefined }),
      async (verdicts, picks) => {
        const reqs: RequirementVerdict[] = verdicts.map((v, i) => ({
          id: `1.${i + 1}`, title: 't', verdict: v as RequirementVerdict['verdict'], tests: [], mutants: { total: 1, killed: 0 },
          survivors: v === 'haunted' ? [{ file: `f${i}.ts`, line: i + 1, original: `o${i}`, mutated: `m${i}`, tests: [`t${i}`] }] : [],
        }));
        await writeFile(join(root, '.wraith', 'verdicts.json'), JSON.stringify({ spec: 's', generatedAt: 'x', requirements: reqs }));
        const req = picks?.map((n) => `1.${n}`).join(',');
        let out = '';
        const io: IO = { out: { write: (s: string) => { out += s; return true; } }, err: { write: () => true }, env: {} };
        const code = await main(['gate', '--root', root, ...(req ? ['--req', req] : [])], io);
        const printed = [...out.matchAll(/^R(\S+)  /gm)].map((m) => m[1]);
        const r = await tool('wraith_gate', req ? { root, req } : { root });
        expect(r.result.structuredContent.passed).toBe(code === 0);
        expect(r.result.structuredContent.blocking.map((b: { id: string }) => b.id)).toEqual(printed);
        for (const x of reqs) {
          const s = await tool('wraith_survivors', { root, req: x.id });
          expect(s.result.structuredContent.survivors).toEqual(x.survivors);
        }
      },
    ), { numRuns: 25 });
  });
});

describe('wraith mcp, built binary', () => {
  it('writes only protocol messages to stdout, forwards Stryker output to stderr and exits 0 at end of STDIN [R13.1, R13.13, R13.14]', async () => {
    const root = await copyOf(DEMO_FIXTURE);
    await stubStryker(root);
    const child = spawn(process.execPath, [CLI, 'mcp'], { cwd: root, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    const closed = new Promise<number | null>((resolve) => child.on('close', resolve));
    child.stdin.write('{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}\n');
    child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'wraith_scan', arguments: { root } } })}\n`);
    child.stdin.end();
    expect(await closed).toBe(0);
    const lines = out.split('\n').filter((l) => l !== '');
    expect(lines).toHaveLength(2);
    const msgs = lines.map((l) => JSON.parse(l));
    for (const m of msgs) expect(m.jsonrpc).toBe('2.0');
    expect(msgs[0].result.serverInfo).toEqual({ name: 'wraith', version: pkg.version });
    expect(msgs[1].result.content[0].text).toBe('Guarded: 1, Haunted: 1, Untested: 1\n1.1 guarded 3/3\n1.2 haunted 1/3\n1.3 untested 0/0');
    expect(out).not.toContain('STUB-STRYKER-STDOUT');
    expect(err).toContain('STUB-STRYKER-STDOUT');
  });
});

describe('package', () => {
  it('lists no new runtime dependency [R13.15]', () => {
    expect(Object.keys(pkg.dependencies)).toEqual(['typescript']);
  });
});
