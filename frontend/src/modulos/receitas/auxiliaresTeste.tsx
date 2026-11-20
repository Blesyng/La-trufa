import { vi } from 'vitest';
import { AxiosError, CanceledError, type AxiosAdapter, type AxiosResponse } from 'axios';
import { api } from '../../services/apiClient';
import { prepararAmbiente, renderizarCasca, USUARIO_DONO } from '../casca/auxiliaresTeste';
import type { FichaReceita, ReceitaDetalhe, ReceitaResumo } from './api';
import { rotas as rotasReceitas } from './rotas';

// Auxiliares dos testes de receitas. Não é arquivo de teste (não casa com *.test.*).
// A API falsa entra pelo adaptador do axios: o apiClient real (interceptores e erros) roda de
// verdade. O adaptador respeita o AbortSignal (cancelamento) e pode ignorá-lo, para simular uma
// resposta velha chegando depois da nova.

export interface Chamada {
  metodo: string;
  url: string;
  params: Record<string, unknown> | undefined;
  corpo: unknown;
  signal: AbortSignal | undefined;
}

export interface Resposta {
  status: number;
  corpo?: unknown;
  /** Espera antes de responder (ms). */
  atrasoMs?: number;
  /** true: a resposta chega mesmo depois de o pedido ser cancelado (resposta velha). */
  ignorarSinal?: boolean;
}

export type Roteiro = Record<string, Resposta | ((chamada: Chamada) => Resposta | Promise<Resposta>)>;

/** Respostas nunca resolvidas: pedido pendente para o teste controlar. */
export const PENDENTE = new Promise<Resposta>(() => {});

export function instalarApi(roteiro: Roteiro, registro: Chamada[] = []): Chamada[] {
  const adaptador: AxiosAdapter = (config) =>
    new Promise<AxiosResponse>((resolver, rejeitar) => {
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
      const sinal = config.signal as AbortSignal | undefined;
      const chamada: Chamada = {
        metodo,
        url,
        params: config.params as Record<string, unknown> | undefined,
        corpo,
        signal: sinal,
      };
      registro.push(chamada);

      const entrada = roteiro[`${metodo} ${url}`] ?? { status: 404, corpo: { error: 'Não encontrado' } };
      Promise.resolve(typeof entrada === 'function' ? entrada(chamada) : entrada).then((resposta) => {
        const responder = () => {
          const montada: AxiosResponse = { data: resposta.corpo ?? {}, status: resposta.status, statusText: '', headers: {}, config };
          if (resposta.status >= 200 && resposta.status < 300) {
            resolver(montada);
          } else {
            rejeitar(new AxiosError('falha simulada', 'ERR_BAD_RESPONSE', config, undefined, montada));
          }
        };
        if (!resposta.ignorarSinal) {
          sinal?.addEventListener('abort', () => rejeitar(new CanceledError(undefined, config)));
        }
        if (sinal?.aborted && !resposta.ignorarSinal) {
          rejeitar(new CanceledError(undefined, config));
          return;
        }
        setTimeout(responder, resposta.atrasoMs ?? 0);
      });
    });
  api.defaults.adapter = adaptador;
  return registro;
}

/** Chamadas feitas para um método e caminho. */
export function chamadasDe(registro: Chamada[], metodo: string, url: string): Chamada[] {
  return registro.filter((c) => c.metodo === metodo && c.url === url);
}

export function ultimaChamadaDe(registro: Chamada[], metodo: string, url: string): Chamada | undefined {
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

/** Sessão logada, assinatura e catálogo de planos: o mínimo para a casca abrir. */
export function sessaoLogada(usuario: Record<string, unknown> = USUARIO_DONO): Roteiro {
  return {
    'GET /auth/session': { status: 200, corpo: { user: usuario } },
    'GET /assinatura': {
      status: 200,
      corpo: {
        plano: { codigo: 'gratis', nome: 'Grátis', preco_centavos: 0, limites: { receitas: 6 }, recursos: [] },
        situacao: 'ativa',
        trial_ate: null,
      },
    },
    'GET /planos': { status: 200, corpo: { planos: [] } },
  };
}

export const USUARIO_GERENTE = { ...USUARIO_DONO, id: 2, nome: 'Gerente Teste', email: 'gerente@loja.exemplo', papel: 'manager' };

/** Prepara o ambiente e monta a casca numa rota de memória (receitas). */
export function prepararTela(roteiro: Roteiro, { desktop = true, rota = '/receitas' }: { desktop?: boolean; rota?: string } = {}): Chamada[] {
  prepararAmbiente();
  definirDesktop(desktop);
  const registro = instalarApi(roteiro);
  renderizarCasca({ rotas: rotasReceitas, rota });
  return registro;
}

// ---- Fixtures: insumos e a Trufa de Maracujá (exemplo do backend, em centavos) ----------------

export const INSUMO_CHOCOLATE = { id: 1, nome: 'Chocolate meio amargo', unidade_base: 'g', ativo: true };
export const INSUMO_CREME = { id: 2, nome: 'Creme de leite', unidade_base: 'g', ativo: true };
export const INSUMO_OVO = { id: 3, nome: 'Ovo', unidade_base: 'un', ativo: true };
export const INSUMO_ACUCAR_ANTIGO = { id: 4, nome: 'Açúcar antigo', unidade_base: 'g', ativo: false };
export const TODOS_INSUMOS = [INSUMO_CHOCOLATE, INSUMO_CREME, INSUMO_OVO, INSUMO_ACUCAR_ANTIGO];

/** Resposta de GET /insumos: filtra pelo nome e respeita incluir_inativos (como o servidor). */
export function respostaInsumos(chamada: Chamada): Resposta {
  const params = chamada.params ?? {};
  const q = typeof params.q === 'string' ? params.q.toLowerCase() : '';
  const incluirInativos = params.incluir_inativos === 'true';
  const itens = TODOS_INSUMOS
    .filter((insumo) => insumo.nome.toLowerCase().includes(q))
    .filter((insumo) => incluirInativos || insumo.ativo);
  return { status: 200, corpo: { items: itens, total: itens.length, page: 1, limit: 10 } };
}

/** Ficha da Trufa de Maracujá: insumos 2450, MO 2250, indiretos 470, total 5170, preço 414, margem 50,05. */
export const FICHA_TRUFA: FichaReceita = {
  insumos: [
    { nome: 'Chocolate meio amargo', custo_centavos: 1800 },
    { nome: 'Creme de leite', custo_centavos: 650 },
  ],
  embalagem_centavos: 0,
  total_insumos_centavos: 2450,
  mao_de_obra_centavos: 2250,
  indiretos_centavos: 470,
  custo_total_centavos: 5170,
  custo_unitario_centavos: 207,
  preco_sugerido_centavos: 414,
  margem_real_percentual: 50.05,
  lucro_por_unidade_centavos: 207,
};

export function receitaDetalhe(extra: Partial<ReceitaDetalhe> = {}): ReceitaDetalhe {
  return {
    id: 7,
    nome: 'Trufa de Maracujá',
    rendimento_unidades: 25,
    peso_por_unidade_g: null,
    horas: 1,
    minutos: 30,
    valor_hora_centavos: 1500,
    indiretos_percentual: 10,
    markup_percentual: 100,
    embalagem_por_unidade_centavos: 0,
    custo_unitario_ultimo_centavos: 207,
    custo_mudou: false,
    ativo: true,
    updated_at: '2026-11-01T10:00:00Z',
    itens: [
      { id: 11, ingrediente_id: 1, nome: 'Chocolate meio amargo', quantidade: 400, unidade: 'g', perda_percentual: 0, insumo_ativo: true },
      { id: 12, ingrediente_id: 2, nome: 'Creme de leite', quantidade: 150, unidade: 'g', perda_percentual: 0, insumo_ativo: true },
    ],
    opcoes: [],
    ficha: FICHA_TRUFA,
    ...extra,
  };
}

/** Resumo de lista (mesmo formato de GET /api/receitas). */
export function receitaResumo(extra: Partial<ReceitaResumo> = {}): ReceitaResumo {
  return {
    id: 7,
    nome: 'Trufa de Maracujá',
    rendimento_unidades: 25,
    custo_unitario_ultimo_centavos: 207,
    custo_mudou: false,
    ativo: true,
    updated_at: '2026-11-01T10:00:00Z',
    ...extra,
  };
}

/** Corpo de GET /api/receitas com os itens dados. */
export function paginaReceitas(items: ReceitaResumo[], total = items.length, page = 1): Resposta {
  return { status: 200, corpo: { items, total, page, limit: 20 } };
}

/** Espera o tempo de debounce mais uma folga (testes com temporizador real). */
export function esperar(ms: number): Promise<void> {
  return new Promise((resolver) => setTimeout(resolver, ms));
}
