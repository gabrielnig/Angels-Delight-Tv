import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ image: '/og/site', name: 'Learn TV', logo: 'https://m.test/a.webp' as string | undefined }));
vi.mock('../../lib/i18n/server', () => ({ getLocale: async () => 'en', currentEnabledLocales: () => ['en'] }));
vi.mock('../../lib/theme/root', () => ({ getRootTheme: async () => ({ platformName: state.name }) }));
vi.mock('../../lib/theme/logo', () => ({ publishedLogoUrl: async () => state.logo }));
vi.mock('./seo-settings', () => ({
  getSeoSettings: async () => ({ socialImageUrl: state.image, description: 'd', twitterHandle: '', indexing: true }),
}));

import { getSiteMeta } from './site-meta';

const url = async () => (await getSiteMeta()).defaultImage!.url;

describe('default share picture', () => {
  beforeEach(() => Object.assign(state, { image: '/og/site', name: 'Learn TV', logo: 'https://m.test/a.webp' }));

  it('is the drawn logo card, at a new address whenever the name or logo changes', async () => {
    const first = await getSiteMeta();
    expect(first.defaultImage).toMatchObject({ width: 1200, height: 630, type: 'image/jpeg', alt: 'Learn TV' });
    expect(first.defaultImage!.url).toMatch(/^\/og\/site\?v=[a-z0-9]+$/);
    state.logo = 'https://m.test/b.webp';
    const second = await url();
    state.name = 'Other TV';
    expect(new Set([first.defaultImage!.url, second, await url()]).size).toBe(3);
  });

  it('is the picture set in Site settings when there is one', async () => {
    state.image = 'https://cdn.test/og.png';
    expect(await url()).toBe('https://cdn.test/og.png');
  });
});
