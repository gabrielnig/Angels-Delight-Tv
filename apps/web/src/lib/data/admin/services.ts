import 'server-only';
import { CAPTIONS_FEATURE } from '@ad/shared/features';
import { cleanScript } from '@ad/video';
import type { PosterAssetDto } from '@ad/catalog';
import { checkPosterUpload } from '@/lib/admin/poster-upload';
import { validatePosterChoice } from '@/lib/admin/poster-rules';
import type { PosterChoice } from '@/lib/admin/poster-rules';
import { adminStatusOf, videoStub } from './video-rules';
import { Forbidden, NotFound, ValidationFailed, isAdminRole } from '@ad/shared';
import type { BulkAction, BulkResult, VideoQuery } from './video-queries';
import { applyBulk, queryVideos } from './video-queries';
import {
  applyCaptionsAvailability,
  purgeVideo,
  restoreVideo,
  retryEncode,
  retryEncodeMany,
  queuePreviewBackfill,
  retryPreview,
  setPreviewMode,
  type PreviewModeInput,
  restoreMany,
  purgeMany,
  schedulePublish,
  validateVideoPatch,
} from './video-commands';
import type { PublishRequest, VideoPatch, CommandResult, PreviewBackfillOutcome } from './video-commands';
import type {
  SeriesRecord,
  CategoryRecord,
  InviteRecord,
  Page,
  StaffRecord,
  UserRecord,
  VideoRecord,
} from './types';
import {
  changeRole,
  deleteUserAccount,
  filterUsers,
  inviteStaff,
  maskEmail,
  reinstateUser,
  resendInvite,
  revokeInvite,
  revokeSessions,
  suspendUser,
} from './users-commands';
import type { StaffRoleName } from './users-commands';
import { randomBytes } from 'node:crypto';
import { can } from '@/lib/admin/can';
import { INLINE_EXPORT_MAX } from './exports-rules';
import { discardJob, fixtureQuality, retryJob, storageBudget } from './system-rules';
import type { Quality, StorageBudget } from './system-rules';
import type { CleanupResult, FailedEncodeRecord, JobRecord, StorageUsage } from './types';
import {
  changePassword,
  ensureAccount,
  regenerateRecoveryCodes,
  revokeSession,
  updateName,
} from './account-commands';
import type { FieldResult } from './account-commands';
import { FIXTURE_CODE, fixtureEmailOf, fixtureEmailStep } from './session';
import type { MyAccount } from './types';
import type { DayRange, TitleDailyRow } from '@ad/analytics';
import { buildFixtureOverview, buildFixtureTitleDaily, buildFixtureVideo } from './analytics-rules';
import type { AnalyticsOverview, VideoAnalytics } from './analytics-rules';
import { auditScopeFor, filterAudit } from './audit-adapter';
import type { AuditQuery } from './audit-adapter';
import type { AuditRow } from './types';
import { buildDashboard } from './dashboard';
import type { DashboardData } from './dashboard';
import { getStore } from './store';
import { adminDataMode, delegating } from './mode';
import { validateConfig } from './home-rules';
import type { HomeConfig, HomeState } from './home-rules';
import {
  categoryVideoCount,
  createCategory,
  createSeries,
  deleteCategory,
  deleteSeries,
  moveCategory,
  renameCategory,
  setCategoryHidden,
  setEpisode,
  renameGroup,
  moveEpisode,
  updateSeries,
} from './collection-commands';
import type { CreatedResult, SeriesPatch } from './collection-commands';
import type { AdminActor } from './types';

/**
 * Typed data access for the admin UI. These interfaces are the seam: fixtures answer today, the
 * real services from the content, pipeline and auth lanes replace the bodies later. Every call
 * takes the actor and re-checks permission (never trust the page alone).
 */
export interface DashboardService {
  get(actor: AdminActor, options?: { failTiles?: string[] }): Promise<DashboardData>;
  navCounts(actor: AdminActor): Promise<{ encoding: number; captions: number }>;
}

const fixtureDashboardService: DashboardService = {
  async get(actor, options) {
    if (!can(actor.role, 'admin.access')) throw new Error('forbidden');
    return buildDashboard(actor, getStore(), options);
  },
  async navCounts(actor) {
    if (!can(actor.role, 'admin.access')) return { encoding: 0, captions: 0 };
    const live = getStore().videos.filter((v) => v.deletedAt === null);
    return {
      encoding: live.filter((v) => adminStatusOf(v) === 'processing').length,
      captions: CAPTIONS_FEATURE
        ? live.filter((v) => v.captionState === 'needs_review').length
        : 0,
    };
  },
};

/** Real data uses the upload API. Fixtures use the simulated transport. `ADMIN_UPLOADS` overrides either. */
export function uploadTransportMode(): 'fixture' | 'http' {
  if (process.env.ADMIN_UPLOADS === 'http') return 'http';
  if (process.env.ADMIN_UPLOADS === 'fixture') return 'fixture';
  return adminDataMode() === 'real' ? 'http' : 'fixture';
}

// ---- Videos ----

const cleanedFixtures = new Set<string>();

export interface VideoService {
  list(actor: AdminActor, query: VideoQuery): Promise<Page<VideoRecord>>;
  get(actor: AdminActor, id: string): Promise<VideoRecord>;
  categories(actor: AdminActor): Promise<CategoryRecord[]>;
  seriesOptions(actor: AdminActor): Promise<SeriesRecord[]>;
  update(actor: AdminActor, id: string, patch: VideoPatch): Promise<VideoRecord>;
  bulk(actor: AdminActor, ids: string[], action: BulkAction, bulkId?: string): Promise<BulkResult>;
  publish(actor: AdminActor, id: string, request: PublishRequest): Promise<CommandResult>;
  unpublish(actor: AdminActor, id: string): Promise<CommandResult>;
  /** Captions for viewers: null follows the site default, true offers them, false offers none. Admin only. */
  setCaptionsAvailability(
    actor: AdminActor,
    id: string,
    value: boolean | null,
    reason?: string,
  ): Promise<CommandResult>;
  setPoster(actor: AdminActor, id: string, choice: PosterChoice): Promise<CommandResult>;
  /** Real frames and uploaded pictures for the poster picker. Empty means the picker shows placeholders. */
  posterAssets(actor: AdminActor, id: string): Promise<PosterAssetDto[]>;
  /** Stores a custom poster and queues its processing. The bytes are checked here, not only in the browser. */
  uploadPoster(
    actor: AdminActor,
    id: string,
    bytes: Uint8Array,
  ): Promise<{ ok: true; assetId: string } | { ok: false; error: string }>;
  posterStatus(
    actor: AdminActor,
    assetId: string,
  ): Promise<{ status: 'processing' | 'ready' | 'failed' }>;
  retryEncode(actor: AdminActor, id: string): Promise<CommandResult>;
  /** How the Home hero clip is made: automatic, a picked start or off (M41-S10). */
  setPreviewMode(actor: AdminActor, id: string, input: PreviewModeInput): Promise<CommandResult>;
  retryPreview(actor: AdminActor, id: string): Promise<CommandResult>;
  /** Admin only. Queues a hero clip for every published video that lacks a current one. Safe to repeat (D-355). */
  backfillPreviews(actor: AdminActor): Promise<PreviewBackfillOutcome>;
  /** Retries many failed videos, oldest failure first. Each id succeeds, is skipped or fails alone. */
  retryEncodeMany(actor: AdminActor, ids: string[], bulkId?: string): Promise<BulkParts>;
  restoreMany(actor: AdminActor, ids: string[]): Promise<BulkParts>;
  /** Admin only. Each id is queued for deletion alone. */
  purgeMany(actor: AdminActor, ids: string[]): Promise<BulkParts>;
  trashed(actor: AdminActor): Promise<VideoRecord[]>;
  restore(actor: AdminActor, id: string): Promise<CommandResult>;
  purge(actor: AdminActor, id: string): Promise<CommandResult>;
  encodingQueue(actor: AdminActor): Promise<VideoRecord[]>;
  /** Failed encodes with what they left behind (M14-S06). Technical detail is only returned to admins. */
  failedEncodes(actor: AdminActor): Promise<FailedEncodeRecord[]>;
  /** Removes partial output of one failed video so Retry starts clean. The original file is kept. */
  cleanupFailed(actor: AdminActor, id: string): Promise<CleanupResult>;
  cleanupAllFailed(actor: AdminActor): Promise<CleanupResult>;
  /** Fixture only: the real upload API creates the draft video itself. */
  createFromUpload(
    actor: AdminActor,
    input: { name: string; sizeBytes: number },
  ): Promise<{ id: string }>;
}

function need(actor: AdminActor, action: Parameters<typeof can>[1]) {
  if (!can(actor.role, action)) throw new Forbidden();
}

const fixtureVideoService: VideoService = {
  async list(actor, query) {
    need(actor, 'admin.access');
    return queryVideos(getStore().videos, query);
  },
  async get(actor, id) {
    need(actor, 'admin.access');
    const video = getStore().videos.find((v) => v.id === id && v.deletedAt === null);
    if (!video) throw new NotFound('Video not found');
    return { ...video };
  },
  async categories(actor) {
    need(actor, 'admin.access');
    return [...getStore().categories].sort((a, b) => a.position - b.position);
  },
  async seriesOptions(actor) {
    need(actor, 'admin.access');
    return [...getStore().series];
  },
  async update(actor, id, patch) {
    need(actor, 'video.edit');
    const store = getStore();
    const video = store.videos.find((v) => v.id === id && v.deletedAt === null);
    if (!video) throw new NotFound('Video not found');
    const result = validateVideoPatch(patch, new Set(store.categories.map((c) => c.id)));
    if (!result.ok)
      throw new ValidationFailed(
        Object.fromEntries(Object.entries(result.errors).map(([k, v]) => [k, [v]])),
      );
    Object.assign(video, result.value, { updatedAt: new Date().toISOString() });
    return { ...video };
  },
  async bulk(actor, ids, action) {
    need(actor, 'admin.access');
    const store = getStore();
    return applyBulk(store.videos, ids, action, actor.role, store.settings, Date.now());
  },
  async publish(actor, id, request) {
    need(actor, 'video.publish');
    const store = getStore();
    const video = store.videos.find((v) => v.id === id && v.deletedAt === null);
    if (!video) throw new NotFound('Video not found');
    return schedulePublish(video, request, actor.role, store.settings, Date.now());
  },
  async unpublish(actor, id) {
    need(actor, 'video.publish');
    const video = getStore().videos.find((v) => v.id === id && v.deletedAt === null);
    if (!video) throw new NotFound('Video not found');
    if (video.publishWhenReady) video.publishWhenReady = false;
    else video.publishState = 'unpublished';
    video.updatedAt = new Date().toISOString();
    return { ok: true };
  },
  async setCaptionsAvailability(actor, id, value, reason) {
    need(actor, 'caption.availability');
    const video = getStore().videos.find((v) => v.id === id && v.deletedAt === null);
    if (!video) throw new NotFound('Video not found');
    return applyCaptionsAvailability(video, actor.role, value, reason);
  },
  async setPoster(actor, id, choice) {
    need(actor, 'video.edit');
    const errors = validatePosterChoice(choice);
    if (Object.keys(errors).length) return { ok: false, error: Object.values(errors)[0]! };
    const video = getStore().videos.find((v) => v.id === id && v.deletedAt === null);
    if (!video) throw new NotFound('Video not found');
    video.posterId = choice.posterId;
    video.posterAlt = choice.alt.trim();
    video.posterFocus = { ...choice.focus, zoom: choice.zoom };
    video.updatedAt = new Date().toISOString();
    return { ok: true };
  },
  async posterAssets(actor, id) {
    need(actor, 'video.edit');
    if (!getStore().videos.some((v) => v.id === id && v.deletedAt === null))
      throw new NotFound('Video not found');
    return [];
  },
  async uploadPoster(actor, id, bytes) {
    need(actor, 'video.edit');
    if (!getStore().videos.some((v) => v.id === id && v.deletedAt === null))
      throw new NotFound('Video not found');
    const check = await checkPosterUpload(bytes);
    if (!check.ok) return check;
    return { ok: true, assetId: `upload_${id}_${Date.now()}` };
  },
  async posterStatus(actor) {
    need(actor, 'video.edit');
    return { status: 'ready' };
  },
  async retryEncode(actor, id) {
    need(actor, 'video.edit');
    const video = getStore().videos.find((v) => v.id === id);
    if (!video) throw new NotFound('Video not found');
    return retryEncode(video, Date.now());
  },
  async setPreviewMode(actor, id, input) {
    need(actor, 'video.edit');
    const video = getStore().videos.find((v) => v.id === id);
    if (!video) throw new NotFound('Video not found');
    return setPreviewMode(video, input);
  },
  async retryPreview(actor, id) {
    need(actor, 'video.edit');
    const video = getStore().videos.find((v) => v.id === id);
    if (!video) throw new NotFound('Video not found');
    return retryPreview(video);
  },
  async backfillPreviews(actor) {
    need(actor, 'preview.backfill');
    return queuePreviewBackfill(getStore().videos);
  },
  async retryEncodeMany(actor, ids) {
    need(actor, 'encode.retry');
    return retryEncodeMany(getStore().videos, ids, Date.now());
  },
  async trashed(actor) {
    need(actor, 'video.restore');
    return getStore()
      .videos.filter((v) => v.deletedAt !== null)
      .map((v) => ({ ...v }));
  },
  async restore(actor, id) {
    return restoreVideo(getStore().videos, id, actor.role);
  },
  async purge(actor, id) {
    return purgeVideo(getStore().videos, id, actor.role);
  },
  async restoreMany(actor, ids) {
    return restoreMany(getStore().videos, ids, actor.role);
  },
  async purgeMany(actor, ids) {
    return purgeMany(getStore().videos, ids, actor.role);
  },
  async createFromUpload(actor, input) {
    need(actor, 'video.upload');
    const store = getStore();
    const stamp = new Date().toISOString();
    const title = input.name
      .replace(/\.[^.]+$/, '')
      .replace(/[_-]+/g, ' ')
      .trim();
    const video = videoStub({
      id: `vid_${Math.random().toString(36).slice(2, 10)}`,
      title,
      status: 'encoding',
      progress: 5,
      sizeBytes: input.sizeBytes,
      uploadedBy: actor.name,
      createdAt: stamp,
      updatedAt: stamp,
      durationSeconds: 240,
    });
    store.videos.unshift(video);
    return { id: video.id };
  },
  async failedEncodes(actor) {
    need(actor, 'video.edit');
    return getStore()
      .videos.filter((v) => v.status === 'failed' && v.deletedAt === null)
      .map((v) => ({
        videoId: v.id,
        title: v.title,
        failedAt: v.updatedAt,
        code: null,
        plain: v.failure?.reason ?? 'Something went wrong while preparing this video.',
        technical: actor.role === 'admin' ? 'Fixture data: no technical detail.' : null,
        stage: v.failure?.stage ?? null,
        attempts: 3,
        hasOriginal: true,
        originalBytes: 52_428_800,
        canRetry: true,
        leftoverFiles: cleanedFixtures.has(v.id) ? 0 : 3,
        leftoverBytes: cleanedFixtures.has(v.id) ? 0 : 12_582_912,
      }));
  },
  async cleanupFailed(actor, id) {
    need(actor, 'video.edit');
    const video = getStore().videos.find((v) => v.id === id && v.deletedAt === null);
    if (!video) throw new NotFound('Video not found');
    if (video.status !== 'failed')
      return { ok: false, error: 'Only a failed video can be cleaned up.' };
    const first = !cleanedFixtures.has(id);
    cleanedFixtures.add(id);
    return {
      ok: true,
      videos: 1,
      removedFiles: first ? 3 : 0,
      freedBytes: first ? 12_582_912 : 0,
    };
  },
  async cleanupAllFailed(actor) {
    need(actor, 'video.edit');
    let removedFiles = 0;
    let freedBytes = 0;
    const failed = getStore().videos.filter((v) => v.status === 'failed' && v.deletedAt === null);
    for (const v of failed) {
      if (cleanedFixtures.has(v.id)) continue;
      cleanedFixtures.add(v.id);
      removedFiles += 3;
      freedBytes += 12_582_912;
    }
    return { ok: true, videos: failed.length, removedFiles, freedBytes };
  },
  async encodingQueue(actor) {
    need(actor, 'video.edit');
    // Fixture: each look at the queue moves encoding along, so the live screen shows progress.
    for (const v of getStore().videos) {
      if (v.status === 'encoding' && v.deletedAt === null) {
        v.progress = Math.min(100, v.progress + 8);
        if (v.progress >= 100) {
          v.status = 'ready';
          if (v.publishWhenReady) {
            v.publishWhenReady = false;
            v.publishState = 'published';
            v.publishedAt ??= new Date().toISOString();
          }
          if (CAPTIONS_FEATURE) {
            v.captionState = 'needs_review';
            v.captionCueCount = 60;
          }
        }
      }
    }
    return getStore()
      .videos.filter(
        (v) =>
          v.deletedAt === null &&
          ['uploaded', 'validating', 'encoding', 'failed'].includes(v.status),
      )
      .map((v) => ({ ...v }));
  },
};

// ---- Captions ----
import {
  approveMany,
  approveTrack,
  ensureTrack,
  isUntouchedAuto,
  regenerateTrack,
  replaceCues,
  saveCues,
} from './caption-commands';
import type { SaveResult, CaptionResult } from './caption-commands';
import type { Cue } from '@/lib/admin/cues';
import { validateCues } from '@/lib/admin/cues';
import type { BulkIssue, BulkOutcome, BulkUndo } from './bulk';
import { runStaffBulk, type StaffBulkAction, type StaffBulkService } from './staff-bulk';
import { runUserBulk, undoUserBulk, userBulkFor, type UserBulkAction } from './user-bulk';
import { runSeriesBulk, seriesBulkFor, undoSeriesBulk, type SeriesBulkAction } from './series-bulk';
import type { CaptionState, CaptionTrack } from './types';

export interface CaptionRow {
  videoId: string;
  title: string;
  state: CaptionState;
  language: string;
  cueCount: number | null;
  lastEditedBy: string;
  lastEditedAt: string | null;
  /** Cues with a warning. Zero when it is only known when approving (real data). */
  warnings: number;
  /** Automatic captions nobody has opened or edited. */
  untouchedAuto: boolean;
  /** The language spoken in the video (M46). Absent in fixture data, which is English only. */
  spokenLanguage?: string;
  /** One chip per translated language. Absent in fixture data. */
  translations?: Array<{
    language: string;
    state: 'needs_review' | 'approved' | 'rejected';
    published: boolean;
    sourceChanged: boolean;
  }>;
}

export interface BulkParts {
  succeeded: string[];
  failed: BulkIssue[];
  skipped: BulkIssue[];
}

export interface ApproveManyResult {
  succeeded: string[];
  failed: BulkIssue[];
  skipped: BulkIssue[];
}

export interface CaptionService {
  list(actor: AdminActor, filter?: { state?: CaptionState }): Promise<CaptionRow[]>;
  /** `language` defaults to the language spoken in the video. Fixture data is English only and ignores it. */
  track(
    actor: AdminActor,
    videoId: string,
    language?: string,
  ): Promise<{ track: CaptionTrack | null; video: VideoRecord }>;
  save(actor: AdminActor, videoId: string, cues: Cue[], language?: string): Promise<SaveResult>;
  approve(actor: AdminActor, videoId: string, language?: string): Promise<CaptionResult>;
  /** Approves many tracks. Admin only. Tracks with warnings are skipped, never forced. */
  approveMany(actor: AdminActor, ids: string[]): Promise<ApproveManyResult>;
  regenerate(actor: AdminActor, videoId: string): Promise<CaptionResult>;
  /** The script as it will be used: speaker names and stage directions removed. */
  previewScript(actor: AdminActor, script: string): Promise<string>;
  /** Stores the script and queues alignment to the audio (M15-S02). */
  alignScript(actor: AdminActor, videoId: string, script: string): Promise<CaptionResult>;
  upload(actor: AdminActor, videoId: string, cues: Cue[], language?: string): Promise<CaptionResult>;
  /** Queues a machine translation draft (M46). Editors and above. */
  translate(actor: AdminActor, videoId: string, language: string): Promise<CaptionResult>;
  /** Characters and cost for the Add translation dialog. */
  estimate(actor: AdminActor, videoId: string, language: string): Promise<TranslationEstimateView>;
  /** The per language Publish switch (M46). Admins only. */
  setPublished(actor: AdminActor, videoId: string, language: string, published: boolean): Promise<CaptionResult>;
}

export interface TranslationEstimateView {
  configured: boolean;
  supported: boolean;
  provider: string;
  sourceLanguage: string;
  cues: number;
  characters: number;
  estimatedUsd: number | null;
}

function liveVideo(id: string) {
  const video = getStore().videos.find((v) => v.id === id && v.deletedAt === null);
  if (!video) throw new NotFound('Video not found');
  return video;
}

const fixtureCaptionService: CaptionService = {
  async list(actor, filter) {
    need(actor, 'caption.review');
    const store = getStore();
    const now = Date.now();
    const rows = store.videos
      .filter((v) => v.deletedAt === null && v.status === 'ready')
      .map((video): CaptionRow => {
        const track = ensureTrack(store, video, now);
        return {
          videoId: video.id,
          title: video.title,
          state: track?.state ?? 'none',
          language: 'English',
          cueCount: track && track.cues.length ? track.cues.length : null,
          lastEditedBy: track?.updatedBy ?? 'Not started',
          lastEditedAt: track?.updatedAt ?? null,
          warnings: track ? validateCues(track.cues).size : 0,
          untouchedAuto: track ? isUntouchedAuto(track) : false,
        };
      });
    const filtered = filter?.state ? rows.filter((r) => r.state === filter.state) : rows;
    return filtered.sort(
      (a, b) => Date.parse(a.lastEditedAt ?? '') - Date.parse(b.lastEditedAt ?? ''),
    );
  },
  async track(actor, videoId) {
    need(actor, 'caption.review');
    const video = liveVideo(videoId);
    const track = ensureTrack(getStore(), video, Date.now());
    return { track: track ? structuredClone(track) : null, video: { ...video } };
  },
  async save(actor, videoId, cues) {
    return saveCues(getStore(), liveVideo(videoId), cues, actor.role, actor.name, Date.now());
  },
  async approve(actor, videoId) {
    return approveTrack(getStore(), liveVideo(videoId), actor.role, actor.name, Date.now());
  },
  async approveMany(actor, ids) {
    return approveMany(getStore(), ids, actor.role, actor.name, Date.now());
  },
  async regenerate(actor, videoId) {
    return regenerateTrack(getStore(), liveVideo(videoId), actor.role, Date.now());
  },
  async previewScript(actor, script) {
    need(actor, 'caption.review');
    return cleanScript(script);
  },
  async alignScript(actor, videoId, script) {
    need(actor, 'caption.review');
    if (cleanScript(script).trim() === '')
      return { ok: false, error: 'Paste the script text first.' };
    return regenerateTrack(getStore(), liveVideo(videoId), actor.role, Date.now());
  },
  async upload(actor, videoId, cues) {
    return replaceCues(getStore(), liveVideo(videoId), cues, actor.role, actor.name, Date.now());
  },
  // Fixture data is English only: translation is a real data feature (M46).
  async translate(actor) {
    need(actor, 'caption.translate');
    return { ok: false, error: 'Translation is not available in fixture mode.' };
  },
  async estimate(actor) {
    need(actor, 'caption.translate');
    return { configured: false, supported: false, provider: 'none', sourceLanguage: 'en', cues: 0, characters: 0, estimatedUsd: null };
  },
  async setPublished(actor) {
    need(actor, 'caption.publish_language');
    return { ok: false, error: 'Publishing a language is not available in fixture mode.' };
  },
};

export interface CategoryRow extends CategoryRecord {
  videoCount: number;
}
export interface SeriesRow extends SeriesRecord {
  episodeCount: number;
}
export interface SeriesDetail {
  series: SeriesRecord;
  /** The groups with their own titles, in order (M51-S05). */
  groups: Array<{ number: number; title: string | null }>;
  episodes: VideoRecord[];
  available: VideoRecord[];
}

export interface CollectionService {
  categories(actor: AdminActor): Promise<CategoryRow[]>;
  createCategory(actor: AdminActor, name: string): Promise<CommandResult>;
  renameCategory(actor: AdminActor, id: string, name: string): Promise<CommandResult>;
  setCategoryHidden(actor: AdminActor, id: string, hidden: boolean): Promise<CommandResult>;
  moveCategory(actor: AdminActor, id: string, delta: -1 | 1): Promise<CommandResult>;
  deleteCategory(actor: AdminActor, id: string): Promise<CommandResult>;
  seriesList(actor: AdminActor): Promise<SeriesRow[]>;
  seriesDetail(actor: AdminActor, id: string): Promise<SeriesDetail>;
  /** Swaps an item's number with its neighbour in the same group. */
  moveEpisode(actor: AdminActor, seriesId: string, videoId: string, direction: 'up' | 'down'): Promise<CommandResult>;
  /** Gives a group its own title. A blank title goes back to the numbered name. */
  renameGroup(actor: AdminActor, seriesId: string, group: number, title: string): Promise<CommandResult>;
  createSeries(
    actor: AdminActor,
    input: { title: string; description: string },
  ): Promise<CreatedResult>;
  updateSeries(actor: AdminActor, id: string, patch: SeriesPatch): Promise<CommandResult>;
  deleteSeries(actor: AdminActor, id: string): Promise<CommandResult>;
  /** Publish, unpublish or delete many series. Delete is admin only (series.delete). */
  bulkSeries(
    actor: AdminActor,
    ids: string[],
    action: SeriesBulkAction,
    bulkId: string,
  ): Promise<BulkOutcome>;
  undoSeries(
    actor: AdminActor,
    undo: BulkUndo,
  ): Promise<{ succeeded: string[]; failed: BulkIssue[] }>;
  setEpisode(
    actor: AdminActor,
    videoId: string,
    seriesId: string | null,
    season: number | null,
    episode: number | null,
  ): Promise<CommandResult>;
}

const fixtureCollectionService: CollectionService = {
  async categories(actor) {
    need(actor, 'category.manage');
    const s = getStore();
    return [...s.categories]
      .sort((a, b) => a.position - b.position)
      .map((c) => ({ ...c, videoCount: categoryVideoCount(s, c.id) }));
  },
  async createCategory(actor, name) {
    need(actor, 'category.manage');
    return createCategory(getStore(), name);
  },
  async renameCategory(actor, id, name) {
    need(actor, 'category.manage');
    return renameCategory(getStore(), id, name);
  },
  async setCategoryHidden(actor, id, hidden) {
    need(actor, 'category.manage');
    return setCategoryHidden(getStore(), id, hidden);
  },
  async moveCategory(actor, id, delta) {
    need(actor, 'category.manage');
    return moveCategory(getStore(), id, delta);
  },
  async deleteCategory(actor, id) {
    need(actor, 'category.manage');
    return deleteCategory(getStore(), id);
  },
  async seriesList(actor) {
    need(actor, 'series.manage');
    const s = getStore();
    return s.series.map((x) => ({
      ...x,
      episodeCount: s.videos.filter((v) => v.seriesId === x.id && v.deletedAt === null).length,
    }));
  },
  async seriesDetail(actor, id) {
    need(actor, 'series.manage');
    const s = getStore();
    const series = s.series.find((x) => x.id === id);
    if (!series) throw new NotFound('Series not found');
    const live = s.videos.filter((v) => v.deletedAt === null);
    const episodes = live
      .filter((v) => v.seriesId === id)
      .sort(
        (a, b) =>
          (a.seasonNumber ?? 1) - (b.seasonNumber ?? 1) ||
          (a.episodeNumber ?? 0) - (b.episodeNumber ?? 0),
      );
    const numbers = [...new Set(episodes.map((v) => v.seasonNumber ?? 1))].sort((a, b) => a - b);
    return {
      series: { ...series },
      groups: numbers.map((number) => ({ number, title: series.groupTitles?.[number] ?? null })),
      episodes,
      available: live.filter((v) => v.seriesId === null),
    };
  },
  async moveEpisode(actor, seriesId, videoId, direction) {
    need(actor, 'series.manage');
    return moveEpisode(getStore(), seriesId, videoId, direction);
  },
  async renameGroup(actor, seriesId, group, title) {
    need(actor, 'series.manage');
    return renameGroup(getStore(), seriesId, group, title);
  },
  async createSeries(actor, input) {
    need(actor, 'series.manage');
    return createSeries(getStore(), input);
  },
  async updateSeries(actor, id, patch) {
    need(actor, 'series.manage');
    return updateSeries(getStore(), id, patch);
  },
  async deleteSeries(actor, id) {
    need(actor, 'series.delete');
    return deleteSeries(getStore(), id);
  },
  async bulkSeries(actor, ids, action, bulkId) {
    need(actor, 'series.manage');
    return runSeriesBulk(seriesBulkFor(fixtureCollectionService, actor), ids, action, bulkId);
  },
  async undoSeries(actor, undo) {
    need(actor, 'series.manage');
    return undoSeriesBulk(seriesBulkFor(fixtureCollectionService, actor), undo);
  },
  async setEpisode(actor, videoId, seriesId, season, episode) {
    need(actor, 'series.manage');
    return setEpisode(getStore(), videoId, seriesId, season, episode);
  },
};

export interface HomeData {
  state: HomeState;
  videos: VideoRecord[];
  series: SeriesRecord[];
  categories: CategoryRecord[];
}

export interface HomeService {
  get(actor: AdminActor): Promise<HomeData>;
  saveDraft(actor: AdminActor, config: HomeConfig): Promise<CommandResult>;
  publish(actor: AdminActor, config: HomeConfig): Promise<CommandResult>;
  restorePrevious(actor: AdminActor): Promise<CommandResult>;
}

const fixtureHomeService: HomeService = {
  async get(actor) {
    need(actor, 'home.curate');
    const s = getStore();
    return {
      state: structuredClone(s.home),
      videos: s.videos.filter((v) => v.deletedAt === null).map((v) => ({ ...v })),
      series: [...s.series],
      categories: [...s.categories].sort((a, b) => a.position - b.position),
    };
  },
  async saveDraft(actor, config) {
    need(actor, 'home.curate');
    const problem = validateConfig(config);
    if (problem) return { ok: false, error: problem };
    getStore().home.draft = structuredClone(config);
    return { ok: true };
  },
  async publish(actor, config) {
    need(actor, 'home.curate');
    const problem = validateConfig(config);
    if (problem) return { ok: false, error: problem };
    const home = getStore().home;
    home.previous = home.published;
    home.draft = structuredClone(config);
    home.published = structuredClone(config);
    home.publishedAt = new Date().toISOString();
    return { ok: true };
  },
  async restorePrevious(actor) {
    need(actor, 'home.curate');
    const home = getStore().home;
    if (!home.previous) return { ok: false, error: 'There is no earlier version to restore.' };
    const current = home.published;
    home.published = home.previous;
    home.draft = structuredClone(home.previous);
    home.previous = current;
    home.publishedAt = new Date().toISOString();
    return { ok: true };
  },
};

export interface PeopleService {
  users(
    actor: AdminActor,
    query: { q?: string; status?: 'active' | 'suspended' | '' },
  ): Promise<UserRecord[]>;
  user(actor: AdminActor, id: string): Promise<UserRecord>;
  suspend(actor: AdminActor, id: string, reason: string): Promise<CommandResult>;
  reinstate(actor: AdminActor, id: string): Promise<CommandResult>;
  revokeSessions(actor: AdminActor, id: string, reason: string): Promise<CommandResult>;
  /** Admin only. Clears a viewer's two step verification after they lost the phone and the codes (M49-S04). */
  resetViewerTwoFactor(actor: AdminActor, id: string, reason: string): Promise<CommandResult>;
  /** Suspend, reinstate or force sign out for many viewer accounts. Admin only (users.bulk). */
  bulkUsers(
    actor: AdminActor,
    ids: string[],
    action: UserBulkAction,
    bulkId: string,
  ): Promise<BulkOutcome>;
  undoUsers(
    actor: AdminActor,
    undo: BulkUndo,
  ): Promise<{ succeeded: string[]; failed: BulkIssue[] }>;
  staff(actor: AdminActor): Promise<{ staff: StaffRecord[]; invites: InviteRecord[] }>;
  /**
   * Answers `reauth` when the password was not confirmed in the last 10 minutes, so a batch asks once up
   * front instead of failing item by item. Super admin only (roles.bulk).
   */
  bulkPreflight(actor: AdminActor): Promise<CommandResult>;
  /** Change roles between Editor and Admin, or resend invites, for many people. Super admin only. */
  bulkStaff(
    actor: AdminActor,
    ids: string[],
    action: StaffBulkAction,
    bulkId: string,
  ): Promise<BulkOutcome>;
  /** Confirms the staff member's password so a sensitive action can follow (D-069). */
  reauthenticate(actor: AdminActor, password: string): Promise<CommandResult>;
  /** Real service only: confirm with a code sent by email instead of the password (D-397). */
  sendReauthCode?(actor: AdminActor): Promise<CommandResult>;
  reauthenticateWithCode?(actor: AdminActor, code: string): Promise<CommandResult>;
  /** An admin clears another person's authenticator after confirming with their own code. */
  resetTwoFactor(actor: AdminActor, staffId: string, code: string): Promise<CommandResult>;
  invite(actor: AdminActor, email: string, role: StaffRoleName): Promise<CommandResult>;
  resendInvite(actor: AdminActor, id: string): Promise<CommandResult>;
  revokeInvite(actor: AdminActor, id: string): Promise<CommandResult>;
  changeRole(actor: AdminActor, staffId: string, role: StaffRoleName): Promise<CommandResult>;
  /** Super admin only: starts the deletion of a viewer account at the owner's request (M27-S03). */
  deleteAccount(actor: AdminActor, id: string, confirmation: string): Promise<CommandResult>;
}

const shown = (actor: AdminActor, user: UserRecord): UserRecord =>
  can(actor.role, 'users.view') && isAdminRole(actor.role)
    ? { ...user }
    : { ...user, email: maskEmail(user.email) };

/** When the fixture admin last confirmed a password. Real mode reads this from the session. */
let fixtureReauthAt = 0;

const fixturePeopleService: PeopleService = {
  async users(actor, query) {
    need(actor, 'users.view');
    return filterUsers(getStore().users, query).map((u) => shown(actor, u));
  },
  async user(actor, id) {
    need(actor, 'users.view');
    const user = getStore().users.find((u) => u.id === id);
    if (!user) throw new NotFound('User not found');
    return shown(actor, user);
  },
  async suspend(actor, id, reason) {
    need(actor, 'users.suspend');
    return suspendUser(getStore(), id, reason, actor.accountId, actor.name, Date.now());
  },
  async reinstate(actor, id) {
    need(actor, 'users.suspend');
    return reinstateUser(getStore(), id, actor.accountId, actor.name, Date.now());
  },
  async revokeSessions(actor, id, reason) {
    need(actor, 'users.suspend');
    return revokeSessions(getStore(), id, reason, actor.accountId, actor.name, Date.now());
  },
  async resetViewerTwoFactor(actor, id, reason) {
    need(actor, 'users.suspend');
    if (reason.trim().length < 3) return { ok: false, error: 'Say why you are resetting this.' };
    if (!getStore().users.some((u) => u.id === id))
      return { ok: false, error: 'That account was not found.' };
    return { ok: true };
  },
  async bulkUsers(actor, ids, action, bulkId) {
    need(actor, 'users.bulk');
    return runUserBulk(
      userBulkFor(fixturePeopleService, actor),
      actor.accountId,
      ids,
      action,
      bulkId,
    );
  },
  async undoUsers(actor, undo) {
    need(actor, 'users.bulk');
    return undoUserBulk(userBulkFor(fixturePeopleService, actor), actor.accountId, undo);
  },
  async staff(actor) {
    need(actor, 'roles.view');
    const s = getStore();
    return { staff: structuredClone(s.staff), invites: structuredClone(s.invites) };
  },
  async bulkPreflight(actor) {
    need(actor, 'roles.bulk');
    return Date.now() - fixtureReauthAt < 10 * 60_000
      ? { ok: true }
      : { ok: false, error: 'Confirm your password to continue.', reauth: true };
  },
  async bulkStaff(actor, ids, action, bulkId) {
    need(actor, 'roles.bulk');
    const store = getStore();
    const service: StaffBulkService = {
      async staff() {
        return store.staff.map((m) => ({ id: m.id, role: m.role }));
      },
      async invites() {
        return store.invites.map((i) => ({ id: i.id, createdAt: i.createdAt }));
      },
      async changeRole(id, role) {
        return changeRole(store, id, role, actor.accountId, actor.name, Date.now());
      },
      async resend(id) {
        return resendInvite(store, id, actor.accountId, actor.name, Date.now());
      },
    };
    return runStaffBulk(service, actor.accountId, ids, action, bulkId, Date.now());
  },
  async reauthenticate(actor, password) {
    need(actor, 'roles.change');
    if (password.length === 0) return { ok: false, error: 'Password is not right' };
    fixtureReauthAt = Date.now();
    return { ok: true };
  },
  // The demo stack (KB_DEMO=on) can "email" the confirmation code, so the reset box shows the same choice as the real site.
  ...(fixtureEmailStep()
    ? {
        async sendReauthCode(actor) {
          need(actor, 'roles.change');
          return { ok: true } as const;
        },
        async reauthenticateWithCode(actor, code) {
          need(actor, 'roles.change');
          if (code !== FIXTURE_CODE) return { ok: false, error: 'That code is not right.' } as const;
          fixtureReauthAt = Date.now();
          return { ok: true } as const;
        },
      }
    : {}),
  async resetTwoFactor(actor, staffId, code) {
    need(actor, 'roles.change');
    if (staffId === actor.accountId)
      return { ok: false, error: 'Use a recovery code to reset your own two factor sign in' };
    if (code !== FIXTURE_CODE) return { ok: false, error: 'That code is not right' };
    const member = getStore().staff.find((m) => m.id === staffId);
    if (!member) return { ok: false, error: 'That person was not found.' };
    member.twoFactor = false;
    return { ok: true };
  },
  async invite(actor, email, role) {
    need(actor, 'roles.change');
    return inviteStaff(getStore(), email, role, actor.accountId, actor.name, Date.now());
  },
  async resendInvite(actor, id) {
    need(actor, 'roles.change');
    return resendInvite(getStore(), id, actor.accountId, actor.name, Date.now());
  },
  async revokeInvite(actor, id) {
    need(actor, 'roles.change');
    return revokeInvite(getStore(), id, actor.accountId, actor.name, Date.now());
  },
  async changeRole(actor, staffId, role) {
    need(actor, 'roles.change');
    return changeRole(getStore(), staffId, role, actor.accountId, actor.name, Date.now());
  },
  async deleteAccount(actor, id, confirmation) {
    need(actor, 'users.delete');
    return deleteUserAccount(getStore(), id, confirmation, actor.accountId, actor.name, Date.now());
  },
};

export const AUDIT_PAGE_SIZE = 25;
/** An export up to this many rows is built in the request. More goes to the worker (M20-S03). */
export const AUDIT_EXPORT_MAX = INLINE_EXPORT_MAX;

export { adminDataMode };

export interface AuditService {
  list(
    actor: AdminActor,
    query: AuditQuery,
  ): Promise<{ items: AuditRow[]; nextCursor: string | null }>;
  get(actor: AdminActor, id: number): Promise<AuditRow>;
  exportRows(
    actor: AdminActor,
    query: AuditQuery,
  ): Promise<{ rows: AuditRow[]; total: number; truncated: boolean }>;
  /** How many rows an export would have, so the route can choose between a download and a background job. */
  exportPlan(actor: AdminActor, query: AuditQuery): Promise<{ rows: number }>;
}

export const auditService: AuditService = {
  async list(actor, query) {
    need(actor, 'audit.read');
    if (adminDataMode() === 'real')
      return (await import('./audit-real')).realAudit.list(
        query,
        AUDIT_PAGE_SIZE,
        auditScopeFor(actor.role),
      );
    const all = filterAudit(getStore().audit, query, auditScopeFor(actor.role));
    const start = query.cursor ? all.findIndex((r) => String(r.id) === query.cursor) : 0;
    const items = all.slice(Math.max(start, 0), Math.max(start, 0) + AUDIT_PAGE_SIZE);
    const next = all[Math.max(start, 0) + AUDIT_PAGE_SIZE];
    return { items: structuredClone(items), nextCursor: next ? String(next.id) : null };
  },
  async get(actor, id) {
    need(actor, 'audit.read');
    const row =
      adminDataMode() === 'real'
        ? await (await import('./audit-real')).realAudit.get(id, auditScopeFor(actor.role))
        : (filterAudit(getStore().audit, {}, auditScopeFor(actor.role)).find((r) => r.id === id) ??
          null);
    if (!row) throw new NotFound('Entry not found');
    return structuredClone(row);
  },
  async exportRows(actor, query) {
    need(actor, 'audit.export');
    if (adminDataMode() === 'real') {
      const { rows, total } = await (
        await import('./audit-real')
      ).realAudit.exportRows(query, AUDIT_EXPORT_MAX, auditScopeFor(actor.role));
      return { rows, total, truncated: total > rows.length };
    }
    const rows = filterAudit(getStore().audit, query, auditScopeFor(actor.role));
    return { rows: structuredClone(rows), total: rows.length, truncated: false };
  },
  async exportPlan(actor, query) {
    need(actor, 'audit.export');
    if (adminDataMode() === 'real')
      return {
        rows: await (
          await import('./audit-real')
        ).realAudit.count(query, auditScopeFor(actor.role)),
      };
    return { rows: filterAudit(getStore().audit, query, auditScopeFor(actor.role)).length };
  },
};

export interface AnalyticsService {
  overview(actor: AdminActor, range: DayRange): Promise<AnalyticsOverview>;
  video(actor: AdminActor, id: string, range: DayRange): Promise<VideoAnalytics>;
  /** Every title with views on each day of the range, for the CSV export. */
  exportRows(actor: AdminActor, range: DayRange): Promise<TitleDailyRow[]>;
  /** How many rows the CSV would have, so the route can choose between a download and a background job. */
  exportPlan(actor: AdminActor, range: DayRange): Promise<{ rows: number }>;
}

export const analyticsService: AnalyticsService = {
  async overview(actor, range) {
    need(actor, 'analytics.view');
    if (adminDataMode() === 'real')
      return (await import('./analytics-real')).realAnalytics.overview(range);
    return buildFixtureOverview(getStore(), range);
  },
  async video(actor, id, range) {
    need(actor, 'analytics.view');
    const result =
      adminDataMode() === 'real'
        ? await (await import('./analytics-real')).realAnalytics.video(id, range)
        : buildFixtureVideo(getStore(), id, range);
    if (!result) throw new NotFound('Video not found');
    return result;
  },
  async exportRows(actor, range) {
    need(actor, 'analytics.view');
    if (adminDataMode() === 'real')
      return (await import('./analytics-real')).realAnalytics.exportRows(range);
    return buildFixtureTitleDaily(getStore(), range);
  },
  async exportPlan(actor, range) {
    need(actor, 'analytics.view');
    if (adminDataMode() === 'real')
      return { rows: await (await import('./analytics-real')).realAnalytics.exportCount(range) };
    return { rows: buildFixtureTitleDaily(getStore(), range).length };
  },
};

export interface AccountService {
  get(actor: AdminActor): Promise<MyAccount>;
  updateName(actor: AdminActor, name: string): Promise<FieldResult>;
  changePassword(
    actor: AdminActor,
    current: string,
    next: string,
    confirm: string,
    /** The 6 digit authenticator code (D-069). */
    code: string,
  ): Promise<FieldResult>;
  revokeSession(actor: AdminActor, sessionId: string): Promise<FieldResult>;
  regenerateCodes(
    actor: AdminActor,
    /** The 6 digit authenticator code (D-069). */
    code: string,
  ): Promise<{ ok: false; field: string; error: string } | { ok: true; codes: string[] }>;
  /** Real service only: mails a confirmation code to someone who uses emailed codes (D-397). */
  sendConfirmCode?(actor: AdminActor): Promise<FieldResult>;
  revokeTrustedDevice?(actor: AdminActor, id: string): Promise<FieldResult>;
  /** Mails a test code so the person can prove the inbox works before switching (L16b). */
  sendTestCode?(actor: AdminActor): Promise<FieldResult>;
  confirmTestCode?(actor: AdminActor, code: string): Promise<FieldResult>;
  /** Authenticator to emailed codes. Proof is an emailed code, or password plus authenticator code after a test. */
  switchToEmail?(
    actor: AdminActor,
    input: { password?: string; code?: string; emailCode?: string },
  ): Promise<FieldResult>;
  /** Emailed codes back to an authenticator: step one needs the password and returns the QR, step two a code. */
  beginAuthenticator?(
    actor: AdminActor,
    password: string,
  ): Promise<{ ok: true; secret: string; qrSvg: string } | { ok: false; field: string; error: string }>;
  finishAuthenticator?(
    actor: AdminActor,
    code: string,
  ): Promise<{ ok: true; codes: string[] } | { ok: false; field: string; error: string }>;
}

const own = (actor: AdminActor) =>
  ensureAccount(getStore(), actor, fixtureEmailOf(actor.accountId), Date.now());

/** Every call acts on the signed in person only. There is no account id parameter to forge. */
const fixtureAccountService: AccountService = {
  async get(actor) {
    need(actor, 'account.own');
    return structuredClone(own(actor));
  },
  async updateName(actor, name) {
    need(actor, 'account.own');
    own(actor);
    return updateName(getStore(), actor, name, Date.now());
  },
  async changePassword(actor, current, next, confirm, code) {
    need(actor, 'account.own');
    own(actor);
    return changePassword(getStore(), actor, current, next, confirm, code, Date.now());
  },
  async revokeSession(actor, sessionId) {
    need(actor, 'account.own');
    own(actor);
    return revokeSession(getStore(), actor, sessionId, Date.now());
  },
  async regenerateCodes(actor, code) {
    need(actor, 'account.own');
    own(actor);
    const generate = () =>
      randomBytes(5)
        .toString('hex')
        .replace(/^(.{5})/, '$1-');
    return regenerateRecoveryCodes(getStore(), actor, code, generate, Date.now());
  },
};

export interface SystemService {
  jobs(actor: AdminActor): Promise<JobRecord[]>;
  retryJob(actor: AdminActor, id: string): Promise<CommandResult>;
  discardJob(actor: AdminActor, id: string, reason: string): Promise<CommandResult>;
  storage(actor: AdminActor): Promise<StorageUsage[]>;
  /** Usage against the saved budget, with the next 30 days estimated from the last 30 (M22-S03). */
  storageBudget(actor: AdminActor): Promise<StorageBudget>;
  quality(actor: AdminActor): Promise<Quality>;
  /** When the trending snapshot was last computed. Null when there is none, undefined when this data source cannot say. */
  trendingRefreshedAt(actor: AdminActor): Promise<string | null | undefined>;
}

/** Jobs and storage stay on fixtures until the queue and storage packages expose list and retry calls. Player quality is real with ADMIN_DATA=real. */
const fixtureSystemService: SystemService = {
  async jobs(actor) {
    need(actor, 'system.jobs');
    return structuredClone(getStore().jobs);
  },
  async retryJob(actor, id) {
    need(actor, 'system.jobs');
    return retryJob(getStore(), id, actor.accountId, actor.name, Date.now());
  },
  async discardJob(actor, id, reason) {
    need(actor, 'system.jobs');
    return discardJob(getStore(), id, reason, actor.accountId, actor.name, Date.now());
  },
  async storage(actor) {
    need(actor, 'system.view');
    return structuredClone(getStore().storage);
  },
  async storageBudget(actor) {
    need(actor, 'system.view');
    const used = getStore().storage.reduce((n, u) => n + u.bytes, 0);
    return storageBudget({ usedBytes: used, growth30Bytes: 0, capBytes: 200 * 1024 ** 3 });
  },
  async quality(actor) {
    need(actor, 'system.view');
    if (adminDataMode() === 'real') return (await import('./analytics-quality-real')).realQuality();
    return fixtureQuality();
  },
  async trendingRefreshedAt(actor) {
    need(actor, 'system.view');
    return undefined;
  },
};

// ---- Real or fixture, chosen per call (D-072) ----
export const videoService: VideoService = delegating(
  fixtureVideoService,
  async () => (await import('./real/videos')).realVideoService,
);
export const collectionService: CollectionService = delegating(
  fixtureCollectionService,
  async () => (await import('./real/collections')).realCollectionService,
);
export const homeService: HomeService = delegating(
  fixtureHomeService,
  async () => (await import('./real/home')).realHomeService,
);
export const dashboardService: DashboardService = delegating(
  fixtureDashboardService,
  async () => (await import('./real/dashboard')).realDashboardService,
);
export const systemService: SystemService = delegating(
  fixtureSystemService,
  async () => (await import('./real/system')).realSystemService,
);
export const captionService: CaptionService = delegating(
  fixtureCaptionService,
  async () => (await import('./real/captions')).realCaptionService,
);
export const peopleService: PeopleService = delegating(
  fixturePeopleService,
  async () => (await import('./real/people')).realPeopleService,
);
export const accountService: AccountService = delegating(
  fixtureAccountService,
  async () => (await import('./real/account')).realAccountService,
);
