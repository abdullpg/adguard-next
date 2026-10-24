import { describe, expect, it } from 'vitest';
import { derivePhase, diffFields, diffSets, errorText, signature } from './configApply';

const labels = { a: 'A', b: 'B' };

describe('diffFields', () => {
  it('lists only changed fields with labels', () => {
    expect(diffFields({ a: '1', b: 'x' }, { a: '2', b: 'x' }, labels)).toEqual([{ label: 'A', before: '1', after: '2' }]);
  });
  it('shows empty values explicitly and ignores equal ones', () => {
    expect(diffFields({ a: '', b: 'x' }, { a: 'y', b: 'x' }, labels)[0].before).toBe('(empty)');
    expect(diffFields({ a: '1', b: '2' }, { a: '1', b: '2' }, labels)).toEqual([]);
  });
});

describe('derivePhase', () => {
  const change = [{ label: 'A', before: '1', after: '2' }];

  it('is clean without differences and no recent result', () => {
    expect(derivePhase([], false, null)).toBe('clean');
  });
  it('is draft with differences', () => {
    expect(derivePhase(change, false, null)).toBe('draft');
  });
  it('is applying while the request is in flight, whatever else is true', () => {
    expect(derivePhase(change, true, null)).toBe('applying');
    expect(derivePhase([], true, { kind: 'applied', sig: '' })).toBe('applying');
  });
  it('is applied only after success left nothing different', () => {
    expect(derivePhase([], false, { kind: 'applied', sig: signature(change) })).toBe('applied');
  });
  it('is failed for the same changes that failed, draft again once edited', () => {
    const last = { kind: 'failed' as const, sig: signature(change) };
    expect(derivePhase(change, false, last)).toBe('failed');
    expect(derivePhase([{ label: 'A', before: '1', after: '3' }], false, last)).toBe('draft');
  });
  it('a failure with no remaining differences is not shown as applied', () => {
    expect(derivePhase([], false, { kind: 'failed', sig: 'x' })).toBe('clean');
  });
});

describe('errorText', () => {
  it('keeps the server message, bounded', () => {
    expect(errorText(new Error('bad upstream'), 'Could not save.')).toBe('Could not save. bad upstream');
    expect(errorText(new Error('x'.repeat(1000)), 'F.').length).toBeLessThan(310);
    expect(errorText('weird', 'Could not save.')).toBe('Could not save.');
  });
});

describe('diffSets', () => {
  const labels = { added: 'Added', removed: 'Removed' };
  it('reports removed and added entries, ignoring order and duplicates', () => {
    expect(diffSets(['a', 'b', 'b'], ['b', 'c', 'a'], labels)).toEqual([{ label: 'Added', before: '(none)', after: 'c' }]);
    expect(diffSets(['a', 'b'], ['b'], labels)).toEqual([{ label: 'Removed', before: 'a', after: '(removed)' }]);
  });
  it('is empty for identical lists', () => {
    expect(diffSets(['x'], ['x'], labels)).toEqual([]);
    expect(diffSets([], [], labels)).toEqual([]);
  });
});
