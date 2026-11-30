import { api } from '../../services/apiClient';
import type { Direcao, OrdemInsumos, UnidadeBase } from './dominio';
import type { CorpoInsumo } from './validacao';

// Chamadas da tela de insumos. Tudo passa pelo apiClient (cookie httpOnly, sem token).
// A busca vai em `params` do axios, nunca concatenada na URL.

export type TipoInsumo = 'ingrediente' | 'embalagem';

export interface Insumo {
  id: number;
  nome: string;
  /** Embalagem (saquinho, palito, adesivo, caixa) tem custo por unidade e entra por unidade produzida. */
  tipo: TipoInsumo;
  unidade_base: UnidadeBase;
  tamanho_embalagem_base: number;
  preco_embalagem_centavos: number;
  /** Centavos por unidade base, texto com 4 casas. Calculado pelo servidor. */
  custo_por_unidade_base: string;
  alergenos: string[];
  estoque_minimo_base: number;
  /** Saldo atual na unidade base (soma do livro de estoque). */
  saldo_base: number;
  /** Atual <= mínimo (com mínimo cadastrado): alerta "Estoque Baixo". */
  estoque_baixo: boolean;
  ativo: boolean;
  created_at: string;
  updated_at: string;
}

export interface PaginaInsumos {
  items: Insumo[];
  total: number;
  page: number;
  limit: number;
}

export interface ParametrosListagem {
  q?: string;
  page: number;
  limit: number;
  ordem: OrdemInsumos;
  direcao: Direcao;
  incluir_inativos: boolean;
  tipo?: TipoInsumo;
  estoque_baixo?: boolean;
}

type Dicionario = Record<string, unknown>;

function ehDicionario(valor: unknown): valor is Dicionario {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

function texto(valor: unknown): string {
  return typeof valor === 'string' ? valor : '';
}

function numero(valor: unknown): number {
  return typeof valor === 'number' && Number.isFinite(valor) ? valor : 0;
}

/** Lê um insumo da resposta com cuidado: campo ausente ou de tipo errado vira valor neutro. */
export function lerInsumo(valor: unknown): Insumo {
  const dados = ehDicionario(valor) ? valor : {};
  const alergenos = Array.isArray(dados.alergenos)
    ? dados.alergenos.filter((item): item is string => typeof item === 'string')
    : [];
  return {
    id: numero(dados.id),
    nome: texto(dados.nome),
    tipo: dados.tipo === 'embalagem' ? 'embalagem' : 'ingrediente',
    unidade_base: dados.unidade_base === 'ml' || dados.unidade_base === 'un' ? dados.unidade_base : 'g',
    tamanho_embalagem_base: numero(dados.tamanho_embalagem_base),
    preco_embalagem_centavos: numero(dados.preco_embalagem_centavos),
    custo_por_unidade_base: texto(dados.custo_por_unidade_base),
    alergenos,
    estoque_minimo_base: numero(dados.estoque_minimo_base),
    saldo_base: numero(dados.saldo_base),
    estoque_baixo: dados.estoque_baixo === true,
    ativo: dados.ativo === true,
    created_at: texto(dados.created_at),
    updated_at: texto(dados.updated_at),
  };
}

function lerPagina(valor: unknown, parametros: ParametrosListagem): PaginaInsumos {
  const dados = ehDicionario(valor) ? valor : {};
  const items = Array.isArray(dados.items) ? dados.items.map(lerInsumo) : [];
  return {
    items,
    total: numero(dados.total),
    page: numero(dados.page) || parametros.page,
    limit: numero(dados.limit) || parametros.limit,
  };
}

/** Status HTTP de um erro do axios, ou null se não houve resposta do servidor. */
export function statusDoErro(erro: unknown): number | null {
  const status = (erro as { response?: { status?: unknown } } | null | undefined)?.response?.status;
  return typeof status === 'number' ? status : null;
}

/** GET /api/insumos. Só envia o que tem valor, mais os parâmetros de ordenação e paginação. */
export async function listarInsumos(parametros: ParametrosListagem): Promise<PaginaInsumos> {
  const { data } = await api.get('/insumos', {
    params: {
      page: parametros.page,
      limit: parametros.limit,
      ordem: parametros.ordem,
      direcao: parametros.direcao,
      incluir_inativos: parametros.incluir_inativos ? 'true' : 'false',
      ...(parametros.q ? { q: parametros.q } : {}),
      ...(parametros.tipo ? { tipo: parametros.tipo } : {}),
      ...(parametros.estoque_baixo ? { estoque_baixo: 'true' } : {}),
    },
  });
  return lerPagina(data, parametros);
}

export async function criarInsumo(corpo: CorpoInsumo): Promise<Insumo> {
  const { data } = await api.post('/insumos', corpo);
  return lerInsumo(data);
}

export async function atualizarInsumo(id: number, corpo: CorpoInsumo): Promise<Insumo> {
  const { data } = await api.patch(`/insumos/${id}`, corpo);
  return lerInsumo(data);
}

/** Desativar e reativar usam o mesmo PATCH (o DELETE do backend só desativa). */
export async function alterarAtivoInsumo(id: number, ativo: boolean): Promise<Insumo> {
  const { data } = await api.patch(`/insumos/${id}`, { ativo });
  return lerInsumo(data);
}

/**
 * Acerta o estoque atual: lança um movimento no livro de estoque (POST /api/estoque/movimentos).
 * Entrada soma ao saldo; ajuste (acréscimo ou redução) corrige para a contagem real.
 * A quantidade vai na unidade base do item, como texto com ponto.
 */
export async function lancarEstoque(
  id: number,
  movimento: { tipo: 'entrada' | 'ajuste'; quantidade: string; unidade: UnidadeBase; sentido?: 'acrescimo' | 'reducao'; motivo?: string }
): Promise<void> {
  await api.post('/estoque/movimentos', { item_id: id, ...movimento });
}
