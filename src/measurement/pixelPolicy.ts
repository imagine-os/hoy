/**
 * Where and when HOY may run Meta's Pixel. Deny by default. Pure, no imports.
 * Only public website pages without a form that takes personal details; never the app, sign-in or staff routes.
 */
const PAGES = new Set([
  '/', '/site', '/site/about', '/site/classes', '/site/modalities', '/site/schedule', '/site/teachers',
  '/site/plans', '/site/faq',
]);
const CLASS_PAGE = /^\/site\/classes\/[a-z0-9][a-z0-9-]{0,47}$/;

/** `route` is the router's own path (`/site/plans`), not the public one. */
export const routeEligible = (route: string): boolean => PAGES.has(route) || CLASS_PAGE.test(route);
export const isClassRoute = (route: string): boolean => CLASS_PAGE.test(route);

/** Meta reads the whole address, so only ad parameters and a plain anchor may be on it. */
const AD_PARAMS = new Set(['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'utm_id', 'fbclid']);

/** The ad parameters of a query (`?utm_…&fbclid=…`), and nothing else; empty when there are none. */
export function adQuery(search: string): string {
  const kept = new URLSearchParams([...new URLSearchParams(search)].filter(([key]) => AD_PARAMS.has(key))).toString();
  return kept ? `?${kept}` : '';
}

export function addressClean(search: string, hash: string): boolean {
  if (hash && !/^#[A-Za-z0-9_-]*$/.test(hash)) return false;
  for (const key of new URLSearchParams(search).keys()) if (!AD_PARAMS.has(key)) return false;
  return true;
}

/** Meta also sends the referrer: one from this site must be as clean as the address. */
export function referrerClean(referrer: string, origin: string): boolean {
  if (!referrer) return true;
  try {
    const url = new URL(referrer);
    return url.origin !== origin || addressClean(url.search, url.hash);
  } catch { return false; }
}

/**
 * Clerk's session cookies are readable by any script on the page, so a signed-in visitor gets no Pixel.
 * `__client_uat` is `0` when signed out and a timestamp when signed in; either name may carry a suffix.
 */
export function signedIn(cookie: string): boolean {
  return cookie.split(';').some((part) => {
    const [name = '', ...rest] = part.trim().split('=');
    const value = rest.join('=');
    if (/^__session(_.+)?$/.test(name)) return value !== '';
    if (/^__client_uat(_.+)?$/.test(name)) return value !== '' && value !== '0';
    return false;
  });
}
