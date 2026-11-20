import { createContext, useContext } from 'react';
import type { PerfilSessao } from '../services/api/auth';

export interface AuthContextType {
  user: PerfilSessao | null;
  isAuthenticated: boolean;
  /** true enquanto a sessão está sendo conferida no backend (cookie httpOnly). */
  carregandoSessao: boolean;
  /** Reconfere a sessão em GET /auth/session. Chamar após o login bem-sucedido. */
  reconferirSessao: () => Promise<void>;
  logout: () => Promise<void>;
}

// Contexto e hook ficam fora do arquivo do Provider para que o Fast Refresh
// do Vite funcione (arquivo de componente só exporta componente).
export const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth deve ser usado dentro de um AuthProvider');
  }
  return context;
};
