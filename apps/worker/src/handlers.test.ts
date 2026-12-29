import { PermanentJobError } from '@ad/queue';
import { FakeBoss, MemoryMirror } from '@ad/queue/testing';
import { createLogger } from '@ad/shared';
import { describe, expect, it, vi } from 'vitest';
import { registerVideoHandlers } from './handlers';

// These are the caption rules, kept working while the feature is parked (D-452).
vi.mock('@ad/shared/features', () => ({ CAPTIONS_FEATURE: true }));

const VID = '0192f0a0-0000-7000-8000-0000000000aa';
const ASSET = '0192f0a0-0000-7000-8000-0000000000bb';
const OTHER = '0192f0a0-0000-7000-8000-0000000000cc';

function setup(overrides: Record<string, unknown> = {}) {
  const calls: unknown[][] = [];
  const rec =
    (name: string) =>
    async (...args: unknown[]) =>
      void calls.push([name, ...args]);
  const failed: unknown[][] = [];
  const deps = {
    pipeline: {
      probe: rec('probe'),
      encode: rec('encode'),
      thumbnails: rec('thumbnails'),
      rewrapKey: rec('rekey'),
      failVideo: async (...a: unknown[]) => void failed.push(a),
    },
    captions: { generate: rec('caption') },
    images: { process: rec('image'), failRecut: async () => null },
    lifecycle: {
      purge: rec('purge'),
      enqueueExpired: async () => (calls.push(['expired']), { queued: 0 }),
    },
    uploads: { cleanupExpired: async () => (calls.push(['cleanup']), { expired: 1, failed: 0 }) },
    mirror: new MemoryMirror(),
    logger: createLogger({ write: () => undefined }),
    ...overrides,
  };
  const boss = new FakeBoss();
  return { boss, deps, calls, failed };
}

describe('registerVideoHandlers', () => {
  it('registers every lane D queue, creates them and schedules the crons', async () => {
    const { boss, deps } = setup();
    await registerVideoHandlers(boss, deps as never);
    expect([...boss.handlers.keys()].sort()).toEqual(
      [
        'caption.generate',
        'image.process',
        'uploads.cleanup',
        'video.encode',
        'video.probe',
        'video.purge',
        'video.rekey',
        'video.thumbnails',
        'videos.purge_deleted',
      ].sort(),
    );
    expect(boss.schedules.map((s) => s.name).sort()).toEqual([
      'uploads.cleanup',
      'videos.purge_deleted',
    ]);
  });

  it('runs a probe job through the pipeline', async () => {
    const { boss, deps, calls } = setup();
    await registerVideoHandlers(boss, deps as never);
    await boss.send('video.probe', { videoId: VID });
    await boss.drain('video.probe');
    expect(calls[0]?.[0]).toBe('probe');
    expect(calls[0]?.[1]).toBe(VID);
  });

  it('runs an image job through the image service', async () => {
    const { boss, deps, calls } = setup();
    await registerVideoHandlers(boss, deps as never);
    await boss.send('image.process', { assetId: VID });
    await boss.drain('image.process');
    expect(calls[0]).toEqual(['image', VID]);
  });

  it('passes the caption mode through', async () => {
    const { boss, deps, calls } = setup();
    await registerVideoHandlers(boss, deps as never);
    await boss.send('caption.generate', { videoId: VID, mode: 'align' });
    await boss.drain('caption.generate');
    expect(calls[0]?.slice(0, 3)).toEqual(['caption', VID, 'align']);
  });

  it('fails the video once when a permanent error ends an encode', async () => {
    const { boss, deps, failed } = setup();
    (deps.pipeline as { encode: unknown }).encode = async () => {
      throw new PermanentJobError('bad file');
    };
    await registerVideoHandlers(boss, { ...deps, classify: undefined } as never);
    await boss.send('video.encode', { videoId: VID });
    await boss.drain('video.encode');
    expect(failed).toHaveLength(1);
    expect(failed[0]?.[0]).toBe(VID);
  });

  describe('staff notices', () => {
    const notifier = () => {
      const sent: string[] = [];
      return {
        sent,
        notifier: {
          encodeDone: async (id: string) => void sent.push(`encodeDone:${id}`),
          encodeFailed: async (id: string, why: string) =>
            void sent.push(`encodeFailed:${id}:${why}`),
          captionsReady: async (id: string) => void sent.push(`captionsReady:${id}`),
          captionsFailed: async (id: string) => void sent.push(`captionsFailed:${id}`),
          posterRecutFailed: async (id: string) => void sent.push(`posterRecutFailed:${id}`),
        },
      };
    };

    it('tells staff when an encode finishes and when captions are ready', async () => {
      const { boss, deps } = setup();
      const { sent, notifier: n } = notifier();
      await registerVideoHandlers(boss, { ...deps, notifier: n } as never);
      await boss.send('video.encode', { videoId: VID });
      await boss.drain('video.encode');
      await boss.send('caption.generate', { videoId: VID, mode: 'transcribe' });
      await boss.drain('caption.generate');
      expect(sent).toEqual([`encodeDone:${VID}`, `captionsReady:${VID}`]);
    });

    it('tells staff once when a job fails for good, and not when it succeeds', async () => {
      const { boss, deps } = setup();
      (deps.pipeline as { encode: unknown }).encode = async () => {
        throw new PermanentJobError('bad file');
      };
      (deps.captions as { generate: unknown }).generate = async () => {
        throw new PermanentJobError('no audio');
      };
      const { sent, notifier: n } = notifier();
      await registerVideoHandlers(boss, { ...deps, notifier: n } as never);
      await boss.send('video.encode', { videoId: VID });
      await boss.drain('video.encode');
      await boss.send('caption.generate', { videoId: VID, mode: 'transcribe' });
      await boss.drain('caption.generate');
      expect(sent).toHaveLength(2);
      expect(sent[0]).toMatch(`encodeFailed:${VID}:`);
      expect(sent[1]).toBe(`captionsFailed:${VID}`);
    });

    it('tells staff when a poster recut fails for good, and stays quiet for any other picture', async () => {
      const { boss, deps } = setup();
      (deps.images as { process: unknown }).process = async () => {
        throw new PermanentJobError('bad picture');
      };
      const marked: string[] = [];
      (deps.images as { failRecut: unknown }).failRecut = async (assetId: string) => {
        marked.push(assetId);
        return assetId === ASSET ? { videoId: VID } : null;
      };
      const { sent, notifier: n } = notifier();
      await registerVideoHandlers(boss, { ...deps, notifier: n } as never);
      await boss.send('image.process', { assetId: ASSET });
      await boss.drain('image.process');
      await boss.send('image.process', { assetId: OTHER });
      await boss.drain('image.process');
      expect(marked).toEqual([ASSET, OTHER]);
      expect(sent).toEqual([`posterRecutFailed:${VID}`]);
    });

    it('does not fail the job when the notice cannot be sent', async () => {
      const { boss, deps, failed } = setup();
      const broken = {
        encodeDone: async () => Promise.reject(new Error('mail down')),
        encodeFailed: async () => Promise.reject(new Error('mail down')),
        captionsReady: async () => Promise.reject(new Error('mail down')),
        captionsFailed: async () => Promise.reject(new Error('mail down')),
        posterRecutFailed: async () => Promise.reject(new Error('mail down')),
      };
      await registerVideoHandlers(boss, { ...deps, notifier: broken } as never);
      await boss.send('video.encode', { videoId: VID });
      await expect(boss.drain('video.encode')).resolves.toBeDefined();
      expect(failed).toHaveLength(0);
    });
  });

  it('makes the cleanup job fail loudly when an abort keeps failing', async () => {
    const { boss, deps } = setup({
      uploads: { cleanupExpired: async () => ({ expired: 0, failed: 2 }) },
    });
    await registerVideoHandlers(boss, deps as never);
    await boss.send('uploads.cleanup', {});
    await expect(boss.drain('uploads.cleanup')).resolves.toBeGreaterThan(0);
  });

  it('runs the daily purge cron and hourly cleanup', async () => {
    const { boss, deps, calls } = setup();
    await registerVideoHandlers(boss, deps as never);
    await boss.send('videos.purge_deleted', {});
    await boss.drain('videos.purge_deleted');
    await boss.send('uploads.cleanup', {});
    await boss.drain('uploads.cleanup');
    expect(calls.map((c) => c[0])).toEqual(['expired', 'cleanup']);
  });
});
