// The English export of a Numista collection, turned into columns that the import knows. Two of its columns are called Weight and two Grade:
// the first of each belongs to the catalogue, the second to the piece of the member. Currency is the one of the coin, not of the payment.
const KNOWN = ['Issuer', 'Ruling authority', 'Mintmark', 'Gregorian year', 'Acquisition place', 'Storage location', 'Slab number'];
const METAL = /^(gold|silver|platinum|copper|nickel|zinc|bronze)(?: \(\.(\d{2,4})\))?( \(.*\))?$/i;
export function fromNumista(p) {
  const at = (name, n = 0) => p.headers.reduce((all, h, i) => h.trim() === name ? [...all, i] : all, [])[n] ?? -1, number = p.headers.findIndex(h => /^N# number/.test(h));
  if (at('Title') < 0 || KNOWN.filter(h => at(h) >= 0).length + (number >= 0 ? 2 : 0) < 3) return p;
  const used = new Set(), use = i => { if (i >= 0) used.add(i); return r => i < 0 ? '' : (r[i] ?? '').trim(); }, col = (name, n) => use(at(name, n));
  const c = {country: col('Country'), issuer: col('Issuer'), ruler: col('Ruling authority'), unit: col('Currency'), face: col('Face value'), ref: col('Reference'), number: use(number), type: col('Type'), shape: col('Shape'), made: col('Composition'),
    weight: col('Weight'), own: col('Weight', 1), diameter: col('Diameter'), length: col('Length'), width: col('Width'), thick: col('Thickness'), turn: col('Orientation'), shown: col('Year'), year: col('Gregorian year'), marks: col('Marks'), refs: col('References'),
    comment: col('Comment'), privately: col('Private comment'), publicly: col('Public comment'), grade: col('Grade'), slabGrade: col('Grade', 1), service: col('Third-party grading'), extra: col('Details'), sticker: col('CAC sticker'), place: col('Storage location'), id: col('Internal ID')};
  const made = {
    Metal: r => METAL.exec(c.made(r))?.[1].toLowerCase() ?? (/^bimetallic\b/i.test(c.made(r)) ? 'bimetallic' : ''),
    Purity: r => { const m = METAL.exec(c.made(r))?.[2]; return m ? String(Number((Number('0.' + m) * 1000).toFixed(1))) : ''; },
    Weight: r => c.own(r) || c.weight(r),
    Year: r => { const y = c.year(r) || c.shown(r); return /^-?\d+$/.test(y) ? y : ''; },
    Grade: r => c.slabGrade(r) ? [c.service(r), c.slabGrade(r), c.extra(r)].filter(Boolean).join(' ') : c.grade(r),
    Tags: r => c.place(r).replace(/\s*,\s*/g, ' '), // a comma would make two tags
    Country: r => c.country(r) || c.issuer(r),
    Notes: r => {
      const y = c.year(r), clear = METAL.exec(c.made(r)), unit = c.unit(r), sized = (name, v, u = ' mm') => v && `${name} ${v}${u}`;
      const line = [c.issuer(r) !== c.country(r) && c.country(r) && c.issuer(r), c.ruler(r), [c.face(r), unit].filter(Boolean).join(' '), c.ref(r), c.number(r), c.type(r), c.shape(r) !== 'Round' && c.shape(r), (!clear || clear[3]) && c.made(r),
        sized('Ø', c.diameter(r)), c.length(r) !== c.diameter(r) && sized('Length', c.length(r)), sized('Width', c.width(r)), sized('Thickness', c.thick(r)), c.turn(r), c.marks(r), c.refs(r),
        y && !/^-?\d+$/.test(y) && `Year ${y}`, y && c.shown(r) && c.shown(r) !== y && `Year on the coin ${c.shown(r)}`,
        c.slabGrade(r) ? c.grade(r) && `Grade ${c.grade(r)}` : [c.service(r), c.extra(r)].filter(Boolean).join(' '), c.sticker(r) && `CAC ${c.sticker(r)}`, c.own(r) && c.weight(r) && Number(c.own(r)) !== Number(c.weight(r)) && `Catalogue weight ${c.weight(r)} g`, c.id(r) && `ID ${c.id(r)}`];
      return [c.privately(r), c.publicly(r), c.comment(r), line.filter(Boolean).join(' · ')].filter(Boolean).join('\n');
    }};
  // Amounts only in euros get a name that the import knows. In another currency they stay as they are, and go to the notes.
  const names = {'Buying price (EUR)': 'Purchase price', 'Estimate (EUR)': 'Estimate', 'Slab number': 'Certificate number'};
  const kept = p.headers.map((_, i) => i).filter(i => !used.has(i) && p.rows.some(r => (r[i] ?? '').trim())), keys = Object.keys(made);
  return {...p, numista: true, headers: [...kept.map(i => names[p.headers[i].trim()] ?? p.headers[i]), ...keys], rows: p.rows.map(r => r.length === p.headers.length ? [...kept.map(i => r[i]), ...keys.map(k => made[k](r))] : []),
    ...(p.numeric && {numeric: p.numeric.map(n => kept.map(i => n[i]))})};
}
