// Requirement 7.2 / 7.6: run Stryker in the project and hand back where its JSON report went.
import { spawn } from 'node:child_process';
import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { WraithError } from './errors.js';

export const DEFAULT_REPORT = join('reports', 'mutation', 'mutation.json');

export async function runStryker(root: string, opts: { command?: string; args?: string[]; reportPath?: string } = {}): Promise<{ reportPath: string }> {
  const command = opts.command ?? 'npx';
  // --disableBail: Stryker would stop at the first failing test and report only that one; a mutant
  // counts as caught when any spec-backed test kills it, so every killer must be reported (7.9)
  const args = opts.args ?? ['stryker', 'run', '--disableBail'];
  const reportPath = join(root, opts.reportPath ?? DEFAULT_REPORT);
  const tail: string[] = [];
  const code = await new Promise<number>((resolve, reject) => {
    const child = spawn(command, args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    // Stryker's stdout goes to our stderr: stdout belongs to the hook's verdict text and to the MCP protocol (13.13)
    child.stdout.on('data', (d: Buffer) => { process.stderr.write(d); });
    child.stderr.on('data', (d: Buffer) => { tail.push(d.toString()); if (tail.length > 40) tail.shift(); process.stderr.write(d); });
    child.on('error', (err) => reject(new WraithError(`could not start "${command} ${args.join(' ')}": ${err.message}`)));
    child.on('close', (c) => resolve(c ?? 1));
  });
  if (code !== 0) throw new WraithError(`"${command} ${args.join(' ')}" exited with code ${code}\n${tail.join('').trim().split('\n').slice(-8).join('\n')}`);
  try {
    await access(reportPath);
  } catch {
    throw new WraithError(`Stryker finished but wrote no report at ${reportPath}; add the "json" reporter`);
  }
  return { reportPath };
}
