import axios from 'axios';
import { api } from '../../../services/apiClient';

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
}

const publico = axios.create({ baseURL: import.meta.env.VITE_API_URL || '/api' });

export const listarLotes = async () => (await api.get<{ lotes: LoteProducao[] }>('/lotes')).data.lotes;
export const lerLote = async (id: number) => (await api.get<{ lote: LoteDetalhe }>(`/lotes/${id}`)).data.lote;
export const atualizarComposicao = async (id: number) =>
  (await api.post<{ lote: LoteDetalhe }>(`/lotes/${id}/atualizar-composicao`)).data.lote;
/** Para lote feito no modo por venda, depois que a loja passou a usar código por unidade. */
export const criarCodigosDoLote = async (id: number) =>
  (await api.post<{ lote: LoteDetalhe }>(`/lotes/${id}/codigos`)).data.lote;
export const lerLotePublico = async (token: string) =>
  (await publico.get<LotePublico>(`/lotes/publico/${encodeURIComponent(token)}`)).data;
