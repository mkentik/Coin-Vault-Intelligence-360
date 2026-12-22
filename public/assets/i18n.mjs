// Greek first, English on request. A translatable element carries its English text in data-en
// (attributes: data-en-placeholder and so on); the Greek text is remembered before the first swap.
export const lang = () => { try { return localStorage.getItem('cv-lang') === 'en' ? 'en' : 'el'; } catch { return 'el'; } };
export const L = (el, en) => lang() === 'en' ? en : el;
const ATTRS = ['placeholder', 'aria-label', 'alt', 'content'];
const camel = s => s.replace(/-(\w)/g, (_, c) => c.toUpperCase());

export function translate(root = document) {
  const en = lang() === 'en';
  document.documentElement.lang = lang();
  for (const n of root.querySelectorAll('[data-en]')) {
    n.dataset.el ??= n.textContent;
    n.textContent = en ? n.dataset.en : n.dataset.el;
  }
  for (const a of ATTRS) {
    const key = camel('en-' + a), greek = camel('el-' + a);
    for (const n of root.querySelectorAll(`[data-en-${a}]`)) {
      n.dataset[greek] ??= n.getAttribute(a);
      n.setAttribute(a, en ? n.dataset[key] : n.dataset[greek]);
    }
  }
}

// Text for an element made by script: a [Greek, English] pair, or a string that needs no translation.
export function put(node, text) {
  if (Array.isArray(text)) { node.dataset.el = text[0]; node.dataset.en = text[1]; node.textContent = L(...text); }
  else { delete node.dataset.el; delete node.dataset.en; node.textContent = text; }
  return node;
}

export function setLang(next) {
  try { localStorage.setItem('cv-lang', next); } catch { /* private mode: the choice lasts for this page */ }
  translate();
  dispatchEvent(new Event('cv:lang'));
}
