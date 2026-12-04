// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isCurrentPath } from '@ad/ui';

vi.mock('../../lib/lowdata/useDataSaver', () => ({
  useDataSaver: () => ({ on: false, announce: false, setOn: vi.fn(), dismissAnnouncement: vi.fn() }),
}));

import { NoticesView } from './NoticesView';
import { ViewerBell } from './ViewerBell';

vi.mock('next/navigation', () => ({ usePathname: () => '/notifications' }));

const item = (id: string, over = {}) => ({
  id,
  kind: 'new_video' as const,
  title: `40 new videos ${id}`,
  body: 'First title\nSecond title',
  href: '/browse/new',
  itemCount: 40,
  createdAt: '2026-11-24T07:10:00Z',
  read: false,
  ...over,
});

function mock(feed: unknown, status = 200) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(feed), { status })),
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('notifications page (M52-S14)', () => {
  it('puts Mark all as read beside the heading, before the list, with no empty heading row', async () => {
    mock({ items: [item('a')], unread: 1, nextCursor: null });
    const { container } = render(<NoticesView profileId="p1" />);
    await screen.findByText(/40 new videos a/);
    const mark = screen.getByRole('button', { name: 'Mark all as read' });
    const list = container.querySelector('.ad-notices__list')!;
    expect(mark.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.querySelectorAll('.ad-notices__head').length).toBe(0);
  });

  it('names the count and the first two titles each on its own line, with View all', async () => {
    mock({ items: [item('a')], unread: 1, nextCursor: null });
    const { container } = render(<NoticesView profileId="p1" />);
    await screen.findByText(/40 new videos a/);
    const lines = Array.from(container.querySelectorAll('.ad-notice__line')).map((n) => n.textContent);
    expect(lines).toEqual(['First title', 'Second title']);
    expect(screen.getByText('View all')).toBeInTheDocument();
  });

  it('shows a Browse button when empty and Try again when loading fails', async () => {
    mock({ items: [], unread: 0, nextCursor: null });
    const a = render(<NoticesView profileId="p1" />);
    expect(await screen.findByRole('link', { name: 'Browse videos' })).toHaveAttribute('href', '/browse');
    a.unmount();
    mock({}, 500);
    render(<NoticesView profileId="p1" />);
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('tells the bell how many unread notices are listed, and the bell hides at zero', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        new Response(
          JSON.stringify(
            String(url).includes('/count')
              ? { count: 2 }
              : { items: [item('a'), item('b', { read: true })], unread: 2, nextCursor: null },
          ),
          { status: 200 },
        ),
      ),
    );
    window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never;
    const bell = render(<ViewerBell profileId="p1" />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(bell.container.querySelector('.ad-bell__badge')?.textContent).toBe('2');
    render(<NoticesView profileId="p1" />);
    await screen.findByText(/40 new videos a/);
    await waitFor(() => expect(bell.container.querySelector('.ad-bell__badge')?.textContent).toBe('1'));
    await userEvent.click(screen.getByRole('button', { name: 'Mark all as read' }));
    await waitFor(() => expect(bell.container.querySelector('.ad-bell__badge')).toBeNull());
  });

  it('highlights no tab on Notifications', () => {
    for (const href of ['/', '/browse', '/search', '/my-list'])
      expect(isCurrentPath('/notifications', href)).toBe(false);
  });

  it('clamps titles to two lines', () => {
    const css = readFileSync(join(__dirname, '../../../../../packages/ui/src/components.css'), 'utf8');
    expect(css).toMatch(/\.ad-notice__title \{[^}]*-webkit-line-clamp: 2/);
  });
});
