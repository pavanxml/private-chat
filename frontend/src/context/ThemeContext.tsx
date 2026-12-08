import { createContext, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';

interface ThemeContextValue {
  isDark: boolean;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);
// Earlier releases saved the system theme automatically. Save explicit choices separately.
const themePreferenceKey = 'pc_theme_preference';

function getInitialTheme(): boolean {
  try {
    return localStorage.getItem(themePreferenceKey) !== 'light';
  } catch {
    return true;
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [isDark, setIsDark] = useState<boolean>(() => getInitialTheme());

  useLayoutEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', isDark ? '#10281f' : '#e3f0e9');
  }, [isDark]);

  const value = useMemo(
    () => ({
      isDark,
    toggleTheme: () => {
      const next = !isDark;
      setIsDark(next);
      try {
        localStorage.setItem(themePreferenceKey, next ? 'dark' : 'light');
      } catch {
        // The theme remains available for the current page.
      }
    },
    }),
    [isDark]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within a ThemeProvider');
  return ctx;
}
