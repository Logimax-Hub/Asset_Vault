/** Path routes for the signed-in app, under /assets: /assets/people/arun → ['people', 'arun']. */
import { useEffect, useState } from 'react';

export const BASE = '/assets';
const CHANGE = 'vault:route';

const parse = () => {
  const path = window.location.pathname;
  if (path !== BASE && !path.startsWith(BASE + '/')) return [];
  return path.slice(BASE.length).split('/').filter(Boolean).map((p) => decodeURIComponent(p));
};

/** Same-tab clicks on links inside the app change the page without a reload. */
function onClick(e: MouseEvent) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = (e.target as Element | null)?.closest?.('a');
  if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
  const url = new URL(a.href, window.location.href);
  if (url.origin !== window.location.origin) return;
  if (url.pathname !== BASE && !url.pathname.startsWith(BASE + '/')) return;
  e.preventDefault();
  navigate(url.pathname);
}

function navigate(path: string, replace = false) {
  if (path !== window.location.pathname) {
    window.history[replace ? 'replaceState' : 'pushState'](null, '', path);
  }
  window.dispatchEvent(new Event(CHANGE));
}

export function useRoute(): string[] {
  const [parts, setParts] = useState(() => {
    // Old #/masters links and the bare / land on the matching /assets page.
    const old = window.location.hash.match(/^#\/(.*)$/);
    if (old) window.history.replaceState(null, '', BASE + '/' + old[1]);
    else if (!parse().length && window.location.pathname !== BASE) window.history.replaceState(null, '', BASE);
    return parse();
  });
  useEffect(() => {
    const on = () => { setParts(parse()); window.scrollTo(0, 0); };
    window.addEventListener(CHANGE, on);
    window.addEventListener('popstate', on);
    document.addEventListener('click', onClick);
    return () => {
      window.removeEventListener(CHANGE, on);
      window.removeEventListener('popstate', on);
      document.removeEventListener('click', onClick);
    };
  }, []);
  return parts;
}

export const href = (...parts: string[]) => BASE + (parts.length ? '/' + parts.map(encodeURIComponent).join('/') : '');
export const go = (...parts: string[]) => navigate(href(...parts));
