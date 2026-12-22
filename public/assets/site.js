import {lang, setLang, translate, put} from './i18n.mjs';

const root = document.documentElement;
try { const theme = localStorage.getItem('cv-theme'); if (theme === 'dark' || theme === 'light') root.dataset.theme = theme; } catch { /* storage blocked: follow the device theme */ }
const dark = () => root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
const themeButton = document.getElementById('theme'), langButton = document.getElementById('lang');
// The theme button names the theme it switches to; the language button is written in the other language.
const paint = () => {
  put(themeButton, dark() ? ['Ανοιχτό θέμα', 'Light theme'] : ['Σκούρο θέμα', 'Dark theme']);
  langButton.textContent = lang() === 'en' ? 'Ελληνικά' : 'English';
};
themeButton.addEventListener('click', () => {
  root.dataset.theme = dark() ? 'light' : 'dark';
  try { localStorage.setItem('cv-theme', root.dataset.theme); } catch { /* private mode */ }
  paint();
});
langButton.addEventListener('click', () => { setLang(lang() === 'en' ? 'el' : 'en'); paint(); });
translate();
paint();

const search = document.querySelector('#knowledge-search');
if (search) search.addEventListener('input', () => {
  const q = search.value.toLocaleLowerCase('el').trim();
  for (const item of document.querySelectorAll('[data-knowledge]')) item.hidden = !item.textContent.toLocaleLowerCase('el').includes(q);
});
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('/sw.js').catch(() => { /* local use remains available if registration fails */ });
