// How the details of a record are written for a person: a label and a value, both translatable.
import {fieldsFor} from './categories.mjs';
import {COMMON} from './records.mjs';
import {L} from './i18n.mjs';
export const fmt = x => new Intl.NumberFormat(L('el-GR', 'en-IE'), {style: 'currency', currency: 'EUR'}).format(x);
export const signed = x => (x > 0 ? '+' : '') + fmt(x);
export const day = (iso, locale) => new Date(iso + 'T00:00:00Z').toLocaleDateString(locale, {timeZone: 'UTC'});
const shown = (f, v) => {
  const o = f.options?.find(x => x[0] === v);
  return o ? [o[1], o[2]] : f.type === 'date' ? [day(v, 'el-GR'), day(v, 'en-IE')] : f.type === 'money' ? fmt(v) : String(v);
};
const inCurrency = (n, code, locale) => new Intl.NumberFormat(locale, {style: 'currency', currency: code, currencyDisplay: 'code'}).format(n);
// The currency is part of the amount and of the rate, not a line of its own.
const special = {
  buy_amount: (v, d) => d.buy_currency ? ['el-GR', 'en-IE'].map(l => inCurrency(v, d.buy_currency, l)) : String(v),
  buy_rate: (v, d) => ['el-GR', 'en-IE'].map(l => `1 € = ${new Intl.NumberFormat(l, {maximumSignificantDigits: 8}).format(v)} ${d.buy_currency ?? ''}`),
};
export const described = r => [...fieldsFor(r.category), ...COMMON.filter(f => !['status', 'sold_price', 'buy_currency', 'true_zero'].includes(f.key))].filter(f => r.details[f.key] !== undefined)
  .map(f => ({key: f.key, group: f.group, label: (f.short ?? [f.el, f.en]).map(x => x + ': '), value: special[f.key]?.(r.details[f.key], r.details) ?? shown(f, r.details[f.key])}));
