// How the cost and the estimate of the collection changed. One point for each day with a change: {d: 'YYYY-MM-DD', cost, value}.
// It stays on this device and travels only in the JSON backup. Nothing is calculated for days before the first point.
import {isDate} from './records.mjs';
import {put} from './i18n.mjs';
export const HISTORY = 'collectvista-history-v1';
const MOST = 800, KEEP_DAILY = 400;
const good = p => p && typeof p === 'object' && typeof p.d === 'string' && isDate(p.d) && [p.cost, p.value].every(n => typeof n === 'number' && n >= 0 && n <= 1e11);
const same = (a, b) => a.cost === b.cost && a.value === b.value;
// Too many days: the oldest ones keep only the last day of each month.
const thin = list => { if (list.length <= MOST) return list; const cut = list.length - KEEP_DAILY; return list.filter((p, i) => i >= cut || list[i + 1].d.slice(0, 7) !== p.d.slice(0, 7)); };
export const readPoints = raw => !Array.isArray(raw) || !raw.every(good) ? [] : mergePoints([], raw.map(({d, cost, value}) => ({d, cost, value})));
export const mergePoints = (a, b) => thin([...new Map([...a, ...b].map(p => [p.d, p])).values()].sort((x, y) => x.d < y.d ? -1 : 1));
export function addPoint(list, d, {cost, value}) {
  const last = list.at(-1), now = {d, cost, value};
  if (last ? last.d > d || same(last, now) : !cost && !value) return list;
  const before = last?.d === d ? list.slice(0, -1) : list;
  return before.length && same(before.at(-1), now) ? before : thin([...before, now]);
}
export const load = () => { try { return readPoints(JSON.parse(localStorage.getItem(HISTORY))); } catch { return []; } };
export const store = list => { try { localStorage.setItem(HISTORY, JSON.stringify(list)); } catch { /* a full device keeps the collection; only the history waits */ } };
export const today = (t = new Date()) => [t.getFullYear(), t.getMonth() + 1, t.getDate()].map(n => String(n).padStart(2, '0')).join('-');

// ---------- the drawing: steps, because an amount stays the same until the next change ----------
const SVG = 'http://www.w3.org/2000/svg', time = d => Date.parse(d + 'T00:00:00Z');
export function draw(box, list, {now = today(), money, day}) {
  const node = (tag, text, cls) => { const n = document.createElement(tag); if (text !== undefined) put(n, text); if (cls) n.className = cls; return n; };
  const from = time(list[0].d), to = Math.max(time(now), time(list.at(-1).d)), top = Math.max(...list.flatMap(p => [p.cost, p.value])) || 1;
  const x = d => (time(d) - from) / (to - from || 1) * 100, y = v => 40 - v / top * 38;
  const svg = document.createElementNS(SVG, 'svg'); svg.setAttribute('viewBox', '0 0 100 40'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true');
  const line = (cls, points) => { const p = document.createElementNS(SVG, 'path'); p.setAttribute('class', cls); p.setAttribute('vector-effect', 'non-scaling-stroke'); p.setAttribute('d', points); svg.append(p); return p; };
  line('base', 'M0 40H100');
  for (const k of ['cost', 'value']) line(k, `M0 ${y(list[0][k])}` + list.slice(1).map(p => `H${x(p.d)}V${y(p[k])}`).join('') + 'H100');
  const mark = line('mark', '');
  const key = node('p', undefined, 'history-key'), when = node('span'), parts = {};
  for (const [k, words] of [['value', ['Αξία ', 'Value ']], ['cost', ['Κόστος ', 'Cost ']]]) { const s = node('span', undefined, 'key-' + k); parts[k] = node('strong'); s.append(node('span', words), parts[k]); key.append(s); }
  key.append(when);
  const show = (d, p) => { put(when, day(d)); put(parts.value, money(p.value)); put(parts.cost, money(p.cost)); };
  const rest = () => { show(new Date(to).toISOString().slice(0, 10), list.at(-1)); mark.setAttribute('d', ''); };
  const point = e => { const b = svg.getBoundingClientRect(), f = Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), d = new Date(from + Math.round((to - from) * f / 864e5) * 864e5).toISOString().slice(0, 10); show(d, list.filter(p => p.d <= d).at(-1) ?? list[0]); mark.setAttribute('d', `M${x(d)} 0V40`); };
  svg.addEventListener('pointermove', point); svg.addEventListener('pointerdown', point); svg.addEventListener('pointerleave', rest); rest();
  const axis = node('p', undefined, 'history-axis'); axis.append(node('span', day(list[0].d)), node('span', day(new Date(to).toISOString().slice(0, 10))));
  const more = node('details'), rows = node('ul', undefined, 'details'); more.append(node('summary', ['Όλες οι αλλαγές', 'All changes']), rows); more.open = !!box.querySelector('details')?.open;
  rows.append(...[...list].reverse().map(p => { const li = node('li'); li.append(node('span', day(p.d)), ' · ', node('span', ['Αξία ', 'Value ']), money(p.value), ' · ', node('span', ['Κόστος ', 'Cost ']), money(p.cost)); return li; }));
  box.replaceChildren(key, svg, axis, more);
}
