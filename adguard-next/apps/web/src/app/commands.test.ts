import { describe, expect, it, vi } from 'vitest';
import { DESTINATIONS } from '@adguard/ui/destinations';
import { buildCommands, filterCommands, PAUSE_MS } from './commands';

const deps = () => ({
  navigate: vi.fn(),
  openSettings: vi.fn(),
  setTheme: vi.fn(),
  setDensity: vi.fn(),
  setProtection: vi.fn(async () => {}),
});

describe('command palette', () => {
  it('has a navigation command for every destination', () => {
    const ids = buildCommands(deps()).map((c) => c.id);
    for (const d of DESTINATIONS) expect(ids).toContain(`go:${d.id}`);
  });

  it('navigates through the injected navigate()', () => {
    const d = deps();
    buildCommands(d).find((c) => c.id === 'go:query-log')!.run();
    expect(d.navigate).toHaveBeenCalledWith('query-log');
  });

  it('finds pages by label and by keyword', () => {
    const list = buildCommands(deps());
    expect(filterCommands(list, 'query')[0].id).toBe('go:query-log');
    expect(filterCommands(list, 'upstream')[0].id).toBe('go:dns');
    expect(filterCommands(list, 'snapshot')[0].id).toBe('go:config');
  });

  it('requires every word to match and returns nothing for junk', () => {
    const list = buildCommands(deps());
    expect(filterCommands(list, 'theme dark').map((c) => c.id)).toEqual(['theme:dark']);
    expect(filterCommands(list, 'zzzz')).toEqual([]);
  });

  it('treats typed text as a search term only, never as something to execute', () => {
    const d = deps();
    const list = buildCommands(d);
    expect(filterCommands(list, 'rm -rf /; pause protection')).toEqual([]);
    expect(d.setProtection).not.toHaveBeenCalled();
  });

  it('marks pausing protection as needing confirmation; resuming is not', () => {
    const list = buildCommands(deps());
    expect(list.find((c) => c.id === 'protection:pause')!.confirm).toBeTruthy();
    expect(list.find((c) => c.id === 'protection:resume')!.confirm).toBeUndefined();
  });

  it('pause uses the 30 minute duration', async () => {
    const d = deps();
    await buildCommands(d).find((c) => c.id === 'protection:pause')!.run();
    expect(d.setProtection).toHaveBeenCalledWith(false, PAUSE_MS);
  });
});
