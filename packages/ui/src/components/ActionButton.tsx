'use client';

import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cx } from './cx';
import { Icon, type IconName } from './Icon';

export interface ActionButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  icon: IconName;
  label: string;
}

/** Borderless icon over a word, at least 44 px tall. State is shown by the icon and the word (M52-S12). */
export const ActionButton = forwardRef<HTMLButtonElement, ActionButtonProps>(function ActionButton(
  { icon, label, className, type = 'button', ...rest },
  ref,
) {
  return (
    <button {...rest} ref={ref} type={type} className={cx('ad-action', className)}>
      <Icon name={icon} size={24} />
      <span className="ad-action__label">{label}</span>
    </button>
  );
});
