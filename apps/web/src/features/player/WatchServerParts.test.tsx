import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { createFixturePlaybackData } from '@/lib/data/playback.fixture';
import { UpNextList } from './UpNextList';
import { WatchBack } from './WatchBack';
import { WatchDetails } from './WatchDetails';

/** Captions are switched off (D-452). These tests keep the parked feature working, so they switch it on. */
vi.mock('@ad/shared/features', () => ({ CAPTIONS_FEATURE: true }));

async function data(id: string) {
  const r = await createFixturePlaybackData().getWatchData(id, { profileId: 'p', kids: false });
  if (r.status !== 'ok') throw new Error('missing');
  return r.data;
}

describe('WatchDetails', () => {
  it('shows category, duration, title, description and the CC badge with a text alternative', async () => {
    const html = renderToStaticMarkup(<WatchDetails data={await data('v-plants')} />);
    expect(html).toContain('Science Made Simple');
    expect(html).toContain('0:24');
    expect(html).toContain('<h1');
    expect(html).toContain('How Plants Make Their Own Food');
    expect(html).toContain('Captions available');
  });

  it('shows no CC badge without approved captions', async () => {
    expect(renderToStaticMarkup(<WatchDetails data={await data('v-magnets')} />)).not.toContain(
      'Captions available',
    );
  });

  it('shows the series and episode for an episode', async () => {
    expect(renderToStaticMarkup(<WatchDetails data={await data('v-sky')} />)).toContain(
      'Everyday Science, S1 E4',
    );
  });
});

describe('UpNextList (M52-S06)', () => {
  it('renders each tile as a thumbnail row with the title, length and no pastel tint', async () => {
    const d = await data('v-plants');
    const tiles = d.upNext.map((t, i) => (i === 0 ? { ...t, thumbnail: '/img/a.webp' } : t));
    const html = renderToStaticMarkup(<UpNextList tiles={tiles} />);
    expect(html).toContain('Up next');
    expect(html).not.toContain('data-tint');
    expect(html).toContain('href="/watch/v-rain"');
    expect(html).toContain('src="/img/a.webp"');
    expect(html).toContain('watch__tile-thumb');
    expect(html).toContain('watch__tile-length');
  });

  it('puts the full title and the spoken length in the link name', async () => {
    const d = await data('v-plants');
    const html = renderToStaticMarkup(<UpNextList tiles={d.upNext} />);
    expect(html).toMatch(/aria-label="[^"]+, [^"]+"/);
  });

  it('shows the card placeholder when there is no picture', async () => {
    const d = await data('v-plants');
    const html = renderToStaticMarkup(<UpNextList tiles={d.upNext} />);
    expect(html).toContain('watch__tile-thumb--empty');
  });

  it('renders nothing when there are no tiles', () => {
    expect(renderToStaticMarkup(<UpNextList tiles={[]} />)).toBe('');
  });
});

describe('WatchBack (M52-S06 AC3)', () => {
  it('is an icon link named Back', () => {
    const html = renderToStaticMarkup(<WatchBack href="/title/x" />);
    expect(html).toContain('aria-label="Back"');
    expect(html).toContain('href="/title/x"');
    expect(html).toContain('<svg');
    expect(html).not.toContain('\u2190');
  });
});
