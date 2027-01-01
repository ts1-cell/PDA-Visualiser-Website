'use client';

// Theme switcher with system-setting support.

import { useCallback, useSyncExternalStore } from 'react';

export type Theme = 'light' | 'dark';

// The `data-theme` attribute is the single source of truth. The inline script in
// `layout.tsx` sets it from the stored or system preference before first paint.
function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}

const getTheme = (): Theme =>
  document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';

/** Hydration must match the server's markup, which is always dark. */
const getServerTheme = (): Theme => 'dark';

export function useTheme() {
  const theme = useSyncExternalStore(subscribe, getTheme, getServerTheme);

  const toggleTheme = useCallback(() => {
    const next = getTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('theme', next);
  }, []);

  return { theme, toggleTheme };
}
