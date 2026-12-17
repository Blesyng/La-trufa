import { prepararAmbiente, renderizarCasca, USUARIO_ATENDENTE } from '../casca/auxiliaresTeste';
import { instalarApi, sessaoLogada, type Chamada, type Roteiro } from '../insumos/auxiliaresTeste';
import { rotas as rotasCasca } from '../casca/rotas';
import { rotas as rotasFerramentas } from '../ferramentas/rotas';
import { rotas as rotasFinanceiro } from '../financeiro/rotas';
import { rotas as rotasRelatorios } from './rotas';
import type { CanalRelatorio, ContaLucro, InicioDados, RelatorioCanais, RelatorioFinanceiro, ResumoPeriodo, Veredito } from './api';

// Auxiliares dos testes de relatórios, início, financeiro e ferramentas. Não é arquivo de teste.

export { USUARIO_ATENDENTE };

const SEM_SABORES: CanalRelatorio['sabores'] = [];

export function canal(parcial: Partial<CanalRelatorio> = {}): CanalRelatorio {
  return {
    pedidos: 0, unidades: 0, faturamento_centavos: 0, custo_producao_centavos: 0, taxas_99_centavos: 0,
    comissao_99_centavos: 0, pagamento_online_99_centavos: 0, cupom_99_centavos: 0, taxa_fixa_99_centavos: 0,
    taxa_cartao_centavos: 0, entrega_propria_centavos: 0, mensalidade_99_centavos: 0, lucro_liquido_centavos: 0,
    lucro_por_unidade_centavos: null, margem_bp: null, preco_medio_centavos: null, horas_trabalhadas_minutos: 0,
    sabores: SEM_SABORES, ...parcial,
  };
}

export const VEREDITO_WHATSAPP_GANHA: Veredito = {
  tipo: 'diretas_ganha', lucro_unidade_diretas_centavos: 240, lucro_unidade_99_centavos: 110,
  diferenca_centavos: 130, preco_medio_99_centavos: 700, preco_empate_99_centavos: 827,
};

export function relatorio(veredito: Veredito = VEREDITO_WHATSAPP_GANHA): RelatorioCanais {
  return {
    de: '2026-11-01', ate: '2026-11-30',
    canais: {
      whatsapp: canal({
        pedidos: 30, unidades: 60, faturamento_centavos: 36000, custo_producao_centavos: 8000, taxa_cartao_centavos: 400,
        entrega_propria_centavos: 13200, lucro_liquido_centavos: 14400, lucro_por_unidade_centavos: 240, margem_bp: 4000,
        preco_medio_centavos: 600,
        sabores: [{ nome: 'Ninho', unidades: 40, faturamento_centavos: 24000, custo_producao_centavos: 5000, taxas_centavos: 9000,
          lucro_liquido_centavos: 10000, lucro_por_unidade_centavos: 250, margem_bp: 4166 }],
      }),
      balcao: canal({
        pedidos: 10, unidades: 20, faturamento_centavos: 12000, custo_producao_centavos: 2800, taxa_cartao_centavos: 200,
        lucro_liquido_centavos: 9000, lucro_por_unidade_centavos: 450, margem_bp: 7500, preco_medio_centavos: 600,
        sabores: [{ nome: 'Brigadeiro', unidades: 20, faturamento_centavos: 12000, custo_producao_centavos: 2800, taxas_centavos: 200,
          lucro_liquido_centavos: 9000, lucro_por_unidade_centavos: 450, margem_bp: 7500 }],
      }),
      '99food': canal({
        pedidos: 20, unidades: 40, faturamento_centavos: 28000, custo_producao_centavos: 5500, taxas_99_centavos: 6440,
        lucro_liquido_centavos: 4400, lucro_por_unidade_centavos: 110, margem_bp: 1571, preco_medio_centavos: 700,
        sabores: [{ nome: 'Oreo', unidades: 40, faturamento_centavos: 28000, custo_producao_centavos: 5500, taxas_centavos: 6440,
          lucro_liquido_centavos: 4400, lucro_por_unidade_centavos: 110, margem_bp: 1571 }],
      }),
    },
    total: { pedidos: 60, unidades: 120, faturamento_centavos: 76000, lucro_liquido_centavos: 27800 },
    veredito,
    taxas_atuais: {
      comissao_99_bp: 2300, pagamento_99_bp: 320, cupom_99_bp: 0, taxa_fixa_99_centavos: 0, mensalidade_99_centavos: 0,
      taxa_cartao_bp: 300, entrega_propria_centavos: 440,
    },
  };
}

export const INICIO: InicioDados = {
  hoje: '2026-11-30', mes: '2026-11',
  vendas_hoje: { pedidos: 4, unidades: 9, faturamento_centavos: 5400 },
  vendas_mes: { pedidos: 50, unidades: 100, faturamento_centavos: 64000 },
  sabor_campeao: { nome: 'Ninho', unidades: 40 },
  fidelidade: { gerados: 12, validados: 7 },
  alertas_estoque: [{ id: 1, nome: 'Leite Ninho', tipo: 'ingrediente', unidade_base: 'g', saldo_base: 50, minimo_base: 400 }],
  encomendas: {
    total: 3,
    itens: [
      { id: 11, numero: 31, cliente: 'Maria Souza', quando: 'hoje', dia: '2026-11-30', hora: '14:30', resumo: '3x Ninho, 2x Oreo' },
      { id: 12, numero: 32, cliente: 'Cliente sem nome', quando: 'amanha', dia: '2026-12-01', hora: '09:00', resumo: '1x Oreo' },
    ],
  },
  restrito: false,
  lucro_liquido_mes_centavos: 18800,
  horas_trabalhadas_mes: 12.5,
  lucro_por_hora_centavos: 1504,
};

const CONTA_ZERADA: ContaLucro = {
  pedidos: 0, faturamento_centavos: 0, ingredientes_centavos: 0, embalagem_centavos: 0, mao_obra_centavos: 0, taxas_99_centavos: 0,
  mensalidade_99_centavos: 0, taxa_cartao_centavos: 0, entrega_propria_centavos: 0, utensilios_centavos: 0, contas_centavos: 0,
  perdas_centavos: 0, premios_centavos: 0, custos_centavos: 0, lucro_centavos: 0, ganho_dona_centavos: 0,
  avisos: { vendas_estimadas: 0, sabores_sem_custo: [], gas_luz_estimado_centavos: 0 },
};

/** Período com 1 desconto (1 de 4 dindins) e 1 pedido da 99 com cupom e depósito. */
export const RESUMO: ResumoPeriodo = {
  de: '2026-11-24', ate: '2026-11-30',
  resumo: { ...CONTA_ZERADA, pedidos: 2, faturamento_centavos: 3800, ingredientes_centavos: 800, mao_obra_centavos: 600, taxas_99_centavos: 672,
    custos_centavos: 2072, lucro_centavos: 1728, ganho_dona_centavos: 2328,
    avisos: { vendas_estimadas: 1, sabores_sem_custo: [{ nome: 'Oreo', unidades: 3 }], gas_luz_estimado_centavos: 90 } },
  horas: { minutos: 150, minutos_previstos: 120, unidades: 40, producoes: 2, producoes_com_tempo: 1, valor_centavos: 3000, minutos_das_vendas: 30 },
  descontos: { total_centavos: 200, vendas: 1, unidades: 1, itens: [{ pedido_id: 9, numero: 41, dia: '2026-11-29', canal: 'balcao', valor_centavos: 200,
    detalhes: [{ nome: 'Ninho', quantidade: 1, de_centavos: 500, por_centavos: 300 }] }] },
  materiais: { comprado_centavos: 8000, usado_centavos: 3000, perdido_centavos: 0, estoque_centavos: 5000, freezer_unidades: 12, freezer_centavos: 1200,
    itens_negativos: 1, itens: [{ id: 1, nome: 'Leite Ninho', unidade_base: 'g', comprado_centavos: 8000, usado_centavos: 3000, usado_base: 600,
      perdido_centavos: 0, estoque_centavos: 5000, saldo_base: 1000, sem_preco: false }] },
  food99: { pedidos: 1, vendas_centavos: 2000, cupom_centavos: 200, comissao_centavos: 414, pagamento_online_centavos: 58, taxa_fixa_centavos: 0,
    mensalidade_centavos: 0, taxas_centavos: 472, repasse_calculado_centavos: 1328, depositado_centavos: 1300, diferenca_centavos: -28,
    depositos: [{ id: 3, data: '2026-11-30', valor_centavos: 1300 }] },
};

export const FINANCEIRO: RelatorioFinanceiro = (() => {
  const mes = (m: string, fat: number, custos: number, extras: number) => ({
    ...CONTA_ZERADA, ganho_dona_centavos: fat - custos,
    mes: m, pedidos: 10, faturamento_centavos: fat, custo_producao_centavos: custos - extras, taxas_centavos: 0,
    gastos_extras_centavos: extras, utensilios_centavos: 0, contas_centavos: extras, custos_centavos: custos, lucro_centavos: fat - custos,
  });
  const serie = [mes('2026-06', 30000, 20000, 0), mes('2026-07', 42000, 25000, 0), mes('2026-08', 38000, 40000, 5000),
    mes('2026-09', 50000, 30000, 0), mes('2026-10', 61000, 33000, 2000), mes('2026-11', 64000, 45200, 12000)];
  return { mes: '2026-11', resumo: serie[5], serie };
})();

export const GASTO = { id: 5, grupo: 'contas' as const, data: '2026-11-05', descricao: 'Aluguel do espaço', categoria: 'Aluguel', valor_centavos: 12000 };

/** Prepara o ambiente e abre uma rota (casca + relatórios + financeiro + ferramentas) com a API falsa. */
export function abrir(rota: string, roteiro: Roteiro, usuario?: Record<string, unknown>): Chamada[] {
  prepararAmbiente();
  const registro = instalarApi({ ...(usuario ? sessaoLogada(usuario) : sessaoLogada()), ...roteiro });
  renderizarCasca({ rotas: [...rotasCasca, ...rotasRelatorios, ...rotasFinanceiro, ...rotasFerramentas], rota });
  return registro;
}
