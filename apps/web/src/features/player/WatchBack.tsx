import { Icon } from '@ad/ui';
import { msg } from '@ad/shared/messages';

/** Back to the title page as an arrow icon link with a 44 px target and a name (M52-S06 AC3). */
export function WatchBack({ href }: { href: string }) {
  return (
    <a className="watch__back" href={href} aria-label={msg('watch.back')}>
      <Icon name="back" size={24} />
    </a>
  );
}
