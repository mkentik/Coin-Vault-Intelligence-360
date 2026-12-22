// DOM helpers. Text always goes through textContent, never innerHTML.
// A text argument is a string, or a [Greek, English] pair that follows the language button.
import {put} from './i18n.mjs';
export const span = (text, tag = 'span') => put(document.createElement(tag), text);
export function el(tag, props = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n[k] = v;
  n.append(...children.filter(c => c !== null && c !== false && c !== undefined));
  return n;
}
export const button = (text, onclick, className = '') => put(el('button', {type: 'button', onclick, className}), text);
export const card = (title, ...children) => el('section', {className: 'card'}, span(title, 'h2'), ...children);
export const field = (label, props) => { const input = el('input', props); return [el('label', {}, span(label), input), input]; };
export function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], {type: 'application/json'}));
  el('a', {href: url, download: name}).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
