import '@ad/player/player.css';
import { migrateDevicePrefsAction, savePlayerPrefsAction } from '@/app/actions';
import type { Metadata } from 'next';
import { ShareConfigProvider } from '@/components/share/share-context';
import { getShareSettings, titleIndexable } from '@/server/seo/page-seo';
import { pageMetadata, shareImageExtra } from '@/server/seo/site-meta';
import { shareImageFor } from '@/lib/seo/share-image';
import { shareTextOf } from '@/lib/seo/share-overrides';
import type { WatchVideo } from '@/lib/data/playback';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import {
  getPlaybackData,
  getProgressTransport,
  getTransport,
  getViewerContext,
} from '@/lib/data/playback.server';
import { BROWSE_PATH, HOME_PATH } from '@/features/player/routes';
import { parseStartAt } from '@/features/player/start-at';
import { UpNextList } from '@/features/player/UpNextList';
import { WatchBack } from '@/features/player/WatchBack';
import { WatchClient } from '@/features/player/WatchClient';
import { WatchDetails } from '@/features/player/WatchDetails';
import '@/features/player/watch.css';
import { getCatalog, getSite } from '@/lib/data';
import { watchHref } from '@/lib/watch-key';
import { turnstileSiteKey } from '@/server/auth/turnstile-site';
import { sponsorFor, sponsorBeforeSeconds } from '@/server/sponsors/surface-runtime';
import { airplayEnabled, playerCountdownSeconds } from '@/server/player/player-settings';

interface PageProps {
  params: Promise<{ videoId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * The card a chat app shows for a watch link, which people copy from the address bar. Only what a signed out visitor
 * may see: a kids only or restricted video gets the platform card (R26).
 */
async function shareMetadata(video: WatchVideo): Promise<Metadata> {
  const path = watchHref(video);
  const { slug } = video;
  const preview = slug ? await getCatalog().publicPreview(slug, 'video') : null;
  if (!slug || !preview || !(await titleIndexable('video', slug))) {
    return pageMetadata({ kind: 'private', path });
  }
  const isVideo = preview.type === 'video';
  const words = isVideo ? shareTextOf(preview.item, preview.share) : video;
  const thumbnail = isVideo
    ? preview.item.thumbnail
    : video.posterUrl
      ? { src: video.posterUrl }
      : undefined;
  const publishedAt = isVideo ? preview.item.publishedAt : undefined;
  return pageMetadata({
    kind: isVideo ? 'video' : 'episode',
    path,
    title: words.title,
    description: words.description,
    image: shareImageFor('title', slug, words.title, publishedAt, thumbnail, await shareImageExtra()),
    durationSeconds: video.durationSeconds,
    releasedAt: publishedAt || undefined,
  });
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { videoId } = await params;
  const viewer = await getViewerContext(await cookies());
  const lookup = await getPlaybackData().getWatchData(videoId, viewer);
  // The title page is the canonical page. A watch page is never indexed (M40-S17).
  return {
    ...(lookup.status === 'ok' ? await shareMetadata(lookup.data.video) : {}),
    title: lookup.status === 'ok' ? lookup.data.video.title : 'Watch',
    // Prefer the address, fall back to the id. Old id links keep working.
    ...(lookup.status === 'ok' ? { alternates: { canonical: watchHref(lookup.data.video) } } : {}),
    robots: { index: false, follow: false },
  };
}

export default async function WatchPage({ params, searchParams }: PageProps) {
  const [{ videoId }, query] = await Promise.all([params, searchParams]);
  const viewer = await getViewerContext(await cookies(), `/watch/${videoId}`);
  const lookup = await getPlaybackData().getWatchData(videoId, viewer);

  if (lookup.status === 'not-found') notFound();
  if (lookup.status === 'kids-blocked') {
    return (
      <main className="watch__message">
        <h1>This video is not available on a kids profile</h1>
        <p>Ask a grown up to switch profiles, or pick something else to watch.</p>
        <div className="watch__message-actions">
          <a className="watch__button" href={HOME_PATH}>
            Back to Home
          </a>
          <a className="watch__button" href={BROWSE_PATH}>
            Browse videos
          </a>
        </div>
      </main>
    );
  }

  const { data } = lookup;
  const startAt = parseStartAt(query.t);
  const resumeSeconds = Math.max(
    startAt ?? 0,
    data.saved && !data.saved.finished ? data.saved.positionSeconds : 0,
  );
  const [sponsorBefore, sponsorAfter, beforeSeconds] = viewer.kids
    ? [null, null, 5]
    : await Promise.all([
        sponsorFor('player_before', { audience: 'adult', guest: viewer.guest }, { resumeSeconds }),
        sponsorFor('player_after', { audience: 'adult', guest: viewer.guest }),
        sponsorBeforeSeconds(),
      ]);
  // Share is off on a kids profile (D-391).
  const shareSettings = viewer.kids ? null : await getShareSettings();
  return (
    <ShareConfigProvider value={shareSettings}>
      <main className="watch">
        <div className="watch__main">
          <WatchBack href={data.video.backHref} />
          <WatchClient
            data={data}
            viewer={viewer}
            challengeSiteKey={viewer.guest && !viewer.kids ? turnstileSiteKey() : undefined}
            signUpOpen={viewer.guest ? (await getSite().content()).signUpOpen : undefined}
            transport={getTransport()}
            progressTransport={getProgressTransport(viewer)}
            startAt={startAt}
            sponsors={{ before: sponsorBefore, after: sponsorAfter, beforeSeconds }}
            countdownSeconds={await playerCountdownSeconds()}
            airplay={await airplayEnabled()}
            {...(viewer.guest
              ? {}
              : { prefsSync: { save: savePlayerPrefsAction, migrate: migrateDevicePrefsAction } })}
          >
            <WatchDetails data={data} />
          </WatchClient>
        </div>
        <UpNextList tiles={data.upNext} />
      </main>
    </ShareConfigProvider>
  );
}
