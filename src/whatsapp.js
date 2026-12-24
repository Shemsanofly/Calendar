import { countNights, plural } from './util.js';

export const CURRENCIES = ['$', 'TSh', 'KSh', '€', '£'];

const money = (currency, n) => currency + (currency.length > 1 ? ' ' : '') + n.toLocaleString('en-US');
const date = day => new Date(day).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });

/** Opens WhatsApp to the villa with the guest's request already written. */
export function whatsappLink(villa, b) {
  const text = `Hi, I'm ${b.guest}. I'd like to book ${b.room} at ${villa.name}, ${date(b.check_in)} to ${date(b.check_out)}`
    + ` (${plural(countNights(b.check_in, b.check_out))}), total ${money(villa.currency, b.total)}.`
    + (b.deposit > 0 ? ` I'll send the ${money(villa.currency, b.deposit)} deposit.` : '')
    + ` Ref ${b.ref}.`;
  return `https://wa.me/${villa.phone}?text=${encodeURIComponent(text)}`;
}
