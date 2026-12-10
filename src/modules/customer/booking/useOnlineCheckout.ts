import { useCallback, useEffect, useRef, useState } from 'react';
import { dateKey } from '../../../i18n/format';
import { CosError } from '../../transfers/launch/cos';
import { useCos } from '../../transfers/launch/useCos';
import { refusalCode } from './refusals';
import { onlinePaymentsEnabled, isOnlineOff, markOnlineOff, onlineOffered, productRecord, releasesHold, rememberCheckout, startCheckout } from './onlinePayment';

export interface OnlineCheckoutInput {
  /** The product key on sale today (`single`, a pack's key, `trial`); its record id goes to Company OS. */
  productKey: string;
  /** A single class: the caller's own held online booking, if it already exists. */
  bookingId?: string | null;
  /** A single class without a hold yet: makes it (`payment_method: online`) and returns the booking's id. */
  makeBooking?: () => Promise<string>;
  /** Releases a hold this call made when the checkout then cannot go on. */
  releaseBooking?: (bookingId: string) => Promise<unknown>;
}

/**
 * "Pay online": hold the place when it is a single class, ask Company OS for the gateway link, remember the reference, go
 * to the gateway. One run at a time. A refusal is shown by the caller from `error` (never a raw message); `online_payment_off`
 * also hides the button for the rest of the session. The page is leaving on success, so `busy` stays on.
 */
export function useOnlineCheckout() {
  const cos = useCos();
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // The hold this session made: a retry after a lost answer resumes it and never books a second time.
  const created = useRef<string | null>(null);

  // Back from the gateway with the browser's back button (page restored from memory): the button works again.
  useEffect(() => {
    const back = (e: PageTransitionEvent) => { if (e.persisted) { inFlight.current = false; setBusy(false); } };
    window.addEventListener('pageshow', back);
    return () => window.removeEventListener('pageshow', back);
  }, []);

  const go = useCallback(async (input: OnlineCheckoutInput) => {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(null);
    let bookingId = input.bookingId ?? created.current;
    let made = false;
    try {
      if (!cos) throw new CosError('disconnected');
      // Dormant deployment: nothing is booked and nothing is asked of Company OS.
      if (!(await onlinePaymentsEnabled())) throw new CosError('online_payment_off', 404);
      const product = await productRecord(cos, input.productKey, dateKey());
      if (!product) throw new CosError('product_inactive');
      if (!onlineOffered(product)) throw new CosError('product_not_online');
      if (!bookingId && input.makeBooking) { bookingId = await input.makeBooking(); made = true; created.current = bookingId; }
      const checkout = await startCheckout(cos, { product: product.id, bookingId });
      // Before leaving: the return page finds the reference even when the gateway's redirect drops our query.
      created.current = null;
      rememberCheckout({ reference: checkout.reference, bookingId });
      window.location.assign(checkout.url);
    } catch (e) {
      if (isOnlineOff(e)) markOnlineOff();
      // A hold made a moment ago for a payment that cannot start is let go, so it doesn't sit there for 15 minutes.
      if (bookingId && refusalCode(e) === 'hold_expired') created.current = null;
      else if (bookingId && releasesHold(e) && (made || bookingId === created.current) && input.releaseBooking) {
        created.current = null;
        await input.releaseBooking(bookingId).catch(() => undefined);
      }
      setError(e); setBusy(false); inFlight.current = false;
    }
  }, [cos]);

  return { go, busy, error, clear: () => setError(null) };
}
