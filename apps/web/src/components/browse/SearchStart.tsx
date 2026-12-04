import { Icon } from '@ad/ui';
import { msg } from '@ad/shared/messages';
import type { VideoSummary } from '../../lib/data';
import { SubjectChips, type SubjectChip } from './SearchNotes';
import './search-notes.css';

/** Most popular titles shown on the empty Search page (M52-S15). */
const POPULAR_SHOWN = 3;

/**
 * The empty Search page: category chips and up to three popular titles. A site with neither shows the search box
 * alone, so this renders nothing then (M52-S15).
 */
export function SearchStart({
  categories,
  popular,
}: {
  categories: SubjectChip[];
  popular: VideoSummary[];
}) {
  const titles = popular.slice(0, POPULAR_SHOWN);
  if (categories.length === 0 && titles.length === 0) return null;
  return (
    <div className="search-start">
      {categories.length > 0 ? (
        <section className="search-start__section">
          <h2 className="search-start__heading">{msg('search.start.categories')}</h2>
          <SubjectChips subjects={categories} />
        </section>
      ) : null}
      {titles.length > 0 ? (
        <section className="search-start__section">
          <h2 className="search-start__heading">{msg('search.start.popular')}</h2>
          <ul className="search-start__list">
            {titles.map((item) => (
              <li key={item.id}>
                <a className="search-start__item" href={`/title/${item.slug}`}>
                  <span className="search-start__thumb" aria-hidden="true">
                    {item.thumbnail ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={item.thumbnail.src} alt="" loading="lazy" />
                    ) : (
                      <Icon name="play" size={24} filled />
                    )}
                  </span>
                  <span className="search-start__title">{item.title}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
