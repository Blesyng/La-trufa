import { api } from '../../services/apiClient';
import type { Direcao, OrdemInsumos, TipoInsumo, UnidadeBase, UnidadeEmbalagem } from './dominio';
import type { CorpoInsumo } from './validacao';
import type { Nutriente } from '../fidelidade/lotes/api';

// Chamadas da tela de insumos e do estoque de dindin. Tudo passa pelo apiClient (cookie httpOnly, sem token).
// A busca vai em `params` do axios, nunca concatenada na URL.

export type { TipoInsumo };

export type ValoresNutricao = Record<Exclude<Nutriente, 'lactose_g'>, number> & { lactose_g: number | null };

/** Rótulo digitado pela loja: por 100 g (ou 100 ml). */
export interface NutricaoInsumo {
  por_100: ValoresNutricao | null;
  peso_unidade_g: number | null;
}

export interface ReferenciaNutricional {
  rotulo: string;
  desprezivel: boolean;
  por_100: ValoresNutricao | null;
  peso_unidade_g?: number | null;
}

export interface Insumo {
  id: number;
  nome: string;
  /** Ingrediente (receita), embalagem (por unidade produzida) ou utensílio (equipamento/material). */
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
  nutricao?: NutricaoInsumo | null;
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

export interface MovimentoEstoqueCorpo {
  tipo: 'entrada' | 'perda' | 'ajuste';
  quantidade: string;
  unidade: UnidadeEmbalagem;
  sentido?: 'acrescimo' | 'reducao';
  motivo?: string;
  registrar_financeiro?: boolean;
  valor_centavos?: number;
  data_compra?: string;
}

/** Parte do saldo do freezer com a mesma produção e validade (datas AAAA-MM-DD). */
export interface LoteFreezer {
  quantidade: number;
  fabricado_em: string;
  validade_em: string;
}

export interface ProdutoEstoque {
  id: number;
  nome: string;
  categoria: string | null;
  preco_centavos: number;
  preco_99food_centavos: number | null;
  foto: string | null;
  recipe_id: number | null;
  estoque_minimo: number;
  saldo_unidades: number;
  estoque_baixo: boolean;
  /** Minutos de trabalho por unidade, pela receita. */
  minutos_unidade?: number | null;
  /** Dias sugeridos: os da receita ou 45. */
  validade_dias: number;
  /** O que vence primeiro vem primeiro. */
  lotes: LoteFreezer[];
}

export interface ListaProdutosEstoque {
  items: ProdutoEstoque[];
  total: number;
}

export interface CorpoMovimentoProduto {
  product_id: number;
  tipo: 'producao' | 'perda' | 'ajuste';
  quantidade: number;
  sentido?: 'acrescimo' | 'reducao';
  motivo?: string;
  baixar_insumos?: boolean;
  fabricado_em?: string;
  validade_dias?: number;
  /** Tempo real da produção. Sem ele, vale o da receita. */
  minutos_producao?: number;
  /** Cria o lote e um código de fidelidade por unidade (até 300). */
  gerar_etiquetas?: boolean;
}

export interface RespostaMovimentoProduto {
  movimento: {
    id: number;
    tipo: string;
    delta_base: number;
  };
  saldo_unidades: number;
  lote?: { id: number; codigo_lote: string };
}

export async function buscarReferenciaNutricional(nome: string): Promise<ReferenciaNutricional | null> {
  const { data } = await api.get<{ referencia?: ReferenciaNutricional | null }>('/insumos/referencia-nutricional', { params: { nome } });
  return data.referencia ?? null;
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

function numeroOuNulo(valor: unknown): number | null {
  return typeof valor === 'number' && Number.isFinite(valor) ? valor : null;
}

/** Lê um insumo da resposta com cuidado: campo ausente ou de tipo errado vira valor neutro. */
export function lerInsumo(valor: unknown): Insumo {
  const dados = ehDicionario(valor) ? valor : {};
  const alergenos = Array.isArray(dados.alergenos)
    ? dados.alergenos.filter((item): item is string => typeof item === 'string')
    : [];
  const tipo: TipoInsumo =
    dados.tipo === 'embalagem' || dados.tipo === 'utensilio' ? dados.tipo : 'ingrediente';
  return {
    id: numero(dados.id),
    nome: texto(dados.nome),
    tipo,
    unidade_base: dados.unidade_base === 'ml' || dados.unidade_base === 'un' ? dados.unidade_base : 'g',
    tamanho_embalagem_base: numero(dados.tamanho_embalagem_base),
    preco_embalagem_centavos: numero(dados.preco_embalagem_centavos),
    custo_por_unidade_base: texto(dados.custo_por_unidade_base),
    alergenos,
    estoque_minimo_base: numero(dados.estoque_minimo_base),
    saldo_base: numero(dados.saldo_base),
    estoque_baixo: dados.estoque_baixo === true,
    ativo: dados.ativo === true,
    nutricao: ehDicionario(dados.nutricao) ? (dados.nutricao as unknown as NutricaoInsumo) : null,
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

export function lerProdutoEstoque(valor: unknown): ProdutoEstoque {
  const dados = ehDicionario(valor) ? valor : {};
  return {
    minutos_unidade: numeroOuNulo(dados.minutos_unidade),
    id: numero(dados.id),
    nome: texto(dados.nome),
    categoria: typeof dados.categoria === 'string' ? dados.categoria : null,
    preco_centavos: numero(dados.preco_centavos),
    preco_99food_centavos: numeroOuNulo(dados.preco_99food_centavos),
    foto: typeof dados.foto === 'string' ? dados.foto : null,
    recipe_id: numeroOuNulo(dados.recipe_id),
    estoque_minimo: numero(dados.estoque_minimo),
    saldo_unidades: numero(dados.saldo_unidades),
    estoque_baixo: dados.estoque_baixo === true,
    validade_dias: numero(dados.validade_dias) || 45,
    lotes: (Array.isArray(dados.lotes) ? dados.lotes : []).filter(ehDicionario).map((l) => ({
      quantidade: numero(l.quantidade),
      fabricado_em: texto(l.fabricado_em),
      validade_em: texto(l.validade_em),
    })),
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

/** GET /api/insumos/:id. */
export async function buscarInsumo(id: number): Promise<Insumo> {
  const { data } = await api.get(`/insumos/${id}`);
  return lerInsumo(data);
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
 * Acerta o estoque atual ou registra compra/reposição: lança um movimento no livro de estoque
 * (POST /api/estoque/movimentos). Entrada soma ao saldo e pode contabilizar no financeiro.
 */
export async function lancarEstoque(id: number, movimento: MovimentoEstoqueCorpo): Promise<void> {
  await api.post('/estoque/movimentos', { item_id: id, ...movimento });
}

/** GET /api/estoque/produtos: sabores prontos no freezer com saldo e alerta de mínimo. */
export async function listarProdutosEstoque(): Promise<ListaProdutosEstoque> {
  const { data } = await api.get('/estoque/produtos');
  const dados = ehDicionario(data) ? data : {};
  const items = Array.isArray(dados.items) ? dados.items.map(lerProdutoEstoque) : [];
  return { items, total: numero(dados.total) || items.length };
}

/** POST /api/estoque/produtos/movimentos: produção (+), perda (-) ou ajuste de dindins no freezer. */
export async function registrarMovimentoProduto(corpo: CorpoMovimentoProduto): Promise<RespostaMovimentoProduto> {
  const { data } = await api.post<RespostaMovimentoProduto>('/estoque/produtos/movimentos', corpo);
  return data;
}

/** PATCH /api/estoque/produtos/:id/minimo: define a quantidade mínima de alerta no freezer. */
export async function atualizarMinimoProduto(
  id: number,
  estoque_minimo: number
): Promise<{ id: number; estoque_minimo: number }> {
  const { data } = await api.patch<{ id: number; estoque_minimo: number }>(`/estoque/produtos/${id}/minimo`, {
    estoque_minimo,
  });
  return data;
}

/** GET /api/estoque/configuracao: a loja aceita vender ou produzir com saldo insuficiente? */
export async function lerPermiteNegativo(): Promise<boolean> {
  const { data } = await api.get<{ permite_negativo?: boolean }>('/estoque/configuracao');
  return data?.permite_negativo === true;
}

/** PUT /api/estoque/configuracao (só owner). */
export async function salvarPermiteNegativo(permite: boolean): Promise<boolean> {
  const { data } = await api.put<{ permite_negativo?: boolean }>('/estoque/configuracao', { permite_negativo: permite });
  return data?.permite_negativo === true;
}
