import { describe, expect, it } from 'vitest';
import { deltaText, humanDuration, retentionProblem } from './compare';

const H = 3600000;

describe('insights compare', () => {
  it('formats durations', () => {
    expect(humanDuration(H)).toBe('1 hour');
    expect(humanDuration(24 * H)).toBe('24 hours');
    expect(humanDuration(72 * H)).toBe('3 days');
  });

  it('flags retention shorter than two windows', () => {
    expect(retentionProblem(24 * H, 24 * H)).toContain('needs 2 days');
    expect(retentionProblem(24 * H, H)).toBeNull();
    expect(retentionProblem(48 * H, 24 * H)).toBeNull();
  });

  it('does not invent a change when there is no earlier data', () => {
    expect(deltaText(0, 0)).toBeNull();
    expect(deltaText(10, 5)).toBe('+5.0%');
    expect(deltaText(10, -2.25)).toBe('-2.3%');
  });
});
