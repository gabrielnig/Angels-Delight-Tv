import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(__dirname, 'player.css'), 'utf8');

/** Removes every block that opens with the given at-rule prelude, so the rest can be inspected. */
function withoutAtRule(source: string, prelude: RegExp): string {
  let out = source;
  for (;;) {
    const m = prelude.exec(out);
    if (!m) return out;
    let depth = 0;
    let i = out.indexOf('{', m.index);
    const start = m.index;
    for (; i < out.length; i += 1) {
      if (out[i] === '{') depth += 1;
      if (out[i] === '}') {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    out = out.slice(0, start) + out.slice(i + 1);
  }
}

function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  if (!m) throw new Error(`rule ${selector} not found`);
  return m[1]!;
}

function z(selector: string): number {
  const m = /z-index:\s*(-?\d+)/.exec(rule(selector));
  if (!m) throw new Error(`no z-index on ${selector}`);
  return Number(m[1]);
}

describe('seek bar (L4-04, R30, R34)', () => {
  it('has a 44 px hit area from the touch target token', () => {
    expect(rule('.adp-seek')).toMatch(/height:\s*var\(--touch-target\)/);
  });

  it('rests the rail at 5 px and grows it to 8 px with transform only', () => {
    expect(rule('.adp-seek__body')).toMatch(/height:\s*8px/);
    const rail = rule('.adp-seek__rail');
    expect(rail).toMatch(/transform:\s*scaleY\(0\.625\)/);
    expect(rail).toMatch(/transition:\s*transform/);
    expect(rail).not.toMatch(/transition:[^;]*height/);
    expect(css).toMatch(/\.adp-seek\[data-dragging\] \.adp-seek__rail[^{]*\{[^}]*transform:\s*scaleY\(1\)/s);
    expect(css).toMatch(/\.adp-seek:focus-visible \.adp-seek__rail[^{]*\{[^}]*transform:\s*scaleY\(1\)/s);
  });

  it('keeps the thumb inside the rail middle when the rail rests', () => {
    expect(rule('.adp-seek__thumb')).toMatch(/transition:\s*transform/);
  });
});

describe('hover rules (R31)', () => {
  it('has no :hover outside the hover and fine pointer media query', () => {
    const outside = withoutAtRule(css, /@media\s*\(hover:\s*hover\)\s*and\s*\(pointer:\s*fine\)/);
    expect(outside).not.toMatch(/:hover/);
  });

  it('still has hover rules for controls, menu rows and buttons inside the query', () => {
    const inside = /@media\s*\(hover:\s*hover\)\s*and\s*\(pointer:\s*fine\)\s*\{([\s\S]*?)\n\}/.exec(css);
    expect(inside?.[1]).toMatch(/\.adp-ctl:hover/);
    expect(inside?.[1]).toMatch(/\.adp-menu__row:hover/);
    expect(inside?.[1]).toMatch(/\.adp-seek:hover \.adp-seek__rail/);
  });

  it('uses the standard reduce value for reduced motion', () => {
    expect(css).toMatch(/prefers-reduced-motion:\s*reduce/);
    expect(css).not.toMatch(/prefers-reduced-motion:\s*(?!reduce)\S/);
  });
});

describe('motion tokens', () => {
  it('uses no raw millisecond durations outside the reduced motion block', () => {
    const outside = withoutAtRule(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
    expect(outside).not.toMatch(/\b\d+ms\b/);
  });
});

describe('menu borders and tracks (L4-D18)', () => {
  it('does not use the rail token for borders, ring tracks or dividers', () => {
    expect(css).not.toMatch(/(?:border[a-z-]*|stroke):[^;]*--color-player-rail/);
  });

  it('draws the menu surface from the raised surface token', () => {
    expect(rule('.adp-menu')).toMatch(/background:\s*var\(--color-player-surface-raised\)/);
  });
});

describe('control scrim and stacking order (plan 11.2 items 1 and 2)', () => {
  it('holds 0.4 from the bottom to above the rail and eases out, never dimming past 40 percent (M52-S01)', () => {
    const scrim = rule('.adp::after');
    const strengths = [...scrim.matchAll(/bg\) (\d+)%/g)].map((m) => Number(m[1]));
    expect(strengths.length).toBeGreaterThan(0);
    expect(Math.max(...strengths)).toBeLessThanOrEqual(40);
    expect(scrim).toMatch(/58%/);
    expect(scrim).toMatch(/pointer-events:\s*none/);
  });

  it('paints no background on the control bar itself', () => {
    expect(rule('.adp-controls')).not.toMatch(/background/);
  });

  it('keeps the scrim below the skip button, controls and the Up next strip', () => {
    const scrim = z('.adp::after');
    expect(scrim).toBeLessThan(z('.adp-skip'));
    expect(z('.adp-skip')).toBeLessThan(z('.adp-controls'));
    expect(z('.adp-controls')).toBeLessThan(z('.adp-strip--overlay'));
  });

  it('lifts the captions above the scrim while the controls show', () => {
    expect(css).toMatch(/\.adp\[data-controls='visible'\] \.adp-video::-webkit-media-text-track-container/);
  });

  it('gives the top bar its own scrim', () => {
    expect(rule('.adp-top')).toMatch(/linear-gradient\(to bottom/);
  });
});

describe('focus on the picture (L4-D16, R37)', () => {
  it('draws a dark inner ring and a yellow outer ring with a transparent forced colours fallback', () => {
    const block = /\.adp-ctl:focus-visible[^{]*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(block).toMatch(/outline:\s*3px solid var\(--color-focus-ring-dark\)/);
    expect(block).toMatch(/box-shadow:\s*0 0 0 3px var\(--color-player-bg\)/);
    expect(block).toMatch(/outline-offset:\s*3px/);
    expect(css).toMatch(/forced-colors:\s*active[\s\S]*outline-color:\s*(?:Highlight|CanvasText)/);
  });
});

describe('skip button and chapters (M43)', () => {
  it('has a 44 px minimum height, sits 8 px above the seek hit area and fades with opacity only', () => {
    const skip = rule('.adp-skip');
    expect(skip).toMatch(/min-height:\s*var\(--touch-target\)/);
    expect(skip).toMatch(/bottom:\s*7\.375rem/);
    expect(skip).toMatch(/transition:\s*opacity/);
    expect(skip).not.toMatch(/transition:[^;]*(transform|all)/);
  });

  it('uses tokens only', () => {
    expect(rule('.adp-skip')).not.toMatch(/#[0-9a-fA-F]{3,6}|rgb\(/);
  });

  it('takes the bottom control row out of the way while the Up next strip shows', () => {
    expect(css).toMatch(/\.adp\[data-strip\] \.adp-controls__bottom\s*\{[^}]*display:\s*none/s);
  });

  it('gives the chapter label an ellipsis at 24 characters', () => {
    const label = rule('.adp-chapter');
    expect(label).toMatch(/max-width:\s*24ch/);
    expect(label).toMatch(/text-overflow:\s*ellipsis/);
  });

  it('keeps the skip button on the two ring focus list', () => {
    expect(css).toMatch(/\.adp-skip:focus-visible,[\s\S]*?\{[^}]*box-shadow:\s*0 0 0 3px var\(--color-player-bg\)/);
  });
});

describe('settings menu (L4-07)', () => {
  const rule = (selector: string) =>
    new RegExp(`${selector.replace(/[.[\]()]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';

  it('draws the switch from tokens, with the knob moving by transform only', () => {
    const track = rule('.adp-switch');
    expect(track).toContain('var(--color-player-switch-off)');
    expect(rule('.adp-switch[data-on]')).toContain('var(--color-accent)');
    const knob = rule('.adp-switch__knob');
    expect(knob).toMatch(/transition:\s*transform var\(--motion-fast\)/);
    expect(knob).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });

  it('keeps every menu row at the 44 px touch target', () => {
    expect(rule('.adp-menu__row')).toContain('min-height: var(--touch-target)');
  });

  it('keeps a toast inside a narrow column so it cannot overflow at 360 px', () => {
    expect(rule('.adp-toast')).toMatch(/max-width:\s*100%/);
  });
});

describe('slow connection hint and reference line (L4-11)', () => {
  const rule = (selector: string) =>
    new RegExp(`${selector.replace(/[.[\]()]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';

  it('keeps the hint inside a narrow column, in the flow below the picture', () => {
    const hint = rule('.adp-hint');
    expect(hint).toMatch(/max-width:\s*100%/);
    expect(hint).not.toMatch(/position:\s*absolute/);
    expect(hint).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });

  it('draws the reference line small and muted from tokens', () => {
    const ref = rule('.adp-overlay__ref');
    expect(ref).toContain('var(--color-player-muted)');
    expect(ref).toContain('var(--text-caption)');
  });
});

describe('M52 player layout', () => {
  it('has no solid play disc', () => {
    expect(css).not.toMatch(/adp-bigplay/);
  });

  it('puts the notices in the page flow, never absolutely over the picture', () => {
    expect(rule('.adp-toast')).not.toMatch(/position:\s*absolute/);
    expect(rule('.adp-notices')).not.toMatch(/position:\s*absolute/);
  });

  it('gives the seek bar a 44 px touch area and a handle of at least 16 px that is not shrunk at rest', () => {
    expect(rule('.adp-seek')).toMatch(/height:\s*var\(--touch-target\)/);
    const thumb = rule('.adp-seek__thumb');
    expect(Number(/width:\s*(\d+)px/.exec(thumb)?.[1])).toBeGreaterThanOrEqual(16);
    expect(thumb).toMatch(/transform:\s*scale\(1\)/);
  });

  it('keeps the strip under 25 percent of the player height, with no scrolling and 44 px buttons', () => {
    const strip = rule('.adp-strip');
    expect(rule('.adp-strip--overlay')).toMatch(/max-height:\s*25%/);
    expect(strip).toMatch(/overflow:\s*hidden/);
    expect(strip).not.toMatch(/overflow(-y)?:\s*(auto|scroll)/);
    expect(rule('.adp-strip__btn')).toMatch(/min-height:\s*var\(--touch-target\)/);
    expect(rule('.adp-strip__title')).toMatch(/white-space:\s*nowrap/);
  });

  it('puts the strip bottom right in landscape', () => {
    expect(css).toMatch(/@media \(orientation: landscape\)[^{]*\{\s*\.adp-strip--overlay\s*\{[^}]*inset:\s*auto var\(--space-4\) var\(--space-4\) auto/s);
  });

  it('shows the number and no animated ring under reduced motion', () => {
    const block = /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\n\}/.exec(css)?.[0] ?? '';
    expect(block).toMatch(/\.adp-strip__svg\s*\{[^}]*display:\s*none/);
  });

  it('centres the three paused icons with 8 px between them', () => {
    const mid = rule('.adp-controls__mid');
    expect(mid).toMatch(/gap:\s*var\(--space-2\)/);
    expect(rule('.adp-ctl--mid')).toMatch(/min-width:\s*var\(--touch-target\)/);
  });

  it('uses tokens only in the new rules', () => {
    for (const sel of ['.adp-strip', '.adp-nexttile', '.adp-retry', '.adp-controls__mid']) {
      expect(rule(sel)).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    }
  });

  it('tightens the bar at 320 px by shrinking the thumbnail first and keeping 44 px buttons', () => {
    const block = /@media \(max-width: 21rem\)\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
    expect(block).toMatch(/\.adp-strip--bar \.adp-strip__thumb\s*\{[^}]*flex-basis/);
    expect(block).not.toMatch(/min-height/);
  });
});
