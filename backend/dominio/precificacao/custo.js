'use strict';
/**
 * Custo de insumos e de receita (valores exatos, em centavos fracionados).
 *
 * custoInsumo = (preço da embalagem / tamanho da embalagem na base) x quantidade usada na base x (1 + perda/100)
 * custoReceita = soma dos insumos + (embalagem por unidade + embalagens por unidade) x rendimento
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
// Item com `porUnidade: true` é uma EMBALAGEM (saquinho, palito, adesivo, caixa): a quantidade
// informada vale POR UNIDADE produzida, então o custo dele é multiplicado pelo rendimento e entra
// no total de embalagem, não na lista de ingredientes.
// Devolve cada insumo com seu custo, as embalagens por item, a embalagem total e o total de
// insumos (base dos indiretos).
function custoReceita(itens, { embalagemPorUnidadeCentavos = 0, rendimento } = {}) {
  if (!Array.isArray(itens)) {
    throw new TypeError('Os itens da receita precisam ser uma lista.');
  }
  const rend = racional.positivo(rendimento, 'Rendimento');
  const embalagemPorUnidade = racional.inteiroCentavos(embalagemPorUnidadeCentavos, 'Embalagem por unidade');

  const ingredientes = [];
  const embalagens = [];
  for (const item of itens) {
    if (item === null || typeof item !== 'object') {
      throw new TypeError('Cada insumo da receita precisa ser um objeto.');
    }
    const nome = typeof item.nome === 'string' ? item.nome : null;
    const custoItem = custoInsumo(item);
    if (item.porUnidade === true) {
      embalagens.push({ nome, custo: racional.multiplica(custoItem, rend), custoPorUnidade: custoItem });
    } else {
      ingredientes.push({ nome, custo: custoItem });
    }
  }

  const insumos = racional.somaLista(ingredientes.map((i) => i.custo));
  const embalagem = racional.soma(
    racional.multiplica(embalagemPorUnidade, rend),
    racional.somaLista(embalagens.map((e) => e.custo))
  );

  return {
    itens: ingredientes,
    itensEmbalagem: embalagens,
    embalagem,
    totalInsumos: racional.soma(insumos, embalagem),
  };
}

module.exports = { custoInsumo, custoReceita };
