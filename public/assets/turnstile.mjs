// Cloudflare Turnstile: tells people from automated programs. Used only when the build has a site key.
// The script must come from Cloudflare, and the content security policy allows it only in those builds.
import {TURNSTILE_KEY} from './config.mjs';

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let loading;
const load = () => loading ??= new Promise((done, failed) => {
  const s = document.createElement('script');
  s.src = SCRIPT; s.async = true;
  s.onload = () => globalThis.turnstile ? done(globalThis.turnstile) : failed(new Error('captcha_blocked'));
  s.onerror = () => { loading = undefined; s.remove(); failed(new Error('captcha_blocked')); };
  document.head.append(s);
});

// {node, token()}. Without a key there is no check and token() gives undefined.
export function captcha() {
  if (!TURNSTILE_KEY) return {node: null, token: async () => undefined};
  const node = document.createElement('div');
  node.className = 'captcha';
  let id, answer;
  const draw = load().then(api => {
    id = api.render(node, {sitekey: TURNSTILE_KEY, language: document.documentElement.lang || 'el', size: 'flexible',
      callback: t => { answer = t; }, 'expired-callback': () => { answer = undefined; }, 'error-callback': () => { answer = undefined; return true; }});
    return api;
  });
  draw.catch(() => { /* reported when the form is sent */ });
  return {node, async token() {
    const api = await draw;
    if (!answer) throw new Error('captcha_failed');
    const t = answer; answer = undefined;
    api.reset(id); // each answer works once
    return t;
  }};
}
