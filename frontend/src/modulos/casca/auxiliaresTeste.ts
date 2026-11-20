import { createElement, lazy } from 'react';
import { render } from '@testing-library/react';
import { AxiosError, type AxiosAdapter, type AxiosResponse } from 'axios';
import { House } from 'lucide-react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { vi } from 'vitest';
import { api } from '../../services/apiClient';
import { AuthProvider } from '../../context/AuthContext';
import { ConfirmProvider } from '../../context/ConfirmContext';
import { ToastProvider } from '../../context/ToastContext';
import type { GrupoMenu, RotaModulo } from '../tipos';
import { RotasApp } from './RotasApp';
import { esquecerUsuariosTratados } from './consentimentos';

// Auxiliares de teste da casca. Não é arquivo de teste (não casa com *.test.*).
// A API falsa entra pelo adaptador do axios, então o apiClient real (interceptores,
// cookies, refresh) é exercitado de verdade.

export type RespostaFalsa = { status: number; corpo?: unknown } | { pendente: true };
export type Roteiro = Record<string, RespostaFalsa>;

export interface ChamadaRegistrada {
  metodo: string;
  url: string;
  corpo: unknown;
}

/** Chave do roteiro: 'METODO /caminho' (sem o prefixo /api). */
export function instalarApi(roteiro: Roteiro, registro: ChamadaRegistrada[] = []): ChamadaRegistrada[] {
  const adaptador: AxiosAdapter = (config) => {
    const metodo = (config.method ?? 'get').toUpperCase();
    const url = (config.url ?? '').split('?')[0];
    let corpo: unknown = config.data;
    if (typeof corpo === 'string' && corpo !== '') {
      try {
        corpo = JSON.parse(corpo);
      } catch {
        // Corpo que não é JSON segue como texto.
      }
    }
    registro.push({ metodo, url, corpo });

    const entrada = roteiro[`${metodo} ${url}`] ?? { status: 404, corpo: { error: 'Não encontrado' } };
    if ('pendente' in entrada) return new Promise<AxiosResponse>(() => {});

    const resposta: AxiosResponse = {
      data: entrada.corpo ?? {},
      status: entrada.status,
      statusText: '',
      headers: {},
      config,
    };
    if (entrada.status >= 200 && entrada.status < 300) return Promise.resolve(resposta);
    return Promise.reject(new AxiosError('falha simulada', 'ERR_BAD_RESPONSE', config, undefined, resposta));
  };
  api.defaults.adapter = adaptador;
  return registro;
}

/** Corpo (já convertido de JSON) da última chamada com este método e caminho. */
export function ultimoCorpo(registro: ChamadaRegistrada[], metodo: string, url: string): unknown {
  const achadas = registro.filter((c) => c.metodo === metodo && c.url === url);
  return achadas.length > 0 ? achadas[achadas.length - 1].corpo : undefined;
}

export function contarChamadas(registro: ChamadaRegistrada[], metodo: string, url: string): number {
  return registro.filter((c) => c.metodo === metodo && c.url === url).length;
}

/** Prepara o ambiente de cada teste: API falsa limpa, matchMedia, storage e consentimentos. */
export function prepararAmbiente(): void {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
  window.localStorage.clear();
  window.sessionStorage.clear();
  esquecerUsuariosTratados();
  instalarApi({});
}

export const USUARIO_DONO = {
  id: 1,
  nome: 'Ana Souza',
  email: 'ana@loja.exemplo',
  papel: 'owner',
  organization_id: 10,
  organization: { nome: 'Doces da Ana', slug: 'doces-da-ana' },
};

export const USUARIO_ATENDENTE = {
  id: 3,
  nome: 'Bruno Lima',
  email: 'bruno@loja.exemplo',
  papel: 'staff',
  organization_id: 10,
  organization: { nome: 'Doces da Ana', slug: 'doces-da-ana' },
};

export const PLANO_GRATIS = {
  codigo: 'gratis',
  nome: 'Grátis',
  preco_centavos: 0,
  limites: { receitas: 6 },
  recursos: ['receitas_ilimitadas'],
};

export const PLANO_LOJA = {
  codigo: 'loja',
  nome: 'Loja',
  preco_centavos: 4990,
  limites: {},
  recursos: ['receitas_ilimitadas', 'loja_online', 'pdv'],
};

export const CATALOGO_PLANOS = { planos: [PLANO_GRATIS, PLANO_LOJA] };

/** Roteiro com sessão logada, assinatura e catálogo; `extras` sobrescreve ou acrescenta. */
export function roteiroLogado(
  usuario: Record<string, unknown> = USUARIO_DONO,
  assinatura: Record<string, unknown> = { plano: PLANO_GRATIS, situacao: 'ativa', trial_ate: null },
  extras: Roteiro = {}
): Roteiro {
  return {
    'GET /auth/session': { status: 200, corpo: { user: usuario } },
    'GET /assinatura': { status: 200, corpo: assinatura },
    'GET /planos': { status: 200, corpo: CATALOGO_PLANOS },
    ...extras,
  };
}

/** Rota com menu para testes de navegação (página com texto simples). */
export function rotaComMenu(caminho: string, rotulo: string, grupo: GrupoMenu, ordem: number): RotaModulo {
  return rotaFalsa(caminho, `PAGINA ${rotulo}`, { menu: { rotulo, icone: House, grupo, ordem } });
}

/** Rota falsa para testes: texto simples, carregada de forma preguiçosa como nas telas reais. */
export function rotaFalsa(caminho: string, texto: string, extras: Partial<RotaModulo> = {}): RotaModulo {
  return {
    caminho,
    elemento: lazy(async () => ({ default: () => createElement('p', null, texto) })),
    ...extras,
  };
}

/** Mostra a localização atual (pathname e state.from) para os testes de redirecionamento. */
export function SondaLocal() {
  const local = useLocation();
  const from = (local.state as { from?: unknown } | null)?.from;
  return createElement(
    'div',
    { 'data-testid': 'local', 'data-caminho': local.pathname, 'data-from': typeof from === 'string' ? from : '' },
    local.pathname
  );
}

export interface OpcoesRenderizacao {
  rotas: RotaModulo[];
  rota?: string | { pathname: string; state?: unknown };
}

/** Renderiza a árvore completa da casca (providers + rotas) num roteador de memória. */
export function renderizarCasca({ rotas, rota = '/' }: OpcoesRenderizacao) {
  return render(
    createElement(
      ToastProvider,
      null,
      createElement(
        ConfirmProvider,
        null,
        createElement(
          AuthProvider,
          null,
          createElement(
            MemoryRouter,
            { initialEntries: [rota] },
            createElement(SondaLocal),
            createElement(RotasApp, { rotas })
          )
        )
      )
    )
  );
}

