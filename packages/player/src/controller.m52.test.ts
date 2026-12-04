import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlayerController, type PlayerControllerOptions } from './controller';
import { FakeEngine, FakeMedia, FakeNetwork } from './testing/fakes';

const next = { id: 'v2', title: 'Why the Sky Is Blue' };

function setup(opts: Partial<PlayerControllerOptions> = {}) {
  const media = new FakeMedia();
  const engine = new FakeEngine();
  let streak = 0;
  const onNext = vi.fn();
  const c = new PlayerController({
    media,
    engine,
    tokens: { token: 't', masterUrl: 'https://app.test/m.m3u8', refresh: vi.fn() },
    videoId: 'v1',
    profileId: 'p1',
    sink: { save: vi.fn().mockResolvedValue(undefined) },
    network: new FakeNetwork(),
    upNext: next,
    preferences: { autoplayNext: true },
    onNext,
    autoplayStreak: { get: () => streak, set: (n) => (streak = n) },
    ...opts,
  });
  c.start();
  media.setDuration(300);
  media.emit('playing');
  return { c, media, engine, onNext, streak: () => streak };
}

function at(media: FakeMedia, seconds: number) {
  media.currentTime = seconds;
  media.emit('timeupdate');
}

async function stall(media: FakeMedia) {
  media.emit('waiting');
  await vi.advanceTimersByTimeAsync(1_000);
  media.emit('playing');
  await vi.advanceTimersByTimeAsync(2_000);
}

describe('M52-S04 Up next strip window', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('shows in the last 8 seconds and not before', () => {
    const { c, media } = setup();
    at(media, 291);
    expect(c.getState().upNext.tile).toBe(false);
    at(media, 293);
    expect(c.getState().upNext.tile).toBe(true);
  });

  it('ignores a credits marker, the window is always the last 8 seconds', () => {
    const { c, media } = setup({ markers: { credits: { start: 200, end: null } } });
    at(media, 250);
    expect(c.getState().upNext.tile).toBe(false);
  });

  it('Cancel hides the strip, stops autoplay and keeps it cancelled at the end', () => {
    const { c, media, onNext } = setup();
    at(media, 295);
    c.cancelCountdown();
    expect(c.getState().upNext).toMatchObject({ tile: false, cancelled: true });
    at(media, 296);
    expect(c.getState().upNext.tile).toBe(false);
    media.finish();
    expect(c.getState().upNext.countdown).toBeNull();
    expect(onNext).not.toHaveBeenCalled();
  });

  it('plays the next video when the strip ran to the end and was not cancelled', () => {
    const { media, onNext, streak } = setup();
    at(media, 295);
    media.finish();
    expect(onNext).toHaveBeenCalledWith(next);
    expect(streak()).toBe(1);
  });

  it('still starts the old countdown when the end is reached without the strip', async () => {
    const { c, media, onNext } = setup();
    media.finish();
    expect(c.getState().upNext.countdown).toBe(5);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(onNext).toHaveBeenCalled();
  });

  it('replay clears the cancelled state', () => {
    const { c, media } = setup();
    at(media, 295);
    c.cancelCountdown();
    media.finish();
    c.replay();
    expect(c.getState().upNext.cancelled).toBe(false);
  });

  it('shows no strip when there is no next video', () => {
    const { c, media } = setup({ upNext: null });
    at(media, 295);
    expect(c.getState().upNext.tile).toBe(false);
  });
});

describe('M52-S05 notices', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('needs three slow readings in a row before the Data saver tip shows', async () => {
    const { c, media } = setup();
    await stall(media);
    await stall(media);
    expect(c.getState().hint).toBeNull();
    await stall(media);
    expect(c.getState().hint).toMatchObject({ kind: 'data-saver' });
  });

  it('shows the tip at most once per video', async () => {
    const { c, media } = setup();
    for (let i = 0; i < 3; i += 1) await stall(media);
    c.dismissHint();
    for (let i = 0; i < 3; i += 1) await stall(media);
    expect(c.getState().hint).toBeNull();
  });

  it('a tip goes away after 8 seconds', async () => {
    const { c, media } = setup();
    for (let i = 0; i < 3; i += 1) await stall(media);
    expect(c.getState().hint).not.toBeNull();
    // The third reading ended 3 seconds after the tip showed.
    await vi.advanceTimersByTimeAsync(4_900);
    expect(c.getState().hint).not.toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect(c.getState().hint).toBeNull();
  });

  it('an info notice goes after 8 seconds and an error stays until closed', async () => {
    const { c } = setup();
    c.notify('Saved', 'info');
    await vi.advanceTimersByTimeAsync(8_100);
    expect(c.getState().toast).toBeNull();
    c.notify('Broke', 'error');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(c.getState().toast).toMatchObject({ kind: 'error' });
    c.dismissToast();
    expect(c.getState().toast).toBeNull();
  });
});
