import { api } from '../../services/apiClient';
import type { Direcao, OrdemReceitas, UnidadeBase, UnidadeEmbalagem, GrupoOpcao } from './dominio';
import type { CorpoReceita } from './corpo';
import { MSG_RESPOSTA_PREVIA } from './mensagens';

// Chamadas da tela de receitas. Tudo passa pelo apiClient (cookie httpOnly, sem token).
// Busca e paginação vão em `params` do axios. Dinheiro chega em centavos inteiros (número) e
// quantidades como número; a tela só FORMATA o que a API devolveu, nunca recalcula custo,
// preço ou margem.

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

/** Número ou null (centavos ausentes, como custo de receita nunca salva, ficam null). */
function numeroOuNulo(valor: unknown): number | null {
  return typeof valor === 'number' && Number.isFinite(valor) ? valor : null;
}

function booleano(valor: unknown): boolean {
  return valor === true;
}

export interface ReceitaResumo {
  id: number;
  nome: string;
  categoria: string;
  validade_dias: number | null;
  rendimento_unidades: number;
  custo_unitario_ultimo_centavos: number | null;
  /** Alerta: o preço de algum insumo mudou desde a última gravação. */
  custo_mudou: boolean;
  ativo: boolean;
  updated_at: string;
}

/** Ficha no formato que a API devolve (GET /:id e POST /calcular). Centavos inteiros. */
export interface FichaReceita {
  insumos: { nome: string; custo_centavos: number }[];
  /** Embalagens da despensa (saquinho, palito...): custo no lote e por unidade produzida. */
  embalagens: { nome: string; custo_centavos: number; custo_por_unidade_centavos: number }[];
  embalagem_centavos: number;
  total_insumos_centavos: number;
  mao_de_obra_centavos: number;
  indiretos_centavos: number;
  custo_total_centavos: number;
  custo_unitario_centavos: number;
  preco_sugerido_centavos: number;
  /** null quando o preço é zero: a margem não se aplica. */
  margem_real_percentual: number | null;
  /** Preço sugerido menos o custo exato, em centavos. Vem do servidor (a tela não calcula). */
  lucro_por_unidade_centavos: number;
}

export interface ItemReceita {
  id: number;
  ingrediente_id: number;
  nome: string;
  quantidade: number;
  unidade: UnidadeEmbalagem;
  perda_percentual: number;
  insumo_ativo: boolean;
  tipo: 'ingrediente' | 'embalagem';
}

export interface OpcaoReceita {
  id: number;
  grupo: GrupoOpcao;
  nome: string;
  custo_adicional_centavos: number;
  preco_adicional_centavos: number;
}

export interface ReceitaDetalhe extends ReceitaResumo {
  peso_por_unidade_g: number | null;
  horas: number;
  minutos: number;
  valor_hora_centavos: number;
  indiretos_percentual: number;
  markup_percentual: number;
  embalagem_por_unidade_centavos: number;
  itens: ItemReceita[];
  opcoes: OpcaoReceita[];
  ficha: FichaReceita | null;
  /** União dos alérgenos dos ingredientes. */
  alergenos: string[];
}

export interface PaginaReceitas {
  items: ReceitaResumo[];
  total: number;
  page: number;
  limit: number;
}

export interface InsumoBusca {
  id: number;
  nome: string;
  unidade_base: UnidadeBase;
}

export interface ParametrosListagem {
  q?: string;
  page: number;
  limit: number;
  ordem: OrdemReceitas;
  direcao: Direcao;
  incluir_inativos: boolean;
}

const GRUPOS_VALIDOS: readonly string[] = ['tamanho', 'massa', 'recheio', 'cobertura'];
const UNIDADES_VALIDAS: readonly string[] = ['g', 'kg', 'ml', 'L', 'un'];

/** Lê a ficha da resposta. Sem os campos essenciais, devolve null (a tela trata como erro). */
export function lerFicha(valor: unknown): FichaReceita | null {
  if (!ehDicionario(valor) || !Array.isArray(valor.insumos)) return null;
  if (typeof valor.custo_total_centavos !== 'number') return null;
  return {
    insumos: valor.insumos.filter(ehDicionario).map((item) => ({
      nome: texto(item.nome),
      custo_centavos: numero(item.custo_centavos),
    })),
    embalagens: (Array.isArray(valor.embalagens) ? valor.embalagens : []).filter(ehDicionario).map((item) => ({
      nome: texto(item.nome),
      custo_centavos: numero(item.custo_centavos),
      custo_por_unidade_centavos: numero(item.custo_por_unidade_centavos),
    })),
    embalagem_centavos: numero(valor.embalagem_centavos),
    total_insumos_centavos: numero(valor.total_insumos_centavos),
    mao_de_obra_centavos: numero(valor.mao_de_obra_centavos),
    indiretos_centavos: numero(valor.indiretos_centavos),
    custo_total_centavos: numero(valor.custo_total_centavos),
    custo_unitario_centavos: numero(valor.custo_unitario_centavos),
    preco_sugerido_centavos: numero(valor.preco_sugerido_centavos),
    margem_real_percentual: numeroOuNulo(valor.margem_real_percentual),
    lucro_por_unidade_centavos: numero(valor.lucro_por_unidade_centavos),
  };
}

export function lerResumo(valor: unknown): ReceitaResumo {
  const dados = ehDicionario(valor) ? valor : {};
  return {
    id: numero(dados.id),
    nome: texto(dados.nome),
    categoria: texto(dados.categoria) || 'Outros',
    validade_dias: numeroOuNulo(dados.validade_dias),
    rendimento_unidades: numero(dados.rendimento_unidades),
    custo_unitario_ultimo_centavos: numeroOuNulo(dados.custo_unitario_ultimo_centavos),
    custo_mudou: booleano(dados.custo_mudou),
    ativo: dados.ativo !== false,
    updated_at: texto(dados.updated_at),
  };
}

export function lerDetalhe(valor: unknown): ReceitaDetalhe {
  const dados = ehDicionario(valor) ? valor : {};
  const itens = Array.isArray(dados.itens) ? dados.itens.filter(ehDicionario) : [];
  const opcoes = Array.isArray(dados.opcoes) ? dados.opcoes.filter(ehDicionario) : [];
  return {
    ...lerResumo(dados),
    peso_por_unidade_g: numeroOuNulo(dados.peso_por_unidade_g),
    horas: numero(dados.horas),
    minutos: numero(dados.minutos),
    valor_hora_centavos: numero(dados.valor_hora_centavos),
    indiretos_percentual: numero(dados.indiretos_percentual),
    markup_percentual: numero(dados.markup_percentual),
    embalagem_por_unidade_centavos: numero(dados.embalagem_por_unidade_centavos),
    itens: itens.map((item) => ({
      id: numero(item.id),
      ingrediente_id: numero(item.ingrediente_id),
      nome: texto(item.nome),
      quantidade: numero(item.quantidade),
      unidade: UNIDADES_VALIDAS.includes(texto(item.unidade)) ? (texto(item.unidade) as UnidadeEmbalagem) : 'g',
      perda_percentual: numero(item.perda_percentual),
      insumo_ativo: booleano(item.insumo_ativo),
      tipo: item.tipo === 'embalagem' ? 'embalagem' : 'ingrediente',
    })),
    opcoes: opcoes.map((opcao) => ({
      id: numero(opcao.id),
      grupo: GRUPOS_VALIDOS.includes(texto(opcao.grupo)) ? (texto(opcao.grupo) as GrupoOpcao) : 'tamanho',
      nome: texto(opcao.nome),
      custo_adicional_centavos: numero(opcao.custo_adicional_centavos),
      preco_adicional_centavos: numero(opcao.preco_adicional_centavos),
    })),
    ficha: lerFicha(dados.ficha),
    alergenos: Array.isArray(dados.alergenos) ? dados.alergenos.filter((a): a is string => typeof a === 'string') : [],
  };
}

function lerPagina(valor: unknown, parametros: ParametrosListagem): PaginaReceitas {
  const dados = ehDicionario(valor) ? valor : {};
  const items = Array.isArray(dados.items) ? dados.items.map(lerResumo) : [];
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

/** GET /api/receitas. Só envia `q` quando há busca. */
export async function listarReceitas(parametros: ParametrosListagem, signal?: AbortSignal): Promise<PaginaReceitas> {
  const { data } = await api.get('/receitas', {
    params: {
      page: parametros.page,
      limit: parametros.limit,
      ordem: parametros.ordem,
      direcao: parametros.direcao,
      incluir_inativos: parametros.incluir_inativos ? 'true' : 'false',
      ...(parametros.q ? { q: parametros.q } : {}),
    },
    signal,
  });
  return lerPagina(data, parametros);
}

export async function buscarReceita(id: number, signal?: AbortSignal): Promise<ReceitaDetalhe> {
  const { data } = await api.get(`/receitas/${id}`, { signal });
  return lerDetalhe(data);
}

export async function criarReceita(corpo: CorpoReceita): Promise<ReceitaDetalhe> {
  const { data } = await api.post('/receitas', corpo);
  return lerDetalhe(data);
}

export async function atualizarReceita(id: number, corpo: CorpoReceita): Promise<ReceitaDetalhe> {
  const { data } = await api.put(`/receitas/${id}`, corpo);
  return lerDetalhe(data);
}

export async function duplicarReceita(id: number): Promise<ReceitaDetalhe> {
  const { data } = await api.post(`/receitas/${id}/duplicar`);
  return lerDetalhe(data);
}

/** DELETE desativa a receita (o servidor não apaga). */
export async function desativarReceita(id: number): Promise<void> {
  await api.delete(`/receitas/${id}`);
}

/**
 * Prévia da ficha sem gravar: mesmo corpo do POST, resposta { ficha } no formato do GET.
 * Resposta sem ficha válida vira erro (a tela mostra "tentar de novo").
 */
export async function calcularPrevia(
  corpo: CorpoReceita,
  signal: AbortSignal
): Promise<{ ficha: FichaReceita; alergenos: string[] }> {
  const { data } = await api.post('/receitas/calcular', corpo, { signal });
  const dados = ehDicionario(data) ? data : {};
  const ficha = lerFicha(dados.ficha);
  if (ficha === null) throw new Error(MSG_RESPOSTA_PREVIA);
  const alergenos = Array.isArray(dados.alergenos) ? dados.alergenos.filter((a): a is string => typeof a === 'string') : [];
  return { ficha, alergenos };
}

export interface ItemDespensa {
  id: number;
  nome: string;
  tipo: 'ingrediente' | 'embalagem';
  unidade_base: UnidadeBase;
  tamanho_embalagem_base: number;
}

/** Despensa inteira (itens ATIVOS) para os seletores da receita: ingredientes e embalagens. */
export async function listarDespensa(signal?: AbortSignal): Promise<ItemDespensa[]> {
  const { data } = await api.get('/insumos', {
    params: { page: 1, limit: 100, ordem: 'nome', direcao: 'asc', incluir_inativos: 'false' },
    signal,
  });
  const dados = ehDicionario(data) ? data : {};
  const items = Array.isArray(dados.items) ? dados.items.filter(ehDicionario) : [];
  return items
    .filter((item) => item.ativo !== false)
    .map((item) => ({
      id: numero(item.id),
      nome: texto(item.nome),
      tipo: item.tipo === 'embalagem' ? 'embalagem' : 'ingrediente',
      unidade_base: item.unidade_base === 'ml' || item.unidade_base === 'un' ? item.unidade_base : 'g',
      tamanho_embalagem_base: numero(item.tamanho_embalagem_base),
    }));
}
