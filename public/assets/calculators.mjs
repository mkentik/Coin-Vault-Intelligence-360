// Auction and grading calculators. Whole cents throughout; an empty field counts as zero, a wrong one is refused.
const within = (v, max) => { if (v === null || v === undefined) return 0; if (typeof v !== 'number' || !(v >= 0 && v <= max)) throw new RangeError('number'); return v; };
const cents = v => Math.round(within(v, 1e8) * 100), percent = (v, max = 100) => within(v, max);
const share = (amount, p) => Math.round(Number((amount * p / 100).toFixed(6)));

function parts(o, hammer) {
  const premium = share(hammer, percent(o.premium)), platform = share(hammer, percent(o.platform)), shipping = cents(o.shipping);
  const vat = share(hammer, percent(o.vatHammer)) + share(premium + platform, percent(o.vatFees)), duty = share(hammer + premium + platform + shipping, percent(o.duty));
  return {hammer, premium, platform, vat, shipping, duty, total: hammer + premium + platform + vat + shipping + duty};
}
// rate: units of the currency of the auction for 1 EUR.
export function auction(o) {
  if (o.rate !== null && o.rate !== undefined && !(within(o.rate, 1e6) > 0)) throw new RangeError('rate');
  const p = parts(o, cents(o.hammer)), out = Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v / 100]));
  return {...out, euro: o.rate ? Math.round(Number((p.total / o.rate).toFixed(6))) / 100 : null};
}
// The total only grows with the hammer price, so halving finds the largest bid to the cent.
export function highestBid(o, max) {
  const limit = cents(max); let low = 0, high = limit + 1;
  while (high - low > 1) { const mid = Math.floor((low + high) / 2); if (parts(o, mid).total <= limit) low = mid; else high = mid; }
  return low ? low / 100 : null;
}
// Each case is the difference from selling the item as it is, with the same selling fee.
export function grading({now, costs, fee, cases}) {
  const f = percent(fee, 99.99), net = c => c - share(c, f), plain = net(cents(now)), spent = cents(costs);
  const gains = cases.map(c => c.price === null || c.price === undefined ? null : net(cents(c.price)) - spent - plain);
  const given = cases.some(c => c.chance !== null && c.chance !== undefined), chances = given ? Number(cases.reduce((t, c) => t + percent(c.chance), 0).toFixed(6)) : null;
  const complete = chances === 100 && cases.every((c, i) => !c.chance || gains[i] !== null);
  let even = Math.floor((plain + spent) / (1 - f / 100)); while (net(even) < plain + spent) even++; while (even > 0 && net(even - 1) >= plain + spent) even--;
  return {cases: gains.map(g => g === null ? null : g / 100), chances, expected: complete ? Math.round(Number(cases.reduce((t, c, i) => t + (c.chance ? gains[i] * c.chance / 100 : 0), 0).toFixed(6))) / 100 : null, even: even / 100};
}
