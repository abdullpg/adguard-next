import { afterEach, expect, it, vi } from 'vitest';
import { post, request, resetRequestScope, unscoped } from './client';

const signals: (AbortSignal | undefined)[] = [];
vi.stubGlobal('fetch', vi.fn(async (_u: string, init: RequestInit) => {
  signals.push(init.signal ?? undefined);
  return new Response('{}', { headers: { 'content-type': 'application/json' } });
}));
afterEach(() => (signals.length = 0));

it('aborts pending GETs on scope reset, but not POSTs or unscoped calls', async () => {
  await request('/a');
  await post('/b', {});
  await unscoped(() => request('/c'));
  const [get, mutation, shell] = signals;
  resetRequestScope();
  expect(get?.aborted).toBe(true);
  expect(mutation).toBeUndefined();
  expect(shell).toBeUndefined();
});
