import { describe, expect, it } from 'vitest';
import { byCompany, companyOf } from './companies';

describe('companyOf', () => {
  it('cocok pada domain dan subdomain saja', () => {
    expect(companyOf('ad.doubleclick.net')).toBe('Google');
    expect(companyOf('notdoubleclick.net')).toBe('Other');
    expect(byCompany(['a.facebook.net', 'x.com', 'facebook.com'])).toEqual([['Meta', 2], ['X', 1]]);
  });
});
