import axios from 'axios';
import { api } from '../../../services/apiClient';

export type Nutriente =
  | 'kcal' | 'carboidratos_g' | 'acucares_totais_g' | 'acucares_adicionados_g' | 'lactose_g' | 'proteinas_g'
  | 'gorduras_totais_g' | 'gorduras_saturadas_g' | 'gorduras_trans_g' | 'fibra_g' | 'sodio_mg';

export interface TabelaNutricao {
  /** Algum ingrediente usou valor de referência em vez do rótulo. */
  estimado: boolean;
  porcao_g: number;
  linhas: Partial<Record<Nutriente, { por_100g: number; por_porcao: number; vd: number | null }>>;
}

export interface NutricaoLote extends Partial<TabelaNutricao> {
  completo: boolean;
  faltando: { nome: string; motivo: 'valores' | 'peso' }[];
  contem_lactose: boolean | null;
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
  /** Só na lista: quantas etiquetas já foram cadastradas por clientes. */
  cadastrados?: number;
}

export interface CodigoDoLote {
  codigo: string;
  usado_em: string | null;
  cancelado_em: string | null;
  cliente_nome: string | null;
  /** Venda em que esta etiqueta saiu, quando a loja informou. */
  vendido_em?: string | null;
  comprador_nome?: string | null;
}

export interface LoteDetalhe extends LoteProducao {
  codigos: CodigoDoLote[];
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
export const listarSemEtiqueta = async (produtoId: number) =>
  (await api.get<{ producoes: ProducaoSemEtiqueta[] }>('/lotes/sem-etiqueta', { params: { produto: produtoId } })).data.producoes;
export const criarLoteDeProducao = async (movimentoId: number, dados: DadosLote) =>
  (await api.post<{ lote: LoteDetalhe }>('/lotes', { movimento_id: movimentoId, ...dados })).data.lote;
export const lerLotePublico = async (token: string) =>
  (await publico.get<LotePublico>(`/lotes/publico/${encodeURIComponent(token)}`)).data;
