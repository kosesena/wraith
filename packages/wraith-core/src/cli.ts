#!/usr/bin/env node
// wraith scan | wraith gate. Exit codes: 0 ok, 1 gate failed, 2 operational error.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import type { Readable } from 'node:stream';
import { WraithError } from './errors.js';
import { runHook } from './hook.js';
import { defaultContext, serve } from './mcp.js';
import { judgeGate, loadVerdicts, parseReqList, scan } from './pipeline.js';
import { renderProof } from './proof.js';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { renderSurvivors, renderTable, useColour } from './table.js';

const USAGE = `wraith — do the tests that claim to validate a Kiro requirement actually protect it?

  wraith scan [--spec <name>] [--report <mutation.json>] [--root <dir>] [--kiro <dir>] [--tests <dir>]
  wraith gate [--req 1.2,1.3] [--report <mutation.json>] [--spec <name>] [--root <dir>] [--kiro <dir>] [--tests <dir>]
  wraith proof [--out <file.html>] [--root <dir>]
  wraith hook [--report <mutation.json>]   (hook input as JSON on STDIN)
  wraith mcp                               (MCP server on stdio)
`;

export interface IO {
  out: { write(s: string): unknown; isTTY?: boolean };
  err: { write(s: string): unknown };
  env: Record<string, string | undefined>;
  /** STDIN; defaults to process.stdin */
  in?: Readable;
}

export async function main(argv: string[], io: IO = { out: process.stdout, err: process.stderr, env: process.env }): Promise<number> {
  const [cmd, ...rest] = argv;
  if (cmd !== 'scan' && cmd !== 'gate' && cmd !== 'proof' && cmd !== 'hook' && cmd !== 'mcp') {
    io.out.write(USAGE);
    return cmd === undefined || cmd === '--help' || cmd === '-h' ? 0 : 2;
  }
  try {
    const { values } = parseArgs({
      args: rest,
      options: { spec: { type: 'string' }, report: { type: 'string' }, root: { type: 'string' }, req: { type: 'string' }, kiro: { type: 'string' }, tests: { type: 'string' }, out: { type: 'string' } },
      strict: true,
    });
    if (cmd === 'mcp') {
      await serve(io.in ?? process.stdin, process.stdout, defaultContext());
      return 0;
    }
    if (cmd === 'hook') {
      let stdin = '';
      for await (const chunk of io.in ?? process.stdin) stdin += chunk.toString();
      const res = await runHook(stdin, undefined, { report: values.report });
      io.out.write(res.stdout);
      io.err.write(res.stderr);
      return res.exit;
    }
    const root = values.root ?? process.cwd();
    const colour = useColour(io.out, io.env);

    if (cmd === 'scan') {
      const res = await scan({ root, spec: values.spec, report: values.report, kiro: values.kiro, tests: values.tests });
      io.out.write(`spec ${res.spec}\n\n${renderTable(res.file.requirements, colour)}`);
      for (const w of res.file.warnings ?? []) io.err.write(`warning: ${w}\n`);
      io.out.write(`\nwrote ${res.written}\n`);
      return 0;
    }

    if (cmd === 'proof') {
      // Requirement 11: one self-contained page of evidence, from the last scan
      const v = await loadVerdicts(root);
      if (v.sample === true) throw new WraithError('verdicts.json holds sample data, which proves nothing; run wraith scan');
      const out = values.out ? resolve(root, values.out) : join(root, '.wraith', 'proof.html');
      await mkdir(dirname(out), { recursive: true });
      await writeFile(out, renderProof(v));
      io.out.write(`wrote ${out}\n`);
      return 0;
    }

    const file = values.report
      ? (await scan({ root, spec: values.spec, report: values.report, kiro: values.kiro, tests: values.tests, write: false })).file
      : await loadVerdicts(root);
    const fails = judgeGate(file, parseReqList(values.req));
    if (fails.length === 0) {
      io.out.write(`gate passed: ${parseReqList(values.req)?.join(', ') ?? 'every requirement'} guarded\n`);
      return 0;
    }
    for (const f of fails) {
      io.out.write(`R${f.id}  ${f.reason}\n`);
      if (f.verdict) io.out.write(renderSurvivors(f.verdict, colour).map((l) => `${l}\n`).join(''));
    }
    io.out.write(`gate failed: ${fails.length} requirement(s) not guarded\n`);
    return 1;
  } catch (err) {
    io.err.write(`wraith: ${err instanceof WraithError || err instanceof TypeError ? err.message : String(err)}\n`);
    return 2;
  }
}

/** true when this module is the script node was started with. npm runs bins through a symlink
 *  (node_modules/.bin/wraith), so compare real paths, not the path as typed. */
export function isEntry(argv1: string | undefined, moduleUrl: string): boolean {
  if (!argv1) return false;
  try {
    return realpathSync(argv1) === realpathSync(fileURLToPath(moduleUrl));
  } catch {
    return false;
  }
}

// run when executed as the bin, not when imported by tests
if (isEntry(process.argv[1], import.meta.url)) {
  main(process.argv.slice(2)).then((code) => process.exit(code));
}
