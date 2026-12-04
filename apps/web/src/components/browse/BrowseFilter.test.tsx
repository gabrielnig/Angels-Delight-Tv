// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { msg } from '@ad/shared/messages';

const count = vi.fn();
vi.mock('../../app/actions', () => ({
  loadMoreBrowseAction: (q: unknown) => count(q),
}));

import { BrowseFilter } from './BrowseFilter';
import { lengthOptions, sortOptions } from './browse-options';

function view(over: Partial<React.ComponentProps<typeof BrowseFilter>> = {}) {
  const onApply = vi.fn();
  const utils = render(
    <BrowseFilter
      base="/browse"
      categorySlug={undefined}
      length="any"
      sort="newest"
      lengthOptions={lengthOptions(msg)}
      sortOptions={sortOptions(msg)}
      onApply={onApply}
      {...over}
    />,
  );
  return { onApply, ...utils };
}

beforeEach(() => {
  count.mockReset();
  count.mockResolvedValue({ items: [], total: 12, nextCursor: null });
});

describe('BrowseFilter (M52-S10)', () => {
  it('is one Filter button, with the active count in the name when filters are on', () => {
    const a = view();
    expect(screen.getByRole('button', { name: 'Filter' })).toBeInTheDocument();
    a.unmount();
    view({ length: 'short', sort: 'az' });
    expect(screen.getByRole('button', { name: 'Filter (2)' })).toHaveAttribute('aria-haspopup', 'dialog');
  });

  it('shows active filters as removable chips', async () => {
    const { onApply } = view({ length: 'short' });
    const chips = screen.getByRole('group', { name: 'Active filters' });
    await userEvent.click(screen.getByRole('button', { name: 'Remove filter Under 5 min' }));
    expect(chips).toBeInTheDocument();
    expect(onApply).toHaveBeenCalledWith('any', 'newest');
  });

  it('opens a sheet with Length and Sort, Clear and Show N videos', async () => {
    view();
    await userEvent.click(screen.getByRole('button', { name: 'Filter' }));
    const dialog = await screen.findByRole('dialog', { name: 'Filter' });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: 'Length' })).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: 'Sort by' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Show 12 videos' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear' })).toBeInTheDocument();
  });

  it('re counts for the draft and applies it with Show', async () => {
    const { onApply } = view();
    await userEvent.click(screen.getByRole('button', { name: 'Filter' }));
    count.mockResolvedValue({ items: [], total: 3, nextCursor: null });
    await userEvent.click(await screen.findByRole('radio', { name: 'Under 5 min' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Show 3 videos' }));
    expect(count).toHaveBeenLastCalledWith(expect.objectContaining({ length: 'short', sort: 'newest' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(onApply).toHaveBeenCalledWith('short', 'newest'));
  });

  it('Clear resets the draft', async () => {
    view({ length: 'long', sort: 'az' });
    await userEvent.click(screen.getByRole('button', { name: 'Filter (2)' }));
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByRole('radio', { name: 'Any length' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'Newest' })).toHaveAttribute('aria-checked', 'true');
  });

  it('closes with Escape and returns focus to the button', async () => {
    view();
    const button = screen.getByRole('button', { name: 'Filter' });
    await userEvent.click(button);
    await screen.findByRole('dialog');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(button).toHaveFocus());
  });

  it('closes on the back gesture', async () => {
    view();
    await userEvent.click(screen.getByRole('button', { name: 'Filter' }));
    await screen.findByRole('dialog');
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('says so when the count cannot load, and still lets the viewer show videos', async () => {
    count.mockRejectedValue(new Error('x'));
    const { onApply } = view();
    await userEvent.click(screen.getByRole('button', { name: 'Filter' }));
    expect(await screen.findByText(/could not check how many videos match/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show videos' }));
    await waitFor(() => expect(onApply).toHaveBeenCalledWith('any', 'newest'));
  });
});
