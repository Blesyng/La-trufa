import axios from 'axios';
import type { ContatoLoja } from '../fidelidade/api';

export interface ProdutoLoja {
  id: number;
  nome: string;
  descricao: string | null;
  categoria: string;
  preco_centavos: number;
  tipo_venda: string | null;
  antecedencia_horas: number;
  foto: string | null;
  disponivel_agora: boolean;
}

export interface RespostaLojaPublica {
  loja: string | null;
  produtos: ProdutoLoja[];
  contato: ContatoLoja;
}

const publico = axios.create({ baseURL: import.meta.env.VITE_API_URL || '/api' });

export const lerProdutosLoja = async (loja?: string): Promise<RespostaLojaPublica> =>
  (await publico.get<RespostaLojaPublica>('/loja/produtos', { params: { l: loja } })).data;
