// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ActionButton } from './ActionButton';

describe('ActionButton (M52-S12)', () => {
  it('shows an icon and a visible word, and passes state through', () => {
    render(<ActionButton icon="plus" label="My List" aria-pressed={false} />);
    const b = screen.getByRole('button', { name: 'My List' });
    expect(b).toHaveAttribute('aria-pressed', 'false');
    expect(b.querySelector('svg')).not.toBeNull();
    expect(b.textContent).toBe('My List');
  });

  it('has a borderless 44 px rule', () => {
    const css = readFileSync(join(__dirname, '../components.css'), 'utf8');
    const rule = css.slice(css.indexOf('.ad-action {'), css.indexOf('}', css.indexOf('.ad-action {')));
    expect(rule).toContain('min-height: var(--touch-target)');
    expect(rule).toContain('border: 0');
  });
});
