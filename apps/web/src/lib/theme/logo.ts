import 'server-only';
import { loadWebEnv } from '@ad/config';
import { LogoUploader } from '@ad/theme';
import { themeRuntime } from '../data/admin/theme-runtime';

/** Public address of the logo published in Theme settings, at least `width` px wide when it was uploaded that large. */
export async function publishedLogoUrl(width: number): Promise<string | undefined> {
  const rt = await themeRuntime();
  const published = await rt.theme.getPublished();
  if (!published.logoAssetId) return undefined;
  const asset = await rt.logos.get(published.logoAssetId);
  if (!asset || asset.variants.length === 0) return undefined;
  const origin = loadWebEnv().MEDIA_ORIGIN.replace(/\/$/, '');
  return `${origin}/${LogoUploader.variantKey(asset, width)}`;
}
