import { useState, useEffect, useCallback } from 'react';

export type Theme = 'light' | 'dark' | 'black' | 'contrast';
export type ThemeMode = Theme | 'system';

const getSystemTheme = (): Theme =>
  window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';

export const useTheme = () => {
  const [mode, setMode] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('ladoces_theme');
    return (saved as Theme) || 'system';
  });
  const [theme, setThemeState] = useState<Theme>(() => {
    const saved = localStorage.getItem('ladoces_theme');
    return (saved as Theme) || getSystemTheme();
  });

  useEffect(() => {
    window.document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // Escolha explícita: persiste; 'system' remove a preferência e segue o SO
  const setTheme = useCallback((next: ThemeMode) => {
    if (next === 'system') {
      localStorage.removeItem('ladoces_theme');
      setThemeState(getSystemTheme());
    } else {
      localStorage.setItem('ladoces_theme', next);
      setThemeState(next);
    }
    setMode(next);
  }, []);

  // No modo automático, acompanha mudanças do tema do sistema
  useEffect(() => {
    if (mode !== 'system') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setThemeState(getSystemTheme());
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [mode]);

  return { theme, mode, setTheme };
};
