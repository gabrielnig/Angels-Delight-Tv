// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@ad/ui';
import { TitleActions } from './TitleActions';

const wrap = (ui: React.ReactElement) => render(<ToastProvider>{ui}</ToastProvider>);
const play = { text: 'Play', href: '/watch/a' };
const base = { primary: play, itemKey: 'video:a', inList: false, layout: 'title' as const };

describe('title page action row (M52-S12)', () => {
  it('holds My List, Rate and Share as icon plus word buttons in one row, with one filled Play', () => {
    wrap(
      <TitleActions {...base} toggle={vi.fn()} shareTitle="Rivers" rate={<button type="button">Rate</button>} />,
    );
    const row = screen.getByRole('button', { name: 'My List' }).closest('.tv-actions__row--icons')!;
    const names = Array.from(row.querySelectorAll('button')).map((b) => b.textContent);
    expect(names).toEqual(['My List', 'Rate', 'Share']);
    expect(row.querySelectorAll('.ad-action svg').length).toBe(2);
    expect(document.querySelectorAll('.ad-btn[data-variant="primary"]').length).toBe(1);
  });

  it('shows the added state by word and icon, not colour alone', async () => {
    wrap(<TitleActions {...base} toggle={vi.fn().mockResolvedValue(undefined)} />);
    await userEvent.click(screen.getByRole('button', { name: 'My List' }));
    expect(screen.getByRole('button', { name: 'In My List' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('puts the button back and says so when My List cannot save', async () => {
    wrap(<TitleActions {...base} toggle={vi.fn().mockRejectedValue(new Error('x'))} />);
    await userEvent.click(screen.getByRole('button', { name: 'My List' }));
    expect(await screen.findByText(/could not update My List/i)).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'My List' })).toHaveAttribute('aria-pressed', 'false'),
    );
  });

  it('hides Share in Kids mode', () => {
    wrap(<TitleActions {...base} toggle={vi.fn()} shareTitle="Rivers" kids />);
    expect(screen.queryByRole('button', { name: 'Share' })).toBeNull();
  });

  it('keeps related cards at equal height with a two line title', () => {
    const css = readFileSync(join(__dirname, 'title.css'), 'utf8');
    expect(css).toMatch(/\.tv-related__name \{[^}]*-webkit-line-clamp: 2/);
    expect(css).toMatch(/\.tv-related__name \{[^}]*min-height/);
  });
});
