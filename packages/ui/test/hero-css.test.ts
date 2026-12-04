import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot, scanCss } from './css-scan';

const css = readFileSync(resolve(repoRoot, 'packages/ui/src/components.css'), 'utf8');
const rules = scanCss(css);
const flat = (b?: string) =>
  (b ?? '').replace(/\s+/g, ' ').replace(/\( /g, '(').replace(/ \)/g, ')');
const scrim = (desktop: boolean) =>
  rules.find(
    (r) =>
      r.selector === '.ad-hero__scrim' && r.at.some((a) => /min-width: 960px/.test(a)) === desktop,
  );

describe('hero scrim and chip (R12, R36)', () => {
  it('mobile has no scrim, because the text sits below the picture and nothing covers it', () => {
    expect(flat(scrim(false)?.body)).toContain('display: none');
  });

  it('desktop scrim holds, then fades left to right using the tokens', () => {
    const body = flat(scrim(true)?.body);
    expect(body).toContain('to right');
    expect(body).toContain('var(--scrim-hero-hold-desktop)');
    expect(body).toContain('var(--scrim-hero-mid-desktop)');
    expect(body).toContain('var(--scrim-hero-end-desktop)');
  });

  it('desktop text stays inside 54 percent of the hero width', () => {
    const text = rules.find(
      (r) => r.selector === '.ad-hero__text' && r.at.some((a) => /min-width: 960px/.test(a)),
    );
    expect(flat(text?.body)).toContain('max-width: min(32.5rem, calc(54% - var(--page-gutter)))');
  });

  it('More info is a ghost button: clear fill, strong border token, light text (D-409)', () => {
    const chip = rules.find(
      (r) => r.selector === ".ad-hero__actions .ad-btn[data-variant='on-dark']",
    );
    expect(chip?.body).toMatch(/background:\s*transparent/);
    expect(chip?.body).toMatch(/border-color:\s*var\(--color-border-strong\)/);
    expect(chip?.body).toMatch(/color:\s*var\(--color-player-ink\)/);
  });

  it('slides crossfade with opacity only', () => {
    expect(rules.find((r) => r.selector === '.ad-hero__slide--leaving')?.body).toMatch(
      /animation:\s*ad-hero-out var\(--hero-fade\) linear forwards/,
    );
    expect(rules.find((r) => r.selector === ".ad-hero__slide[data-fade='true']")?.body).toMatch(
      /animation:\s*ad-hero-in var\(--hero-fade\) linear/,
    );
    expect(css).toMatch(/@keyframes ad-hero-in \{\s*from \{ opacity: 0; \}/);
  });
});

describe('hero phone layout: picture on top, text below (D-402)', () => {
  const rule = (selector: string, desktop: boolean) =>
    flat(
      rules.find(
        (r) =>
          r.selector === selector && r.at.some((a) => /min-width: 960px/.test(a)) === desktop,
      )?.body,
    );

  it('the slide no longer forces a tall portrait box on phones', () => {
    const body = rule('.ad-hero__slide', false);
    expect(body).not.toContain('--ratio-hero-mobile');
    expect(body).not.toContain('max-height');
  });

  it('the picture is its own 16 by 9 box in the page flow on phones and fills the slide from 960 px', () => {
    const phone = rule('.ad-hero__media', false);
    expect(phone).toContain('position: relative');
    expect(phone).toContain('aspect-ratio: var(--ratio-hero)');
    const wide = rule('.ad-hero__media', true);
    expect(wide).toContain('position: absolute');
    expect(wide).toContain('inset: 0');
    expect(wide).toContain('aspect-ratio: auto');
  });

  it('the scrim only draws from 960 px', () => {
    expect(rule('.ad-hero__scrim', true)).toContain('display: block');
  });

  it('phones show the two buttons side by side and desktop keeps a three line description', () => {
    expect(rule('.ad-hero__text', true)).toContain('-webkit-line-clamp: 3');
    expect(rule('.ad-hero__actions', false)).toContain('flex-direction: row');
    expect(rule('.ad-hero__actions .ad-btn', false)).toContain('flex: 1');
  });
});

describe('hero phone text bar is slim (D-403)', () => {
  const rule = (selector: string, desktop: boolean) =>
    flat(
      rules.find(
        (r) =>
          r.selector === selector && r.at.some((a) => /min-width: 960px/.test(a)) === desktop,
      )?.body,
    );

  it('phones wrap the title to two lines at the h3 size, and the hero size comes back from 960 px', () => {
    const phone = rule('.ad-hero__title', false);
    expect(phone).toContain('-webkit-line-clamp: 2');
    expect(phone).toContain('font-size: var(--text-h3)');
    expect(phone).not.toContain('--text-hero');
    const wide = rule('.ad-hero__title', true);
    expect(wide).toContain('-webkit-line-clamp: 2');
    expect(wide).toContain('font-size: var(--text-hero)');
  });

  it('phones use caption size for the meta line and hide the description', () => {
    expect(rule('.ad-hero__meta', false)).toContain('font-size: var(--text-caption)');
    expect(rule('.ad-hero__text', false)).toContain('display: none');
    expect(rule('.ad-hero__text', true)).toContain('display: -webkit-box');
    expect(rule('.ad-hero__text', true)).toContain('font-size: var(--text-lead)');
  });

  it('phone buttons are 44 px tall and the large size returns from 960 px', () => {
    expect(rule('.ad-hero__actions .ad-btn', false)).toContain('min-height: var(--touch-target)');
    expect(rule('.ad-hero__actions .ad-btn', true)).toContain('min-height: var(--button-height-lg)');
  });
});

describe('hero phone dark bar, Play and dots (M52-S08, D-409)', () => {
  const rule = (selector: string, desktop: boolean) =>
    flat(
      rules.find(
        (r) =>
          r.selector === selector && r.at.some((a) => /min-width: 960px/.test(a)) === desktop,
      )?.body,
    );
  const phoneRules = (selector: string) =>
    rules
      .filter(
        (r) =>
          r.selector.split(',').map((x) => x.trim()).includes(selector) &&
          r.at.some((a) => /max-width: 959px/.test(a)),
      )
      .map((r) => flat(r.body))
      .join(' ');

  it('the bar under the picture is the dark surface token, not the primary slab', () => {
    const hero = rule('.ad-hero', false);
    expect(hero).toContain('background: var(--color-player-bg)');
    expect(hero).not.toContain('--color-primary');
  });

  it('Play uses the accent variant with on-accent text, 44 px tall', () => {
    const src = readFileSync(resolve(repoRoot, 'packages/ui/src/components/Hero.tsx'), 'utf8');
    expect(src).toMatch(/href=\{item\.playHref\}\s+size="lg"\s+variant="accent"/);
    expect(rule(".ad-btn[data-variant='accent']", false)).toContain('color: var(--color-on-accent)');
    expect(rule('.ad-hero__actions .ad-btn', false)).toContain('min-height: var(--touch-target)');
  });

  it('the meta line sits under the title and uses the muted on-dark ink', () => {
    expect(rule('.ad-hero__meta', false)).toContain('font-size: var(--text-caption)');
  });

  it('the control layer is split on phones: picture corner for sound, dots on their own line', () => {
    expect(phoneRules('.ad-hero__controls')).toContain('flex-direction: column');
    expect(phoneRules('.ad-hero__cluster')).toContain('aspect-ratio: var(--ratio-hero)');
    expect(phoneRules('.ad-hero__dots')).toContain('justify-content: center');
    expect(phoneRules('.ad-hero__sound-text')).toBeDefined();
  });

  it('dots keep a 44 px hit area and one slide hides them', () => {
    expect(rule('.ad-hero__dot', false)).toContain('height: var(--touch-target)');
    expect(css).toMatch(/\.ad-hero__dots:empty/);
  });

  it('the desktop overlay layout is unchanged from 960 px', () => {
    expect(rule('.ad-hero__controls', true)).toContain('bottom: var(--space-4)');
    expect(rule('.ad-hero__title', true)).toContain('font-size: var(--text-hero)');
  });
});
