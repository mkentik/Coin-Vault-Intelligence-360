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
// An application opened from the home screen of an iPad or iPhone gives a file through the share window, which can also save it.
// False: the person closed that window. True does not prove that the file was kept.
export const home = navigator.standalone === true;
export async function giveFile(data, name, type) {
  const file = new File([data], name, {type});
  if (home && navigator.canShare?.({files: [file]})) {
    try { await navigator.share({files: [file]}); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  const url = URL.createObjectURL(file); el('a', {href: url, download: name}).click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
export const download = (name, text) => giveFile(text, name, 'application/json');
// A status message that stays in view for a few seconds, then returns to its place in the page.
let fresh;
export function announce(node, text, put) {
  put(node, text); node.classList.add('fresh'); clearTimeout(fresh); fresh = setTimeout(() => node.classList.remove('fresh'), 6000);
}
export const yearText = y => y === null || y === undefined ? ['άγνωστο έτος', 'year unknown'] : y < 0 ? [`${-y} π.Χ.`, `${-y} BC`] : [String(y), String(y)];
