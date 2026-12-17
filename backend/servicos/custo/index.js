'use strict';
/**
 * Serviço de custo de receita (com banco). É o ÚNICO lugar que carrega itens e insumos de uma
 * receita e monta a entrada do motor B2 (dominio/precificacao). Os módulos receitas e produtos
 * usam este serviço; nenhum deles calcula custo por conta própria.
 *
 * O motor continua puro (sem banco). Aqui só há leitura: toda consulta filtra por organization_id
 * (um insumo ou receita de outra loja nunca entra no cálculo).
 */
const motor = require('../../dominio/precificacao');
const racional = require('../../dominio/precificacao/racional');
const { regraDeNegocio } = require('../../utils/http');

const MSG_CALCULO_PADRAO = 'Não foi possível calcular a ficha: confira quantidades, unidades e valores.';

// Colunas da receita que o cálculo lê (além das de cadastro que os módulos usam para exibir).
const SQL_RECEITAS = `
  SELECT id, nome, ativo, rendimento_unidades, horas, minutos, valor_hora_centavos,
         indiretos_percentual, markup_percentual, embalagem_por_unidade_centavos,
         custo_unitario_ultimo_centavos, categoria, validade_dias
    FROM recipes
   WHERE organization_id = $1 AND id = ANY($2::bigint[])`;

// Itens da receita com os dados do insumo (preço, embalagem, unidade base, nome e se está ativo).
const SQL_ITENS = `
  SELECT ri.id, ri.recipe_id, ri.ingredient_id, ri.quantidade, ri.unidade, ri.perda_percentual,
         i.nome, i.unidade_base, i.preco_embalagem_centavos, i.tamanho_embalagem_base,
         i.tipo, i.alergenos, i.ativo AS insumo_ativo
    FROM recipe_items ri
    JOIN ingredients i ON i.id = ri.ingredient_id AND i.organization_id = ri.organization_id
   WHERE ri.organization_id = $1 AND ri.recipe_id = ANY($2::bigint[])
   ORDER BY ri.recipe_id, ri.id`;

/** Receitas da loja pelos ids informados, como mapa id -> linha. Outra loja não aparece. */
async function carregarReceitas(q, organizationId, receitaIds) {
  const ids = [...new Set(receitaIds.filter((id) => id !== null && id !== undefined))];
  const receitas = new Map();
  if (ids.length === 0) return receitas;
  const { rows } = await q.query(SQL_RECEITAS, [organizationId, ids]);
  for (const linha of rows) receitas.set(Number(linha.id), linha);
  return receitas;
}

/** Itens (com dados do insumo) das receitas informadas, agrupados por recipe_id. */
async function carregarItens(q, organizationId, receitaIds) {
  const ids = [...new Set(receitaIds.filter((id) => id !== null && id !== undefined))];
  const itens = new Map();
  if (ids.length === 0) return itens;
  const { rows } = await q.query(SQL_ITENS, [organizationId, ids]);
  for (const linha of rows) {
    const chave = Number(linha.recipe_id);
    if (!itens.has(chave)) itens.set(chave, []);
    itens.get(chave).push(linha);
  }
  return itens;
}

/**
 * Configuração de custos da loja (tabela cost_settings, ver migração 0015) no formato do motor,
 * ou null quando a loja ainda não configurou nada. Com configuração, ela MANDA no valor da hora e
 * nos indiretos (gás, luz e água) de toda receita; sem ela, valem os campos da própria receita.
 */
async function carregarConfig(q, organizationId) {
  const { rows } = await q.query('SELECT * FROM cost_settings WHERE organization_id = $1', [organizationId]);
  return rows[0] ? configParaMotor(rows[0]) : null;
}

/** Linha de cost_settings -> objeto do motor (pontos-base e centavos como números inteiros). */
function configParaMotor(linha) {
  return {
    valorHoraCentavos: Number(linha.valor_hora_centavos),
    gasLuzAguaBp: Number(linha.gas_luz_agua_bp),
    taxaPagamentoBp: Number(linha.taxa_pagamento_bp),
    entregaPropriaCentavos: Number(linha.entrega_propria_centavos),
    unidadesPorPedido: Number(linha.unidades_por_pedido),
    margemDesejadaBp: Number(linha.margem_desejada_bp),
    comissao99Bp: Number(linha.comissao_99_bp),
    taxaPagamentoOnline99Bp: Number(linha.taxa_pagamento_99_bp),
    taxaFixa99Centavos: Number(linha.taxa_fixa_99_centavos),
    mensalidade99Centavos: Number(linha.mensalidade_99_centavos),
    cupom99Bp: Number(linha.cupom_99_bp),
  };
}

/** Pontos-base como texto de percentual com 2 casas ('350' vira '3.50'). */
function bpParaPercentual(bp) {
  return (bp / 100).toFixed(2);
}

/**
 * Contexto de custo de um conjunto de receitas: { receitas, itens, config }. Cada consulta roda
 * uma vez para todas as receitas informadas (evita consulta por produto).
 */
async function carregarContexto(q, organizationId, receitaIds) {
  const receitas = await carregarReceitas(q, organizationId, receitaIds);
  const itens = await carregarItens(q, organizationId, receitaIds);
  const config = await carregarConfig(q, organizationId);
  return { receitas, itens, config };
}

/**
 * Entrada do motor B2 a partir da linha da receita e dos itens (linhas de carregarItens).
 * Números e textos decimais conforme o motor espera: dinheiro em centavos, quantidades em texto.
 */
function montarEntradaMotor(receita, itens, config = null) {
  const valorHoraCentavos = config ? config.valorHoraCentavos : Number(receita.valor_hora_centavos);
  const indiretosPercentual = config ? bpParaPercentual(config.gasLuzAguaBp) : String(receita.indiretos_percentual);
  const markupPercentual = config
    ? String(motor.markupParaMargem(bpParaPercentual(Math.min(config.margemDesejadaBp, 9900))))
    : String(receita.markup_percentual);
  return {
    insumos: itens.map((linha) => ({
      nome: linha.nome,
      precoEmbalagemCentavos: Number(linha.preco_embalagem_centavos),
      tamanhoEmbalagemBase: String(linha.tamanho_embalagem_base),
      quantidadeUsada: String(linha.quantidade),
      unidadeUsada: linha.unidade,
      unidadeBase: linha.unidade_base,
      perdaPercentual: String(linha.perda_percentual),
      // Embalagem (saquinho, palito...) vale POR UNIDADE produzida: o motor multiplica pelo rendimento.
      porUnidade: linha.tipo === 'embalagem',
    })),
    embalagemPorUnidadeCentavos: Number(receita.embalagem_por_unidade_centavos),
    horas: Number(receita.horas),
    minutos: Number(receita.minutos),
    valorHoraCentavos,
    indiretosPercentual,
    rendimento: String(receita.rendimento_unidades),
    markupPercentual,
  };
}

/**
 * Custo de uma receita pelo motor B2. Devolve:
 *  - cuExato: custo unitário racional (sem arredondar), para a trava de margem de produto;
 *  - custoUnitarioCentavos: custo unitário em centavos, para exibir e gravar;
 *  - ficha: fichaCompleta do motor (margem null quando o preço é zero).
 * Erro de cálculo (unidade incompatível, valor fora da faixa) vira 400 com `mensagemErro`.
 */
function calcularCustoReceita(receita, itens, { mensagemErro = MSG_CALCULO_PADRAO, config = null } = {}) {
  try {
    const entrada = montarEntradaMotor(receita, itens, config);
    const { cu, receita: partesReceita, mo, producao } = motor.custoExatoReceita(entrada);
    const ficha = motor.fichaCompleta(entrada);
    // `partes` (racionais exatos) alimenta a ficha do produto: ingredientes, embalagem, mão de obra e indireto.
    return {
      cuExato: cu,
      custoUnitarioCentavos: ficha.custoUnitario.centavos,
      ficha,
      partes: { receita: partesReceita, mo, producao },
    };
  } catch (erro) {
    if (erro instanceof TypeError || erro instanceof RangeError) throw regraDeNegocio(mensagemErro);
    throw erro;
  }
}

/**
 * Partes do custo de `quantidade` unidades, em centavos inteiros, e os minutos de trabalho.
 * Os ingredientes são o que sobra do custo total (assim a soma das partes sempre fecha com ele).
 */
function partesDoCusto(calculo, receita, quantidade) {
  const fator = racional.divide(racional.criar(BigInt(quantidade)), racional.positivo(String(receita.rendimento_unidades), 'Rendimento'));
  const parte = (valor) => motor.arredondarPreco(racional.multiplica(valor, fator));
  const minutos = (Number(receita.horas) * 60 + Number(receita.minutos)) * quantidade / Number(receita.rendimento_unidades);
  return {
    embalagemCentavos: parte(calculo.partes.receita.embalagem),
    maoObraCentavos: parte(calculo.partes.producao.maoDeObra),
    indiretoCentavos: parte(calculo.partes.producao.indiretos),
    minutos: Math.round(minutos * 1000) / 1000,
  };
}

module.exports = {
  partesDoCusto,
  MSG_CALCULO_PADRAO,
  carregarReceitas,
  carregarItens,
  carregarContexto,
  carregarConfig,
  configParaMotor,
  bpParaPercentual,
  montarEntradaMotor,
  calcularCustoReceita,
};
