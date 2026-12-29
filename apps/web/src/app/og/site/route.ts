import { siteCardHandler } from '../../../server/seo/og-data';

export const dynamic = 'force-dynamic';

/** `/og/site`: the platform share card, the published logo on white. Used by every page without a picture of its own. */
export const GET = siteCardHandler;
