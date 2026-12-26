import { beforeEach, describe, expect, it, vi } from 'vitest';

const guest = { accountId: '', profileId: 'none', audience: 'adult', guest: true };
const account = {
  accountId: 'acc',
  profile: { id: 'p1', kids: false },
};
const mocks = vi.hoisted(() => ({
  session: null as unknown,
  audience: 'adult' as 'adult' | 'kids',
  catalog: {
    homeRows: vi.fn(async () => ({ rows: [], nextCursor: null })),
    suggest: vi.fn(async () => []),
    browse: vi.fn(async () => ({ items: [], total: 0, nextCursor: null })),
    browseList: vi.fn(async () => ({ items: [], total: 0, nextCursor: null })),
    search: vi.fn(async () => ({ items: [], total: 0, nextCursor: null })),
  },
  library: { addToList: vi.fn(async () => undefined) },
}));

vi.mock('next/headers', () => ({ cookies: async () => ({}) }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('../lib/data', () => ({
  getAccount: () => ({}),
  getAuth: () => ({}),
  getCatalog: () => mocks.catalog,
  getLibrary: () => mocks.library,
  getProfiles: () => ({}),
}));
vi.mock('../lib/session', () => ({
  currentAccountId: async () => 'acc',
  getSession: async () => mocks.session,
  sessionCookieNames: { fixture: 'f', profile: 'p' },
}));
vi.mock('../server/data/mode', () => ({ realDataEnabled: () => false }));
vi.mock('../server/data/profile-io', () => ({ cookieProfileIo: () => ({}) }));
vi.mock('../server/guest/guest-view', () => ({
  guestCookiesSecure: () => false,
  currentGuestAudience: async () => mocks.audience,
}));

import {
  loadMoreBrowseAction,
  loadMoreHomeRowsAction,
  loadMoreListAction,
  loadMoreSearchAction,
  suggestAction,
  toggleListAction,
} from './actions';

/** Every catalog action a visitor without an account can trigger from a public page. */
const CATALOG_ACTIONS = [
  ['Home rows', () => loadMoreHomeRowsAction('c'), mocks.catalog.homeRows],
  ['Browse', () => loadMoreBrowseAction({ cursor: 'c' }), mocks.catalog.browse],
  ['a list page', () => loadMoreListAction({ list: 'new', cursor: 'c' }), mocks.catalog.browseList],
  ['Search', () => loadMoreSearchAction('q', 'c'), mocks.catalog.search],
  ['search suggestions', () => suggestAction('q'), mocks.catalog.suggest],
] as const;

describe('catalog actions follow the page they sit on (M40-S01)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.session = null;
    mocks.audience = 'adult';
  });

  it.each(CATALOG_ACTIONS)(
    '%s loads more for a visitor without an account',
    async (_n, run, read) => {
      await run();
      expect((read.mock.calls as unknown[][])[0]?.[0]).toEqual(guest);
    },
  );

  it.each(CATALOG_ACTIONS)('%s keeps the Kids mode of the device', async (_n, run, read) => {
    mocks.audience = 'kids';
    await run();
    expect((read.mock.calls as unknown[][])[0]?.[0]).toEqual({ ...guest, audience: 'kids' });
  });

  it.each(CATALOG_ACTIONS)('%s uses the profile of a signed in viewer', async (_n, run, read) => {
    mocks.session = account;
    await run();
    expect((read.mock.calls as unknown[][])[0]?.[0]).toEqual({
      accountId: 'acc',
      profileId: 'p1',
      audience: 'adult',
    });
  });

  it.each(CATALOG_ACTIONS)(
    '%s refuses an account with no profile selected',
    async (_n, run, read) => {
      mocks.session = { ...account, profile: null };
      await expect(run()).rejects.toThrow('No profile selected');
      expect(read).not.toHaveBeenCalled();
    },
  );

  it('still refuses to change My List without an account', async () => {
    await expect(toggleListAction('video:1', true)).rejects.toThrow('No profile selected');
    expect(mocks.library.addToList).not.toHaveBeenCalled();
  });
});
