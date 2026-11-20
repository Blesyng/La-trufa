'use strict';
/**
 * Conversão de unidades para a unidade base do motor de custo.
 *
 * Bases: g (massa), ml (volume) e un (contagem).
 * kg vira g (x1000); L vira ml (x1000).
 * Massa, volume e contagem NÃO se convertem entre si: a tentativa lança TypeError.
 * Quantidades fracionadas são aceitas ('0,5' kg = 500 g) e viram fração exata.
 */
const racional = require('./racional');

const TABELA = new Map([
  ['g', { familia: 'massa', base: 'g', fator: 1n }],
  ['kg', { familia: 'massa', base: 'g', fator: 1000n }],
  ['ml', { familia: 'volume', base: 'ml', fator: 1n }],
  ['L', { familia: 'volume', base: 'ml', fator: 1000n }],
  ['un', { familia: 'contagem', base: 'un', fator: 1n }],
]);

// Aceita variações de caixa ('l' e 'L'); a forma canônica é a chave da TABELA.
const APELIDOS = new Map([
  ['g', 'g'],
  ['kg', 'kg'],
  ['ml', 'ml'],
  ['l', 'L'],
  ['un', 'un'],
]);

const UNIDADES = Object.freeze(['g', 'kg', 'ml', 'L', 'un']);
const BASES = Object.freeze(['g', 'ml', 'un']);

const NOMES_FAMILIA = Object.freeze({ massa: 'massa', volume: 'volume', contagem: 'contagem' });

function unidade(nome) {
  const chave = typeof nome === 'string' ? APELIDOS.get(nome.trim().toLowerCase()) : undefined;
  if (!chave) {
    throw new TypeError(`Unidade desconhecida: "${String(nome)}". Use g, kg, ml, L ou un.`);
  }
  return { nome: chave, ...TABELA.get(chave) };
}

function familiaDe(nome) {
  return unidade(nome).familia;
}

// Converte a quantidade para a unidade base da própria unidade informada.
// Ex.: ('2,5', 'kg') -> { unidadeBase: 'g', quantidade: 2500 }.
function converterParaBase(quantidade, nome) {
  const u = unidade(nome);
  const q = racional.naoNegativo(quantidade, 'Quantidade');
  return { unidadeBase: u.base, quantidade: racional.multiplica(q, racional.criar(u.fator)) };
}

// Quantidade na unidade base indicada (g, ml ou un). Lança se a família não bater.
function quantidadeNaBase(quantidade, unidadeUsada, unidadeBase) {
  if (!BASES.includes(unidadeBase)) {
    throw new TypeError(`Unidade base inválida: "${String(unidadeBase)}". Use g, ml ou un.`);
  }
  const { unidadeBase: base, quantidade: q } = converterParaBase(quantidade, unidadeUsada);
  if (base !== unidadeBase) {
    const familiaUsada = NOMES_FAMILIA[familiaDe(unidadeUsada)];
    const familiaBase = NOMES_FAMILIA[familiaDe(unidadeBase)];
    throw new TypeError(
      `Unidades incompatíveis: "${unidadeUsada}" é ${familiaUsada} e não vira "${unidadeBase}" (${familiaBase}). ` +
        'Massa não converte para volume nem contagem.'
    );
  }
  return q;
}

module.exports = {
  UNIDADES,
  BASES,
  familiaDe,
  converterParaBase,
  quantidadeNaBase,
};
