import { createRoot } from 'solid-js';
import { expect, it } from 'vitest';
import { vi } from 'vitest';
import { createPolledResource } from './poll';

vi.stubGlobal('document', { visibilityState: 'hidden', addEventListener() {}, removeEventListener() {} });

it('keeps the last good value and marks it stale when a refresh fails', async () => {
  let fail = false;
  await createRoot(async (dispose) => {
    const [data, { refetch, staleSince }] = createPolledResource(async () => {
      if (fail) throw new Error('down');
      return 42;
    }, 1e9);
    await new Promise((r) => setTimeout(r));
    expect(data()).toBe(42);
    expect(staleSince()).toBeNull();
    fail = true;
    await refetch();
    expect(data()).toBe(42);
    expect(staleSince()).not.toBeNull();
    dispose();
  });
});

it('skips polling while idle and resumes when idle ends', async () => {
  vi.useFakeTimers();
  (document as { visibilityState: string }).visibilityState = 'visible';
  let calls = 0;
  let idle = true;
  const dispose = createRoot((d) => {
    createPolledResource(async () => ++calls, 1000, { idle: () => idle });
    return d;
  });

  await vi.advanceTimersByTimeAsync(3000);
  expect(calls).toBe(1);
  idle = false;
  await vi.advanceTimersByTimeAsync(1000);
  expect(calls).toBe(2);

  dispose();
  vi.useRealTimers();
});
