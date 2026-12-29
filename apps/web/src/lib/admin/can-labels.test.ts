import { describe, expect, it } from 'vitest';
import { ADMIN_ACTIONS } from './can';
import { ACTION_LABELS } from './can-labels';

describe('ACTION_LABELS', () => {
  it('names every action in the matrix', () => {
    // The labels of the parked caption actions are kept (D-452) and are not in the shown list.
    const named = Object.keys(ACTION_LABELS).filter((a) => !a.startsWith('caption.'));
    expect(named.sort()).toEqual([...ADMIN_ACTIONS].sort());
  });
});
