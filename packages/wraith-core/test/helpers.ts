// shared helpers for the hook and MCP tests (not a test file)
import { chmod, cp, mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HOOK_FIXTURE = fileURLToPath(new URL('./fixtures/hook', import.meta.url));
export const DEMO_FIXTURE = fileURLToPath(new URL('./fixtures/demo', import.meta.url));
export const CLI = fileURLToPath(new URL('../dist/cli.js', import.meta.url));

export async function copyOf(fixture: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'wraith-t-'));
  await cp(fixture, root, { recursive: true });
  return root;
}

/** a stand-in `stryker` in node_modules/.bin that prints noise to stdout and writes the report from report.json */
export async function stubStryker(root: string): Promise<void> {
  const bin = join(root, 'node_modules', '.bin');
  await mkdir(bin, { recursive: true });
  const file = join(bin, 'stryker');
  await writeFile(file, `#!${process.execPath}\nconst fs = require('node:fs');\nconsole.log('STUB-STRYKER-STDOUT');\nfs.mkdirSync('reports/mutation', { recursive: true });\nfs.copyFileSync('report.json', 'reports/mutation/mutation.json');\n`);
  await chmod(file, 0o755);
}
