/**
 * Meta's Pixel in this document. Once its script is on the page it cannot be removed, so leaving the public pages
 * (or withdrawing consent) reloads the document, and a document that has shown the app never loads it.
 */
type Fbq = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void; queue: unknown[][]; push: Fbq; loaded: boolean; version: string; disablePushState: boolean;
};
declare global { interface Window { fbq?: Fbq; _fbq?: Fbq } }

let pixelId: string | null = null;
let appOpened = false;
let lastRoute: string | null = null;
let ready = false;
let waiting: (() => void) | null = null;

export const pixelLoaded = (): boolean => pixelId !== null;
export const appWasOpened = (): boolean => appOpened;
export const markAppOpened = (): void => { appOpened = true; };

function load(id: string): void {
  const fbq = ((...args: unknown[]) => { if (fbq.callMethod) fbq.callMethod(...args); else fbq.queue.push(args); }) as Fbq;
  fbq.push = fbq;
  fbq.loaded = true;
  fbq.version = '2.0';
  fbq.queue = [];
  // We send each PageView ourselves, after checking the page.
  fbq.disablePushState = true;
  window.fbq = window._fbq = fbq;
  // No automatic events: Meta must not read buttons, forms or page metadata.
  fbq('set', 'autoConfig', false, id);
  fbq('init', id);
  const script = document.createElement('script');
  script.async = true;
  script.src = 'https://connect.facebook.net/en_US/fbevents.js';
  script.onload = () => { ready = true; waiting?.(); waiting = null; };
  document.head.append(script);
  pixelId = id;
}

/**
 * One PageView per page entry, plus a ViewContent on a class page. The caller has checked the page.
 * Meta reads the address when it sends, not when we ask, so nothing is queued before its script has arrived, and the
 * event is dropped if the address or `stillAllowed` has changed by then.
 */
export function trackPage(id: string, route: string, classPage: boolean, stillAllowed: () => boolean): void {
  if (appOpened) return;
  if (!pixelId) load(id);
  const address = window.location.href;
  const send = () => {
    if (appOpened || lastRoute === route || window.location.href !== address || !stillAllowed()) return;
    lastRoute = route;
    window.fbq?.('trackSingle', id, 'PageView');
    // Fixed values. The page address Meta reads still shows which class page it was.
    if (classPage) window.fbq?.('trackSingle', id, 'ViewContent', { content_name: 'Studio class', content_ids: ['studio-class'], content_type: 'product' });
  };
  if (ready) send(); else waiting = send;
}

/** Meta's own cookies, removed when the visitor says no. */
export function clearPixelCookies(): void {
  const parts = window.location.hostname.split('.');
  const domains = ['', ...parts.map((_, i) => `; domain=.${parts.slice(i).join('.')}`)];
  for (const name of ['_fbp', '_fbc']) for (const domain of domains) document.cookie = `${name}=; Max-Age=0; path=/${domain}`;
}
