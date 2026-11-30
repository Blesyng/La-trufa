import React, { useState, useCallback, useEffect, useMemo } from 'react';
import { CheckCircle, AlertCircle, Info, X } from 'lucide-react';
import { ToastContext, type ToastType } from './ToastContextValue';

interface Toast {
  id: string;
  message: string;
  type: ToastType;
}

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const showToast = useCallback((message: string, type: ToastType = 'info', duration = 2000) => {
    const id = Math.random().toString(36).substring(2, 9);
    setToasts((prev) => [...prev, { id, message, type }]);

    // Auto remove (padrão: 2 segundos)
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, duration);
  }, []);

  const success = useCallback((msg: string, duration?: number) => showToast(msg, 'success', duration), [showToast]);
  const error = useCallback((msg: string, duration?: number) => showToast(msg, 'error', duration), [showToast]);
  const info = useCallback((msg: string, duration?: number) => showToast(msg, 'info', duration), [showToast]);

  const removeToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  useEffect(() => {
    const handleGlobalApiError = (event: Event) => {
      const customEvent = event as CustomEvent;
      error(customEvent.detail || 'Ocorreu um erro inesperado.');
    };

    window.addEventListener('global_api_error', handleGlobalApiError);
    return () => {
      window.removeEventListener('global_api_error', handleGlobalApiError);
    };
  }, [error]);

  // Memoizado: sem isto, {showToast, success, error, info} é um objeto NOVO em
  // todo render do ToastProvider (que envolve o app inteiro). Qualquer tela
  // com `toast` nas deps de um useCallback — como o fetchData de
  // AdminTenantDetails — via esse objeto mudar de referência a cada render,
  // recriava a função, disparava de novo o useEffect que chama fetchData,
  // que faz setLoading → re-render → objeto novo de novo. Loop infinito de
  // requisições (visto em produção como estouro de rate limit ao abrir o
  // detalhe de uma loja no superadmin), não por bug de quem escreveu a tela,
  // mas porque o contrato do contexto não garantia identidade estável.
  const value = useMemo(() => ({ showToast, success, error, info }), [showToast, success, error, info]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      
      {/* Toast container floating at the top-right */}
      <div className="fixed top-6 right-6 left-6 md:left-auto md:w-96 z-[9999] flex flex-col gap-3 pointer-events-none">
        {toasts.map((toast) => {
          let borderColor = 'border-coral-claro';
          let Icon = Info;
          let iconColor = 'bg-coral-claro text-vinho-escuro';

          if (toast.type === 'success') {
            borderColor = 'border-dourado';
            Icon = CheckCircle;
            iconColor = 'bg-dourado text-tinta';
          } else if (toast.type === 'error') {
            borderColor = 'border-danger';
            Icon = AlertCircle;
            iconColor = 'bg-danger text-danger-contrast';
          } else if (toast.type === 'warning') {
            borderColor = 'border-dourado';
            Icon = AlertCircle;
            iconColor = 'bg-dourado text-tinta';
          }

          return (
            <div
              key={toast.id}
              className={`pointer-events-auto flex items-center justify-between gap-4 p-3 rounded-card border-2 shadow-marca bg-surface text-text-main ${borderColor} transition-all duration-300 animate-in slide-in-from-top-10 md:slide-in-from-right-10`}
            >
              <div className="flex items-center gap-3">
                <div className={`p-2.5 rounded-full ${iconColor}`}>
                  <Icon size={20} />
                </div>
                <p className="text-sm font-bold leading-snug">{toast.message}</p>
              </div>
              <button
                onClick={() => removeToast(toast.id)}
                aria-label="Fechar aviso" className="flex size-12 shrink-0 items-center justify-center text-text-muted hover:text-text-main transition-colors"
              >
                <X size={16} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
};
