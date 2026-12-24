import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = fileURLToPath(new URL('.', import.meta.url));
const server = join(here, '../../Adguardhome/internal');

const goSources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return goSources(path);

    return e.name.endsWith('.go') && !e.name.endsWith('_test.go') ? [readFileSync(path, 'utf8')] : [];
  });

// Upstream merges can drop routes which the console still calls, and nothing
// else notices until a page fails in the browser.
describe('API routes', () => {
  it('every path the console calls is served', () => {
    const go = goSources(server).join('\n');
    const client = readFileSync(join(here, '../packages/api-client/src/endpoints.ts'), 'utf8');
    const called = [...client.matchAll(/(?:request|post|put)(?:<[^()]*>)?\(\s*[`'](\/[a-zA-Z0-9_./-]+)/g)].map((m) => m[1]!.replace(/\/$/, ''));

    expect(called.length).toBeGreaterThan(40);
    expect(called.filter((p) => !go.includes(`"/control${p}`))).toEqual([]);
  });
});
