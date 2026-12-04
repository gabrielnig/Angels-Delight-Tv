'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Icon, Modal } from '@ad/ui';
import { loadMoreBrowseAction } from '../../app/actions';
import type { BrowseLength, BrowseSort } from '../../lib/data';
import { useT } from '../../lib/i18n/provider';
import type { MenuOption } from './MenuButton';

export interface BrowseFilterProps {
  base: string;
  categorySlug: string | undefined;
  length: BrowseLength;
  sort: BrowseSort;
  lengthOptions: Array<MenuOption<BrowseLength>>;
  sortOptions: Array<MenuOption<BrowseSort>>;
  /** Applies the choice. The page owns navigation. */
  onApply: (length: BrowseLength, sort: BrowseSort) => void;
  /** Called when the sheet opens or closes, so the page can keep the bar in place. */
  onOpenChange?: (open: boolean) => void;
}

function Choices<V extends string>({
  name,
  options,
  value,
  onPick,
}: {
  name: string;
  options: Array<MenuOption<V>>;
  value: V;
  onPick: (v: V) => void;
}) {
  return (
    <section className="web-filter__section">
      <h3 className="web-filter__heading">{name}</h3>
      <div role="radiogroup" aria-label={name} className="web-filter__choices">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={o.value === value}
            className="web-filter__choice"
            onClick={() => onPick(o.value)}
          >
            {o.value === value ? <Icon name="check" size={16} /> : null}
            {o.label}
          </button>
        ))}
      </div>
    </section>
  );
}

/**
 * Touch Browse (M52-S10): one Filter button with the number of active filters, the choices as removable chips
 * and a bottom sheet with Length and Sort, Clear and Show N videos. The sheet traps focus and closes with
 * Escape or the back gesture. The count comes from the same query the page runs, so it matches the result.
 */
export function BrowseFilter({
  categorySlug,
  length,
  sort,
  lengthOptions,
  sortOptions,
  onApply,
  onOpenChange,
}: BrowseFilterProps) {
  const msg = useT();
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<{ length: BrowseLength; sort: BrowseSort }>({ length, sort });
  const [total, setTotal] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const pushed = useRef(false);
  const request = useRef(0);

  const active = (length !== 'any' ? 1 : 0) + (sort !== 'newest' ? 1 : 0);
  const lengthLabel = lengthOptions.find((o) => o.value === length)?.label ?? '';
  const sortLabel = sortOptions.find((o) => o.value === sort)?.label ?? '';

  const change = useCallback(
    (next: boolean) => {
      setOpen(next);
      onOpenChange?.(next);
    },
    [onOpenChange],
  );

  // The back gesture closes the sheet. One history entry is added while it is open.
  useEffect(() => {
    if (!open) return;
    window.history.pushState({ ...(window.history.state ?? {}), adFilter: true }, '');
    pushed.current = true;
    const onPop = () => {
      pushed.current = false;
      change(false);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [open, change]);

  // The count for the draft. A late answer for an older draft is ignored.
  useEffect(() => {
    if (!open) return;
    const id = ++request.current;
    setFailed(false);
    loadMoreBrowseAction({ categorySlug, length: draft.length, sort: draft.sort })
      .then((page) => {
        if (id === request.current) setTotal(page.total);
      })
      .catch(() => {
        if (id === request.current) {
          setTotal(null);
          setFailed(true);
        }
      });
  }, [open, categorySlug, draft.length, draft.sort]);

  function show() {
    close(() => onApply(draft.length, draft.sort));
  }

  /** Closes the sheet and removes the history entry it added, then runs `after`. */
  function close(after?: () => void) {
    change(false);
    button.current?.focus();
    if (pushed.current) {
      pushed.current = false;
      if (after) window.addEventListener('popstate', () => after(), { once: true });
      window.history.back();
    } else after?.();
  }

  return (
    <>
      <div className="web-filter">
        <button
          ref={button}
          type="button"
          className={`web-filter__button${active > 0 ? ' is-set' : ''}`}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => {
            setDraft({ length, sort });
            setTotal(null);
            change(true);
          }}
        >
          <Icon name="filter" size={20} />
          {active > 0 ? msg('browse.filter.buttonCount', { count: active }) : msg('browse.filter.button')}
        </button>
        {active > 0 ? (
          <div role="group" aria-label={msg('browse.filter.active')} className="web-filter__chips">
            {length !== 'any' ? (
              <button
                type="button"
                className="web-filter__chip"
                aria-label={msg('browse.filter.remove', { name: lengthLabel })}
                onClick={() => onApply('any', sort)}
              >
                {lengthLabel}
                <Icon name="close" size={16} />
              </button>
            ) : null}
            {sort !== 'newest' ? (
              <button
                type="button"
                className="web-filter__chip"
                aria-label={msg('browse.filter.remove', { name: sortLabel })}
                onClick={() => onApply(length, 'newest')}
              >
                {sortLabel}
                <Icon name="close" size={16} />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      <Modal
        open={open}
        onClose={() => close()}
        title={msg('browse.filter.title')}
        closeLabel={msg('browse.filter.close')}
        className="web-filter__sheet"
        footer={
          <div className="web-filter__footer">
            <Button
              variant="secondary"
              onClick={() => setDraft({ length: 'any', sort: 'newest' })}
            >
              {msg('browse.filter.clear')}
            </Button>
            <Button onClick={show}>
              {total === null
                ? msg('browse.filter.showAll')
                : msg('browse.filter.show', { count: total })}
            </Button>
          </div>
        }
      >
        <Choices
          name={msg('browse.bar.length')}
          options={lengthOptions}
          value={draft.length}
          onPick={(v) => setDraft((d) => ({ ...d, length: v }))}
        />
        <Choices
          name={msg('browse.bar.sortName')}
          options={sortOptions}
          value={draft.sort}
          onPick={(v) => setDraft((d) => ({ ...d, sort: v }))}
        />
        {failed ? (
          <p role="status" className="web-filter__error">
            {msg('browse.filter.countError')}
          </p>
        ) : null}
      </Modal>
    </>
  );
}
