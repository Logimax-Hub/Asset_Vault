/** Hash routes for the signed-in app: #/people/arun → ['people', 'arun']. */
import { useEffect, useState } from 'react';

const parse = () =>
  window.location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map((p) => decodeURIComponent(p));

export function useRoute(): string[] {
  const [parts, setParts] = useState(parse);
  useEffect(() => {
    const on = () => { setParts(parse()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return parts;
}

export const href = (...parts: string[]) => '#/' + parts.map(encodeURIComponent).join('/');
export const go = (...parts: string[]) => { window.location.hash = href(...parts); };
