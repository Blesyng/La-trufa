import React, { useState, useCallback, useRef, useEffect } from 'react';
import { AlertTriangle } from 'lucide-react';
import { ConfirmContext, type ConfirmOptions } from './ConfirmContextValue';

export const ConfirmProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((v: boolean) => void) | undefined>(undefined);

  const confirm = useCallback((opts: ConfirmOptions) => {
    setState(opts);
    return new Promise<boolean>((resolve) => { resolver.current = resolve; });
  }, []);

  const close = useCallback((result: boolean) => {
    resolver.current?.(result);
    resolver.current = undefined;
    setState(null);
  }, []);

  // Acessibilidade: Esc cancela, Enter confirma
  useEffect(() => {
    if (!state) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close(false);
      if (e.key === 'Enter') close(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state, close]);

  const isDanger = state?.variant === 'danger';

  return (
    <ConfirmContext.Provider value={{ confirm }}>
      {children}
      {state && (
        <div
          className="fixed inset-0 z-[10000] flex items-center justify-center p-6 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200"
          onClick={() => close(false)}
        >
          <div
            className="bg-surface w-full max-w-sm rounded-[2.5rem] p-7 space-y-6 shadow-2xl border border-border-subtle animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
            role="alertdialog"
            aria-modal="true"
            aria-label={state.title || 'Confirmação'}
          >
            <div className="flex flex-col items-center text-center gap-4">
              <div className={`p-4 rounded-3xl ${isDanger ? 'bg-red-50 text-red-600' : 'bg-accent/20 text-primary'}`}>
                <AlertTriangle size={28} />
              </div>
              <div className="space-y-2">
                {state.title && (
                  <h3 className="text-lg font-black text-text-main uppercase tracking-tight">{state.title}</h3>
                )}
                <p className="text-sm text-text-muted font-medium leading-relaxed whitespace-pre-line">{state.message}</p>
              </div>
            </div>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => close(false)}
                className="flex-1 py-3.5 rounded-2xl font-black text-xs uppercase tracking-wider text-text-muted bg-background hover:opacity-80 transition-all active:scale-95 focus-visible:ring-2 focus-visible:ring-primary outline-none"
              >
                {state.cancelText || 'Cancelar'}
              </button>
              <button
                type="button"
                onClick={() => close(true)}
                autoFocus
                className={`flex-1 py-3.5 rounded-2xl font-black text-xs uppercase tracking-wider transition-all active:scale-95 shadow-lg focus-visible:ring-2 focus-visible:ring-offset-2 outline-none ${isDanger ? 'bg-red-600 text-white hover:bg-red-700 focus-visible:ring-red-500' : 'bg-primary text-primary-contrast hover:opacity-90 focus-visible:ring-accent'}`}
              >
                {state.confirmText || 'Confirmar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
};
