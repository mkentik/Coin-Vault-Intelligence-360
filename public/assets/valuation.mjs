// Calculators over numbers the user typed. No price source and no network: nothing here is a market price.
const cents = x => Math.round(Number((x * 100).toFixed(6))) / 100;
const given = (...v) => v.every(x => typeof x === 'number' && Number.isFinite(x));

// Weight (g) x purity (per mille) x spot (EUR per gram), plus the premium (%) if there is one.
export const metalValue = ({weight_g, purity, spot, premium = 0}) =>
  given(weight_g, purity, spot, premium) ? cents(weight_g * purity / 1000 * spot * (1 + premium / 100)) : null;

export const caratValue = ({carat, price_per_carat}) =>
  given(carat, price_per_carat) ? cents(carat * price_per_carat) : null;

// Median of the prices typed one per line (or separated by spaces or ;). Comma is a decimal mark.
export function comparables(text) {
  const parts = String(text).split(/[\s;]+/).filter(Boolean);
  if (!parts.length) return null;
  const n = parts.map(p => {
    if (!/^[0-9]+([.,][0-9]+)?$/.test(p)) throw new Error('Μη έγκυρη τιμή: ' + p.slice(0, 20));
    return Number(p.replace(',', '.'));
  }).sort((a, b) => a - b);
  const mid = n.length >> 1;
  return cents(n.length % 2 ? n[mid] : (n[mid - 1] + n[mid]) / 2);
}

export const gain = ({cost, value}) => cents(value - cost);
