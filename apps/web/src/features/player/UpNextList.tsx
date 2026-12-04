import { Icon } from '@ad/ui';
import type { UpNextTileData } from '@/lib/data/playback';

/** Up next rows: 16 by 9 picture, a two line title and the length, on the card colour (M52-S06). */
export function UpNextList({ tiles }: { tiles: UpNextTileData[] }) {
  if (tiles.length === 0) return null;
  return (
    <aside className="watch__upnext" aria-labelledby="watch-upnext-title">
      <h2 id="watch-upnext-title" className="watch__upnext-title">
        Up next
      </h2>
      <ul className="watch__tiles">
        {tiles.map((t) => (
          <li key={t.id}>
            <a
              className="watch__tile"
              href={t.href}
              aria-label={t.durationLabel ? `${t.title}, ${t.durationLabel}` : t.title}
            >
              <span
                className={`watch__tile-thumb${t.thumbnail ? '' : ' watch__tile-thumb--empty'}`}
                aria-hidden="true"
              >
                {t.thumbnail ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={t.thumbnail} alt="" loading="lazy" />
                ) : (
                  <Icon name="play" size={24} filled />
                )}
              </span>
              <span className="watch__tile-text" aria-hidden="true">
                <span className="watch__tile-title">{t.title}</span>
                {t.durationLabel ? (
                  <span className="watch__tile-length">{t.durationLabel}</span>
                ) : null}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </aside>
  );
}
