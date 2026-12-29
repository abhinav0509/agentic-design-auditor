// The live server runs these files with Node itself, which reads TypeScript more strictly than the test
// runner does (D-115). A file only the test runner can read would stop the app from starting.
import { execFile } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '../../..');

it('every package loads in Node as it is, without a build', { timeout: 60_000 }, async () => {
  const entries = ['packages', 'apps']
    .flatMap((dir) => readdirSync(join(ROOT, dir)).map((p) => join(ROOT, dir, p, 'src/index.ts')))
    .filter((f) => existsSync(f))
    .map((f) => pathToFileURL(f).href);
  expect(entries.length).toBeGreaterThan(5);
  const script = `for (const f of ${JSON.stringify(entries)}) await import(f).catch((e) => { console.log(f, String(e)); });`;
  const { stdout } = await promisify(execFile)(process.execPath, [
    '--input-type=module',
    '-e',
    script,
  ]);
  expect(stdout).toBe('');
});
