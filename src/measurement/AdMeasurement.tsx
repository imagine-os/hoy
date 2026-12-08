import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useI18n } from '../i18n/I18nProvider';
import { loadAppConfig } from '../auth/appConfig';
import { PRODUCTION_BUILD } from '../config/launch';
import { Button } from '../components/atom/Button/Button';
import { addressClean, isClassRoute, referrerClean, routeEligible, signedIn } from './pixelPolicy';
import { appWasOpened, clearPixelCookies, pixelLoaded, trackPage } from './pixel';
import './measurement.css';

type Choice = 'yes' | 'no' | null;
const KEY = 'hoy.measurement.ads.v1';

function stored(): Choice {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'yes' || value === 'no' ? value : null;
  } catch { return null; }
}

/** The environment's Pixel id from `/app-config.json`; none means the whole feature is off. */
function usePixelId(): string | null {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    if (!PRODUCTION_BUILD) return;
    let live = true;
    loadAppConfig().then((config) => { if (live) setId(config.metaPixelId ?? null); }, () => { /* no config, no tracking */ });
    return () => { live = false; };
  }, []);
  return id;
}

/**
 * Advertising consent and Meta page events for the public website (SiteShell). Nothing loads until the visitor says
 * yes. Renders the footer's preferences button and, until a choice is made, the question.
 */
export function AdMeasurement() {
  const { t } = useI18n();
  const id = usePixelId();
  const { pathname } = useLocation();
  const [choice, setChoice] = useState<Choice>(stored);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    const changed = (e: StorageEvent) => { if (e.key === KEY || e.key === null) setChoice(stored()); };
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, []);

  useEffect(() => {
    if (!id) return;
    const allowed = choice === 'yes' && !appWasOpened() && routeEligible(pathname) && !signedIn(document.cookie)
      && addressClean(window.location.search, window.location.hash) && referrerClean(document.referrer, window.location.origin);
    if (allowed) trackPage(id, pathname, isClassRoute(pathname));
    // The script is already here and this page or choice does not allow it: start again without it.
    else if (pixelLoaded()) window.location.reload();
  }, [id, choice, pathname]);

  if (!id) return null;

  const choose = (next: 'yes' | 'no') => {
    try { localStorage.setItem(KEY, next); } catch { /* the choice lasts for this page only */ }
    if (next === 'no') clearPixelCookies();
    setChoice(next);
    setAsking(false);
  };
  const open = asking || choice === null;

  return (
    <>
      <button type="button" className="ad-consent-link xs" onClick={() => setAsking((v) => !v)} aria-expanded={open} data-testid="ad-preferences">
        {t('site.ads.preferences')}
      </button>
      {open && (
        <aside className="ad-consent" aria-label={t('site.ads.preferences')} data-testid="ad-consent">
          <p className="small">{t('site.ads.question')}</p>
          <div className="ad-consent-actions">
            <Button size="sm" onClick={() => choose('yes')} data-testid="ad-allow">{t('site.ads.allow')}</Button>
            <Button size="sm" onClick={() => choose('no')} data-testid="ad-decline">{t('site.ads.decline')}</Button>
          </div>
        </aside>
      )}
    </>
  );
}
