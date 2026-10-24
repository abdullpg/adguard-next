import { expect, it } from 'vitest';
import { describeSeries } from './chartSummary';

it('summarises latest, peak and lowest', () => {
  expect(describeSeries('Queries', [3, 9, 5])).toBe('Queries: latest 5, peak 9, lowest 3 over 3 samples.');
  expect(describeSeries('Queries', [])).toBe('Queries: no data.');
});
