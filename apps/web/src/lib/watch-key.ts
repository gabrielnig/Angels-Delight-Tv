import { isUuid } from '@ad/shared';

/** Same shape the admin save path enforces: lower case letters, digits and single hyphens, 3 to 120 characters. */
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MIN = 3;
const MAX = 120;

export type WatchKey = { id: string } | { slug: string };

export function isWatchSlug(value: string): boolean {
  return value.length >= MIN && value.length <= MAX && SLUG.test(value);
}

/**
 * Reads the `/watch/<segment>` value: a video id (uuid) or an address (slug). Anything else is null, so a malformed
 * segment never reaches a query.
 */
export function watchKey(segment: string): WatchKey | null {
  let value: string;
  try {
    value = decodeURIComponent(segment);
  } catch {
    return null;
  }
  if (isUuid(value)) return { id: value };
  return isWatchSlug(value) ? { slug: value } : null;
}

/** The watch link for a video: the address when it has a valid one, the id otherwise. Old id links keep working. */
export function watchHref(video: { id: string; slug?: string | null }, startSeconds?: number): string {
  const segment = video.slug && isWatchSlug(video.slug) ? video.slug : video.id;
  const base = `/watch/${segment}`;
  return startSeconds === undefined ? base : `${base}?t=${Math.floor(startSeconds)}`;
}
