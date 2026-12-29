import { describe, expect, it, vi } from 'vitest';

vi.mock('@ad/player/player.css', () => ({}));
vi.mock('@/features/player/watch.css', () => ({}));
vi.mock('@/app/actions', () => ({
  migrateDevicePrefsAction: vi.fn(),
  savePlayerPrefsAction: vi.fn(),
}));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock('next/navigation', () => ({ notFound: () => undefined }));
vi.mock('@/lib/data/playback.server', () => ({
  getViewerContext: async () => ({ profileId: 'none', kids: false, guest: true }),
  getPlaybackData: () => ({
    getWatchData: async (id: string) =>
      id === 'ok'
        ? { status: 'ok', data: { video: { title: 'Rain' } } }
        : id === 'rain-on-the-roof' || id === '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b'
          ? { status: 'ok', data: { video: { id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b', title: 'Roof', slug: 'rain-on-the-roof' } } }
          : id === 'lesson-four'
            ? {
                status: 'ok',
                data: {
                  video: {
                    id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d',
                    title: 'Lesson four',
                    description: 'About clouds.',
                    slug: 'lesson-four',
                    posterUrl: 'https://m.test/four.webp',
                    durationSeconds: 90,
                    series: { id: 's', title: 'Weather', episodeLabel: 'S1 E4', lastEpisode: false, href: '/series/weather' },
                  },
                },
              }
          : id === 'no-address'
            ? { status: 'ok', data: { video: { id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c', title: 'Bare' } } }
            : { status: 'not-found' },
  }),
  getProgressTransport: () => 'local',
  getTransport: () => 'http',
}));
vi.mock('@/server/player/player-settings', () => ({
  playerCountdownSeconds: async () => 5,
  airplayEnabled: async () => false,
}));
const seo = vi.hoisted(() => ({ indexable: true, preview: null as unknown }));
vi.mock('@/server/seo/page-seo', () => ({
  getShareSettings: async () => null,
  titleIndexable: async () => seo.indexable,
}));
vi.mock('@/lib/data', () => ({
  getCatalog: () => ({ publicPreview: async () => seo.preview }),
  getSite: vi.fn(),
}));
vi.mock('@/server/seo/site-meta', async () =>
  (await import('../../../server/seo/site-meta-mock')).siteMetaMock(),
);
vi.mock('@/features/player/WatchClient', () => ({ WatchClient: () => null }));
vi.mock('@/features/player/WatchDetails', () => ({ WatchDetails: () => null }));
vi.mock('@/features/player/UpNextList', () => ({ UpNextList: () => null }));

import { generateMetadata } from './page';

const props = (videoId: string) => ({
  params: Promise.resolve({ videoId }),
  searchParams: Promise.resolve({}),
});

describe('watch page metadata (M40-S17 AC3)', () => {
  it('marks every watch page noindex and nofollow, found or not', async () => {
    for (const id of ['ok', 'missing']) {
      const meta = await generateMetadata(props(id));
      expect(meta.robots).toEqual({ index: false, follow: false });
    }
  });

  it('keeps the video title', async () => {
    expect((await generateMetadata(props('ok'))).title).toBe('Rain');
  });

  it('points the canonical URL at the address, whether the page was opened by id or by address', async () => {
    for (const seg of ['rain-on-the-roof', '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b']) {
      expect((await generateMetadata(props(seg))).alternates?.canonical).toBe('/watch/rain-on-the-roof');
    }
  });

  it('falls back to the id when the video has no address, and sets none when not found', async () => {
    expect((await generateMetadata(props('no-address'))).alternates?.canonical).toBe(
      '/watch/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c',
    );
    expect((await generateMetadata(props('missing'))).alternates).toBeUndefined();
  });
});

describe('watch page share preview', () => {
  const standalone = {
    type: 'video',
    share: { title: 'Roof, for sharing', description: null },
    item: {
      title: 'Roof',
      slug: 'rain-on-the-roof',
      description: 'Rain falls.',
      durationSeconds: 60,
      publishedAt: '2026-11-01T00:00:00.000Z',
      categoryName: 'Weather',
      thumbnail: { src: 'https://m.test/roof.webp' },
    },
  };

  it('shows the picture, share words and link of the video, not the site card', async () => {
    seo.indexable = true;
    seo.preview = standalone;
    const meta = await generateMetadata(props('rain-on-the-roof'));
    expect(meta.openGraph).toMatchObject({
      title: 'Roof, for sharing',
      description: 'Rain falls.',
      url: '/watch/rain-on-the-roof',
      siteName: 'Test TV',
    });
    expect(meta.openGraph?.images).toMatchObject([
      { url: expect.stringMatching(/^\/og\/title\/rain-on-the-roof\?v=/), width: 1200, height: 630 },
    ]);
    expect(meta.twitter).toMatchObject({ card: 'summary_large_image' });
    expect(meta.robots).toEqual({ index: false, follow: false });
  });

  it('shows the picture of the episode itself', async () => {
    seo.indexable = true;
    seo.preview = { type: 'redirect', to: '/series/weather' };
    const meta = await generateMetadata(props('lesson-four'));
    expect(meta.openGraph).toMatchObject({ title: 'Lesson four', url: '/watch/lesson-four' });
    expect(meta.openGraph?.images).toMatchObject([
      { url: expect.stringMatching(/^\/og\/title\/lesson-four\?v=/) },
    ]);
  });

  it('shows only the platform card for a kids only video and for a video the public may not see', async () => {
    seo.indexable = false;
    seo.preview = standalone;
    const kids = await generateMetadata(props('rain-on-the-roof'));
    seo.indexable = true;
    seo.preview = null;
    const hidden = await generateMetadata(props('rain-on-the-roof'));
    for (const meta of [kids, hidden]) {
      expect(meta.openGraph?.title).toBe('Test TV');
      expect(meta.openGraph?.images).toMatchObject([{ url: '/brand-icons/placeholder-og.png' }]);
    }
  });
});
