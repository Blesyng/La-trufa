'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { custoInsumo, custoReceita } = require('./custo');
const racional = require('./racional');

// Valor exato como "n/d"; inteiro sai como "n/1".
const exato = (r) => `${r.n}/${r.d}`;

const chocolate = {
  nome: 'chocolate',
  precoEmbalagemCentavos: 5000,
  tamanhoEmbalagemBase: 1000,
  quantidadeUsada: 400,
  unidadeUsada: 'g',
  unidadeBase: 'g',
};

const cremeDeLeite = {
  nome: 'creme de leite',
  precoEmbalagemCentavos: 900,
  tamanhoEmbalagemBase: 300,
  quantidadeUsada: 150,
  unidadeUsada: 'g',
  unidadeBase: 'g',
};

describe('custoInsumo', () => {
  test('chocolate 1 kg R$ 50 usando 400 g = 2000 centavos', () => {
    assert.equal(exato(custoInsumo(chocolate)), '2000/1');
  });

  test('creme de leite 300 g R$ 9 usando 150 g = 450 centavos', () => {
    assert.equal(exato(custoInsumo(cremeDeLeite)), '450/1');
  });

  test('usa kg na receita com embalagem em g (1 kg = 1000 g)', () => {
    const r = custoInsumo({ ...chocolate, quantidadeUsada: '0,4', unidadeUsada: 'kg' });
    assert.equal(exato(r), '2000/1');
  });

  test('leite: pacote 1 L R$ 6 usando 200 ml = 120 centavos', () => {
    const r = custoInsumo({
      precoEmbalagemCentavos: 600,
      tamanhoEmbalagemBase: 1000,
      quantidadeUsada: 200,
      unidadeUsada: 'ml',
      unidadeBase: 'ml',
    });
    assert.equal(exato(r), '120/1');
  });

  test('quantidade fracionada 0,5 kg de embalagem 1 kg R$ 50 = 2500 centavos', () => {
    const r = custoInsumo({ ...chocolate, quantidadeUsada: '0,5', unidadeUsada: 'kg' });
    assert.equal(exato(r), '2500/1');
  });

  test('resultado fracionário fica exato (sem arredondar no insumo)', () => {
    // 1000 centavos / 3000 g x 1 g = 1/3 de centavo
    const r = custoInsumo({
      precoEmbalagemCentavos: 1000,
      tamanhoEmbalagemBase: 3000,
      quantidadeUsada: 1,
      unidadeUsada: 'g',
      unidadeBase: 'g',
    });
    assert.equal(exato(r), '1/3');
  });

  test('perda 0 não altera o custo', () => {
    assert.equal(exato(custoInsumo({ ...chocolate, perdaPercentual: 0 })), '2000/1');
  });

  test('perda 10% aumenta o custo em 10% (fórmula x (1 + perda))', () => {
    assert.equal(exato(custoInsumo({ ...chocolate, perdaPercentual: 10 })), '2200/1');
  });

  test('perda 99% é aceita e multiplica por 1,99', () => {
    assert.equal(exato(custoInsumo({ ...chocolate, perdaPercentual: 99 })), '3980/1');
  });

  test('perda 100% lança RangeError (descarta todo o insumo)', () => {
    assert.throws(() => custoInsumo({ ...chocolate, perdaPercentual: 100 }), (e) => e instanceof RangeError && /100%/.test(e.message));
    assert.throws(() => custoInsumo({ ...chocolate, perdaPercentual: '100,0' }), RangeError);
  });

  test('perda negativa lança RangeError', () => {
    assert.throws(() => custoInsumo({ ...chocolate, perdaPercentual: -1 }), RangeError);
  });

  test('massa usada em volume é recusada (TypeError)', () => {
    assert.throws(() => custoInsumo({ ...chocolate, unidadeUsada: 'ml' }), TypeError);
  });

  test('tamanho da embalagem zero lança RangeError (sem divisão por zero)', () => {
    assert.throws(() => custoInsumo({ ...chocolate, tamanhoEmbalagemBase: 0 }), RangeError);
  });

  test('preço da embalagem fracionado ou negativo é recusado', () => {
    assert.throws(() => custoInsumo({ ...chocolate, precoEmbalagemCentavos: 49.5 }), TypeError);
    assert.throws(() => custoInsumo({ ...chocolate, precoEmbalagemCentavos: -1 }), RangeError);
  });

  test('quantidade zero custa zero; quantidade negativa lança', () => {
    assert.equal(exato(custoInsumo({ ...chocolate, quantidadeUsada: 0 })), '0/1');
    assert.throws(() => custoInsumo({ ...chocolate, quantidadeUsada: -5 }), RangeError);
  });

  test('unidade base inválida é recusada', () => {
    assert.throws(() => custoInsumo({ ...chocolate, unidadeBase: 'kg' }), TypeError);
  });
});

describe('custoReceita', () => {
  test('soma os insumos do exemplo: 2450 centavos', () => {
    const r = custoReceita([chocolate, cremeDeLeite], { rendimento: 25 });
    assert.equal(exato(r.totalInsumos), '2450/1');
    assert.equal(r.itens.length, 2);
    assert.equal(r.itens[0].nome, 'chocolate');
    assert.equal(exato(r.itens[1].custo), '450/1');
  });

  test('embalagem por unidade é multiplicada pelo rendimento', () => {
    const r = custoReceita([chocolate], { embalagemPorUnidadeCentavos: 30, rendimento: 25 });
    assert.equal(exato(r.embalagem), '750/1');
    assert.equal(exato(r.totalInsumos), '2750/1');
  });

  test('lista vazia custa zero (validação de existência fica com a camada de receita)', () => {
    const r = custoReceita([], { rendimento: 10 });
    assert.equal(exato(r.totalInsumos), '0/1');
  });

  test('rendimento zero lança RangeError (nunca devolve custo zero em silêncio)', () => {
    assert.throws(() => custoReceita([chocolate], { rendimento: 0 }), (e) => e instanceof RangeError && /maior que zero/.test(e.message));
    assert.throws(() => custoReceita([chocolate], { rendimento: '0,0' }), RangeError);
  });

  test('rendimento ausente ou negativo lança', () => {
    assert.throws(() => custoReceita([chocolate]), TypeError);
    assert.throws(() => custoReceita([chocolate], { rendimento: -1 }), RangeError);
  });

  test('itens que não são lista ou objeto lançam TypeError', () => {
    assert.throws(() => custoReceita('chocolate', { rendimento: 1 }), TypeError);
    assert.throws(() => custoReceita([null], { rendimento: 1 }), TypeError);
  });

  test('insumo com perda entra no total com o custo corrigido', () => {
    const r = custoReceita([{ ...chocolate, perdaPercentual: 10 }, cremeDeLeite], { rendimento: 1 });
    assert.equal(exato(r.totalInsumos), '2650/1');
  });

  test('embalagem por unidade negativa é recusada', () => {
    assert.throws(() => custoReceita([chocolate], { embalagemPorUnidadeCentavos: -1, rendimento: 1 }), RangeError);
  });

  test('a soma usa racional exato: 1/3 + 1/3 + 1/3 = 1', () => {
    const terco = { precoEmbalagemCentavos: 1000, tamanhoEmbalagemBase: 3000, quantidadeUsada: 1, unidadeUsada: 'g', unidadeBase: 'g' };
    const r = custoReceita([terco, terco, terco], { rendimento: 1 });
    assert.equal(exato(r.totalInsumos), '1/1');
    assert.equal(racional.compara(r.totalInsumos, racional.criar(1n)), 0);
  });
});
