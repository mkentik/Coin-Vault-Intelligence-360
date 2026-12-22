// Home page: the display case and the sign-up notice. Language and theme live in site.js.
import {L} from '../i18n.mjs';

const $ = id => document.getElementById(id);
const slots = [...document.querySelectorAll('.slot')];
let picked = slots[0];
function paint() {
  const d = picked.dataset, name = L(d.name, d.nameEn);
  $('cp').src = d.img; $('cp').alt = name; $('cn').textContent = name; $('ct').textContent = L(d.text, d.textEn);
  for (const s of slots) s.setAttribute('aria-pressed', String(s === picked));
}
for (const s of slots) s.addEventListener('click', () => { picked = s; paint(); });
$('signup')?.addEventListener('click', () => { $('soon').hidden = false; });
addEventListener('cv:lang', paint);
paint();
