import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useI18n } from '../../../i18n/I18nProvider';
import { Button } from '../../../components/atom/Button/Button';
import { EmptyState } from '../../../components/molecule/EmptyState/EmptyState';
import { useCos } from '../../transfers/launch/useCos';
import { PageHead } from '../ui';
import { checkoutStatus, forgetCheckout, keepPolling, POLL_MS, cleanReference, recalledCheckout, referenceFromLocation, returnReference, returnView, type CheckoutStatus } from '../booking/onlinePayment';

/**
 * Where the gateway sends the customer back (`#/app/pay/return?ref=<reference>`). The page only asks Company OS what the
 * checkout is (`GET /payments/online/checkouts/:reference`, every 3 s, about 2 minutes) and says it: confirmed, waiting,
 * failed, or "needs attention" (we have the money, the studio will contact you). It never decides a payment itself, and the
 * gateway's own query (`?id=…`) is ignored. The reference is the link's, else the one kept in this tab before leaving.
 */
export function PayReturnPage() {
  const { t } = useI18n();
  const cos = useCos();
  const [params] = useSearchParams();
  const link = cleanReference(params.get('ref')) ?? referenceFromLocation(window.location.search, window.location.hash);
  const reference = useMemo(() => returnReference(link), [link]);
  const [status, setStatus] = useState<CheckoutStatus | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [elapsed, setElapsed] = useState(0);
  // The kept booking belongs to the kept reference only.
  const kept = useMemo(() => recalledCheckout(), []);
  const keptBooking = kept && kept.reference === reference ? kept.bookingId : null;

  useEffect(() => {
    if (!reference) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let last: CheckoutStatus | null = null;
    let lastError: unknown = null;
    const started = Date.now();
    const tick = async () => {
      try { if (!cos) throw Object.assign(new Error('disconnected'), { code: 'disconnected' }); last = await checkoutStatus(cos, reference); lastError = null; if (!stop) { setStatus(last); setError(null); } }
      catch (e) { lastError = e; if (!stop) setError(e); }
      const ms = Date.now() - started;
      if (stop) return;
      setElapsed(ms);
      if (keepPolling(returnView(last, ms, lastError))) timer = setTimeout(() => void tick(), POLL_MS);
      else if (last && last.state !== 'open' && last.state !== 'waiting') forgetCheckout();
    };
    void tick();
    return () => { stop = true; if (timer) clearTimeout(timer); };
  }, [cos, reference]);

  const view = reference ? returnView(status, elapsed, error) : 'not_found';
  const booking = status?.booking?.id ?? keptBooking;
  const head = <PageHead back="/app" title={t('customer.online.return.title')} />;

  const home = <Link to="/app"><Button variant="secondary">{t('customer.online.return.home')}</Button></Link>;
  return (
    <div className="container page cust-page" data-testid="pay-return" data-view={view}>
      {head}
      {view === 'waiting' && <EmptyState tone="loading" title={t('customer.online.return.waiting.title')} body={t('customer.online.return.waiting.body')} />}
      {view === 'still_confirming' && <EmptyState icon="clock" title={t('customer.online.return.still.title')} body={t('customer.online.return.still.body')} action={home} />}
      {view === 'confirmed' && <EmptyState icon="check" title={t('customer.online.return.confirmed.title')} body={t('customer.online.return.confirmed.body')}
        action={status?.booking?.id ? <Link to={`/app/booking/${status.booking.id}`}><Button>{t('customer.online.return.viewBooking')}</Button></Link> : <Link to="/app/schedule"><Button>{t('customer.online.return.schedule')}</Button></Link>}
        secondary={<Link to="/app/receipts"><Button variant="ghost">{t('customer.online.return.viewReceipts')}</Button></Link>} />}
      {view === 'attention' && <EmptyState icon="alert" title={t('customer.online.return.attention.title')} body={t('customer.online.return.attention.body')} action={home} />}
      {view === 'failed' && <EmptyState tone="error" title={t('customer.online.return.failed.title')} body={t('customer.online.return.failed.body')}
        action={<Link to={booking ? `/app/booking/${booking}` : '/app/plans'}><Button>{t('customer.online.return.retry')}</Button></Link>} secondary={home} />}
      {view === 'expired' && <EmptyState tone="error" title={t('customer.online.return.expired.title')} body={t('customer.online.return.expired.body')}
        action={<Link to="/app/schedule"><Button>{t('customer.online.return.schedule')}</Button></Link>} secondary={home} />}
      {view === 'not_found' && <EmptyState title={t('customer.online.return.notFound.title')} body={t('customer.online.return.notFound.body')} action={home} />}
    </div>
  );
}
