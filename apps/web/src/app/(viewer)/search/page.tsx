import { ErrorState } from '@ad/ui';
import { RateLimited } from '@ad/shared';
import { SlowDownRefresh } from '../../../components/browse/SlowDown';
import { NoResults } from '../../../components/browse/NoResults';
import { AppShell } from '../../../components/Shell';
import { SearchGrid } from '../../../components/browse/BoundGrids';
import { SearchNotes } from '../../../components/browse/SearchNotes';
import { SearchStart } from '../../../components/browse/SearchStart';
import { SearchScreen } from '../../../components/browse/SearchScreen';
import { getCatalog, getLibrary } from '../../../lib/data';
import { getViewerOrGuest } from '../../../lib/session';
import { pageMetadata } from '../../../server/seo/site-meta';

export async function generateMetadata() {
  return pageMetadata({ kind: 'private', path: '/search', title: 'Search', follow: true });
}

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; exact?: string }>;
}) {
  const params = await searchParams;
  const q = (params.q ?? '').trim().slice(0, 100);
  const exact = params.exact === '1';
  const { ctx } = await getViewerOrGuest('/search');
  let body;
  if (!q) {
    // A failure here leaves the search box alone (M52-S15 error).
    const [popular, categories] = await Promise.all([
      getCatalog()
        .popular(ctx)
        .catch(() => []),
      getCatalog()
        .categories(ctx)
        .catch(() => []),
    ]);
    body = (
      <SearchStart
        categories={categories.map((c) => ({ slug: c.slug, name: c.name }))}
        popular={popular}
      />
    );
  } else {
    try {
      const [page, inList] = await Promise.all([
        getCatalog().search(ctx, q, undefined, { exact }),
        getLibrary().myListIds(ctx),
      ]);
      body =
        page.items.length === 0 ? (
          <NoResults
            query={q}
            inList={inList}
            didYouMean={page.didYouMean}
            subjects={await getCatalog()
              .categories(ctx)
              .then((all) => all.slice(0, 6))
              .catch(() => [])}
            popular={await getCatalog()
              .popular(ctx)
              .catch(() => [])}
          />
        ) : (
          <>
            <SearchNotes
              query={q}
              showingFor={page.showingFor ?? null}
              didYouMean={page.didYouMean ?? null}
              subjects={page.subjects ?? []}
            />
            <SearchGrid
              key={q}
              q={q}
              initialItems={page.items}
              total={page.total}
              nextCursor={page.nextCursor}
              inList={inList}
            />
          </>
        );
    } catch (error) {
      body =
        error instanceof RateLimited ? (
          <SlowDownRefresh seconds={error.retryAfterSeconds} />
        ) : (
          <ErrorState
            variant="inline"
            title="Search is not working right now"
            description="Try again in a moment."
          />
        );
    }
  }
  return (
    <AppShell>
      <div className="web-page">
        <h1 className="web-page__title">Search</h1>
        <SearchScreen initialValue={q} />
        {body}
      </div>
    </AppShell>
  );
}
