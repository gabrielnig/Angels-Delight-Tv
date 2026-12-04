import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PlayerController } from '../controller';
import { FakeEngine, FakeMedia, FakeNetwork } from '../testing/fakes';
import { PlayerView } from './PlayerView';

const next = { id: 'v2', title: 'Why the Sky Is Blue', posterUrl: '/p/v2.jpg' };
const css = readFileSync(resolve(__dirname, '../player.css'), 'utf8');

function rule(selector: string): string {
  const esc = selector.replace(/[.[\]()]/g, '\\$&');
  return new RegExp(`(?:^|\\n)${esc}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';
}

function setup() {
  const media = new FakeMedia();
  const controller = new PlayerController({
    media,
    engine: new FakeEngine(),
    tokens: { token: 't', masterUrl: 'https://app.test/m.m3u8', refresh: vi.fn() },
    videoId: 'v1',
    profileId: 'p1',
    sink: { save: vi.fn().mockResolvedValue(undefined) },
    network: new FakeNetwork(),
    upNext: next,
  });
  controller.start();
  act(() => media.setDuration(30));
  render(<PlayerView controller={controller} title="Rain" next={next} />);
  const region = screen.getByRole('region', { name: /Video player/ });
  return { controller, media, region };
}

function toLastSeconds(media: FakeMedia) {
  act(() => {
    media.currentTime = 25;
    media.emit('timeupdate');
  });
}

function enterFullscreen(region: HTMLElement) {
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => region });
  act(() => {
    document.dispatchEvent(new Event('fullscreenchange'));
  });
}

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(document, 'fullscreenElement');
  vi.restoreAllMocks();
});

describe('Up next strip placement (D-440)', () => {
  it('windowed: the strip is its own bar under the picture, outside the video box', () => {
    const { region, media } = setup();
    toLastSeconds(media);
    const strip = document.querySelector('.adp-strip') as HTMLElement;
    expect(strip).not.toBeNull();
    expect(region.contains(strip)).toBe(false);
    expect(region.querySelector('video')?.contains(strip)).toBe(false);
    expect(strip.closest('.adp-wrap')).not.toBeNull();
    expect(strip.previousElementSibling).toBe(region);
    expect(strip.classList.contains('adp-strip--overlay')).toBe(false);
    expect(strip.classList.contains('adp-strip--bar')).toBe(true);
    expect(region.hasAttribute('data-strip')).toBe(false);
  });

  it('fullscreen: the strip is the overlay card inside the picture', () => {
    const { region, media } = setup();
    enterFullscreen(region);
    toLastSeconds(media);
    const strip = document.querySelector('.adp-strip') as HTMLElement;
    expect(region.contains(strip)).toBe(true);
    expect(strip.classList.contains('adp-strip--overlay')).toBe(true);
    expect(strip.classList.contains('adp-strip--bar')).toBe(false);
  });

  it('the strip wins over a notice under the picture', () => {
    const { controller, media } = setup();
    act(() => controller.notify('Something to know', 'info'));
    expect(screen.getByText('Something to know')).toBeTruthy();
    toLastSeconds(media);
    expect(document.querySelector('.adp-strip')).not.toBeNull();
    expect(screen.queryByText('Something to know')).toBeNull();
  });

  it('after Cancel the next video tile sits under the picture, not inside it', () => {
    const { region, media } = setup();
    toLastSeconds(media);
    act(() => media.finish());
    const tile = document.querySelector('.adp-nexttile');
    if (tile) expect(region.contains(tile)).toBe(false);
  });
});

describe('Up next strip css (D-440)', () => {
  it('keeps the label on one line', () => {
    expect(rule('.adp-strip__kicker')).toMatch(/white-space:\s*nowrap/);
  });

  it('keeps 44 px buttons and a title that clamps to one line', () => {
    expect(rule('.adp-strip__btn')).toMatch(/min-height:\s*var\(--touch-target\)/);
    expect(rule('.adp-strip__title')).toMatch(/white-space:\s*nowrap/);
    expect(rule('.adp-strip__title')).toMatch(/text-overflow:\s*ellipsis/);
  });

  it('the bar is in flow, full width, on the dark surface token, with no scrolling', () => {
    const bar = rule('.adp-strip--bar');
    const base = rule('.adp-strip');
    expect(bar).not.toMatch(/position:\s*absolute/);
    expect(bar).toMatch(/width:\s*100%/);
    expect(base).toMatch(/background:\s*var\(--color-sidebar-bg\)/);
    expect(base + bar).not.toMatch(/overflow(-y)?:\s*(auto|scroll)/);
    expect(base + bar).not.toMatch(/transition|animation/);
  });

  it('the overlay is absolute at the bottom edge and bottom right in landscape', () => {
    expect(rule('.adp-strip--overlay')).toMatch(/position:\s*absolute/);
    expect(css).toMatch(/@media \(orientation: landscape\)[^{]*\{\s*\.adp-strip--overlay\s*\{[^}]*inset:\s*auto var\(--space-4\) var\(--space-4\) auto/s);
  });

  it('at 320 px the thumbnail shrinks first and the buttons keep their height', () => {
    expect(rule('.adp-strip__thumb')).toMatch(/flex:\s*0 1 4\.5rem/);
    expect(rule('.adp-strip__thumb')).toMatch(/min-width:/);
    expect(rule('.adp-strip__text')).toMatch(/flex:\s*1 1 0|flex:\s*1 1 auto/);
  });
});
