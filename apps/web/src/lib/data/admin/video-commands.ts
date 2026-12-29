import type { BulkIssue } from './bulk';
import { DEFAULT_PUBLISH_RANK, localeInfo, type AccountRole } from '@ad/shared';
import { can } from '@/lib/admin/can';
import type { Suitability, VideoRecord } from './types';
import { canPublish, effectiveMaturityRank, isPreparing } from './video-rules';
import type { PublishRules } from './video-rules';

export interface VideoPatch {
  title?: string;
  slug?: string;
  description?: string;
  tags?: string[];
  categoryIds?: string[];
  suitability?: Suitability | null;
  /** 0 (G) to 4 (18). Wins over the legacy suitability (M44-S13). */
  maturityRank?: number;
  /** Spoken language: a locale code or `auto` (M46). */
  language?: string;
  seriesId?: string | null;
  episodeNumber?: number | null;
}

export type PatchResult =
  { ok: true; value: VideoPatch } | { ok: false; errors: Record<string, string> };

/** The database limits. Longer text is cut to fit, so length never stops a save (D-453). */
export const MAX_TITLE = 200;
export const MAX_DESCRIPTION = 5000;
export const MAX_TAGS = 50;
const MAX_SLUG = 120;

/** Turns whatever was typed into a web address part: "My Video!" becomes "my-video". */
export function cleanSlug(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, MAX_SLUG)
    .replace(/^-+|-+$/g, '');
}

/** Whitelist and validate an edit. Unknown keys are dropped, never copied across. */
export function validateVideoPatch(input: VideoPatch, validCategoryIds: Set<string>): PatchResult {
  const value: VideoPatch = {};
  const errors: Record<string, string> = {};
  if (input.title !== undefined) {
    const title = input.title.trim().slice(0, MAX_TITLE).trim();
    if (!title) errors.title = 'Add a title.';
    else value.title = title;
  }
  if (input.slug !== undefined) {
    // Too short to be an address: the one it already has stays.
    const slug = cleanSlug(input.slug);
    if (slug.length >= 3) value.slug = slug;
  }
  if (input.description !== undefined) {
    value.description = input.description.trim().slice(0, MAX_DESCRIPTION).trim();
  }
  if (input.tags !== undefined) {
    value.tags = input.tags.map((t) => t.trim()).filter(Boolean).slice(0, MAX_TAGS);
  }
  if (input.categoryIds !== undefined) {
    if (input.categoryIds.every((id) => validCategoryIds.has(id)))
      value.categoryIds = input.categoryIds;
    else errors.categoryIds = 'Pick categories from the list.';
  }
  if (input.suitability !== undefined) {
    if (input.suitability === null || ['everyone', 'kids', 'older'].includes(input.suitability))
      value.suitability = input.suitability;
    else errors.suitability = 'Pick who this is suitable for.';
  }
  if (input.maturityRank !== undefined) {
    if (Number.isInteger(input.maturityRank) && input.maturityRank >= 0 && input.maturityRank <= 4)
      value.maturityRank = input.maturityRank;
    else errors.maturityRank = 'Choose one of the five ratings.';
  }
  if (input.language !== undefined) {
    if (input.language === 'auto' || localeInfo(input.language)) value.language = input.language;
    else errors.language = 'Choose a language from the list.';
  }
  if (input.seriesId !== undefined) value.seriesId = input.seriesId;
  if (input.episodeNumber !== undefined) {
    if (
      input.episodeNumber === null ||
      (Number.isInteger(input.episodeNumber) && input.episodeNumber > 0)
    )
      value.episodeNumber = input.episodeNumber;
    else errors.episodeNumber = 'Use a whole number from 1.';
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value };
}

export interface PublishRequest {
  mode: 'now' | 'schedule';
  /** ISO time for schedule mode. */
  at?: string;
  overrideReason?: string;
}

/** `reauth` means the action needs a recent password confirmation first. The screen asks and tries again. */
export type CommandResult = { ok: true; whenReady?: boolean } | { ok: false; error: string; reauth?: true };

export function schedulePublish(
  video: VideoRecord,
  request: PublishRequest,
  role: AccountRole,
  rules: PublishRules,
  now: number,
): CommandResult {
  if (!can(role, 'video.publish'))
    return { ok: false, error: 'You do not have permission to publish.' };
  const check = canPublish(video, rules);
  const onlyCaptions =
    check.blockers.length > 0 && check.blockers.every((b) => b.key === 'captions');
  let override: string | null = null;
  if (!check.ok) {
    if (onlyCaptions && request.overrideReason !== undefined && can(role, 'caption.override')) {
      const reason = request.overrideReason.trim();
      if (reason.length < 5)
        return { ok: false, error: 'Say why captions are being skipped, in a few words.' };
      override = reason;
    } else {
      return {
        ok: false,
        error: `Not ready: ${check.blockers.map((b) => b.label).join(', ')} still need attention.`,
      };
    }
  }
  if (request.mode === 'schedule' && isPreparing(video))
    return {
      ok: false,
      error: 'Scheduling opens when the video is ready. Publish now works already.',
    };
  if (effectiveMaturityRank(video) === null) video.maturityRank = DEFAULT_PUBLISH_RANK;
  if (request.mode === 'schedule') {
    const at = Date.parse(request.at ?? '');
    if (!Number.isFinite(at) || at <= now)
      return { ok: false, error: 'Pick a time in the future.' };
    video.publishState = 'scheduled';
    video.publishAt = new Date(at).toISOString();
  } else if (isPreparing(video)) {
    video.publishWhenReady = true;
  } else {
    video.publishState = 'published';
    video.publishedAt = video.publishedAt ?? new Date(now).toISOString();
    video.publishAt = null;
  }
  if (override) video.captionOverrideReason = override;
  video.updatedAt = new Date(now).toISOString();
  return video.publishWhenReady ? { ok: true, whenReady: true } : { ok: true };
}

const MIN_CAPTIONS_OFF_REASON = 5;

/**
 * Fixture twin of the catalog's `setCaptionsAvailability`: Admin only, Off needs a reason of 5 or more
 * characters (it satisfies the publish gate), back on or default clears the reason (D-184).
 */
export function applyCaptionsAvailability(
  video: VideoRecord,
  role: AccountRole,
  value: boolean | null,
  reason?: string,
): CommandResult {
  if (!can(role, 'caption.availability')) return { ok: false, error: 'Only an Admin can change this.' };
  const trimmed = (reason ?? '').trim();
  if (value === false && trimmed.length < MIN_CAPTIONS_OFF_REASON)
    return {
      ok: false,
      error: `Give a reason of at least ${MIN_CAPTIONS_OFF_REASON} characters for switching captions off.`,
    };
  video.captionsEnabled = value;
  video.captionsOffReason = value === false ? trimmed : null;
  video.updatedAt = new Date().toISOString();
  return { ok: true };
}

export const NO_ORIGINAL = 'The original file was removed. Replace the file instead.';

/**
 * Retries many failed videos, oldest failure first so the queue works through them in the order they broke
 * (L3-D10). A video that is not failed any more, or has lost its original file, is skipped with a reason.
 */
export function retryEncodeMany(
  videos: VideoRecord[],
  ids: readonly string[],
  now: number,
  hasOriginal: (id: string) => boolean = () => true,
): { succeeded: string[]; failed: BulkIssue[]; skipped: BulkIssue[] } {
  const out = { succeeded: [] as string[], failed: [] as BulkIssue[], skipped: [] as BulkIssue[] };
  const found: VideoRecord[] = [];
  for (const id of new Set(ids)) {
    const video = videos.find((v) => v.id === id && v.deletedAt === null);
    if (video) found.push(video);
    else out.failed.push({ id, reason: 'That video no longer exists.', retryable: false });
  }
  found.sort((a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt));
  for (const video of found) {
    if (video.status !== 'failed') out.skipped.push({ id: video.id, reason: 'Not failed any more.' });
    else if (!hasOriginal(video.id)) out.skipped.push({ id: video.id, reason: NO_ORIGINAL });
    else {
      retryEncode(video, now);
      out.succeeded.push(video.id);
    }
  }
  return out;
}

const TRASH_DAYS = 30;

export function daysLeftInTrash(deletedAt: string, now: number): number {
  const elapsed = Math.floor((now - Date.parse(deletedAt)) / 86_400_000);
  return Math.max(0, TRASH_DAYS - elapsed);
}

export function restoreVideo(videos: VideoRecord[], id: string, role: AccountRole): CommandResult {
  if (!can(role, 'video.restore'))
    return { ok: false, error: 'You do not have permission to restore videos.' };
  const video = videos.find((v) => v.id === id && v.deletedAt !== null);
  if (!video) return { ok: false, error: 'That video is not in Trash.' };
  video.deletedAt = null;
  // A restored video never goes straight back in front of viewers (M16-S06 AC2).
  video.publishState = 'draft';
  return { ok: true };
}

export function purgeVideo(videos: VideoRecord[], id: string, role: AccountRole): CommandResult {
  if (!can(role, 'video.purge')) return { ok: false, error: 'Only an admin can delete forever.' };
  const index = videos.findIndex((v) => v.id === id && v.deletedAt !== null);
  if (index < 0) return { ok: false, error: 'That video is not in Trash.' };
  videos.splice(index, 1);
  return { ok: true };
}

type ManyResult = { succeeded: string[]; failed: BulkIssue[]; skipped: BulkIssue[] };

function eachId(ids: readonly string[], one: (id: string) => CommandResult): ManyResult {
  const out: ManyResult = { succeeded: [], failed: [], skipped: [] };
  for (const id of new Set(ids)) {
    const done = one(id);
    if (done.ok) out.succeeded.push(id);
    else out.failed.push({ id, reason: done.error, retryable: false });
  }
  return out;
}

/** Restores many videos from Trash as Drafts. Each id succeeds or fails alone. */
export function restoreMany(videos: VideoRecord[], ids: readonly string[], role: AccountRole): ManyResult {
  return eachId(ids, (id) => restoreVideo(videos, id, role));
}

/** Deletes many videos forever. Admin only, per id. Each id succeeds or fails alone. */
export function purgeMany(videos: VideoRecord[], ids: readonly string[], role: AccountRole): ManyResult {
  return eachId(ids, (id) => purgeVideo(videos, id, role));
}

export function retryEncode(video: VideoRecord, now: number): CommandResult {
  if (video.status !== 'failed') return { ok: false, error: 'Only failed videos can be retried.' };
  video.status = 'encoding';
  video.failure = null;
  video.progress = 0;
  video.updatedAt = new Date(now).toISOString();
  return { ok: true };
}

export type PreviewModeInput =
  { mode: 'auto' } | { mode: 'off' } | { mode: 'picked'; startMs?: number };

const CLIP_MS = 20_000;
const clock = (ms: number) =>
  `${Math.floor(ms / 60_000)}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, '0')}`;

/** Chooses how the Home hero clip is made. The real service has the same rules (M41-S10). */
export function setPreviewMode(video: VideoRecord, input: PreviewModeInput): CommandResult {
  const current = video.preview ?? { state: 'none' as const, mode: 'auto' as const, startMs: null, note: null };
  if (input.mode === 'off') {
    video.preview = { ...current, mode: 'off', startMs: null };
    return { ok: true };
  }
  let startMs: number | null = null;
  if (input.mode === 'picked') {
    const latest = Math.max(0, video.durationSeconds * 1000 - CLIP_MS);
    const start = input.startMs;
    if (start === undefined || !Number.isInteger(start) || start < 0 || start > latest || start % 100 !== 0)
      return {
        ok: false,
        error: `Pick a start between 0:00 and ${clock(latest)} so the clip has ${CLIP_MS / 1000} seconds to play`,
      };
    startMs = start;
  }
  video.preview = { state: 'queued', mode: input.mode, startMs, note: null };
  return { ok: true };
}

export function retryPreview(video: VideoRecord): CommandResult {
  const current = video.preview ?? { state: 'none' as const, mode: 'auto' as const, startMs: null, note: null };
  if (current.mode === 'off') return { ok: false, error: 'Turn the preview clip on first' };
  video.preview = { ...current, state: 'queued', note: null };
  return { ok: true };
}

export type PreviewBackfillOutcome =
  | { ok: true; queued: number; current: number }
  | { ok: false; error: string };

/**
 * Generate previews for all videos, fixture twin (D-355). Queues every published, ready, not deleted video whose
 * clip is not off and is missing, failed or skipped. The real service also recuts clips made before sound existed
 * and stuck jobs, which fixtures do not track. Returns how many were queued and how many already have a clip.
 */
export function queuePreviewBackfill(
  videos: VideoRecord[],
): { ok: true; queued: number; current: number } {
  let queued = 0;
  let current = 0;
  for (const video of videos) {
    if (video.deletedAt !== null || video.status !== 'ready' || video.publishState !== 'published') continue;
    const preview = video.preview ?? { state: 'none' as const, mode: 'auto' as const, startMs: null, note: null };
    if (preview.mode === 'off') continue;
    if (preview.state === 'none' || preview.state === 'failed' || preview.state === 'skipped') {
      video.preview = { ...preview, state: 'queued', note: null };
      queued += 1;
    } else current += 1;
  }
  return { ok: true, queued, current };
}
