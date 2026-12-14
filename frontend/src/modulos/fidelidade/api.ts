import axios from 'axios';
import { api } from '../../services/apiClient';

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

export interface ContatoLoja {
  whatsapp_loja: string | null;
  instagram_loja: string | null;
  avaliacao_google_url?: string | null;
  horario_funcionamento: string | null;
  mensagem_cliente: string | null;
}

export interface ConfigPublica extends ContatoLoja {
  nome_promocao: string;
  selos_necessarios: number;
  descricao_premio: string;
  validade_codigo_dias: number;
  ativo: boolean;
}

/** 'venda': um código por venda, escrito à mão. 'unidade': cada etiqueta do lote já sai com o seu. */
export type CodigoPor = 'venda' | 'unidade';

export interface ConfigPainel extends ConfigPublica {
  codigo_por: CodigoPor;
  url_publica: string;
}

export interface ProdutoCardapio {
  id: number;
  nome: string;
  descricao: string | null;
  categoria: string;
  preco_centavos: number;
  foto: string | null;
  disponivel_agora: boolean;
}

export interface CardapioPublico {
  loja: string;
  config: ContatoLoja & { nome_promocao: string };
  produtos: ProdutoCardapio[];
}

export interface ItemPedidoCliente {
  nome_produto: string;
  quantidade: number;
  preco_unitario_centavos: number;
}

export interface PedidoCliente {
  id: number;
  numero: number;
  criado_em: string;
  status: string;
  canal: string;
  total_centavos: number;
  itens: ItemPedidoCliente[];
}

export interface ResgateAberto {
  codigo: string;
  gerado_em: string;
  descricao_premio: string;
}

export interface Cartao {
  cliente: { nome: string; selos_atuais: number; faltam: number; premio_disponivel: boolean };
  config: ConfigPublica;
  resgate_aberto: ResgateAberto | null;
}

export interface CartaoComToken extends Cartao {
  token: string;
}

export interface Lead {
  id: number;
  nome: string;
  whatsapp: string;
  selos_atuais: number;
  total_selos_historico: number;
  total_resgates: number;
  created_at: string;
  ultima_compra: string | null;
  total_gasto_centavos: string | number;
  sabor_favorito: string | null;
}

export interface MovimentoLead {
  id: number;
  data: string;
  tipo: 'ganho' | 'resgate' | 'ajuste';
  quantidade: number;
  motivo: string | null;
  codigo: string | null;
  canal: string | null;
  total_centavos: string | number | null;
  sabores: string | null;
  codigo_lote?: string | null;
  lote_fabricado_em?: string | null;
  vendido_em?: string | null;
}

export interface LeadDetalhe extends Lead {
  historico: MovimentoLead[];
  /** Unidades compradas por sabor, pelas etiquetas de lote que o cliente cadastrou. */
  sabores_etiquetas?: { sabor: string; quantidade: number; ultima: string }[];
}

export type StatusCodigo = 'aberto' | 'validado' | 'expirado' | 'cancelado';

export interface CodigoFidelidade {
  id: number;
  codigo: string;
  gerado_em: string;
  expira_em: string;
  usado_em: string | null;
  cancelado_em: string | null;
  observacao: string | null;
  status: StatusCodigo;
  usado_por_nome: string | null;
  usado_por_whatsapp: string | null;
  canal: string | null;
  total_centavos: string | number | null;
  sabores: string | null;
  codigo_lote?: string | null;
  vendido_em?: string | null;
  comprador_nome?: string | null;
}

export interface Resgate {
  id: number;
  codigo: string;
  descricao_premio: string;
  gerado_em: string;
  usado_em: string | null;
  nome: string;
  whatsapp: string;
}

export interface SaborVendido {
  sabor: string;
  quantidade: number;
}

export interface Insights {
  selos_necessarios: number;
  sabores_geral: SaborVendido[];
  sabores_por_canal: Record<string, SaborVendido[]>;
  sabores_etiquetas?: SaborVendido[];
  perto_do_premio: { id: number; nome: string; whatsapp: string; selos_atuais: number; faltam: number }[];
  sumidos: { id: number; nome: string; whatsapp: string; selos_atuais: number; faltam: number; ultima_atividade: string; texto_whatsapp: string }[];
}

// ---------------------------------------------------------------------------
// Cliente (público): instância própria, sem a renovação de sessão do painel.
// O token do aparelho vai em Authorization: Bearer.
// ---------------------------------------------------------------------------

const publico = axios.create({ baseURL: import.meta.env.VITE_API_URL || '/api' });

const comToken = (token: string) => ({
  headers: { Authorization: `Bearer ${token}`, 'x-fidelidade-token': token },
});

export const lerConfigPublica = async (loja?: string) =>
  (await publico.get<{ loja: { nome: string; slug: string }; config: ConfigPublica }>('/fidelidade/publico/config', { params: { l: loja } })).data;

export const lerCardapioPublico = async (loja?: string) =>
  (await publico.get<CardapioPublico>('/fidelidade/publico/cardapio', { params: { l: loja } })).data;

export const cadastrarCliente = async (dados: { nome: string; whatsapp: string; loja?: string }) =>
  (await publico.post<CartaoComToken>('/fidelidade/publico/cadastro', { l: dados.loja, nome: dados.nome, whatsapp: dados.whatsapp })).data;

export const lerCartao = async (token: string) => (await publico.get<Cartao>('/fidelidade/publico/cartao', comToken(token))).data;

export const lerPedidosCliente = async (token: string) =>
  (await publico.get<{ pedidos: PedidoCliente[] }>('/fidelidade/publico/pedidos', comToken(token))).data.pedidos;

export const validarCodigo = async (token: string, codigo: string) =>
  (await publico.post<Cartao>('/fidelidade/publico/validar', { codigo }, comToken(token))).data;

export const resgatarPremio = async (token: string) =>
  (await publico.post<Cartao & { resgate: ResgateAberto }>('/fidelidade/publico/resgatar', {}, comToken(token))).data;

// ---------------------------------------------------------------------------
// Painel (autenticado, cookies)
// ---------------------------------------------------------------------------

export const lerConfigPainel = async () => (await api.get<{ config: ConfigPainel }>('/fidelidade/config')).data.config;
export const salvarConfigPainel = async (dados: Partial<ConfigPainel>) =>
  (await api.patch<{ config: ConfigPainel }>('/fidelidade/config', dados)).data.config;

export const listarLeads = async () => (await api.get<{ leads: Lead[] }>('/fidelidade/leads')).data.leads;
export const lerLead = async (id: number) => (await api.get<{ lead: LeadDetalhe }>(`/fidelidade/leads/${id}`)).data.lead;
export const ajustarSelos = async (id: number, delta: number, motivo: string) =>
  (await api.post(`/fidelidade/leads/${id}/ajuste`, { delta, motivo })).data;
export const gerarLinkAcesso = async (id: number) => (await api.post<{ url: string }>(`/fidelidade/leads/${id}/link-acesso`)).data.url;

export const listarCodigos = async (filtros: { status?: string; dia?: string }) =>
  (await api.get<{ codigos: CodigoFidelidade[] }>('/fidelidade/codigos', { params: filtros })).data.codigos;
export const gerarCodigosAvulsos = async (quantidade: number, observacao?: string) =>
  (await api.post<{ codigos: { codigo: string; expira_em: string }[] }>('/fidelidade/codigos', { quantidade, observacao })).data.codigos;
export const vincularCodigos = async (pedidoId: number, codigos: string[]) =>
  (await api.post<{ vinculados: number }>('/fidelidade/codigos/vincular', { pedido_id: pedidoId, codigos })).data;
export const cancelarCodigo = async (id: number) => (await api.post(`/fidelidade/codigos/${id}/cancelar`)).data;

export const listarResgates = async () => (await api.get<{ resgates: Resgate[] }>('/fidelidade/resgates')).data.resgates;
export const darBaixaResgate = async (codigo: string) =>
  (await api.post<{ resgate: Resgate }>('/fidelidade/resgates/validar', { codigo })).data.resgate;

export const lerInsights = async () => (await api.get<Insights>('/fidelidade/insights')).data;
