// Pure synchronisation logic. `base` is what the server held the last time this device saw it.
import {item, MAX_ITEMS} from './model.mjs';

export const toRow = i => ({id: i.id, name: i.name, category: i.category,
  cost_cents: Math.round(i.cost * 100), value_cents: Math.round(i.value * 100), notes: i.notes});
export const fromRow = r => item({name: r.name, category: r.category, cost: r.cost_cents / 100, value: r.value_cents / 100, notes: r.notes}, r.id);

const FIELDS = ['name', 'category', 'cost_cents', 'value_cents', 'notes'];
const same = (a, b) => !!a && !!b && FIELDS.every(f => a[f] === b[f]);
const byId = list => new Map(list.map(x => [x.id, x]));

export function diff(items, base) {
  const changes = [];
  for (const i of items) {
    const r = toRow(i), b = base[i.id];
    if (!b || !same(r, b)) changes.push({...r, base: b ? b.version : 0, deleted: false});
  }
  const present = new Set(items.map(i => i.id));
  for (const [id, b] of Object.entries(base))
    if (!present.has(id)) changes.push({id, base: b.version, deleted: true, name: '', category: '', cost_cents: 0, value_cents: 0, notes: ''});
  return changes;
}

// sent: local items when the request left. current: local items now.
export function merge({sent, current, base, items, conflicts}) {
  const before = byId(sent), now = byId(current), server = byId(items), clash = new Set(conflicts);
  const out = new Map(now), nextBase = {}, list = [];
  for (const id of new Set([...now.keys(), ...server.keys(), ...Object.keys(base)])) {
    const s = server.get(id), mine = now.get(id), was = before.get(id);
    if (clash.has(id)) {
      if (base[id]) nextBase[id] = base[id];
      list.push({id, server: s ?? null});
      continue;
    }
    if (!s) continue; // unknown to the server: keep the device's copy, upload it again later
    const editedMeanwhile = (!mine !== !was) || (mine && was && !same(toRow(mine), toRow(was)));
    if (!s.deleted) nextBase[id] = s;
    if (editedMeanwhile) continue;
    if (s.deleted) out.delete(id); else out.set(id, fromRow(s));
  }
  if (out.size > MAX_ITEMS) throw new Error('item_limit');
  return {items: [...out.values()], base: nextBase, conflicts: list};
}

// choice: 'device' | 'cloud' | 'both'
export function resolve(state, id, choice, newId = () => crypto.randomUUID()) {
  const conflict = state.conflicts.find(c => c.id === id);
  if (!conflict) return state;
  const items = byId(state.items), base = {...state.base}, s = conflict.server, mine = items.get(id);
  // Keeping this device's edit of a deleted item must be based on the deletion's version.
  if (s && (!s.deleted || (choice === 'device' && mine))) base[id] = s; else delete base[id];
  if (choice !== 'device') {
    if (s && !s.deleted) items.set(id, fromRow(s)); else items.delete(id);
    if (choice === 'both' && mine) { const copy = {...mine, id: newId()}; items.set(copy.id, copy); }
  }
  return {items: [...items.values()], base, conflicts: state.conflicts.filter(c => c.id !== id)};
}
