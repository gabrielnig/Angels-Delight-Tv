import { describe, expect, it } from 'vitest';
import { watchHref, watchKey } from './watch-key';

const ID = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

describe('watchKey', () => {
  it('reads a uuid as an id', () => {
    expect(watchKey(ID)).toEqual({ id: ID });
  });
  it('reads a valid address as a slug', () => {
    expect(watchKey('dust-is-not-a-generic-material')).toEqual({
      slug: 'dust-is-not-a-generic-material',
    });
  });
  it('decodes a percent encoded segment before checking it', () => {
    expect(watchKey('dust%2Dis')).toEqual({ slug: 'dust-is' });
  });
  it('rejects anything that is neither', () => {
    for (const bad of ['', 'Upper-Case', 'a_b', 'a--b', '-a', 'a-', 'ab', '../x', 'a%2Fb', "x';--", '%E0%A4%A', 'a'.repeat(121)]) {
      expect(watchKey(bad), bad).toBeNull();
    }
  });
});

describe('watchHref', () => {
  it('prefers the address', () => {
    expect(watchHref({ id: ID, slug: 'rain-on-the-roof' })).toBe('/watch/rain-on-the-roof');
  });
  it('falls back to the id when there is no valid address', () => {
    expect(watchHref({ id: ID })).toBe(`/watch/${ID}`);
    expect(watchHref({ id: ID, slug: '' })).toBe(`/watch/${ID}`);
    expect(watchHref({ id: ID, slug: 'Bad Slug' })).toBe(`/watch/${ID}`);
  });
  it('keeps a start time', () => {
    expect(watchHref({ id: ID, slug: 'rain-on-the-roof' }, 42.9)).toBe('/watch/rain-on-the-roof?t=42');
  });
});
