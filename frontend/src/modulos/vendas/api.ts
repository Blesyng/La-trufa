import { api } from '../../services/apiClient';
import { mensagemDeErro } from '../../utils/apiError';
import { vincularCodigos } from '../fidelidade/api';
import {
  centavosParaTexto,
  type Canal,
  type FormaPagamento,
  type ProdutoVenda,
  type StatusPedido,
} from './dominio';

// Chamadas das telas de venda. Tudo passa pelo apiClient (cookie httpOnly). Preço, custo e total
// de verdade são do servidor; aqui só se manda o que a Camila escolheu.

export interface Pagina<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

export interface ItemPedido {
  id: number;
  product_id: number | null;
  nome_produto: string;
  quantidade: number;
  preco_unitario_centavos: number;
  total_centavos: number;
}

export interface Pagamento {
  id: number;
  tipo: 'sinal' | 'saldo' | 'reembolso';
  forma: string;
  valor_centavos: number;
  created_at: string;
}

export interface PedidoResumo {
  id: number;
  numero: number;
  canal: string;
  status: StatusPedido;
  entrega_em: string | null;
  cliente: { id: number; nome: string } | null;
  total_centavos: number;
  pago_centavos: number;
  saldo_centavos: number;
  sinal_exigido_centavos: number;
  codigo_externo: string | null;
  created_at: string;
}

export interface PedidoDetalhe extends PedidoResumo {
  tipo_entrega: 'retirada' | 'entrega';
  observacoes: string | null;
  desconto_centavos: number;
  subtotal_centavos: number;
  sinal_percentual: number;
  itens: ItemPedido[];
  pagamentos: Pagamento[];
  cancelado_motivo: string | null;
}

export interface Endereco {
  id: number;
  logradouro: string;
  numero: string | null;
  bairro: string | null;
  cidade: string | null;
  principal: boolean;
}

export interface Cliente {
  id: number;
  nome: string;
  telefone: string | null;
  email: string | null;
  data_nascimento: string | null;
  observacoes: string | null;
  enderecos?: Endereco[];
}

export interface CodigoFidelidade {
  codigo: string;
  expira_em: string | null;
}

export const erroDaApi = (erro: unknown, padrao?: string): string => mensagemDeErro(erro, padrao);

export function statusHttp(erro: unknown): number | null {
  const status = (erro as { response?: { status?: unknown } } | null)?.response?.status;
  return typeof status === 'number' ? status : null;
}

// ---------------------------------------------------------------------------
// Produtos (grade de sabores — inclui saldo_unidades retornado por GET /api/produtos)
// ---------------------------------------------------------------------------

export type { ProdutoVenda };

export async function listarProdutosVenda(): Promise<ProdutoVenda[]> {
  const { data } = await api.get<Pagina<ProdutoVenda>>('/produtos', { params: { limit: 100, ordem: 'nome' } });
  return data.items;
}

// ---------------------------------------------------------------------------
// Pedidos
// ---------------------------------------------------------------------------

export interface ItemParaPedido {
  product_id: number;
  quantidade: number;
  /** Preço por unidade realmente cobrado, em reais como texto. Omitido = preço do produto. */
  preco_praticado?: string;
}

export interface NovoPedido {
  canal: Canal | 'manual';
  tipo_entrega: 'retirada' | 'entrega';
  itens: ItemParaPedido[];
  customer_id?: number;
  customer_address_id?: number;
  entrega_em?: string;
  observacoes?: string;
  sinal_percentual?: string;
  desconto?: string;
  codigo_externo?: string;
  /** Cupom bancado pela loja neste pedido da 99, em reais. */
  cupom_99?: string;
}

export async function criarPedido(corpo: NovoPedido): Promise<PedidoDetalhe> {
  const { data } = await api.post<PedidoDetalhe>('/pedidos', corpo);
  return data;
}

export async function listarPedidos(params: Record<string, string | number> = {}): Promise<Pagina<PedidoResumo>> {
  const { data } = await api.get<Pagina<PedidoResumo>>('/pedidos', { params });
  return data;
}

export async function buscarPedido(id: number): Promise<PedidoDetalhe> {
  const { data } = await api.get<PedidoDetalhe>(`/pedidos/${id}`);
  return data;
}

export interface EdicaoPedido {
  entrega_em?: string | null;
  observacoes?: string | null;
  desconto?: string;
  sinal_percentual?: string;
}

export async function atualizarPedido(id: number, corpo: EdicaoPedido): Promise<PedidoDetalhe> {
  const { data } = await api.patch<PedidoDetalhe>(`/pedidos/${id}`, corpo);
  return data;
}

/** Chave de uma tentativa de venda rápida. */
export function novaChaveVenda(): string {
  return chaveUnica(0, 'venda');
}

function chaveUnica(pedidoId: number, tipo: string): string {
  const sorteio = Math.random().toString(36).slice(2, 10);
  return `app-${pedidoId}-${tipo}-${Date.now().toString(36)}-${sorteio}`;
}

export async function registrarPagamento(
  pedidoId: number,
  tipo: 'sinal' | 'saldo',
  forma: FormaPagamento,
  valorCentavos: number
): Promise<void> {
  await api.post(`/pedidos/${pedidoId}/pagamentos`, {
    tipo,
    forma,
    valor: centavosParaTexto(valorCentavos),
    chave_idempotencia: chaveUnica(pedidoId, tipo),
  });
}

export async function mudarStatus(pedidoId: number, para: 'em_producao' | 'pronto' | 'entregue'): Promise<void> {
  await api.post(`/pedidos/${pedidoId}/status`, { para });
}

export async function cancelarPedido(pedidoId: number, motivo: string): Promise<void> {
  await api.post(`/pedidos/${pedidoId}/cancelar`, { motivo });
}

// ---------------------------------------------------------------------------
// Código de fidelidade (contrato com o módulo de Fidelidade)
// ---------------------------------------------------------------------------

/**
 * Pede o código da venda. Qualquer falha (404, 5xx, rede) vira null: a venda já está registrada.
 * 'na_etiqueta': a loja usa um código por unidade, então a venda não gera outro.
 */
export async function gerarCodigoDaVenda(pedidoId: number): Promise<CodigoFidelidade | 'na_etiqueta' | null> {
  try {
    const { data } = await api.post<{ codigos?: CodigoFidelidade[] }>('/fidelidade/codigos', { pedido_id: pedidoId });
    if (data?.codigos?.length === 0) return 'na_etiqueta';
    const primeiro = data?.codigos?.[0];
    return primeiro && primeiro.codigo ? { codigo: primeiro.codigo, expira_em: primeiro.expira_em ?? null } : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Venda rápida: a sequência completa
// ---------------------------------------------------------------------------

export interface VendaRapida {
  canal: Canal;
  forma: FormaPagamento;
  itens: ItemParaPedido[];
  /** A loja levou até o cliente: o relatório desconta o custo da entrega própria. */
  entregue: boolean;
  /** A mesma chave ao tentar de novo garante que a venda não entra duas vezes. */
  chave: string;
  codigoExterno?: string;
  /** Só na 99Food: cupom que a loja bancou (0 = sem cupom). */
  cupom99Centavos?: number;
  comprador?: { id: number; nome: string } | null;
  /** Códigos das etiquetas entregues (só no modo código por unidade). */
  etiquetas?: string[];
}

export interface ResultadoVenda {
  pedido: PedidoDetalhe;
  codigo: CodigoFidelidade | null;
  /** A loja usa um código por unidade: ele já está em cada etiqueta. */
  codigoNaEtiqueta: boolean;
  compradorNome: string | null;
  /** Passos que não deram certo depois de a venda ser criada (a venda continua registrada). */
  avisos: string[];
}

/**
 * Registra a venda como paga e entregue numa chamada só: o servidor cria, recebe e baixa o estoque, ou não
 * grava nada (aí o erro sobe para a tela). O código de fidelidade vem depois: se ele falhar, a venda continua
 * registrada e o aviso explica.
 */
export async function registrarVendaRapida(venda: VendaRapida): Promise<ResultadoVenda> {
  const corpo: NovoPedido & { forma: FormaPagamento; chave_idempotencia: string } = {
    canal: venda.canal,
    tipo_entrega: venda.entregue ? 'entrega' : 'retirada',
    itens: venda.itens,
    forma: venda.forma,
    chave_idempotencia: venda.chave,
  };
  if (venda.codigoExterno?.trim()) corpo.codigo_externo = venda.codigoExterno.trim();
  if (venda.canal === '99food') corpo.cupom_99 = centavosParaTexto(venda.cupom99Centavos ?? 0);
  if (venda.comprador) corpo.customer_id = venda.comprador.id;
  const { data } = await api.post<{ repetido: boolean; pedido: PedidoDetalhe }>('/pedidos/venda-rapida', corpo);
  const { pedido } = data;

  const avisos: string[] = [];
  let codigo: CodigoFidelidade | 'na_etiqueta' | null;
  if (venda.etiquetas?.length) {
    codigo = 'na_etiqueta';
    try {
      await vincularCodigos(pedido.id, venda.etiquetas);
    } catch (erro) {
      avisos.push(`A venda foi registrada, mas sem ligar as etiquetas a ela. ${erroDaApi(erro, 'Confira os códigos.')}`);
    }
  } else codigo = await gerarCodigoDaVenda(pedido.id);
  return {
    pedido,
    codigo: codigo === 'na_etiqueta' ? null : codigo,
    codigoNaEtiqueta: codigo === 'na_etiqueta',
    compradorNome: venda.comprador?.nome ?? null,
    avisos,
  };
}

// ---------------------------------------------------------------------------
// Clientes
// ---------------------------------------------------------------------------

export async function listarClientes(q: string, limit = 50): Promise<Pagina<Cliente>> {
  const { data } = await api.get<Pagina<Cliente>>('/clientes', { params: { q: q || undefined, limit, ordem: 'nome' } });
  return data;
}

export interface Promocao {
  selos_necessarios: number;
  descricao_premio: string;
}

/** Linha da tela Clientes: cadastro com o resumo de compras e o cartão fidelidade. */
export interface PerfilCliente extends Cliente {
  created_at: string;
  compras: number;
  total_gasto_centavos: number;
  ultima_compra: string | null;
  sabor_favorito: string | null;
  cartao: { id: number; selos_atuais: number; total_selos: number; total_resgates: number; desde: string } | null;
}

export interface FichaCliente extends PerfilCliente {
  ticket_medio_centavos: number | null;
  preferencias: {
    sabores: { sabor: string; quantidade: number; ultima: string }[];
    canal: string | null;
    dia_semana: string | null;
    periodo: string | null;
    intervalo_dias: number | null;
  };
  compras_recentes: {
    id: number;
    numero: number;
    created_at: string;
    canal: string;
    status: StatusPedido;
    total_centavos: number;
    pago_centavos: number;
    observacoes: string | null;
    itens: { nome: string; quantidade: number }[];
    lotes: string[];
  }[];
}

export type FiltroClientes = 'todos' | 'cartao' | 'premio' | 'sumidos' | 'aniversario';
export type OrdemClientes = 'nome' | 'recentes' | 'gasto' | 'selos';

export async function listarPerfis(params: { q?: string; filtro: FiltroClientes; ordem: OrdemClientes; page: number }) {
  const { data } = await api.get<Pagina<PerfilCliente> & { fidelidade: Promocao }>('/clientes/perfis', { params: { ...params, limit: 50 } });
  return data;
}

export const lerFicha = async (id: number): Promise<FichaCliente> => (await api.get<FichaCliente>(`/clientes/${id}/perfil`)).data;

export async function buscarCliente(id: number): Promise<Cliente> {
  const { data } = await api.get<Cliente>(`/clientes/${id}`);
  return data;
}

const simplificar = (nome: string) => nome.trim().replace(/\s+/g, ' ').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Problema no nome digitado, com texto pronto para a tela. */
export class ErroComprador extends Error {}

/** Comprador digitado sem escolher da lista: usa quem já tem esse nome exato ou salva um cliente novo. */
export async function acharOuCriarComprador(nome: string): Promise<Cliente> {
  const limpo = nome.trim().replace(/\s+/g, ' ');
  if (limpo.length < 2) throw new ErroComprador('Escreva o nome do comprador ou deixe em branco.');
  const iguais = (await listarClientes(limpo, 100)).items.filter((c) => simplificar(c.nome) === simplificar(limpo));
  if (iguais.length > 1) throw new ErroComprador(`Há mais de um cliente chamado ${limpo}. Escolha na lista ou complete o nome.`);
  return iguais[0] ?? criarCliente({ nome: limpo });
}

export interface DadosCliente {
  nome: string;
  telefone?: string;
  data_nascimento?: string;
  observacoes?: string;
}

export async function criarCliente(dados: DadosCliente): Promise<Cliente> {
  const { data } = await api.post<Cliente>('/clientes', dados);
  return data;
}

export async function atualizarCliente(id: number, dados: { nome?: string; telefone?: string | null; data_nascimento?: string | null; observacoes?: string | null }): Promise<Cliente> {
  const { data } = await api.patch<Cliente>(`/clientes/${id}`, dados);
  return data;
}

/** Guarda o texto do endereço como logradouro do endereço principal (cria ou atualiza). */
export async function salvarEndereco(clienteId: number, atual: Endereco | undefined, texto: string): Promise<void> {
  const logradouro = texto.trim();
  if (!logradouro) return;
  if (atual) {
    if (atual.logradouro !== logradouro) await api.patch(`/clientes/${clienteId}/enderecos/${atual.id}`, { logradouro });
    return;
  }
  await api.post(`/clientes/${clienteId}/enderecos`, { logradouro, principal: true });
}

export function enderecoEmTexto(cliente: Cliente | null | undefined): string {
  const e = cliente?.enderecos?.[0];
  return e ? e.logradouro : '';
}
