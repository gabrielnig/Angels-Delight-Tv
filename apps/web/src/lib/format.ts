import {
  groupCount,
  itemCount,
  resolveSeriesLabels,
  type SeriesLabelSetting,
} from '@ad/shared/series-labels';
import { formatDuration, formatTimeLeft } from '@ad/ui';
import type { CatalogItem, Progress } from './data';

export const itemHref = (item: CatalogItem) =>
  item.kind === 'video' ? `/title/${item.slug}` : `/series/${item.slug}`;

export const itemKey = (item: CatalogItem) =>
  item.kind === 'video' ? `video:${item.id}` : `series:${item.id ?? item.slug}`;

/** "8 episodes" and, past one group, "3 seasons", in the words of the series (M51). */
export function seriesCounts(
  series: { episodeCount: number; seasonCount: number; labels?: SeriesLabelSetting },
  t?: Parameters<typeof resolveSeriesLabels>[2],
): { itemsText: string; groupsText?: string } {
  const words = resolveSeriesLabels(series.labels, null, t);
  return {
    itemsText: itemCount(words, series.episodeCount, t),
    groupsText: series.seasonCount > 1 ? groupCount(words, series.seasonCount, t) : undefined,
  };
}

/** The second line of a card. `category: false` leaves the subject out (Browse, M52-S11). A missing length leaves no line. */
export function metaLine(item: CatalogItem, options: { category?: boolean } = {}): string {
  const withCategory = options.category ?? true;
  const detail =
    item.kind === 'video'
      ? item.durationSeconds > 0
        ? formatDuration(item.durationSeconds)
        : ''
      : (() => {
          const counts = seriesCounts(item);
          return counts.groupsText ? `${counts.groupsText}, ${counts.itemsText}` : counts.itemsText;
        })();
  if (!withCategory || !item.categoryName) return detail;
  return detail ? `${item.categoryName}, ${detail}` : item.categoryName;
}

export function timeLeftLabel(progress: Progress): string {
  return formatTimeLeft(Math.max(0, progress.durationSeconds - progress.positionSeconds));
}

export function percent(progress: Progress): number {
  if (progress.durationSeconds <= 0) return 0;
  return Math.round((progress.positionSeconds / progress.durationSeconds) * 100);
}

/** Dates as "17 Nov 2026", never the 24 hour clock. */
export function formatDate(iso: string): string {
  const date = new Date(iso);
  return `${date.getUTCDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

export function maskEmail(email: string): string {
  const [name = '', domain = ''] = email.split('@');
  return `${name.slice(0, 1)}${'*'.repeat(Math.max(3, name.length - 1))}@${domain}`;
}
