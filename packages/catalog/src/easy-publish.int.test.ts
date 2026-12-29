import { eq } from 'drizzle-orm';
import { videos } from '@ad/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getAdminVideo, listAdminVideosPage } from './admin/videos';
import { publish, unpublish } from './publishing';
import {
  createViewerTestDb,
  integrationEnabled,
  FUTURE,
  NOW,
  seedAccount,
  seedVideo,
  type ViewerTestDb,
} from './testing';

/** What an upload looks like when nobody filled anything in: a file and the title taken from its name. */
const BARE = {
  publishState: 'draft',
  publishedAt: null,
  posterAssetId: null,
  description: null,
  maturityRank: null,
  kidsSafe: false,
} as const;

describe.skipIf(!integrationEnabled())('publishing a bare upload (D-453, D-454)', () => {
  let t: ViewerTestDb;
  let editor: { accountId: string; role: 'editor' };
  const ctx = () => ({ db: t.app, now: () => NOW, requireApprovedCaptions: true });
  const row = async (id: string) =>
    (await t.setup.select().from(videos).where(eq(videos.id, id)))[0]!;

  beforeAll(async () => {
    t = await createViewerTestDb();
    editor = { accountId: (await seedAccount(t.setup, 'editor')).id, role: 'editor' };
  });
  afterAll(async () => {
    await t?.drop();
  });

  it('needs no description, poster, category, rating or captions', async () => {
    const v = await seedVideo(t.setup, { ...BARE });
    expect((await publish(ctx(), editor, 'video', v.id)).publishState).toBe('published');
  });

  it('gives an unrated video PG, so guests can find it, and keeps a rating that was chosen', async () => {
    const bare = await seedVideo(t.setup, { ...BARE });
    await publish(ctx(), editor, 'video', bare.id);
    expect((await row(bare.id)).maturityRank).toBe(1);
    const rated = await seedVideo(t.setup, { ...BARE, maturityRank: 3 });
    await publish(ctx(), editor, 'video', rated.id);
    expect((await row(rated.id)).maturityRank).toBe(3);
  });

  it('still refuses a video with no title or one that failed to encode', async () => {
    const untitled = await seedVideo(t.setup, { ...BARE, title: ' ' });
    await expect(publish(ctx(), editor, 'video', untitled.id)).rejects.toMatchObject({
      fields: { checklist: ['Add a title'] },
    });
    const failed = await seedVideo(t.setup, { ...BARE, status: 'failed' });
    await expect(publish(ctx(), editor, 'video', failed.id)).rejects.toMatchObject({
      fields: { checklist: ['Encoding is finished'] },
    });
  });

  it.each(['uploading', 'uploaded', 'validating', 'encoding'] as const)(
    'remembers Publish while the video is %s, and Unpublish takes it back',
    async (status) => {
      const v = await seedVideo(t.setup, { ...BARE, status });
      const done = await publish(ctx(), editor, 'video', v.id);
      expect(done).toMatchObject({ publishState: 'draft', whenReady: true });
      expect((await getAdminVideo(ctx(), editor, v.id)).publishWhenReady).toBe(true);
      await unpublish(ctx(), editor, 'video', v.id);
      expect(await row(v.id)).toMatchObject({ publishState: 'draft', publishWhenReady: false });
    },
  );

  it('explains that a date can only be picked once the video is ready', async () => {
    const v = await seedVideo(t.setup, { ...BARE, status: 'encoding' });
    await expect(
      publish(ctx(), editor, 'video', v.id, { publishAt: FUTURE }),
    ).rejects.toMatchObject({ status: 422 });
    expect((await row(v.id)).publishWhenReady).toBe(false);
  });

  it('lists a draft with no captions as ready, never as needing captions', async () => {
    const v = await seedVideo(t.setup, { ...BARE, title: 'Zebra crossing' });
    const ready = await listAdminVideosPage(ctx(), editor, { q: 'Zebra', status: 'ready' });
    expect(ready.items.map((i) => i.id)).toEqual([v.id]);
    const waiting = await listAdminVideosPage(ctx(), editor, { status: 'needs_captions' });
    expect(waiting.total).toBe(0);
  });
});
