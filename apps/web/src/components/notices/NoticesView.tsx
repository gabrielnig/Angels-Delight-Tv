'use client';

import { useEffect } from 'react';
import { msg } from '@ad/shared/messages';
import { Button, ButtonLink } from '@ad/ui';
import { useDataSaver } from '../../lib/lowdata/useDataSaver';
import { UNREAD_EVENT } from './notice-format';
import { NoticePanel } from './NoticePanel';
import { useNoticeFeed } from './useNoticeFeed';

const PAGE_SIZE = 20;

/** The /notifications page: the same list as the popover, as a normal page for phones (M44-S11). */
export function NoticesView({ profileId }: { profileId: string }) {
  const saver = useDataSaver(profileId);
  const feed = useNoticeFeed(profileId);
  const { load } = feed;
  useEffect(() => {
    void load(PAGE_SIZE);
  }, [load]);
  // The bell shows what this page lists. With every page loaded the count is the unread rows on screen.
  const listed = feed.items.filter((item) => !item.read).length;
  const bellCount = feed.nextCursor ? feed.unread : listed;
  useEffect(() => {
    if (feed.status !== 'ready') return;
    window.dispatchEvent(new CustomEvent(UNREAD_EVENT, { detail: bellCount }));
  }, [feed.status, bellCount]);
  return (
    <div className="ad-noticespage">
      <div className="ad-noticespage__head">
        <h1 className="web-page__title">{msg('engage.notices.title')}</h1>
        {feed.status === 'ready' && feed.items.length > 0 ? (
          <Button variant="secondary" size="sm" onClick={() => void feed.markAll()} disabled={bellCount === 0}>
            {msg('engage.notices.markAll')}
          </Button>
        ) : null}
      </div>
      <NoticePanel
        status={feed.status}
        items={feed.items}
        unread={feed.unread}
        dataSaver={saver.on}
        onRetry={() => void feed.load(PAGE_SIZE)}
        onMarkAll={() => void feed.markAll()}
        onOpen={(item) => feed.markOne(item.id)}
        onLoadMore={feed.nextCursor ? () => void feed.load(PAGE_SIZE, feed.nextCursor ?? undefined) : undefined}
        hideHead
      />
    </div>
  );
}

/** Shown to a Kids profile: the page is not available there (M44-S17 AC1). */
export function NoticesKidsState() {
  return (
    <div className="ad-noticespage ad-notices__state">
      <h1 className="web-page__title">{msg('engage.notices.kidsTitle')}</h1>
      <p>{msg('engage.notices.kidsBody')}</p>
      <ButtonLink href="/profiles?switch=1">{msg('engage.notices.kidsAction')}</ButtonLink>
    </div>
  );
}
