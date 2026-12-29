import { CAPTIONS_FEATURE } from '@ad/shared/features';
import { watchHref } from '@/lib/watch-key';
import { itemCount, resolveSeriesLabels, type SeriesLabelSetting } from '@ad/shared/series-labels';
import { Badge, Breadcrumbs, ButtonLink, formatClock, ProgressBar } from '@ad/ui';
import type { ShareTargetId } from '../share/share-targets';
import { StickyPlay } from './StickyPlay';
import type { Thumb, TitleDetail } from '../../lib/data';
import { itemKey, percent } from '../../lib/format';
import { primaryAction } from '../../lib/title-cta';
import './title.css';
import { exactDuration, seriesLine, titlePrimaryText, watchedLabel } from '../../lib/title-format';
import { MostLikedLabel } from '@ad/ui';
import { msg } from '@ad/shared/messages';
import { MaturityBadge } from '../engage/MaturityBadge';
import { TitleRating, type RatingTarget } from '../engage/TitleRating';
import type { SelectedSponsor } from '@ad/sponsors';
import { SponsorCard } from '../sponsor/SponsorCard';
import { ExpandableText } from './ExpandableText';
import { RelatedRow } from './RelatedRow';
import { TitleActions } from './TitleActions';
import { TitlePoster } from './TitlePoster';

/** Screen 18. Poster with play, details, two rows of actions, one description and a related row. */
export function TitleView({
  detail,
  inList,
  guest,
  rating,
  share,
  kids,
  sponsor,
  startAt,
}: {
  detail: TitleDetail;
  inList: boolean;
  /** Set for a visitor without an account (M40): My List opens the Sign in to save dialog. */
  guest?: { signUpOpen: boolean };
  /** The signed in profile that may rate this title (adult profiles only, M44-S01). */
  rating?: RatingTarget;
  share?: { channels: ShareTargetId[]; text: string; url?: string; thumbnail?: string } | null;
  /** A kids profile or Kids mode: Share is hidden. */
  kids?: boolean;
  /** The title card sponsor (M48). Ignored for kids, whatever the caller passes. */
  sponsor?: SelectedSponsor | null;
  /** A shared `?t=` time. The page only hands it to the watch route, it never plays here (L15a). */
  startAt?: number | null;
}) {
  const { video, progress, play } = detail;
  const started = play.label === 'resume' && progress;
  const baseHref = watchHref(video);
  const shared = startAt && startAt > 0 && play.label === 'play' ? Math.floor(startAt) : 0;
  const startHref = shared ? `${baseHref}?t=${shared}` : baseHref;
  const plain = primaryAction({ label: play.label, startSeconds: play.startSeconds, watchHref: baseHref });
  const primary = shared ? { ...plain, href: startHref } : plain;
  const primaryText = shared
    ? `Play from ${formatClock(shared)}`
    : titlePrimaryText(
    play.label,
    progress?.positionSeconds ?? play.startSeconds,
    progress?.durationSeconds ?? video.durationSeconds,
  );
  const series = video.series ? seriesLine(video.series) : null;
  return (
    <div className="web-page tv">
      <div className="tv-crumbs">
        <Breadcrumbs
          tone="viewer"
          items={[
            { label: 'Browse', href: '/browse' },
            { label: video.categoryName, href: `/browse/${video.categorySlug}` },
            { label: video.title },
          ]}
        />
      </div>
      <div className="tv-layout">
        <TitlePoster
          title={video.title}
          thumbnail={video.thumbnail}
          watchHref={startHref}
          resuming={Boolean(started)}
          percent={started ? percent(progress) : 0}
        />
        <div className="tv-info">
          {series && video.series ? (
            <a className="tv-series" href={`/series/${video.series.slug}`}>
              <span className="tv-series__long">{series.long}</span>
              <span className="tv-series__short">{series.short}</span>
            </a>
          ) : null}
          <h1 className="tv-title">{video.title}</h1>
          <p className="tv-meta">
            <span>{exactDuration(video.durationSeconds)}</span>
            <span>{video.categoryName}</span>
            {video.ageLabel ? <span>{video.ageLabel}</span> : null}
            <MaturityBadge rank={video.maturityRank} />
            {video.mostLiked ? <MostLikedLabel label={msg('engage.mostLiked')} /> : null}
            {CAPTIONS_FEATURE && video.hasCaptions ? (
              <span
                className="tv-cc"
                role="img"
                aria-label="Captions available"
                title="Captions available"
              >
                <span aria-hidden="true">CC</span>
              </span>
            ) : null}
          </p>
          <TitleActions
            layout="title"
            primary={{ ...primary, text: primaryText }}
            itemKey={itemKey(video)}
            inList={inList}
            shareTitle={video.title}
            share={share}
            kids={kids}
            rate={
              !kids && !video.series && (guest || rating) ? (
            <TitleRating
              variant="menu"
              target={guest ? undefined : rating}
              guest={
                guest
                  ? {
                      signUpOpen: guest.signUpOpen,
                      next: `/title/${video.slug}`,
                      itemKey: itemKey(video),
                    }
                  : undefined
              }
            />
              ) : undefined
            }
            guest={
              guest
                ? {
                    signUpOpen: guest.signUpOpen,
                    next: `/title/${video.slug}`,
                    videoId: video.id,
                    durationSeconds: video.durationSeconds,
                  }
                : undefined
            }
          />
          {sponsor && !kids ? (
            <div className="tv-sponsor">
              <SponsorCard sponsor={sponsor} />
            </div>
          ) : null}
          {started ? (
            <div className="tv-progress">
              <ProgressBar
                value={percent(progress)}
                label={`${video.title} progress`}
                size="sm"
                className="tv-progress__bar"
              />
              <p className="tv-progress__text">
                {watchedLabel(progress.positionSeconds, progress.durationSeconds)}
              </p>
            </div>
          ) : null}
          <ExpandableText className="tv-desc" text={detail.longDescription || video.description} />
          {detail.credits ? <p className="tv-credits">{detail.credits}</p> : null}
        </div>
      </div>
      <RelatedRow items={detail.related} />
      <StickyPlay
        primary={{ text: primaryText, href: primary.href }}
        guest={guest ? { videoId: video.id, durationSeconds: video.durationSeconds } : undefined}
      />
    </div>
  );
}

export function PublicTitle({
  slug,
  title,
  description,
  minutes,
  category,
  thumbnail,
}: {
  slug: string;
  thumbnail?: Thumb;
  title: string;
  description: string;
  minutes: string;
  category: string;
}) {
  return (
    <div className="web-page web-title">
      <div className="web-title__media">
        {thumbnail ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={thumbnail.src} srcSet={thumbnail.srcSet} alt={title} />
        ) : null}
      </div>
      <h1 className="web-title__name">{title}</h1>
      <p className="web-title__meta">
        {minutes} <span>{category}</span>
      </p>
      <p className="web-title__desc">{description}</p>
      <div className="web-title-actions">
        <ButtonLink href={`/sign-in?next=${encodeURIComponent(`/title/${slug}`)}`}>
          Sign in to watch
        </ButtonLink>
        <ButtonLink href="/sign-up" variant="secondary">
          Create account
        </ButtonLink>
      </div>
    </div>
  );
}

export function PublicSeries({
  slug,
  title,
  description,
  episodes,
  labels,
  category,
  thumbnail,
}: {
  slug: string;
  labels?: SeriesLabelSetting;
  thumbnail?: Thumb;
  title: string;
  description: string;
  episodes: number;
  category: string;
}) {
  return (
    <div className="web-page web-title">
      <div className="web-title__layout">
        <div className="web-title__media">
          {thumbnail ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={thumbnail.src} srcSet={thumbnail.srcSet} alt={title} />
          ) : null}
        </div>
        <div className="web-title__info">
          <h1 className="web-title__name">{title}</h1>
          <p className="web-title__meta">
            <Badge variant="neutral">
              {itemCount(resolveSeriesLabels(labels, null), episodes)}
            </Badge>{' '}
            <span>{category}</span>
          </p>
          <p className="web-title__desc">{description}</p>
          <div className="web-title-actions">
            <ButtonLink href={`/sign-in?next=${encodeURIComponent(`/series/${slug}`)}`}>
              Sign in to watch
            </ButtonLink>
            <ButtonLink href="/sign-up" variant="secondary">
              Create account
            </ButtonLink>
          </div>
        </div>
      </div>
    </div>
  );
}
