import { describe, expect, it } from 'vitest';
import { secondsAsMs } from './format';

describe('secondsAsMs', () => {
  it('shows the backend average (seconds) in milliseconds', () => {
    expect(secondsAsMs(0.0123)).toBe('12.3 ms');
    expect(secondsAsMs(0)).toBe('0.0 ms');
  });
});
