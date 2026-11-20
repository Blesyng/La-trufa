import React, { useState, useEffect, useCallback } from 'react';
import { getSessionProfile, logout as logoutServidor, type PerfilSessao } from '../services/api/auth';
import { AuthContext } from './AuthContextValue';

// FONTE DA VERDADE: o cookie httpOnly do backend. O JavaScript nunca lê o token.
// O perfil do usuário fica APENAS em memória (sem localStorage), porque é dado
// pessoal e não deve sobreviver ao fechamento da aba. Ao abrir o app, a sessão é
// reconstruída com GET /api/auth/session. Enquanto isso, `carregandoSessao` é
// true, para as rotas protegidas não redirecionarem para o login antes da hora.
export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<PerfilSessao | null>(null);
  const [carregandoSessao, setCarregandoSessao] = useState(true);

  const reconferirSessao = useCallback(async () => {
    try {
      const { user: perfil } = await getSessionProfile();
      setUser(perfil);
    } catch {
      // Cookie ausente ou morto: segue como visitante.
      setUser(null);
    } finally {
      setCarregandoSessao(false);
    }
  }, []);

  // Confere a sessão uma vez por carregamento do app. Os setState ficam dentro
  // das callbacks da promise (não no corpo do effect), e o flag `ativo` evita
  // atualizar estado depois que o componente foi desmontado.
  useEffect(() => {
    let ativo = true;
    getSessionProfile()
      .then(({ user: perfil }) => {
        if (ativo) setUser(perfil);
      })
      .catch(() => {
        if (ativo) setUser(null);
      })
      .finally(() => {
        if (ativo) setCarregandoSessao(false);
      });
    return () => {
      ativo = false;
    };
  }, []);

  // O apiClient dispara 'auth_change' quando o cookie morre. Aqui só limpamos o
  // perfil e NÃO chamamos o backend de novo, para não entrar em loop de 401.
  useEffect(() => {
    const onAuthChange = () => setUser(null);
    window.addEventListener('auth_change', onAuthChange);
    return () => window.removeEventListener('auth_change', onAuthChange);
  }, []);

  const logout = useCallback(async () => {
    try {
      // Só o backend consegue apagar os cookies httpOnly.
      await logoutServidor();
    } catch {
      // Mesmo com falha de rede, a UI sai da sessão.
    } finally {
      setUser(null);
      window.location.href = '/entrar';
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{ user, isAuthenticated: !!user, carregandoSessao, reconferirSessao, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
};
