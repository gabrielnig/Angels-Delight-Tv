import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { VideoSummary } from '../../lib/data';
import { SearchStart } from './SearchStart';

const cats = [
  { slug: 'creation', name: 'Creation and the Origin of Man' },
  { slug: 'noah', name: 'Noah and Parables' },
];
const video = (n: number) =>
  ({
    id: `v${n}`,
    slug: `v-${n}`,
    title: `Popular ${n}`,
    durationSeconds: 60,
    categoryName: 'x',
    thumbnail: n === 1 ? { src: '/img/1.webp' } : undefined,
  }) as unknown as VideoSummary;

describe('Search empty page (M52-S15)', () => {
  it('shows category chips and at most three popular titles', () => {
    const html = renderToStaticMarkup(
      <SearchStart categories={cats} popular={[1, 2, 3, 4, 5].map(video)} />,
    );
    expect(html).toContain('Browse by category');
    expect(html).toContain('href="/browse/creation"');
    expect(html).toContain('Popular');
    expect((html.match(/search-start__title/g) ?? []).length).toBe(3);
    expect(html).toContain('href="/title/v-1"');
    expect(html).toContain('src="/img/1.webp"');
  });

  it('shows nothing extra when the site has no categories and no popular titles', () => {
    expect(renderToStaticMarkup(<SearchStart categories={[]} popular={[]} />)).toBe('');
  });

  it('shows only the sections it has', () => {
    const a = renderToStaticMarkup(<SearchStart categories={cats} popular={[]} />);
    expect(a).not.toContain('Popular');
    const b = renderToStaticMarkup(<SearchStart categories={[]} popular={[video(1)]} />);
    expect(b).not.toContain('Browse by category');
  });

  it('keeps chips at 44 px, wrapping, and pads the bottom by the tab bar', () => {
    const css = readFileSync(join(__dirname, 'search-notes.css'), 'utf8');
    expect(css).toMatch(/\.search-start \{[^}]*padding-bottom: calc\(var\(--tabbar-height\)/);
    expect(css).toMatch(/\.search-notes__chips \{[^}]*flex-wrap: wrap/);
    expect(css).toMatch(/\.search-notes__chip \{[^}]*min-height: var\(--touch-target\)/);
  });
});
