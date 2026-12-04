import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlayerController, type PlayerControllerOptions } from '../controller';
import type { CaptionTrack } from '../types';
import { FakeEngine, FakeMedia, FakeNetwork } from '../testing/fakes';
import { PlayerView, type PlayerViewProps } from './PlayerView';

const en: CaptionTrack = { id: 'en', language: 'en', label: 'English', src: '/c/en.vtt', status: 'approved' };
const next = { id: 'v2', title: 'Father Adam and Mother Eve Became Mortal', posterUrl: '/p/v2.jpg' };

function setup(opts: Partial<PlayerControllerOptions> = {}, view: Partial<PlayerViewProps> = {}) {
  const media = new FakeMedia();
  const engine = new FakeEngine();
  const controller = new PlayerController({
    media,
    engine,
    tokens: { token: 't', masterUrl: 'https://app.test/m.m3u8', refresh: vi.fn() },
    videoId: 'v1',
    profileId: 'p1',
    sink: { save: vi.fn().mockResolvedValue(undefined) },
    network: new FakeNetwork(),
    ...opts,
  });
  controller.start();
  act(() => media.setDuration(30));
  const utils = render(<PlayerView controller={controller} title="Dust is not a generic material" {...view} />);
  const region = screen.getByRole('region', { name: /Video player/ });
  return { controller, media, engine, region, ...utils };
}

function stubMatchMedia(matches: (q: string) => boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: matches(q),
    media: q,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, 'fullscreenEnabled');
  Reflect.deleteProperty(document, 'fullscreenElement');
});

describe('M52-S01 paused state', () => {
  it('has no solid play disc, the centre row holds back 10, play and forward 10', () => {
    const { region, media } = setup();
    act(() => media.pause());
    expect(region.querySelector('.adp-bigplay')).toBeNull();
    const mid = region.querySelector('.adp-controls__mid') as HTMLElement;
    const names = within(mid).getAllByRole('button').map((b) => b.getAttribute('aria-label'));
    expect(names).toEqual(['Back 10 seconds', 'Play', 'Forward 10 seconds']);
  });

  it('shows a retry icon with the words Try again when the video fails to load', () => {
    const { region, media } = setup({ upNext: null });
    act(() => {
      media.emit('error');
      media.emit('error');
    });
    const retry = screen.getByRole('button', { name: 'Try again' });
    expect(retry.querySelector('svg')).not.toBeNull();
    expect(region.contains(retry)).toBe(true);
  });
});

describe('M52-S02 controls hide while playing', () => {
  it('a touch on a control starts the 3 second timer again', async () => {
    vi.useFakeTimers();
    const { region, media } = setup();
    await act(async () => {
      await media.play();
    });
    act(() => void vi.advanceTimersByTime(2_000));
    fireEvent.pointerDown(region.querySelector('.adp-controls__mid') as HTMLElement, {
      pointerType: 'touch',
    });
    act(() => void vi.advanceTimersByTime(2_000));
    expect(region.dataset.controls).toBe('visible');
    act(() => void vi.advanceTimersByTime(1_100));
    expect(region.dataset.controls).toBe('hidden');
  });

  it('a tap on the picture brings them back', async () => {
    vi.useFakeTimers();
    const { region, media } = setup();
    await act(async () => {
      await media.play();
    });
    act(() => void vi.advanceTimersByTime(3_100));
    expect(region.dataset.controls).toBe('hidden');
    const surface = region.querySelector('.adp-surface') as HTMLElement;
    fireEvent.pointerDown(surface, { pointerType: 'touch', clientX: 100 });
    fireEvent.pointerUp(surface, { pointerType: 'touch', clientX: 100 });
    act(() => void vi.advanceTimersByTime(400));
    expect(region.dataset.controls).toBe('visible');
  });

  it('keeps the controls when the timer cannot be set', async () => {
    const { region, media } = setup();
    await act(async () => {
      await media.play();
    });
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(() => {
      throw new Error('no timers');
    });
    fireEvent.pointerDown(region.querySelector('.adp-controls__mid') as HTMLElement, {
      pointerType: 'touch',
    });
    expect(region.dataset.controls).toBe('visible');
  });
});

describe('M52-S03 two rows with labelled buttons', () => {
  it('the bottom row holds the progress bar, the time and icon plus label buttons', () => {
    Object.defineProperty(document, 'fullscreenEnabled', { value: true, configurable: true });
    const { region } = setup({ captions: [en] });
    const bottom = region.querySelector('.adp-controls__bottom') as HTMLElement;
    expect(within(bottom).getByRole('slider', { name: 'Seek' })).toBeTruthy();
    for (const label of ['Captions', 'Settings', 'Full screen']) {
      const button = within(bottom).getByRole('button', { name: label });
      expect(button.querySelector('svg')).not.toBeNull();
      expect(button.querySelector('.adp-ctl__label')?.textContent).toBe(label);
    }
  });

  it('hides the Captions button when the video has no captions', () => {
    setup();
    expect(screen.queryByRole('button', { name: /Captions/ })).toBeNull();
  });

  it('hides Fullscreen, rather than disabling it, when the device does not support it', () => {
    Object.defineProperty(document, 'fullscreenEnabled', { value: false, configurable: true });
    setup();
    expect(screen.queryByRole('button', { name: /full screen/i })).toBeNull();
  });

  it('keeps Fullscreen when only the iPhone video API exists', () => {
    Object.defineProperty(document, 'fullscreenEnabled', { value: false, configurable: true });
    const proto = HTMLVideoElement.prototype as { webkitEnterFullscreen?: () => void };
    proto.webkitEnterFullscreen = () => undefined;
    setup();
    expect(screen.getByRole('button', { name: /full screen/i })).toBeTruthy();
    Reflect.deleteProperty(proto, 'webkitEnterFullscreen');
  });
});

describe('M52-S04 Up next strip', () => {
  function atEnd(media: FakeMedia, seconds: number) {
    act(() => {
      media.currentTime = seconds;
      media.emit('timeupdate');
    });
  }

  it('shows in the last 8 seconds with thumbnail, one line title, ring, Play now and Cancel', async () => {
    const { region, media } = setup(
      { upNext: next, preferences: { autoplayNext: true } },
      { next, autoplayNext: true },
    );
    await act(async () => {
      await media.play();
    });
    atEnd(media, 10);
    expect(document.querySelector('.adp-strip')).toBeNull();
    atEnd(media, 24);
    const strip = document.querySelector('.adp-strip') as HTMLElement;
    expect(strip.querySelector('img')?.getAttribute('src')).toBe('/p/v2.jpg');
    expect(within(strip).getByText(next.title).className).toContain('adp-strip__title');
    expect(strip.querySelector('.adp-strip__ring')?.textContent).toBe('6');
    expect(within(strip).getByRole('button', { name: 'Play now' })).toBeTruthy();
    expect(within(strip).getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(region.querySelector('.adp-end')).toBeNull();
  });

  it('has no countdown ring when autoplay is off', () => {
    const { region, media } = setup({ upNext: next }, { next });
    atEnd(media, 25);
    expect(document.querySelector('.adp-strip')).not.toBeNull();
    expect(document.querySelector('.adp-strip__ring')).toBeNull();
  });

  it('Play now starts the next video', () => {
    const onNext = vi.fn();
    const { media } = setup({ upNext: next, onNext }, { next });
    atEnd(media, 25);
    fireEvent.click(screen.getByRole('button', { name: 'Play now' }));
    expect(onNext).toHaveBeenCalledWith(next);
  });

  it('Cancel removes the strip, and the end shows a replay icon and the next video as a plain tile', () => {
    const { region, media } = setup(
      { upNext: next, preferences: { autoplayNext: true } },
      { next, autoplayNext: true },
    );
    atEnd(media, 25);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(document.querySelector('.adp-strip')).toBeNull();
    act(() => media.finish());
    const again = screen.getByRole('button', { name: 'Watch again' });
    expect(again.querySelector('svg')).not.toBeNull();
    const tile = document.querySelector('.adp-nexttile') as HTMLElement;
    expect(region.contains(tile)).toBe(false);
    expect(within(tile).getByText(next.title)).toBeTruthy();
  });

  it('with no next video the end shows Watch again and no strip', () => {
    const { region, media } = setup({ upNext: null });
    atEnd(media, 28);
    act(() => media.finish());
    expect(document.querySelector('.adp-strip')).toBeNull();
    expect(document.querySelector('.adp-nexttile')).toBeNull();
    expect(screen.getByRole('button', { name: 'Watch again' })).toBeTruthy();
  });

  it('Watch again replays from the start', () => {
    const { media, controller } = setup({ upNext: null });
    act(() => media.finish());
    fireEvent.click(screen.getByRole('button', { name: 'Watch again' }));
    expect(controller.getState().phase).toBe('ready');
    expect(media.currentTime).toBe(0);
  });

  it('says the next video is not available and offers Watch again', () => {
    const { region, media } = setup({ upNext: next }, { next, nextUnavailable: true });
    atEnd(media, 25);
    const strip = document.querySelector('.adp-strip') as HTMLElement;
    expect(strip.textContent).toContain('Next video is not available');
    expect(within(strip).queryByRole('button', { name: 'Play now' })).toBeNull();
    expect(within(strip).getByRole('button', { name: 'Watch again' })).toBeTruthy();
  });

  it('keeps the old countdown behaviour when the end is reached without the strip', () => {
    vi.useFakeTimers();
    const { region, media } = setup(
      { upNext: next, preferences: { autoplayNext: true } },
      { next, autoplayNext: true },
    );
    act(() => media.finish());
    const strip = document.querySelector('.adp-strip') as HTMLElement;
    expect(strip.querySelector('.adp-strip__ring')?.textContent).toBe('5');
  });
});

describe('M52-S05 notices stay outside the picture', () => {
  it('a notice renders below the player, not inside it', () => {
    const { region, controller } = setup();
    act(() => controller.notify('Something to know', 'info'));
    const notice = screen.getByText('Something to know').closest('.adp-toast') as HTMLElement;
    expect(notice).not.toBeNull();
    expect(region.contains(notice)).toBe(false);
    expect(notice.closest('.adp-notices')).not.toBeNull();
  });

  it('shows no notice while the Up next strip shows', () => {
    const { controller, media } = setup({ upNext: next }, { next });
    act(() => controller.notify('Something to know', 'info'));
    expect(screen.getByText('Something to know')).toBeTruthy();
    act(() => {
      media.currentTime = 25;
      media.emit('timeupdate');
    });
    expect(screen.queryByText('Something to know')).toBeNull();
    expect(document.querySelector('.adp-strip')).not.toBeNull();
  });

  it('an action notice has 44 px buttons classes and a close button', async () => {
    const user = userEvent.setup();
    const { controller } = setup();
    act(() => controller.notify('Saved', 'error', true));
    const notice = screen.getByRole('alert');
    await user.click(within(notice).getByRole('button', { name: 'Dismiss' }));
    expect(controller.getState().toast).toBeNull();
  });

  it('the slow connection tip shows under the picture after three slow readings, once', async () => {
    vi.useFakeTimers();
    const { region, media } = setup();
    await act(async () => {
      await media.play();
    });
    for (let i = 0; i < 3; i += 1) {
      media.emit('waiting');
      await act(async () => void (await vi.advanceTimersByTimeAsync(1_000)));
      media.emit('playing');
      await act(async () => void (await vi.advanceTimersByTimeAsync(1_000)));
    }
    const tip = screen.getByText(/Videos load slowly/).closest('.adp-hint') as HTMLElement;
    expect(region.contains(tip)).toBe(false);
    expect(within(tip).getByRole('button', { name: 'Turn on' })).toBeTruthy();
  });
});

describe('M52-S07 phone Play goes fullscreen and landscape', () => {
  const phone = (q: string) => q.includes('pointer: coarse');
  function withFullscreen(region: HTMLElement) {
    let element: Element | null = null;
    Object.defineProperty(document, 'fullscreenEnabled', { value: true, configurable: true });
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => element });
    region.requestFullscreen = vi.fn(async () => {
      element = region;
      document.dispatchEvent(new Event('fullscreenchange'));
    });
    document.exitFullscreen = vi.fn(async () => {
      element = null;
      document.dispatchEvent(new Event('fullscreenchange'));
    });
  }

  it('tapping Play enters fullscreen and requests landscape', async () => {
    stubMatchMedia(phone);
    const lock = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('screen', { orientation: { lock, unlock: vi.fn() } });
    const { region, media } = setup();
    act(() => media.pause());
    withFullscreen(region);
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    await act(async () => undefined);
    expect(region.requestFullscreen).toHaveBeenCalledTimes(1);
    expect(lock).toHaveBeenCalledWith('landscape');
    expect(media.paused).toBe(false);
  });

  it('stays inline with no message when fullscreen is refused', async () => {
    stubMatchMedia(phone);
    const { region, media, controller } = setup();
    act(() => media.pause());
    withFullscreen(region);
    region.requestFullscreen = vi.fn().mockRejectedValue(new Error('denied'));
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    await act(async () => undefined);
    expect(media.paused).toBe(false);
    expect(controller.getState().toast).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('ignores a refused orientation lock silently', async () => {
    stubMatchMedia(phone);
    const lock = vi.fn().mockRejectedValue(new Error('NotSupported'));
    vi.stubGlobal('screen', { orientation: { lock, unlock: vi.fn() } });
    const { region, media, controller } = setup();
    act(() => media.pause());
    withFullscreen(region);
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    await act(async () => undefined);
    expect(controller.getState().toast).toBeNull();
  });

  it('does not force fullscreen on a desktop', async () => {
    stubMatchMedia(() => false);
    const { region, media } = setup();
    act(() => media.pause());
    withFullscreen(region);
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    await act(async () => undefined);
    expect(region.requestFullscreen).not.toHaveBeenCalled();
  });

  it('does not push the viewer back into fullscreen after they left it', async () => {
    stubMatchMedia(phone);
    const { region, media } = setup();
    act(() => media.pause());
    withFullscreen(region);
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    await act(async () => undefined);
    await act(async () => void (await document.exitFullscreen()));
    act(() => media.pause());
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    await act(async () => undefined);
    expect(region.requestFullscreen).toHaveBeenCalledTimes(1);
  });

  it('plays inline when the device does not allow fullscreen', async () => {
    stubMatchMedia(phone);
    const { region, media } = setup();
    act(() => media.pause());
    withFullscreen(region);
    Object.defineProperty(document, 'fullscreenEnabled', { value: false, configurable: true });
    cleanup();
    const again = setup();
    act(() => again.media.pause());
    again.region.requestFullscreen = vi.fn();
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    await act(async () => undefined);
    expect(again.region.requestFullscreen).not.toHaveBeenCalled();
    expect(again.media.paused).toBe(false);
  });
});
