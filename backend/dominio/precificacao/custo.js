'use strict';
/**
 * Custo de insumos e de receita (valores exatos, em centavos fracionados).
 *
 * custoInsumo = (preço da embalagem / tamanho da embalagem na base) x quantidade usada na base x (1 + perda/100)
 * custoReceita = soma dos insumos + embalagem por unidade x rendimento
 *
 * Cada função devolve racional exato (ver racional.js). Nada é arredondado aqui:
 * o arredondamento para centavos acontece uma única vez, na formação do preço.
 */
const racional = require('./racional');
const { quantidadeNaBase } = require('./unidades');

// Perda de 100% ou mais descarta todo o insumo: a receita não pode usá-lo.
const PERDA_LIMITE = 100n;

// Custo de um insumo na receita.
// tamanhoEmbalagemBase já vem na base (ex.: 1 kg = 1000 g); unidadeBase é g, ml ou un.
function custoInsumo({
  precoEmbalagemCentavos,
  tamanhoEmbalagemBase,
  quantidadeUsada,
  unidadeUsada,
  unidadeBase,
  perdaPercentual = 0,
} = {}) {
  const preco = racional.inteiroCentavos(precoEmbalagemCentavos, 'Preço da embalagem');
  const tamanho = racional.positivo(tamanhoEmbalagemBase, 'Tamanho da embalagem');
  const usado = quantidadeNaBase(quantidadeUsada, unidadeUsada, unidadeBase);

  const perda = racional.percentual(perdaPercentual, 'Perda');
  if (racional.compara(perda, racional.criar(PERDA_LIMITE)) >= 0) {
    throw new RangeError('Perda de 100% ou mais descarta todo o insumo: a receita não pode usar esse insumo.');
  }
  const fatorPerda = racional.divide(racional.soma(racional.criar(100n), perda), racional.criar(100n));

  return racional.produto(racional.divide(preco, tamanho), usado, fatorPerda);
}

// Soma os insumos da receita e a embalagem por unidade (multiplicada pelo rendimento).
// Devolve cada insumo com seu custo, a embalagem e o total de insumos (base dos indiretos).
function custoReceita(itens, { embalagemPorUnidadeCentavos = 0, rendimento } = {}) {
  if (!Array.isArray(itens)) {
    throw new TypeError('Os itens da receita precisam ser uma lista.');
  }
  const rend = racional.positivo(rendimento, 'Rendimento');
  const embalagemPorUnidade = racional.inteiroCentavos(embalagemPorUnidadeCentavos, 'Embalagem por unidade');

  const itensCalculados = itens.map((item) => {
    if (item === null || typeof item !== 'object') {
      throw new TypeError('Cada insumo da receita precisa ser um objeto.');
    }
    return { nome: typeof item.nome === 'string' ? item.nome : null, custo: custoInsumo(item) };
  });

  const insumos = racional.somaLista(itensCalculados.map((i) => i.custo));
  const embalagem = racional.multiplica(embalagemPorUnidade, rend);

  return {
    itens: itensCalculados,
    embalagem,
    totalInsumos: racional.soma(insumos, embalagem),
  };
}

module.exports = { custoInsumo, custoReceita };
