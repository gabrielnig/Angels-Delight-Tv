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
vi.mock('@/server/seo/page-seo', () => ({ getShareSettings: async () => null }));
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
