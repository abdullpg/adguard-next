import { expect, it } from 'vitest';
import { gridTemplate } from './columns';

it('drops hidden columns from the grid but always keeps the domain', () => {
  expect(gridTemplate([])).toBe('80px 1.2fr 2fr 60px 1.4fr 110px');
  expect(gridTemplate(['client', 'answer'])).toBe('80px 2fr 60px 110px');
});
