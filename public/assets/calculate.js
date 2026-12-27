// The page of the calculators. It keeps nothing and does not read the collection.
import {auction, highestBid, grading} from './calculators.mjs';
import {fmt, signed} from './describe.mjs';
import {el, span} from './ui.mjs';
import {put} from './i18n.mjs';
const $ = id => document.getElementById(id), WRONG = ['Μη έγκυρη εισαγωγή', 'Invalid input'];
// null: empty. NaN: the browser could not read a number, so it must not count as zero.
const read = id => { const i = $(id); return i.validity.badInput ? NaN : i.value === '' ? null : Number(i.value); };
const row = (name, value, tag = 'td') => el('tr', {}, span(name, tag), span(value, tag));
const plain = x => ['el-GR', 'en-IE'].map(l => new Intl.NumberFormat(l, {minimumFractionDigits: 2, maximumFractionDigits: 2}).format(x));

function bid() {
  const o = Object.fromEntries(['hammer', 'premium', 'platform', 'vatHammer', 'vatFees', 'shipping', 'duty', 'rate'].map(k => [k, read(k)])), money = o.rate === null ? fmt : plain;
  try {
    const t = auction(o);
    $('bid-table').replaceChildren(...(o.hammer ? [row(['Τιμή σφυριού', 'Hammer price'], money(t.hammer)), row(['Προμήθεια οίκου', 'Buyer’s premium'], money(t.premium)), row(['Προμήθεια πλατφόρμας', 'Platform fee'], money(t.platform)), row(['ΦΠΑ', 'VAT'], money(t.vat)),
      row(['Μεταφορικά και ασφάλεια', 'Delivery and insurance'], money(t.shipping)), row(['Εισαγωγή', 'Import'], money(t.duty)), row(['Τελικό κόστος', 'Final cost'], money(t.total), 'th'), ...(t.euro === null ? [] : [row(['Τελικό κόστος σε ευρώ', 'Final cost in euros'], fmt(t.euro), 'th')])] : []));
    put($('bid-total'), o.hammer ? '' : ['Γράψε την τιμή σφυριού.', 'Enter the hammer price.']);
  } catch { $('bid-table').replaceChildren(); put($('bid-total'), WRONG); }
  try {
    const limit = read('limit'), best = limit === null ? undefined : highestBid(o, limit);
    if (o.rate !== null) auction({...o, hammer: 0});
    put($('bid-best'), best === undefined ? '—' : best === null ? ['Το ποσό δεν φτάνει για τα έξοδα.', 'The amount does not cover the costs.'] : money(best));
  } catch { put($('bid-best'), WRONG); }
}
const CASES = [1, 2, 3, 4];
function grade() {
  const cases = CASES.map(n => ({price: read('price' + n), chance: read('chance' + n)})), now = read('now'), fees = ['grade-fee', 'grade-post'].map(read);
  try {
    if (fees.some(f => Number.isNaN(f) || f < 0)) throw new RangeError('number');
    const g = grading({now, costs: fees[0] + fees[1], fee: read('sell-fee'), cases}), ready = now !== null;
    CASES.forEach((n, i) => put($('gain' + n), ready && g.cases[i] !== null ? signed(g.cases[i]) : '—'));
    put($('grade-even'), ready ? fmt(g.even) : '—'); put($('grade-expected'), ready && g.expected !== null ? signed(g.expected) : '—');
    put($('grade-note'), !ready ? ['Γράψε την τιμή που πιάνει σήμερα.', 'Enter the price it would bring today.'] : g.chances === null || g.expected !== null ? ''
      : g.chances !== 100 ? [`Οι πιθανότητες έχουν άθροισμα ${plain(g.chances)[0]}%. Για τον μέσο όρο πρέπει να είναι 100%.`, `The chances add up to ${plain(g.chances)[1]}%. The average needs 100%.`] : ['Λείπει η τιμή σε ένα σενάριο με πιθανότητα.', 'A scenario with a chance has no price.']);
  } catch { for (const n of CASES) put($('gain' + n), '—'); put($('grade-even'), '—'); put($('grade-expected'), '—'); put($('grade-note'), WRONG); }
}
const draw = () => { bid(); grade(); };
$('auction').addEventListener('input', bid); $('grading').addEventListener('input', grade);
addEventListener('cv:lang', draw); // amounts follow the language
draw();
