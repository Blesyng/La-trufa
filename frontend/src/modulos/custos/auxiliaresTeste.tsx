import { prepararAmbiente, renderizarCasca } from '../casca/auxiliaresTeste';
import { instalarApi, sessaoLogada, type Chamada, type Roteiro } from '../insumos/auxiliaresTeste';
import { rotas as rotasCustos } from './rotas';
import { rotas as rotasReceitas } from '../receitas/rotas';

// Auxiliares dos testes de custos e receitas. Não é arquivo de teste (não casa com *.test.*).

export const CONFIG = {
  configurado: true,
  valor_hora_centavos: 2000,
  gas_luz_agua_bp: 1000,
  taxa_pagamento_bp: 200,
  entrega_propria_centavos: 500,
  unidades_por_pedido: 10,
  margem_desejada_bp: 3000,
  comissao_99_bp: 2300,
  taxa_pagamento_99_bp: 0,
  taxa_fixa_99_centavos: 0,
  mensalidade_99_centavos: 0,
  cupom_99_bp: 0,
};

const CANAL_OK = { preco_centavos: 600, preco_sugerido_centavos: 203, lucro_centavos: 451, margem_percentual: 75.08, aviso: null };

export const FICHA_PRODUTO = {
  config_configurada: true,
  rendimento: 20,
  partes: {
    ingredientes_centavos: 60,
    embalagem_centavos: 15,
    mao_de_obra_centavos: 50,
    indireto_centavos: 13,
    custo_unitario_centavos: 138,
  },
  canais: {
    whatsapp: CANAL_OK,
    food99: { preco_centavos: 800, preco_sugerido_centavos: 764, lucro_centavos: 479, margem_percentual: 59.81, aviso: null },
  },
  erro_canais: null,
};

export const PRODUTO = {
  id: 7,
  nome: 'Dindin de Ninho',
  receita_id: 1,
  receita_nome: 'Dindin de Ninho',
  categoria: 'Dindins — Tradicionais',
  foto: null,
  preco_centavos: 600,
  preco_99food_centavos: 800,
  preco_99food_efetivo_centavos: 800,
  custo_unitario_centavos: 138,
  lucro_whatsapp_centavos: 451,
  lucro_99food_centavos: 479,
  saldo_unidades: 12,
  estoque_minimo: 5,
  ativo: true,
  ficha: FICHA_PRODUTO,
};

export const RECEITA = {
  id: 1,
  nome: 'Dindin de Ninho',
  categoria: 'Dindins — Tradicionais',
  validade_dias: 60,
  rendimento_unidades: 20,
  peso_por_unidade_g: null,
  horas: 1,
  minutos: 0,
  valor_hora_centavos: 2000,
  indiretos_percentual: 10,
  markup_percentual: 0,
  embalagem_por_unidade_centavos: 0,
  custo_unitario_ultimo_centavos: 138,
  custo_mudou: false,
  ativo: true,
  updated_at: '2026-11-30T10:00:00Z',
  alergenos: ['leite'],
  itens: [
    { id: 1, ingrediente_id: 10, nome: 'Leite condensado', quantidade: 395, unidade: 'g', perda_percentual: 0, insumo_ativo: true, tipo: 'ingrediente' },
    { id: 2, ingrediente_id: 12, nome: 'Saquinho para dindin', quantidade: 1, unidade: 'un', perda_percentual: 0, insumo_ativo: true, tipo: 'embalagem' },
  ],
  opcoes: [],
  ficha: {
    insumos: [{ nome: 'Leite condensado', custo_centavos: 650 }],
    embalagens: [{ nome: 'Saquinho para dindin', custo_centavos: 240, custo_por_unidade_centavos: 12 }],
    embalagem_centavos: 240,
    total_insumos_centavos: 890,
    mao_de_obra_centavos: 2000,
    indiretos_centavos: 289,
    custo_total_centavos: 3179,
    custo_unitario_centavos: 159,
    preco_sugerido_centavos: 227,
    margem_real_percentual: 30,
    lucro_por_unidade_centavos: 68,
  },
};

export const DESPENSA = {
  status: 200,
  corpo: {
    items: [
      { id: 10, nome: 'Leite condensado', tipo: 'ingrediente', unidade_base: 'g', tamanho_embalagem_base: 395, ativo: true },
      { id: 11, nome: 'Leite Ninho', tipo: 'ingrediente', unidade_base: 'g', tamanho_embalagem_base: 400, ativo: true },
      { id: 12, nome: 'Saquinho para dindin', tipo: 'embalagem', unidade_base: 'un', tamanho_embalagem_base: 100, ativo: true },
    ],
    total: 3,
    page: 1,
    limit: 100,
  },
};

/** Prepara o ambiente e abre a rota de custos ou de receitas com a API falsa. */
export function abrir(rota: string, roteiro: Roteiro): Chamada[] {
  prepararAmbiente();
  const registro = instalarApi({ ...sessaoLogada(), ...roteiro });
  renderizarCasca({ rotas: [...rotasCustos, ...rotasReceitas], rota });
  return registro;
}
