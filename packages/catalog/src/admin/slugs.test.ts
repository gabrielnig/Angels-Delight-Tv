import { describe, expect, it } from 'vitest';
import { changeSlug, slugProblem } from './slugs';

describe('slugProblem (M04-S02)', () => {
  it('accepts plain lower case slugs', () => {
    expect(slugProblem('rivers-of-nigeria')).toBeNull();
    expect(slugProblem('abc')).toBeNull();
  });

  it('refuses words that are routes of the site, in any case of the rule', () => {
    for (const word of ['admin', 'api', 'watch', 'sign-in', 'account']) {
      expect(slugProblem(word), word).toMatch(/reserved/i);
    }
  });

  it('refuses bad shapes with a reason an editor can act on', () => {
    expect(slugProblem('ab')).toMatch(/3 to 120/);
    expect(slugProblem('Has Space')).toMatch(/lower case/);
    expect(slugProblem('double--hyphen')).toMatch(/lower case/);
  });
});

describe('changeSlug uniqueness (M52-S17)', () => {
  const fakeTx = (taken: boolean) => {
    const calls: number[] = [];
    const tx = {
      execute: async () => {
        calls.push(1);
        return { rows: calls.length === 1 && taken ? [{ id: 'other' }] : [] };
      },
    };
    return { tx: tx as never, calls };
  };

  it('refuses an address another video uses, with a clear message, and writes nothing', async () => {
    const { tx, calls } = fakeTx(true);
    expect(await changeSlug(tx, 'video', 'id-1', 'old-one', 'taken-one')).toBe(
      'That address is already used by another title.',
    );
    expect(calls).toHaveLength(1);
  });

  it('refuses a malformed address before it touches the database', async () => {
    const { tx, calls } = fakeTx(false);
    expect(await changeSlug(tx, 'video', 'id-1', 'old-one', 'Bad Slug')).toMatch(/lower case/);
    expect(calls).toHaveLength(0);
  });

  it('accepts a free address', async () => {
    const { tx } = fakeTx(false);
    expect(await changeSlug(tx, 'video', 'id-1', 'old-one', 'free-one')).toBeNull();
  });
});
