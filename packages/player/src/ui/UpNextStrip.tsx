import { usePlayerT } from '../t';
import type { UpNextItem } from '../types';
import { PlayIcon, ReplayIcon } from './icons';

export interface UpNextStripProps {
  item: UpNextItem;
  /** Seconds left on the countdown. Null when autoplay is off, so there is no ring. */
  seconds: number | null;
  /** The next video could not be loaded: say so and offer Watch again. */
  unavailable?: boolean;
  /** bar: its own row under the picture (windowed). overlay: a card on the picture (fullscreen). */
  variant?: 'bar' | 'overlay';
  onPlay(): void;
  onCancel(): void;
  onReplay(): void;
}

/** Up next strip for the last 8 seconds (M52-S04, D-440). It never scrolls. Under the picture when windowed, an overlay card in fullscreen. */
export function UpNextStrip({
  item,
  seconds,
  unavailable,
  variant = 'bar',
  onPlay,
  onCancel,
  onReplay,
}: UpNextStripProps) {
  const msg = usePlayerT();
  const cls = `adp-strip adp-strip--${variant}`;
  if (unavailable) {
    return (
      <section className={cls} aria-label={msg('player.end.upNext')}>
        <p className="adp-strip__title adp-strip__title--solo">
          {msg('player.upNext.notAvailable')}
        </p>
        <button type="button" className="adp-btn adp-btn--ghost adp-strip__btn" onClick={onReplay}>
          <ReplayIcon size={18} />
          {msg('player.end.watchAgain')}
        </button>
      </section>
    );
  }
  return (
    <section className={cls} aria-label={msg('player.end.upNext')}>
      {item.posterUrl ? (
        <img className="adp-strip__thumb" src={item.posterUrl} alt="" />
      ) : (
        <span className="adp-strip__thumb" aria-hidden="true" />
      )}
      <p className="adp-strip__text">
        <span className="adp-strip__kicker">{msg('player.end.upNext')}</span>
        <span className="adp-strip__title">{item.title}</span>
      </p>
      {seconds !== null ? (
        <span className="adp-strip__ringwrap" aria-hidden="true">
          <svg className="adp-strip__svg" viewBox="0 0 40 40" focusable="false">
            <circle cx="20" cy="20" r="17" className="adp-ring__rail" />
            <circle
              cx="20"
              cy="20"
              r="17"
              className="adp-ring__fill"
              strokeDasharray={2 * Math.PI * 17}
              strokeDashoffset={
                2 * Math.PI * 17 * (1 - Math.min(1, seconds / Math.max(8, seconds)))
              }
            />
          </svg>
          <span className="adp-strip__ring">{seconds}</span>
        </span>
      ) : null}
      <button type="button" className="adp-btn adp-btn--primary adp-strip__btn" onClick={onPlay}>
        <PlayIcon size={16} />
        {msg('player.end.playNow')}
      </button>
      <button type="button" className="adp-btn adp-btn--ghost adp-strip__btn" onClick={onCancel}>
        {msg('player.end.cancel')}
      </button>
    </section>
  );
}

/** Under the picture after the end or a Cancel: the next video as a plain tile (M52-S04 AC3). */
export function NextTile({ item, onPlay }: { item: UpNextItem; onPlay(): void }) {
  const msg = usePlayerT();
  return (
    <button type="button" className="adp-nexttile" onClick={onPlay}>
      {item.posterUrl ? (
        <img className="adp-nexttile__thumb" src={item.posterUrl} alt="" />
      ) : (
        <span className="adp-nexttile__thumb" aria-hidden="true" />
      )}
      <span className="adp-nexttile__text">
        <span className="adp-nexttile__kicker">{msg('player.upNext.kicker')}</span>
        <span className="adp-nexttile__title">{item.title}</span>
      </span>
    </button>
  );
}
