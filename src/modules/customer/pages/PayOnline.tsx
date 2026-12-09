import { useI18n } from '../../../i18n/I18nProvider';
import { Button } from '../../../components/atom/Button/Button';
import { Notice } from '../../../components/molecule/Notice/Notice';
import { onlineErrorCopy, useOnlineAvailable } from '../booking/onlinePayment';
import { useOnlineCheckout } from '../booking/useOnlineCheckout';

/**
 * "Pay online" for something already chosen: a held online booking that is still to be paid (the booking page, the payment
 * page) or a pack or the trial (product only). Hidden once Company OS has said online payment is off in this session.
 */
export function PayOnlineButton({ productKey, bookingId = null, block = true, variant = 'primary', note = true }: { productKey: string; bookingId?: string | null; block?: boolean; variant?: 'primary' | 'secondary'; note?: boolean }) {
  const { t } = useI18n();
  const available = useOnlineAvailable();
  const { go, busy, error } = useOnlineCheckout();
  const copy = error ? onlineErrorCopy(error) : null;
  if (!available && !copy) return null;
  return (
    <div className="stack-sm" data-testid="pay-online">
      {copy && <Notice tone="danger" title={t('customer.srv.refused')}>{t(copy.key, copy.vars)}</Notice>}
      {available && <>
        <Button block={block} size="lg" variant={variant} loading={busy} disabled={busy} onClick={() => void go({ productKey, bookingId })}>
          {t(busy ? 'customer.online.cta.busy' : 'customer.online.cta')}
        </Button>
        {note && <p className="xs muted">{t('customer.online.how')}</p>}
      </>}
    </div>
  );
}
