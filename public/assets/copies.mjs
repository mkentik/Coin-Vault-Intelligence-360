// When the last backup file was made on this device and what changed since then. It keeps ids and short marks of the records, no names or
// amounts. It never leaves the device, not even in the backup file.
import {isDate} from './records.mjs';
export const COPIES = 'collectvista-copies-v1';
export const DAYS = 7, MANY = 25; // reminded a week after the first change, or at once after many
const days = (from, to) => Math.max(0, Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 864e5));
// A short mark of the content of a record. The order of the details does not matter.
function mark(r) {
  const text = JSON.stringify([r.name, r.category, r.cost, r.value, r.notes, Object.entries(r.details ?? {}).sort(([a], [b]) => a < b ? -1 : 1)]);
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}
export const copied = (rows, at) => ({at, marks: Object.fromEntries(rows.map(r => [r.id, mark(r)]))});
const day = d => typeof d === 'string' && isDate(d) ? d : undefined, plain = x => !!x && typeof x === 'object' && !Array.isArray(x);
// {state} is what must be kept: since is the day on which the first change after the copy was seen.
export function review(raw, rows, now) {
  const old = plain(raw) ? raw : {}, at = plain(old.marks) ? day(old.at) : undefined, marks = new Map(at ? Object.entries(old.marks) : []);
  const same = rows.filter(r => marks.get(r.id) === mark(r)).length, known = rows.filter(r => marks.has(r.id)).length;
  const changes = rows.length - same + marks.size - known, since = changes ? day(old.since) ?? now : undefined;
  return {state: {...(at && {at, marks: old.marks}), ...(since && {since})}, at, days: at ? days(at, now) : null, changes,
    due: rows.length > 0 && changes > 0 && (changes >= MANY || days(since, now) >= DAYS)};
}
const store = s => { try { localStorage.setItem(COPIES, JSON.stringify(s)); } catch { /* a full device keeps the collection; only the reminder is less exact */ } };
export function look(rows, now) {
  let raw = null; try { raw = JSON.parse(localStorage.getItem(COPIES)); } catch { /* damaged: no copy is known */ }
  const {state, ...seen} = review(raw, rows, now); if (rows.length && state.since !== raw?.since) store(state); return seen;
}
export const note = (rows, at) => store(copied(rows, at));
// Asks the browser not to clear the data of this site by itself. It may refuse, so a backup is still needed.
export async function keep() { try { return await navigator.storage.persisted() || await navigator.storage.persist(); } catch { return false; } }
