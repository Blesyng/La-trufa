import { api } from '../../services/apiClient';

// Chamadas de relatórios (somente leitura). Dinheiro em centavos inteiros; percentuais em pontos-base.

export interface VendasResumo {
  pedidos: number;
  unidades: number;
  faturamento_centavos: number;
}

export interface AlertaEstoque {
  id: number;
  nome: string;
  tipo: string;
  unidade_base: string;
  saldo_base: number;
  minimo_base: number;
}

export interface EncomendaProxima {
  id: number;
  numero: number;
  cliente: string;
  quando: 'hoje' | 'amanha';
  /** AAAA-MM-DD no calendário de São Paulo. */
  dia: string;
  /** HH:MM no horário de São Paulo. */
  hora: string;
  /** Ex.: "3x Ninho, 2x Oreo". */
  resumo: string;
}

export interface InicioDados {
  hoje: string;
  mes: string;
  vendas_hoje: VendasResumo;
  vendas_mes: VendasResumo;
  sabor_campeao: { nome: string; unidades: number } | null;
  fidelidade: { gerados: number; validados: number };
  alertas_estoque: AlertaEstoque[];
  /** Encomendas não canceladas e não entregues para hoje e amanhã: total e até 5 mais próximas (sem valores). */
  encomendas: { total: number; itens: EncomendaProxima[] };
  /** true para atendente: o servidor não manda lucro, custo nem horas. */
  restrito: boolean;
  lucro_liquido_mes_centavos?: number;
  horas_trabalhadas_mes?: number;
  lucro_por_hora_centavos?: number | null;
}

export interface SaborCanal {
  nome: string;
  unidades: number;
  faturamento_centavos: number;
  custo_producao_centavos: number;
  taxas_centavos: number;
  lucro_liquido_centavos: number;
  lucro_por_unidade_centavos: number | null;
  margem_bp: number | null;
}

export interface CanalRelatorio {
  pedidos: number;
  unidades: number;
  faturamento_centavos: number;
  custo_producao_centavos: number;
  taxas_99_centavos: number;
  comissao_99_centavos: number;
  pagamento_online_99_centavos: number;
  cupom_99_centavos: number;
  taxa_fixa_99_centavos: number;
  taxa_cartao_centavos: number;
  entrega_propria_centavos: number;
  mensalidade_99_centavos: number;
  lucro_liquido_centavos: number;
  lucro_por_unidade_centavos: number | null;
  margem_bp: number | null;
  preco_medio_centavos: number | null;
  horas_trabalhadas_minutos: number;
  sabores: SaborCanal[];
}

export type TipoVeredito = 'sem_vendas' | 'so_diretas' | 'so_99' | 'diretas_ganha' | '99_ganha' | 'empate';

export interface Veredito {
  tipo: TipoVeredito;
  lucro_unidade_diretas_centavos: number | null;
  lucro_unidade_99_centavos: number | null;
  diferenca_centavos: number | null;
  preco_medio_99_centavos: number | null;
  preco_empate_99_centavos: number | null;
}

export interface TaxasAtuais {
  comissao_99_bp: number;
  pagamento_99_bp: number;
  cupom_99_bp: number;
  taxa_fixa_99_centavos: number;
  mensalidade_99_centavos: number;
  taxa_cartao_bp: number;
  entrega_propria_centavos: number;
}

export interface RelatorioCanais {
  de: string;
  ate: string;
  canais: { whatsapp: CanalRelatorio; balcao: CanalRelatorio; '99food': CanalRelatorio; outros?: CanalRelatorio };
  total: { pedidos: number; unidades: number; faturamento_centavos: number; lucro_liquido_centavos: number };
  veredito: Veredito;
  taxas_atuais: TaxasAtuais;
}

export interface Simulacao extends RelatorioCanais {
  lucro_atual_centavos: number;
  lucro_99_atual_centavos: number;
  diferenca_lucro_centavos: number;
}

export interface CorpoSimulacao {
  de: string;
  ate: string;
  comissao_bp?: number;
  pagamento_bp?: number;
  cupom_bp?: number;
  taxa_fixa_centavos?: number;
  mensalidade_centavos?: number;
  preco_99_centavos?: number;
}

export interface AvisosResumo {
  /** Vendas de antes de o sistema guardar taxas e mão de obra: os valores delas são estimados. */
  vendas_estimadas: number;
  sabores_sem_custo: { nome: string; unidades: number }[];
  /** % de gás/luz das receitas, quando nenhuma conta foi lançada no período. */
  gas_luz_estimado_centavos: number;
}

/** A conta do lucro. A mesma no Financeiro (mês) e nos Relatórios (período). */
export interface ContaLucro {
  pedidos: number;
  faturamento_centavos: number;
  ingredientes_centavos: number;
  embalagem_centavos: number;
  mao_obra_centavos: number;
  taxas_99_centavos: number;
  mensalidade_99_centavos: number;
  taxa_cartao_centavos: number;
  entrega_propria_centavos: number;
  utensilios_centavos: number;
  contas_centavos: number;
  perdas_centavos: number;
  premios_centavos: number;
  custos_centavos: number;
  lucro_centavos: number;
  /** Lucro + mão de obra. */
  ganho_dona_centavos: number;
  avisos: AvisosResumo;
}

export interface DescontoDado {
  pedido_id: number;
  numero: number;
  dia: string;
  canal: string;
  valor_centavos: number;
  detalhes: { nome: string; quantidade: number; de_centavos: number; por_centavos: number }[];
}

export interface Repasse99 {
  pedidos: number;
  vendas_centavos: number;
  cupom_centavos: number;
  comissao_centavos: number;
  pagamento_online_centavos: number;
  taxa_fixa_centavos: number;
  mensalidade_centavos: number;
  taxas_centavos: number;
  repasse_calculado_centavos: number;
  depositado_centavos: number;
  diferenca_centavos: number;
  depositos: { id: number; data: string; valor_centavos: number }[];
}

export interface MaterialEmValor {
  id: number;
  nome: string;
  unidade_base: 'g' | 'ml' | 'un';
  comprado_centavos: number;
  usado_centavos: number;
  usado_base: number;
  perdido_centavos: number;
  estoque_centavos: number;
  saldo_base: number;
  sem_preco: boolean;
}

/** Ingredientes e embalagens em dinheiro. O estoque é o de hoje, não o do fim do período. */
export interface MateriaisEmValor {
  comprado_centavos: number;
  usado_centavos: number;
  perdido_centavos: number;
  estoque_centavos: number;
  freezer_unidades: number;
  freezer_centavos: number;
  itens_negativos: number;
  itens: MaterialEmValor[];
}

export interface ResumoPeriodo {
  de: string;
  ate: string;
  resumo: ContaLucro;
  horas: {
    minutos: number;
    minutos_previstos: number;
    unidades: number;
    producoes: number;
    producoes_com_tempo: number;
    valor_centavos: number;
    minutos_das_vendas: number;
  };
  descontos: { total_centavos: number; vendas: number; unidades: number; itens: DescontoDado[] };
  food99: Repasse99;
  materiais: MateriaisEmValor;
}

export interface MesFinanceiro extends ContaLucro {
  mes: string;
  custo_producao_centavos: number;
  taxas_centavos: number;
  /** Só o que entra no lucro (utensílios + contas da casa). */
  gastos_extras_centavos: number;
  /** Compras de ingredientes/embalagens: informativo, NÃO entra de novo no lucro. */
  compras_insumos_centavos?: number;
}

export interface RelatorioFinanceiro {
  mes: string;
  resumo: MesFinanceiro;
  serie: MesFinanceiro[];
}

export async function buscarInicio(): Promise<InicioDados> {
  const { data } = await api.get<InicioDados>('/relatorios/inicio');
  return data;
}

export async function buscarCanais(de: string, ate: string): Promise<RelatorioCanais> {
  const { data } = await api.get<RelatorioCanais>('/relatorios/canais', { params: { de, ate } });
  return data;
}

export async function buscarResumo(de: string, ate: string): Promise<ResumoPeriodo> {
  const { data } = await api.get<ResumoPeriodo>('/relatorios/resumo', { params: { de, ate } });
  return data;
}

export async function registrarDeposito99(data: string, valorCentavos: number): Promise<void> {
  await api.post('/financeiro/repasses-99', { data, valor_centavos: valorCentavos });
}

export async function excluirDeposito99(id: number): Promise<void> {
  await api.delete(`/financeiro/repasses-99/${id}`);
}

export async function simular(corpo: CorpoSimulacao): Promise<Simulacao> {
  const { data } = await api.post<Simulacao>('/relatorios/simular', corpo);
  return data;
}

export async function buscarFinanceiro(mes: string, meses = 6): Promise<RelatorioFinanceiro> {
  const { data } = await api.get<RelatorioFinanceiro>('/relatorios/financeiro', { params: { mes, meses } });
  return data;
}
