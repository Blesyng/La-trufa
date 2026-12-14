import axios from 'axios';
import { api } from '../../../services/apiClient';

export type Nutriente =
  | 'kcal' | 'carboidratos_g' | 'acucares_totais_g' | 'acucares_adicionados_g' | 'lactose_g' | 'proteinas_g'
  | 'gorduras_totais_g' | 'gorduras_saturadas_g' | 'gorduras_trans_g' | 'fibra_g' | 'sodio_mg';

export interface TabelaNutricao {
  /** Algum ingrediente usou valor de referência em vez do rótulo. */
  estimado: boolean;
  /** Dindim é por volume (120 ml); o resto, por peso. */
  medida?: 'ml' | 'g';
  /** Tamanho da porção, na unidade de `medida`. */
  porcao_g: number;
  linhas: Partial<Record<Nutriente, { por_100g: number; por_porcao: number; vd: number | null }>>;
}

export interface NutricaoLote extends Partial<TabelaNutricao> {
  completo: boolean;
  faltando: { nome: string; motivo: 'valores' | 'peso' }[];
  contem_lactose: boolean | null;
  /** Quanto a receita daria por unidade: muito longe da porção, o rendimento está errado. */
  volume_por_unidade_ml?: number;
}

/** Ingrediente da receita atual e o que ele traz para o aviso da etiqueta. */
export interface IngredienteDoLote {
  id: number;
  nome: string;
  alergenos: string[];
  lactose: 'sim' | 'nao' | 'incerto';
  /** Laticínio sem o alérgeno leite marcado (zero lactose também tem a proteína do leite). */
  falta_leite: boolean;
  reconhecido: boolean;
}

export interface DadosLote {
  fabricado_em: string;
  validade_em: string;
  quantidade: number;
}

export interface ProducaoSemEtiqueta extends DadosLote {
  movimento_id: number;
  sabor_nome: string;
}

export interface LoteProducao {
  id: number;
  sabor_nome: string;
  codigo_lote: string;
  token: string;
  quantidade: number;
  fabricado_em: string;
  validade_em: string;
  ingredientes: string[];
  alergenos: string[];
  nutricao?: NutricaoLote | null;
  /** O sabor é vendido como zero lactose (nome ou categoria). */
  zero_lactose?: boolean;
  /** Só na lista: quantas etiquetas já foram cadastradas por clientes. */
  cadastrados?: number;
}

export interface CodigoDoLote {
  codigo: string;
  usado_em: string | null;
  cancelado_em: string | null;
  /** Já foi para o papel: não sai de novo em outra etiqueta. */
  impresso_em?: string | null;
  cliente_nome: string | null;
  /** Venda em que esta etiqueta saiu, quando a loja informou. */
  vendido_em?: string | null;
  comprador_nome?: string | null;
}

export interface LoteDetalhe extends LoteProducao {
  codigos: CodigoDoLote[];
  receita_id?: number | null;
  composicao?: IngredienteDoLote[];
  /** A receita ou um ingrediente mudou depois que o lote foi feito. */
  receita_mudou?: boolean;
}

export interface LotePublico {
  loja: { nome: string; slug: string };
  sabor_nome: string;
  codigo_lote: string;
  fabricado_em: string;
  validade_em: string;
  ingredientes: string[];
  alergenos: string[];
  contem_lactose?: boolean | null;
  zero_lactose?: boolean;
  nutricao?: TabelaNutricao | null;
}

const publico = axios.create({ baseURL: import.meta.env.VITE_API_URL || '/api' });

export const listarLotes = async (produtoId: number) =>
  (await api.get<{ lotes: LoteProducao[] }>('/lotes', { params: { produto: produtoId } })).data.lotes;
export const lerLote = async (id: number) => (await api.get<{ lote: LoteDetalhe }>(`/lotes/${id}`)).data.lote;
export const atualizarComposicao = async (id: number) =>
  (await api.post<{ lote: LoteDetalhe }>(`/lotes/${id}/atualizar-composicao`)).data.lote;
/** Para lote feito no modo por venda, depois que a loja passou a usar código por unidade. */
export const criarCodigosDoLote = async (id: number) =>
  (await api.post<{ lote: LoteDetalhe }>(`/lotes/${id}/codigos`)).data.lote;
export const editarLote = async (id: number, dados: DadosLote) =>
  (await api.patch<{ lote: LoteDetalhe }>(`/lotes/${id}`, dados)).data.lote;
/** Reserva os códigos antes de imprimir (true) ou devolve os que não saíram no papel (false). */
export const marcarImpressao = async (id: number, codigos: string[], impresso: boolean) =>
  (await api.post<{ lote: LoteDetalhe }>(`/lotes/${id}/impressao`, { codigos, impresso })).data.lote;
/** Códigos novos no mesmo lote, sem mexer no estoque. Com `codigo`, troca o da etiqueta estragada. */
export const reimprimirEtiquetas = async (id: number, pedido: { quantidade: number } | { codigo: string }) =>
  (await api.post<{ lote: LoteDetalhe; codigos: string[] }>(`/lotes/${id}/reimprimir`, pedido)).data;
export const listarSemEtiqueta = async (produtoId: number) =>
  (await api.get<{ producoes: ProducaoSemEtiqueta[] }>('/lotes/sem-etiqueta', { params: { produto: produtoId } })).data.producoes;
export const criarLoteDeProducao = async (movimentoId: number, dados: DadosLote) =>
  (await api.post<{ lote: LoteDetalhe }>('/lotes', { movimento_id: movimentoId, ...dados })).data.lote;
export const lerLotePublico = async (token: string) =>
  (await publico.get<LotePublico>(`/lotes/publico/${encodeURIComponent(token)}`)).data;
