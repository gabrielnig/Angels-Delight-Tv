'use client';

import { useEffect, useRef, useState } from 'react';
import { ActionButton, Button, Icon, useToast, type IconName } from '@ad/ui';
import { msg } from '@ad/shared/messages';

export type RatingValue = -1 | 1 | 2;

export interface RatingControlProps {
  /** The profile's current rating, or null when never rated. */
  initial: RatingValue | null;
  /** Saves the value, or null to clear. Rejects when the server refuses. */
  save: (value: RatingValue | null) => Promise<void>;
  /** A visitor without an account: a click asks to sign in and nothing is stored (M44-S04). */
  guest?: boolean;
  onGuestAsk?: (value: RatingValue) => void;
  /** The title was unpublished meanwhile (M44-S01 error). */
  unavailable?: boolean;
  /** `menu` is one Rate button with a small menu of words (M52-S12). The default is the group of three buttons. */
  variant?: 'group' | 'menu';
}

const LEVELS: ReadonlyArray<{ value: RatingValue; icon: IconName; label: () => string }> = [
  { value: -1, icon: 'thumbDown', label: () => msg('engage.rating.notForMe') },
  { value: 1, icon: 'thumbUp', label: () => msg('engage.rating.like') },
  { value: 2, icon: 'heart', label: () => msg('engage.rating.love') },
];

/** Not for me, Like, Love as a group of toggle buttons. Optimistic, rolls back on failure, Undo when cleared. */
export function RatingControl({
  initial,
  save,
  guest,
  onGuestAsk,
  unavailable,
  variant = 'group',
}: RatingControlProps) {
  const [value, setValue] = useState<RatingValue | null>(initial);
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>('[role="menuitemradio"]')?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    function onDown(event: MouseEvent) {
      const t = event.target as Node;
      if (!menuRef.current?.contains(t) && !triggerRef.current?.contains(t)) setOpen(false);
    }
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open]);
  const toast = useToast();

  async function change(next: RatingValue | null, previous: RatingValue | null, undo = false) {
    setValue(next);
    try {
      await save(next);
      toast.show({
        message: next === null ? msg('engage.rating.cleared') : msg('engage.rating.saved'),
        variant: 'success',
        action:
          next === null && !undo && previous !== null
            ? {
                label: msg('engage.rating.undo'),
                onClick: () => void change(previous, null, true),
              }
            : undefined,
      });
    } catch {
      setValue(previous);
      toast.show({ message: msg('engage.rating.error'), variant: 'error' });
    }
  }

  function onPick(level: RatingValue) {
    if (guest) {
      onGuestAsk?.(level);
      return;
    }
    void change(value === level ? null : level, value);
  }

  if (variant === 'menu') {
    const current = guest ? undefined : LEVELS.find((l) => l.value === value);
    return (
      <div className="ad-rating ad-rating--menu">
        <ActionButton
          ref={triggerRef}
          icon={current ? current.icon : 'thumbUp'}
          label={current ? current.label() : msg('engage.rating.cardGroup')}
          aria-haspopup="menu"
          aria-expanded={open}
          disabled={unavailable}
          onClick={() => setOpen((o) => !o)}
        />
        {open ? (
          <div
            ref={menuRef}
            role="menu"
            aria-label={msg('engage.rating.group')}
            className="ad-rating__menu"
          >
            {LEVELS.map((level) => (
              <button
                key={level.value}
                type="button"
                role="menuitemradio"
                aria-checked={!guest && value === level.value}
                className="ad-rating__item"
                onClick={() => {
                  setOpen(false);
                  triggerRef.current?.focus();
                  onPick(level.value);
                }}
              >
                <Icon name={level.icon} size={20} />
                <span>{level.label()}</span>
              </button>
            ))}
          </div>
        ) : null}
        {unavailable ? (
          <p role="status" className="ad-rating__note">
            {msg('engage.rating.unavailable')}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="ad-rating">
      <div role="group" aria-label={msg('engage.rating.group')} className="ad-rating__group">
        {LEVELS.map((level) => {
          const pressed = !guest && value === level.value;
          return (
            <Button
              key={level.value}
              variant={pressed ? 'primary' : 'secondary'}
              icon={level.icon}
              aria-pressed={pressed}
              disabled={unavailable}
              className="ad-rating__btn"
              onClick={() => onPick(level.value)}
            >
              <span className="ad-rating__label">{level.label()}</span>
            </Button>
          );
        })}
      </div>
      {unavailable ? (
        <p role="status" className="ad-rating__note">
          {msg('engage.rating.unavailable')}
        </p>
      ) : null}
    </div>
  );
}
