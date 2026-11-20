import type { ReactElement } from 'react';
import { render } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi } from 'vitest';
import { AuthContext, type AuthContextType } from '../../context/AuthContextValue';
import LocalAtualTeste from './LocalAtualTeste';

// Auxiliares dos testes das telas de entrada. Não são testes (não batem em *.test.tsx).

interface OpcoesMontagem {
  caminho: string;
  estado?: unknown;
  reconferirSessao?: AuthContextType['reconferirSessao'];
}

/**
 * Monta a tela num roteador de memória, com um AuthContext falso. Qualquer rota que
 * não seja a da tela mostra o caminho atual em `data-testid="local"`, para testar
 * para onde a navegação foi.
 */
export function montarTela(elemento: ReactElement, opcoes: OpcoesMontagem) {
  const reconferirSessao = opcoes.reconferirSessao ?? vi.fn(async () => undefined);
  const valor: AuthContextType = {
    user: null,
    isAuthenticated: false,
    carregandoSessao: false,
    reconferirSessao,
    logout: vi.fn(async () => undefined),
  };
  const resultado = render(
    <AuthContext.Provider value={valor}>
      <MemoryRouter initialEntries={[{ pathname: opcoes.caminho, state: opcoes.estado }]}>
        <Routes>
          <Route path={opcoes.caminho} element={elemento} />
          <Route path="*" element={<LocalAtualTeste />} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>
  );
  return { ...resultado, reconferirSessao };
}

/** Erro no formato do axios: o que o apiClient entrega às telas. */
export function erroHttp(status: number, mensagem?: string): Error {
  const erro = new Error(`Request failed with status code ${status}`);
  return Object.assign(erro, { response: { status, data: mensagem === undefined ? {} : { error: mensagem } } });
}

/** Erro de rede do axios: sem resposta. */
export function erroDeRede(): Error {
  return new Error('Network Error');
}
