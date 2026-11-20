import { createContext, useContext } from 'react';

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  variant?: 'danger' | 'default';
}

export interface ConfirmContextType {
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
}

// Separado do Provider para o Fast Refresh funcionar (ver AuthContextValue.ts).
export const ConfirmContext = createContext<ConfirmContextType | undefined>(undefined);

export const useConfirm = () => {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error('useConfirm deve ser usado dentro de um ConfirmProvider');
  return ctx.confirm;
};
