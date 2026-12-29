import { CAPTIONS_FEATURE } from '@ad/shared/features';
import type { AdminVideoStatus, ChecklistItem, VideoRecord } from './types';

/** A full record with safe defaults. Tests and the fixture seed build on it. */
export function videoStub(overrides: Partial<VideoRecord> = {}): VideoRecord {
  return {
    id: 'video_stub',
    slug: 'video-stub',
    title: '',
    description: '',
    tags: [],
    categoryIds: [],
    status: 'uploaded',
    publishState: 'draft',
    publishAt: null,
    publishedAt: null,
    durationSeconds: 0,
    sizeBytes: 0,
    captionState: 'none',
    captionCueCount: 0,
    posterId: null,
    posterAlt: null,
    posterFocus: null,
    suitability: null,
    seriesId: null,
    seasonNumber: null,
    episodeNumber: null,
    views: 0,
    uploadedBy: 'Unknown',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    failure: null,
    progress: 0,
    captionOverrideReason: null,
    publishWhenReady: false,
    ...overrides,
  };
}

/** Collapses pipeline status, publish state and captions into the badge shown in admin (DESIGN-SYSTEM 11.19). */
export function adminStatusOf(video: VideoRecord): AdminVideoStatus {
  if (video.status === 'failed') return 'failed';
  if (video.status === 'uploading') return 'uploading';
  if (['uploaded', 'validating', 'encoding'].includes(video.status)) return 'processing';
  if (video.publishState === 'published') return 'published';
  if (video.publishState === 'scheduled') return 'scheduled';
  if (!video.title.trim()) return 'draft';
  if (
    CAPTIONS_FEATURE &&
    video.captionState !== 'approved' &&
    !video.captionOverrideReason &&
    video.captionsEnabled !== false
  ) {
    return video.publishState === 'draft' && video.captionState === 'none' && !video.description
      ? 'draft'
      : 'needs_captions';
  }
  return 'ready';
}

const LEGACY_RANK = { everyone: 0, kids: 0, older: 3 } as const;

/** The rank of a video: its own, or the one a legacy suitability maps to (kids and everyone 0, older 3). */
export function effectiveMaturityRank(
  video: Pick<VideoRecord, 'maturityRank' | 'suitability'>,
): number | null {
  if (video.maturityRank !== undefined && video.maturityRank !== null) return video.maturityRank;
  return video.suitability ? LEGACY_RANK[video.suitability] : null;
}

export interface PublishRules {
  requireApprovedCaptions: boolean;
}

/** The file is in and being prepared. Publishing now means it goes live by itself when it is ready (D-454). */
export function isPreparing(video: Pick<VideoRecord, 'status'>): boolean {
  return ['uploading', 'uploaded', 'validating', 'encoding'].includes(video.status);
}

/** Mirrors the server gate: only a prepared file and a title stand between an upload and going live (D-453). */
export function publishChecklist(
  video: VideoRecord,
  rules: PublishRules = { requireApprovedCaptions: true },
): ChecklistItem[] {
  const editHref = `/admin/videos/${video.id}`;
  const uploaded = video.status !== 'uploading';
  const encoded = video.status === 'ready';
  const captionsOk =
    !CAPTIONS_FEATURE ||
    !rules.requireApprovedCaptions ||
    video.captionState === 'approved' ||
    Boolean(video.captionOverrideReason) ||
    video.captionsEnabled === false;
  const detailsOk = video.title.trim().length > 0;

  let captionDetail = 'Captions are approved.';
  if (!captionsOk) {
    captionDetail =
      video.captionState === 'needs_review'
        ? 'Captions need review before this can go live.'
        : video.captionState === 'generating'
          ? 'Captions are still being made.'
          : video.captionState === 'failed'
            ? 'Captions could not be made. Upload your own or try again.'
            : 'This video has no captions yet.';
  }

  return [
    {
      key: 'uploaded',
      label: 'Uploaded',
      done: uploaded,
      waiting: !uploaded,
      detail: uploaded ? 'The file is safely uploaded.' : 'The upload has not finished.',
    },
    {
      key: 'encoded',
      label: 'Encoded',
      done: encoded,
      waiting: isPreparing(video),
      detail: encoded
        ? 'All streaming sizes are ready.'
        : video.status === 'failed'
          ? 'Encoding failed. Retry it from the Encoding queue.'
          : 'Still preparing the video. It can go live by itself when it is ready.',
      fixHref: '/admin/encoding',
    },
    ...(CAPTIONS_FEATURE
      ? [
          {
            key: 'captions' as const,
            label: 'Captions approved',
            done: captionsOk,
            detail: captionDetail,
            fixHref: `/admin/captions/${video.id}`,
          },
        ]
      : []),
    {
      key: 'details',
      label: 'Title',
      done: detailsOk,
      detail: detailsOk ? 'It has a title.' : 'Add a title.',
      fixHref: editHref,
    },
  ];
}

export function canPublish(
  video: VideoRecord,
  rules: PublishRules = { requireApprovedCaptions: true },
) {
  const blockers = publishChecklist(video, rules).filter((item) => !item.done && !item.waiting);
  return { ok: blockers.length === 0, blockers };
}
