import { describe, expect, it } from 'vitest';
import { verdict } from './verdict';

const site = { addresses: [], final_url: '', error: '', status: 200, block_page: false };
const open = { reason: 'NotFilteredNotFound' };

describe('verdict', () => {
  it('membedakan penyebab blokir', () => {
    expect(verdict(open, site, true).ok).toBe(true);
    expect(verdict({ reason: 'FilteredBlackList', rules: [{ text: '||a.b^', filter_list_id: 1 }] }, site, true).title).toContain('your own');
    expect(verdict(open, { ...site, block_page: true }, false).title).toContain('operator');
    expect(verdict(open, { ...site, status: 403 }, true).action).toBe('bypass');
    expect(verdict(open, { ...site, status: 403 }, false).action).toBeUndefined();
  });
});
