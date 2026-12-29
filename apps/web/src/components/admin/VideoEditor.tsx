'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { LOCALES, type AccountRole } from '@ad/shared';
import { CAPTIONS_FEATURE } from '@ad/shared/features';
import { itemWord, resolveSeriesLabels } from '@ad/shared/series-labels';
import { can } from '@/lib/admin/can';
import { formatDuration } from '@/lib/admin/format';
import { formatBytes } from '@/lib/uploader/format';
import type { CategoryRecord, SeriesRecord, VideoRecord } from '@/lib/data/admin/types';
import { useMaturityLabels } from '@/lib/maturity-context';
import type { BulkAction, BulkResult } from '@/lib/data/admin/video-queries';
import type {
  CommandResult,
  PreviewModeInput,
  PublishRequest,
  VideoPatch,
} from '@/lib/data/admin/video-commands';
import { MAX_TITLE } from '@/lib/data/admin/video-commands';
import { adminStatusOf, effectiveMaturityRank, publishChecklist } from '@/lib/data/admin/video-rules';
import { StatusBadge } from './Badge';
import { Button, LinkButton } from './Button';
import { Checklist } from './ChecklistCard';
import { ConfirmDialog } from './Dialog';
import { Checkbox, SelectField, TextArea, TextField } from './fields';
import { Card } from './PageHeader';
import { PreviewClipCard } from './PreviewClipCard';
import { PosterTile, seedOf } from './PosterTile';
import { PublishDialog } from './PublishDialog';
import { Banner } from './states';
import { useToast } from './Toast';

export type UpdateResult = { ok: true } | { ok: false; errors: Record<string, string> };

export interface EditorActions {
  update(patch: VideoPatch): Promise<UpdateResult>;
  publish(request: PublishRequest): Promise<CommandResult>;
  unpublish(): Promise<CommandResult>;
  retryEncode(): Promise<CommandResult>;
  bulk(action: BulkAction): Promise<BulkResult>;
  /** Captions for viewers (Admin only): null follows the site default. */
  setCaptions?(value: boolean | null, reason?: string): Promise<CommandResult>;
  /** The Home hero clip (M41-S10). Without these the card is not shown. */
  setPreviewMode?(input: PreviewModeInput): Promise<CommandResult>;
  retryPreview?(): Promise<CommandResult>;
}

interface Props {
  video: VideoRecord;
  categories: CategoryRecord[];
  series: SeriesRecord[];
  role: AccountRole;
  actions: EditorActions;
  /** What "Follow site default" means right now. */
  captionsDefault?: boolean;
  /** Where "Preview as viewer" goes. The viewer lane owns the route. */
  viewerHref: string;
  /** One line about the skip markers and chapters, or null when none are set (M43-S04). */
  markersSummary?: string | null;
}

interface FormState {
  title: string;
  slug: string;
  description: string;
  tags: string;
  categoryIds: string[];
  /** '' until rated, then '0' to '4'. */
  maturityRank: string;
  language: string;
  seriesId: string;
  episodeNumber: string;
}

const toForm = (video: VideoRecord): FormState => ({
  title: video.title,
  slug: video.slug,
  description: video.description,
  tags: video.tags.join(', '),
  categoryIds: video.categoryIds,
  maturityRank: String(effectiveMaturityRank(video) ?? ''),
  language: video.language ?? 'en',
  seriesId: video.seriesId ?? '',
  episodeNumber: video.episodeNumber ? String(video.episodeNumber) : '',
});

const same = (a: FormState, b: FormState) => JSON.stringify(a) === JSON.stringify(b);

export function VideoEditor({
  video,
  categories,
  series,
  role,
  actions,
  viewerHref,
  markersSummary = null,
  captionsDefault = true,
}: Props) {
  const router = useRouter();
  const toast = useToast();
  const maturityLabels = useMaturityLabels();
  const [saved, setSaved] = useState<FormState>(() => toForm(video));
  const [form, setForm] = useState<FormState>(saved);
  const words = resolveSeriesLabels(series.find((s) => s.id === form.seriesId)?.labels, null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [unpublishOpen, setUnpublishOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const savedCaptions = video.captionsEnabled ?? null;
  const [captionsChoice, setCaptionsChoice] = useState<boolean | null>(savedCaptions);
  const [captionsReason, setCaptionsReason] = useState(video.captionsOffReason ?? '');
  const [captionsSaving, setCaptionsSaving] = useState(false);
  const canSwitchCaptions = can(role, 'caption.availability');
  const captionsDirty =
    captionsChoice !== savedCaptions ||
    (captionsChoice === false && captionsReason.trim() !== (video.captionsOffReason ?? ''));
  const captionsBlocker = !canSwitchCaptions
    ? 'Only an Admin can change this.'
    : !captionsDirty
      ? 'Nothing has changed.'
      : captionsChoice === false && captionsReason.trim().length < 5
        ? 'Give a reason of at least 5 characters.'
        : undefined;

  const dirty = !same(form, saved);
  // Fresh server data replaces the form, but never something the person is still typing or saving. The editor is not
  // remounted for it, so an open Publish dialog stays open after the save that came before it.
  const [version, setVersion] = useState(video.updatedAt);
  if (version !== video.updatedAt && !dirty && !saving) {
    setVersion(video.updatedAt);
    setSaved(toForm(video));
    setForm(toForm(video));
  }
  const status = adminStatusOf(video);
  const checklist = useMemo(() => publishChecklist(video), [video]);
  const done = checklist.filter((item) => item.done).length;
  const processing = status === 'processing' || status === 'uploading';
  const waitingToGoLive = processing && video.publishWhenReady === true;

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  async function save(): Promise<boolean> {
    setSaving(true);
    setErrors({});
    const episode = Number.parseInt(form.episodeNumber, 10);
    try {
      const result = await actions.update({
        title: form.title,
        slug: form.slug,
        description: form.description,
        tags: form.tags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        categoryIds: form.categoryIds,
        ...(form.maturityRank !== '' ? { maturityRank: Number(form.maturityRank) } : {}),
        language: form.language,
        seriesId: form.seriesId || null,
        episodeNumber: form.seriesId && Number.isFinite(episode) ? episode : null,
      });
      if (result.ok) {
        setSaved(form);
        toast.show({ tone: 'success', message: 'Changes saved.' });
        router.refresh();
        return true;
      }
      setErrors(result.errors);
      toast.show({
        tone: 'danger',
        message: Object.values(result.errors)[0] ?? 'Could not save. Check the details.',
      });
      return false;
    } catch {
      toast.show({
        tone: 'danger',
        message: 'Could not save. Your changes are still here. Try again.',
      });
      return false;
    } finally {
      setSaving(false);
    }
  }

  const categoryNames = form.categoryIds
    .map((id) => categories.find((c) => c.id === id)?.name)
    .filter(Boolean);
  const publishReason = status === 'failed' ? 'Retry encoding first.' : undefined;
  const canPublish = can(role, 'video.publish');
  const isPublished = video.publishState === 'published';

  return (
    <div className="adm-edit">
      <div className="adm-stack">
        {status === 'failed' ? (
          <Banner
            tone="danger"
            action={
              <Button
                variant="primary"
                icon="retry"
                loading={retrying}
                onClick={async () => {
                  setRetrying(true);
                  const result = await actions.retryEncode();
                  toast.show(
                    result.ok
                      ? { tone: 'success', message: 'Encoding started again.' }
                      : { tone: 'danger', message: result.error },
                  );
                  setRetrying(false);
                  router.refresh();
                }}
              >
                Retry encoding
              </Button>
            }
          >
            <strong>Encoding failed.</strong> {video.failure?.reason} The original file is safe.
          </Banner>
        ) : null}
        {processing ? (
          <Banner tone="info">
            {waitingToGoLive
              ? 'This video is still being prepared. It goes live by itself as soon as it is ready.'
              : 'This video is still being prepared. You can press Publish now, and it goes live by itself as soon as it is ready.'}
          </Banner>
        ) : null}
        {dirty ? <Banner tone="warning">You have unsaved changes.</Banner> : null}

        <form
          className="adm-card adm-stack"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
          noValidate
        >
          <h2 className="adm-h3">Details</h2>
          <TextField
            label="Title"
            value={form.title}
            onChange={(e) => set('title', e.target.value)}
            error={errors.title}
            maxLength={MAX_TITLE}
            required
          />
          <TextField
            label="Address"
            hint="Shown in the link to this video. You can leave it as it is. If you change it, the old address keeps working."
            value={form.slug}
            onChange={(e) => set('slug', e.target.value)}
            error={errors.slug}
            maxLength={120}
            autoCapitalize="none"
            spellCheck={false}
          />
          <TextArea
            label="Description"
            hint="Optional. Start with what viewers will learn."
            value={form.description}
            onChange={(e) => set('description', e.target.value)}
            error={errors.description}
          />
          <fieldset className="adm-fieldset">
            <legend className="adm-field__label">Categories</legend>
            <div className="adm-row">
              {categories.map((category) => (
                <Checkbox
                  key={category.id}
                  label={category.name}
                  checked={form.categoryIds.includes(category.id)}
                  onChange={(e) =>
                    set(
                      'categoryIds',
                      e.target.checked
                        ? [...form.categoryIds, category.id]
                        : form.categoryIds.filter((id) => id !== category.id),
                    )
                  }
                />
              ))}
            </div>
            {errors.categoryIds ? (
              <p className="adm-field__error" role="alert">
                {errors.categoryIds}
              </p>
            ) : null}
          </fieldset>
          <TextField
            label="Tags"
            hint="Optional. Separate with commas."
            value={form.tags}
            onChange={(e) => set('tags', e.target.value)}
            error={errors.tags}
          />
          <SelectField
            label="Maturity rating"
            hint="Viewers whose limit is below this rating cannot see or play it. G is the only rating kids profiles see."
            value={form.maturityRank}
            error={errors.maturityRank}
            options={[
              ...(saved.maturityRank === '' ? [{ value: '', label: 'Not set, PG when published' }] : []),
              ...maturityLabels.map((label, rank) => ({ value: String(rank), label })),
            ]}
            onChange={(e) => set('maturityRank', e.target.value)}
          />
          <SelectField
            label="Spoken language"
            hint={
              CAPTIONS_FEATURE
                ? 'Captions are made in this language. Detect automatically works out the language when captions are made.'
                : 'The language people speak in this video.'
            }
            value={form.language}
            error={errors.language}
            options={[
              ...LOCALES.map((l) => ({ value: l.code, label: l.endonym === l.englishName ? l.englishName : `${l.englishName} (${l.endonym})` })),
              ...(CAPTIONS_FEATURE || form.language === 'auto'
                ? [{ value: 'auto', label: CAPTIONS_FEATURE ? 'Detect automatically' : 'Not sure' }]
                : []),
            ]}
            onChange={(e) => set('language', e.target.value)}
          />
          <div className="adm-grid-2">
            <SelectField
              label="Series"
              value={form.seriesId}
              options={[
                { value: '', label: 'Not in a series' },
                ...series.map((s) => ({ value: s.id, label: s.title })),
              ]}
              onChange={(e) => set('seriesId', e.target.value)}
            />
            <TextField
              label={itemWord(words, 1)}
              type="number"
              inputMode="numeric"
              min={1}
              value={form.episodeNumber}
              disabled={!form.seriesId}
              onChange={(e) => set('episodeNumber', e.target.value)}
              error={errors.episodeNumber}
            />
          </div>
          <div className="adm-form-actions">
            <Button
              variant="ghost"
              disabled={!dirty || saving}
              onClick={() => {
                setForm(saved);
                setErrors({});
              }}
            >
              Discard changes
            </Button>
            <Button type="submit" variant="primary" loading={saving} disabled={!dirty}>
              Save changes
            </Button>
          </div>
        </form>
      </div>

      <aside className="adm-stack" aria-label="Publishing">
        <Card
          title="Before you publish"
          aside={
            <span className="adm-muted">
              {done} of {checklist.length} done
            </span>
          }
        >
          <Checklist items={checklist} />
          <LinkButton href={`/admin/videos/${video.id}/poster`} variant="secondary" icon="image">
            {video.posterId ? 'Change poster' : 'Choose poster'}
          </LinkButton>
        </Card>

        <Card title="Skip and chapters">
          <p className="adm-list__sub">
            {markersSummary ?? 'Not set. Viewers cannot skip anything yet.'}
          </p>
          <LinkButton
            href={`/admin/videos/${video.id}/markers`}
            variant="secondary"
            aria-label={markersSummary ? 'Edit skip and chapters' : 'Set up skip and chapters'}
          >
            {markersSummary ? 'Edit' : 'Set up skip and chapters'}
          </LinkButton>
        </Card>
        {actions.setPreviewMode && actions.retryPreview ? (
          <PreviewClipCard
            key={`${video.preview?.state}-${video.preview?.mode}-${video.preview?.startMs}`}
            preview={video.preview ?? { state: 'none', mode: 'auto', startMs: null, note: null }}
            durationSeconds={video.durationSeconds}
            canEdit={can(role, 'video.edit')}
            onSetMode={async (input) => {
              const result = await actions.setPreviewMode!(input);
              if (result.ok) router.refresh();
              return result;
            }}
            onRetry={async () => {
              const result = await actions.retryPreview!();
              if (result.ok) router.refresh();
              return result;
            }}
          />
        ) : null}
        {CAPTIONS_FEATURE && actions.setCaptions ? (
          <Card title="Captions for viewers">
            <fieldset className="adm-fieldset" disabled={!canSwitchCaptions}>
              <legend className="adm-sr">Captions for viewers</legend>
              {(
                [
                  [null, `Follow site default (currently ${captionsDefault ? 'on' : 'off'})`],
                  [true, 'On'],
                  [false, 'Off'],
                ] as const
              ).map(([value, label]) => (
                <label key={String(value)} className="adm-check">
                  <input
                    type="radio"
                    name="captions-switch"
                    checked={captionsChoice === value}
                    disabled={!canSwitchCaptions}
                    onChange={() => setCaptionsChoice(value)}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </fieldset>
            {captionsChoice === false ? (
              <TextField
                label="Why are captions off?"
                hint="Off lets this video publish without approved captions. The reason is saved in the audit log."
                value={captionsReason}
                disabled={!canSwitchCaptions}
                onChange={(e) => setCaptionsReason(e.target.value)}
              />
            ) : null}
            {!canSwitchCaptions ? <p className="adm-muted">Only an Admin can change this.</p> : null}
            <Button
              variant="secondary"
              loading={captionsSaving}
              disabledReason={captionsBlocker}
              onClick={async () => {
                setCaptionsSaving(true);
                try {
                  const result = await actions.setCaptions!(
                    captionsChoice,
                    captionsChoice === false ? captionsReason.trim() : undefined,
                  );
                  toast.show(
                    result.ok
                      ? { tone: 'success', message: 'Captions setting saved.' }
                      : { tone: 'danger', message: result.error },
                  );
                  router.refresh();
                } catch {
                  toast.show({ tone: 'danger', message: 'Could not save. Nothing was changed. Try again.' });
                } finally {
                  setCaptionsSaving(false);
                }
              }}
            >
              Save captions setting
            </Button>
          </Card>
        ) : null}

        <Card title="How viewers see it">
          <div className="adm-preview">
            <PosterTile title={form.title || video.title} seed={seedOf(video.id)} size="lg" />
            <span className="adm-preview__len">
              {video.durationSeconds ? formatDuration(video.durationSeconds) : ''}
            </span>
            {CAPTIONS_FEATURE && video.captionState === 'approved' ? <span className="adm-preview__cc">CC</span> : null}
          </div>
          <p className="adm-list__title">{form.title || 'Untitled video'}</p>
          <p className="adm-list__sub">
            {categoryNames.join(', ') || 'No category'},{' '}
            {Math.max(1, Math.round(video.durationSeconds / 60))} min
          </p>
          <p className="adm-muted" style={{ margin: 0 }}>
            <StatusBadge status={status} /> {video.sizeBytes ? formatBytes(video.sizeBytes) : ''}
          </p>
          {isPublished ? (
            <Button
              disabledReason={canPublish ? undefined : 'Your role cannot unpublish.'}
              onClick={() => setUnpublishOpen(true)}
            >
              Unpublish
            </Button>
          ) : waitingToGoLive ? (
            <Button
              disabledReason={canPublish ? undefined : 'Your role cannot unpublish.'}
              onClick={async () => {
                const result = await actions.unpublish();
                toast.show(
                  result.ok
                    ? { tone: 'success', message: `${video.title} stays a draft.` }
                    : { tone: 'danger', message: result.error },
                );
                router.refresh();
              }}
            >
              Do not publish yet
            </Button>
          ) : (
            <Button
              variant="primary"
              loading={saving}
              disabledReason={!canPublish ? 'Your role cannot publish.' : publishReason}
              onClick={async () => {
                // Unsaved details are saved on the way, so nobody has to do it first (D-453).
                if (!dirty || (await save())) setPublishOpen(true);
              }}
            >
              {video.publishState === 'scheduled' ? 'Change schedule' : 'Publish'}
            </Button>
          )}
          {!isPublished && checklist.some((i) => !i.done && i.key === 'captions') ? (
            <p className="adm-muted" style={{ margin: 0 }}>
              Approve the captions to publish. Admins can publish with a reason.
            </p>
          ) : null}
          <Link className="adm-link" href={viewerHref}>
            Preview as viewer
          </Link>
          <Button
            variant="danger"
            disabledReason={
              can(role, 'video.delete') ? undefined : 'Only an admin can move videos to Trash.'
            }
            onClick={() => setTrashOpen(true)}
          >
            Move to Trash
          </Button>
        </Card>
      </aside>

      <PublishDialog
        open={publishOpen}
        onClose={() => setPublishOpen(false)}
        title={form.title || video.title}
        checklist={checklist}
        role={role}
        publish={actions.publish}
        preparing={processing}
        maturity={effectiveMaturityRank(video) !== null || form.maturityRank !== '' ? undefined : {
          labels: maturityLabels,
          save: async (rank) => {
            const result = await actions.update({ maturityRank: rank });
            return result.ok
              ? { ok: true }
              : {
                  ok: false,
                  error: result.errors.maturityRank ?? 'Could not save the rating. Try again.',
                };
          },
        }}
        onDone={(mode, whenReady) => {
          setPublishOpen(false);
          toast.show({
            tone: 'success',
            message:
              mode === 'schedule'
                ? `${video.title} is scheduled.`
                : whenReady
                  ? `${video.title} goes live as soon as it is ready.`
                  : `${video.title} is live.`,
          });
          router.refresh();
        }}
      />
      <ConfirmDialog
        open={unpublishOpen}
        title={`Unpublish ${video.title}?`}
        consequence="Viewers can no longer find or watch it. You can publish it again any time."
        confirmLabel="Unpublish"
        onClose={() => setUnpublishOpen(false)}
        onConfirm={async () => {
          const result = await actions.unpublish();
          setUnpublishOpen(false);
          toast.show(
            result.ok
              ? { tone: 'success', message: `${video.title} is unpublished.` }
              : { tone: 'danger', message: result.error },
          );
          router.refresh();
        }}
      />
      <ConfirmDialog
        open={trashOpen}
        title={`Move ${video.title} to Trash?`}
        consequence="It stops showing to viewers right away. You can restore it for 30 days."
        confirmLabel="Move to Trash"
        danger
        onClose={() => setTrashOpen(false)}
        onConfirm={async () => {
          const result = await actions.bulk({ type: 'trash' });
          setTrashOpen(false);
          if (result.succeeded.length) router.push('/admin/videos');
          else
            toast.show({
              tone: 'danger',
              message: result.failed[0]?.reason ?? 'Could not move it to Trash.',
            });
        }}
      />
    </div>
  );
}
