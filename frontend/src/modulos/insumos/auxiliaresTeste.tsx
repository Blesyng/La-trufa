import { AxiosError, type AxiosAdapter, type AxiosResponse } from 'axios';
import { vi } from 'vitest';
import { api } from '../../services/apiClient';
import { prepararAmbiente, renderizarCasca, USUARIO_DONO } from '../casca/auxiliaresTeste';
import type { Insumo } from './api';
import { rotas as rotasInsumos } from './rotas';

// Auxiliares dos testes de insumos. Não é arquivo de teste (não casa com *.test.*).
// A API falsa entra pelo adaptador do axios, então o apiClient real (interceptores e
// tratamento de erro) é exercitado de verdade. Ninguém mocka o apiClient inteiro.

export interface Chamada {
  metodo: string;
  url: string;
  params: Record<string, unknown> | undefined;
  corpo: unknown;
}

export interface Resposta {
  status: number;
  corpo?: unknown;
}

/** Resposta fixa, ou função que decide (pode demorar: promise que não resolve = pendente). */
export type Roteiro = Record<string, Resposta | ((chamada: Chamada) => Resposta | Promise<Resposta>)>;

export function instalarApi(roteiro: Roteiro, registro: Chamada[] = []): Chamada[] {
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
    const chamada: Chamada = {
      metodo,
      url,
      params: config.params as Record<string, unknown> | undefined,
      corpo,
    };
    registro.push(chamada);

    const entrada = roteiro[`${metodo} ${url}`] ?? { status: 404, corpo: { error: 'Não encontrado' } };
    const resposta = typeof entrada === 'function' ? entrada(chamada) : entrada;
    return Promise.resolve(resposta).then((r) => {
      const montada: AxiosResponse = { data: r.corpo ?? {}, status: r.status, statusText: '', headers: {}, config };
      if (r.status >= 200 && r.status < 300) return montada;
      throw new AxiosError('falha simulada', 'ERR_BAD_RESPONSE', config, undefined, montada);
    });
  };
  api.defaults.adapter = adaptador;
  return registro;
}

/** Sessão logada e assinatura, o mínimo para a casca abrir. */
export function sessaoLogada(usuario: Record<string, unknown> = USUARIO_DONO): Roteiro {
  return {
    'GET /auth/session': { status: 200, corpo: { user: usuario } },
    'GET /assinatura': {
      status: 200,
      corpo: {
        plano: { codigo: 'gratis', nome: 'Grátis', preco_centavos: 0, limites: {}, recursos: [] },
        situacao: 'ativa',
        trial_ate: null,
      },
    },
    'GET /planos': { status: 200, corpo: { planos: [] } },
  };
}

export const USUARIO_GERENTE = { ...USUARIO_DONO, id: 2, nome: 'Gerente Teste', email: 'gerente@loja.exemplo', papel: 'manager' };

/** Insumo de exemplo: 1,5 kg a R$ 12,50 (custo 0.8333 centavos por g). */
export function insumo(extra: Partial<Insumo> = {}): Insumo {
  return {
    id: 1,
    nome: 'Farinha de trigo',
    tipo: 'ingrediente',
    unidade_base: 'g',
    tamanho_embalagem_base: 1500,
    preco_embalagem_centavos: 1250,
    custo_por_unidade_base: '0.8333',
    alergenos: ['trigo'],
    estoque_minimo_base: 500,
    saldo_base: 2000,
    estoque_baixo: false,
    ativo: true,
    created_at: '2026-01-01T10:00:00Z',
    updated_at: '2026-01-02T10:00:00Z',
    ...extra,
  };
}

export function paginaDe(items: Insumo[], total = items.length, page = 1): Resposta {
  return { status: 200, corpo: { items, total, page, limit: 20 } };
}

/** Chamadas feitas para um caminho de insumos (GET, POST, PATCH). */
export function chamadasDe(registro: Chamada[], metodo: string, url = '/insumos'): Chamada[] {
  return registro.filter((c) => c.metodo === metodo && c.url === url);
}

export function ultimaChamadaDe(registro: Chamada[], metodo: string, url = '/insumos'): Chamada | undefined {
  const achadas = chamadasDe(registro, metodo, url);
  return achadas[achadas.length - 1];
}

/** Simula a largura da tela: true = desktop (tabela), false = celular (cartões). */
export function definirDesktop(desktop: boolean): void {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: desktop,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

/** Prepara o ambiente (casca e celular) e monta a tela de insumos numa rota de memória. */
export function prepararTela(roteiro: Roteiro, desktop = false, rota = '/despensa'): Chamada[] {
  prepararAmbiente();
  definirDesktop(desktop);
  const registro = instalarApi(roteiro);
  renderizarCasca({ rotas: rotasInsumos, rota });
  return registro;
}

export { rotasInsumos };
