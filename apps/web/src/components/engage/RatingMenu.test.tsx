// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@ad/ui';
import { RatingControl } from './RatingControl';

const wrap = (ui: React.ReactElement) => render(<ToastProvider>{ui}</ToastProvider>);

describe('RatingControl as a menu (M52-S12 AC2)', () => {
  it('shows one Rate button that opens a menu with the three words', async () => {
    wrap(<RatingControl variant="menu" initial={null} save={vi.fn()} />);
    const trigger = screen.getByRole('button', { name: 'Rate' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    for (const name of ['Not for me', 'I like this', 'Love this']) {
      expect(screen.getByRole('menuitemradio', { name })).toHaveAttribute('aria-checked', 'false');
    }
  });

  it('saves a pick, closes, and names the state by word', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    wrap(<RatingControl variant="menu" initial={null} save={save} />);
    await userEvent.click(screen.getByRole('button', { name: 'Rate' }));
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Love this' }));
    expect(save).toHaveBeenCalledWith(2);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('button', { name: 'Love this' })).toBeInTheDocument();
  });

  it('Escape closes the menu and returns focus to the button', async () => {
    wrap(<RatingControl variant="menu" initial={null} save={vi.fn()} />);
    const trigger = screen.getByRole('button', { name: 'Rate' });
    await userEvent.click(trigger);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('rolls back with a notice when the save fails', async () => {
    wrap(<RatingControl variant="menu" initial={null} save={vi.fn().mockRejectedValue(new Error('x'))} />);
    await userEvent.click(screen.getByRole('button', { name: 'Rate' }));
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'I like this' }));
    expect(await screen.findByText('We could not save your rating. Try again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rate' })).toBeInTheDocument();
  });

  it('a guest pick asks to sign in', async () => {
    const ask = vi.fn();
    wrap(<RatingControl variant="menu" initial={null} guest onGuestAsk={ask} save={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Rate' }));
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'I like this' }));
    expect(ask).toHaveBeenCalledWith(1);
  });
});
