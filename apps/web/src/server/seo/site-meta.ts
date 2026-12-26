import 'server-only';
import type { Metadata } from 'next';
import { localeInfo } from '@ad/shared/messages';
import { getLocale, currentEnabledLocales } from '../../lib/i18n/server';
import { getRootTheme } from '../../lib/theme/root';
import { buildMetadata, ogLocale, type PageMeta, type ShareImageMeta, type SiteMeta } from '../../lib/seo/metadata';
import { PLATFORM_CARD } from '../../lib/seo/og-image';
import { shareImageVersion } from '../../lib/seo/share-image';
import { publishedLogoUrl } from '../../lib/theme/logo';
import { getSeoSettings } from './seo-settings';

const TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };

/** Mime type from the file extension of a link, jpeg when it cannot be told. */
export function imageTypeOf(url: string): string {
  const ext = /\.([a-z0-9]+)(?:$|[?#])/i.exec(url)?.[1]?.toLowerCase() ?? '';
  return TYPES[ext] ?? 'image/jpeg';
}

/** The logo variant drawn on the platform card. */
export const CARD_LOGO_WIDTH = 640;

/** The platform default card: the admin link, else the drawn logo card. 1200 by 630 is what the settings text asks for. */
export function defaultShareImage(url: string, alt?: string): ShareImageMeta {
  return { url, width: 1200, height: 630, type: imageTypeOf(url), ...(alt ? { alt } : {}) };
}

/** The drawn card gets a new address when the name or logo changes, because chat apps keep a picture by its address. */
async function defaultImageUrl(configured: string, platformName: string): Promise<string> {
  if (configured !== PLATFORM_CARD) return configured;
  const logo = await publishedLogoUrl(CARD_LOGO_WIDTH).catch(() => undefined);
  return `${PLATFORM_CARD}?v=${shareImageVersion([platformName, logo ?? ''])}`;
}

/** Everything the metadata builder needs from settings and the current language. Never throws (settings reads fall back). */
export async function getSiteMeta(): Promise<SiteMeta> {
  const [{ platformName }, seo, locale] = await Promise.all([getRootTheme(), getSeoSettings(), getLocale()]);
  const htmlLang = (code: string) => localeInfo(code as never)?.htmlLang ?? 'en-NG';
  const current = ogLocale(htmlLang(locale));
  const alternates = [...new Set(currentEnabledLocales().map((code) => ogLocale(htmlLang(code))))].filter((l) => l !== current);
  return {
    siteName: platformName,
    description: seo.description,
    defaultImage: defaultShareImage(await defaultImageUrl(seo.socialImageUrl, platformName), platformName),
    twitterHandle: seo.twitterHandle,
    locale: current,
    alternateLocales: alternates,
    indexing: seo.indexing,
  };
}

/** Metadata for any public route: one call, same tags everywhere. */
export async function pageMetadata(page: PageMeta): Promise<Metadata> {
  return buildMetadata(await getSiteMeta(), page);
}

/** Settings that change the drawn picture. They go into the image version so a change makes chat apps fetch it again. */
export async function shareImageExtra(): Promise<string[]> {
  const [theme, seo] = await Promise.all([getRootTheme(), getSeoSettings()]);
  return [theme.platformName, theme.injection.themeColor, String(seo.titleOverlay), String(seo.playBadge)];
}
