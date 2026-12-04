// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ToastProvider, formatDuration } from '@ad/ui';
import type { CatalogItem } from '../../lib/data';
import { metaLine } from '../../lib/format';
import { CardGrid } from './CardGrid';

vi.mock('../../app/actions', () => ({ restoreContinueAction: vi.fn(), removeContinueAction: vi.fn() }));

const L = formatDuration(30);
const video = (over: Partial<CatalogItem> = {}) =>
  ({
    kind: 'video',
    id: 'v1',
    slug: 'v1',
    title: 'A video',
    description: '',
    durationSeconds: 30,
    categoryName: 'Creation',
    hasCaptions: false,
    kidsSafe: true,
    publishedAt: '2026-01-01',
    ...over,
  }) as CatalogItem;

describe('card meta line (M52-S11)', () => {
  it('shows only the length by default and adds the category when asked', () => {
    expect(metaLine(video(), { category: false })).toBe(L);
    expect(metaLine(video(), { category: true })).toBe(`Creation, ${L}`);
    expect(metaLine(video())).toBe(`Creation, ${L}`);
  });

  it('hides the line when the length is missing and the category is not wanted', () => {
    expect(metaLine(video({ durationSeconds: 0 }), { category: false })).toBe('');
  });

  it('Browse category pages show length only, the All view shows the short category label', () => {
    const ui = (showCategory: boolean) => (
      <ToastProvider>
        <CardGrid
          initialItems={[video()]}
          total={1}
          nextCursor={null}
          inList={[]}
          loadMore={vi.fn()}
          countLabel="videos"
          showCategory={showCategory}
        />
      </ToastProvider>
    );
    const a = render(ui(false));
    expect(a.container.querySelector('.ad-card__meta')?.textContent).toBe(L);
    a.unmount();
    const b = render(ui(true));
    expect(b.container.querySelector('.ad-card__meta')?.textContent).toBe(`Creation, ${L}`);
  });

  it('keeps cards in a row at one height with a two line title', () => {
    const css = readFileSync(join(__dirname, 'browse-page.css'), 'utf8');
    expect(css).toMatch(/\.web-grid \.ad-card__title \{[^}]*min-height/);
    expect(css).toMatch(/\.web-grid \.ad-card__meta \{[^}]*text-overflow: ellipsis/);
  });
});
