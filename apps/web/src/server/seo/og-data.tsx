import 'server-only';
import { msg } from '@ad/shared/messages';
import { getCatalog } from '../../lib/data';
import { getRootTheme } from '../../lib/theme/root';
import { titleIndexable } from './page-seo';
import { getSeoSettings } from './seo-settings';
import { createOgHandler, createSiteCardHandler, type OgEpisode } from './og-handler';
import { renderDefaultCard, renderLogoCard, renderOgJpeg } from './og-render';
import { CARD_LOGO_WIDTH } from './site-meta';
import { PLATFORM_CARD } from '../../lib/seo/og-image';
import { getPlaybackData } from '../../lib/data/playback.server';
import { publishedLogoUrl } from '../../lib/theme/logo';

/** Posters live on the media origin we control, so a plain fetch with a short timeout is enough. */
async function fetchPoster(url: string): Promise<Buffer | null> {
  try {
    const origin = process.env.APP_ORIGIN ?? 'http://localhost:3000';
    const res = await fetch(new URL(url, origin), { signal: AbortSignal.timeout(5000) });
    return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

let defaultKept: { key: string; bytes: Buffer } | null = null;

/** An episode as a signed out visitor sees it. Its address has no title page, so the catalog preview only redirects. */
async function episode(slug: string): Promise<OgEpisode | null> {
  const found = await getPlaybackData().getWatchData(slug, { profileId: 'none', kids: false, guest: true });
  if (found.status !== 'ok' || !found.data.video.series) return null;
  const { title, posterUrl } = found.data.video;
  return { title, ...(posterUrl ? { thumbnail: { src: posterUrl } } : {}) };
}

/** The generic platform card, made once per site name, theme colour, logo and default image link. */
async function defaultCard(): Promise<Buffer> {
  const [theme, seo] = await Promise.all([getRootTheme(), getSeoSettings()]);
  const accent = theme.injection.themeColor;
  const configured = seo.socialImageUrl === PLATFORM_CARD ? null : seo.socialImageUrl;
  const logoUrl = configured ? undefined : await publishedLogoUrl(CARD_LOGO_WIDTH).catch(() => undefined);
  const key = [theme.platformName, accent, configured ?? '', logoUrl ?? ''].join('|');
  if (defaultKept?.key === key) return defaultKept.bytes;
  const siteName = theme.platformName;
  const source = configured ?? logoUrl;
  const picture = source ? await fetchPoster(source) : null;
  const bytes = configured
    ? await renderDefaultCard({ siteName, accent, image: picture })
    : await renderLogoCard({ siteName, logo: picture });
  // A card made while its picture could not be read is not kept, so the next request tries again.
  if (picture || !source) defaultKept = { key, bytes };
  return bytes;
}

export const siteCardHandler = createSiteCardHandler(defaultCard);

export const ogHandler = createOgHandler({
  preview: (slug, kind) => getCatalog().publicPreview(slug, kind),
  episode,
  siteName: async () => (await getRootTheme()).platformName,
  freeLine: () => msg('og.freeToWatch'),
  options: async () => {
    const [theme, seo] = await Promise.all([getRootTheme(), getSeoSettings()]);
    return { overlay: seo.titleOverlay, badge: seo.playBadge, accent: theme.injection.themeColor };
  },
  defaultCard,
  indexable: (slug, kind) => titleIndexable(kind, slug),
  fetchPoster,
  render: renderOgJpeg,
});
