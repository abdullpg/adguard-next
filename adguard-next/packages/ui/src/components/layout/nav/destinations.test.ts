import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { breadcrumb, DESTINATIONS, GROUPS } from './destinations';

describe('navigation', () => {
  it('has unique ids and only known groups', () => {
    const ids = DESTINATIONS.map((d) => d.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const d of DESTINATIONS) expect(GROUPS.map((g) => g.id)).toContain(d.group);
  });

  it('keeps every deep link that existed before the reorganisation', () => {
    const legacy = ['dashboard', 'query-log', 'statistics', 'insights', 'traffic', 'filters', 'blocked', 'clients', 'profiles', 'dns', 'encryption', 'dhcp', 'diagnostics', 'config'];
    const ids = DESTINATIONS.map((d) => d.id);
    for (const id of legacy) expect(ids).toContain(id);
  });

  it('routes every destination to a page in App.tsx', () => {
    const app = readFileSync(new URL('../../../../../../apps/web/src/app/App.tsx', import.meta.url), 'utf8');
    const pages = app.slice(app.indexOf('const PAGES'), app.indexOf('};', app.indexOf('const PAGES')));
    for (const d of DESTINATIONS) expect(pages, d.id).toMatch(new RegExp(`['"]?${d.id}['"]?:`));
  });

  it('shows at most 5 items in the bottom bar', () => {
    const n = DESTINATIONS.filter((d) => d.bar).length;
    expect(n).toBeGreaterThanOrEqual(3);
    expect(n).toBeLessThanOrEqual(5);
  });

  it('builds a group > page breadcrumb', () => {
    expect(breadcrumb('query-log')).toEqual(['Observability', 'Query log']);
    expect(breadcrumb('nope')).toEqual([]);
  });
});
