// DOM helpers. Text always goes through textContent, never innerHTML.
export function el(tag, props = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n[k] = v;
  n.append(...children.filter(c => c !== null && c !== false && c !== undefined));
  return n;
}
export const button = (text, onclick, className = '') => el('button', {type: 'button', textContent: text, onclick, className});
export const card = (title, ...children) => el('section', {className: 'card'}, el('h2', {textContent: title}), ...children);
export const field = (label, props) => { const input = el('input', props); return [el('label', {}, label, input), input]; };
export function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], {type: 'application/json'}));
  el('a', {href: url, download: name}).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
