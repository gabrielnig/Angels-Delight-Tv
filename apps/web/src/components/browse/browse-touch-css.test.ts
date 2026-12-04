import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(__dirname, 'browse-controls.css'), 'utf8');
const touch = css.slice(css.indexOf('@media (pointer: coarse)'));

describe('touch Browse styles (M52-S10)', () => {
  it('swaps the bar for the Filter row, hides arrows and fades, keeps a solid sticky row', () => {
    expect(touch).toMatch(/\.web-browse-touch \{\s*display: block/);
    expect(touch).toMatch(/\.web-browse-bar \{\s*display: none/);
    expect(touch).toMatch(/\.web-rail__arrow,\s*\.web-rail__fade \{\s*display: none/);
    expect(touch).toMatch(/\.web-browse-stack \{[^}]*background: var\(--color-bg\)/);
  });

  it('keeps Filter and chips at 44 px with tokens only', () => {
    expect(css).toMatch(/\.web-filter__chip,[\s\S]*?min-height: var\(--touch-target\)/);
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
  });
});
