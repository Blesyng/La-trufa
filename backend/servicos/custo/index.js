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
const { regraDeNegocio } = require('../../utils/http');

const MSG_CALCULO_PADRAO = 'Não foi possível calcular a ficha: confira quantidades, unidades e valores.';

// Colunas da receita que o cálculo lê (além das de cadastro que os módulos usam para exibir).
const SQL_RECEITAS = `
  SELECT id, nome, ativo, rendimento_unidades, horas, minutos, valor_hora_centavos,
         indiretos_percentual, markup_percentual, embalagem_por_unidade_centavos,
         custo_unitario_ultimo_centavos
    FROM recipes
   WHERE organization_id = $1 AND id = ANY($2::bigint[])`;

// Itens da receita com os dados do insumo (preço, embalagem, unidade base, nome e se está ativo).
const SQL_ITENS = `
  SELECT ri.id, ri.recipe_id, ri.ingredient_id, ri.quantidade, ri.unidade, ri.perda_percentual,
         i.nome, i.unidade_base, i.preco_embalagem_centavos, i.tamanho_embalagem_base,
         i.ativo AS insumo_ativo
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
 * Contexto de custo de um conjunto de receitas: { receitas, itens }. Cada consulta roda uma vez
 * para todas as receitas informadas (evita consulta por produto).
 */
async function carregarContexto(q, organizationId, receitaIds) {
  const receitas = await carregarReceitas(q, organizationId, receitaIds);
  const itens = await carregarItens(q, organizationId, receitaIds);
  return { receitas, itens };
}

/**
 * Entrada do motor B2 a partir da linha da receita e dos itens (linhas de carregarItens).
 * Números e textos decimais conforme o motor espera: dinheiro em centavos, quantidades em texto.
 */
function montarEntradaMotor(receita, itens) {
  return {
    insumos: itens.map((linha) => ({
      nome: linha.nome,
      precoEmbalagemCentavos: Number(linha.preco_embalagem_centavos),
      tamanhoEmbalagemBase: String(linha.tamanho_embalagem_base),
      quantidadeUsada: String(linha.quantidade),
      unidadeUsada: linha.unidade,
      unidadeBase: linha.unidade_base,
      perdaPercentual: String(linha.perda_percentual),
    })),
    embalagemPorUnidadeCentavos: Number(receita.embalagem_por_unidade_centavos),
    horas: Number(receita.horas),
    minutos: Number(receita.minutos),
    valorHoraCentavos: Number(receita.valor_hora_centavos),
    indiretosPercentual: String(receita.indiretos_percentual),
    rendimento: String(receita.rendimento_unidades),
    markupPercentual: String(receita.markup_percentual),
  };
}

/**
 * Custo de uma receita pelo motor B2. Devolve:
 *  - cuExato: custo unitário racional (sem arredondar), para a trava de margem de produto;
 *  - custoUnitarioCentavos: custo unitário em centavos, para exibir e gravar;
 *  - ficha: fichaCompleta do motor (margem null quando o preço é zero).
 * Erro de cálculo (unidade incompatível, valor fora da faixa) vira 400 com `mensagemErro`.
 */
function calcularCustoReceita(receita, itens, { mensagemErro = MSG_CALCULO_PADRAO } = {}) {
  try {
    const entrada = montarEntradaMotor(receita, itens);
    const { cu } = motor.custoExatoReceita(entrada);
    const ficha = motor.fichaCompleta(entrada);
    return { cuExato: cu, custoUnitarioCentavos: ficha.custoUnitario.centavos, ficha };
  } catch (erro) {
    if (erro instanceof TypeError || erro instanceof RangeError) throw regraDeNegocio(mensagemErro);
    throw erro;
  }
}

module.exports = {
  MSG_CALCULO_PADRAO,
  carregarReceitas,
  carregarItens,
  carregarContexto,
  montarEntradaMotor,
  calcularCustoReceita,
};
