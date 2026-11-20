'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { converterParaBase, quantidadeNaBase, familiaDe, UNIDADES } = require('./unidades');
const racional = require('./racional');

const valor = (r) => `${r.n}/${r.d}`;

describe('converterParaBase', () => {
  test('kg vira g (x1000) e L vira ml (x1000)', () => {
    const kg = converterParaBase(1, 'kg');
    assert.equal(kg.unidadeBase, 'g');
    assert.equal(valor(kg.quantidade), '1000/1');

    const litro = converterParaBase(2, 'L');
    assert.equal(litro.unidadeBase, 'ml');
    assert.equal(valor(litro.quantidade), '2000/1');
  });

  test('g, ml e un já são base (x1)', () => {
    assert.equal(valor(converterParaBase(400, 'g').quantidade), '400/1');
    assert.equal(valor(converterParaBase(250, 'ml').quantidade), '250/1');
    assert.equal(valor(converterParaBase(12, 'un').quantidade), '12/1');
  });

  test('aceita quantidade fracionada com vírgula ou ponto', () => {
    assert.equal(valor(converterParaBase('0,5', 'kg').quantidade), '500/1');
    assert.equal(valor(converterParaBase('0.25', 'L').quantidade), '250/1');
    assert.equal(valor(converterParaBase('0,333', 'kg').quantidade), '333/1');
  });

  test('aceita variação de caixa na unidade (l = L)', () => {
    assert.equal(converterParaBase(1, 'l').unidadeBase, 'ml');
    assert.equal(converterParaBase(1, 'KG').unidadeBase, 'g');
  });

  test('unidade desconhecida lança TypeError em português', () => {
    assert.throws(() => converterParaBase(1, 'xicara'), (e) => e instanceof TypeError && /Unidade desconhecida/.test(e.message));
    assert.throws(() => converterParaBase(1, 'constructor'), TypeError);
    assert.throws(() => converterParaBase(1, undefined), TypeError);
  });

  test('quantidade negativa lança RangeError; NaN e texto lançam TypeError', () => {
    assert.throws(() => converterParaBase(-1, 'g'), RangeError);
    assert.throws(() => converterParaBase(NaN, 'g'), TypeError);
    assert.throws(() => converterParaBase('abc', 'g'), TypeError);
  });

  test('lista de unidades suportadas', () => {
    assert.deepEqual([...UNIDADES], ['g', 'kg', 'ml', 'L', 'un']);
    assert.equal(familiaDe('kg'), 'massa');
    assert.equal(familiaDe('L'), 'volume');
    assert.equal(familiaDe('un'), 'contagem');
  });
});

describe('quantidadeNaBase', () => {
  test('converte dentro da mesma família', () => {
    assert.equal(valor(quantidadeNaBase(400, 'g', 'g')), '400/1');
    assert.equal(valor(quantidadeNaBase(1, 'kg', 'g')), '1000/1');
    assert.equal(valor(quantidadeNaBase(0.5, 'L', 'ml')), '500/1');
  });

  test('massa não vira volume: lança TypeError', () => {
    assert.throws(() => quantidadeNaBase(100, 'g', 'ml'), (e) => e instanceof TypeError && /Massa não converte/.test(e.message));
    assert.throws(() => quantidadeNaBase(1, 'kg', 'ml'), TypeError);
  });

  test('volume não vira massa e contagem não vira massa: lança TypeError', () => {
    assert.throws(() => quantidadeNaBase(200, 'ml', 'g'), TypeError);
    assert.throws(() => quantidadeNaBase(60, 'g', 'un'), TypeError);
    assert.throws(() => quantidadeNaBase(2, 'un', 'g'), TypeError);
  });

  test('base informada precisa ser g, ml ou un', () => {
    assert.throws(() => quantidadeNaBase(1, 'kg', 'kg'), TypeError);
    assert.throws(() => quantidadeNaBase(1, 'g', 'L'), TypeError);
  });

  test('ovo: 12 un com uso em g é recusado (caso 2.5 da pesquisa)', () => {
    assert.throws(() => quantidadeNaBase(60, 'g', 'un'), TypeError);
  });
});

describe('racional.decimal (entrada numérica)', () => {
  test('aceita número, texto com vírgula e texto com ponto', () => {
    assert.equal(valor(racional.decimal(0.5)), '1/2');
    assert.equal(valor(racional.decimal('0,5')), '1/2');
    assert.equal(valor(racional.decimal('2.50')), '5/2');
  });

  test('recusa NaN, Infinity, texto não numérico e notação científica', () => {
    assert.throws(() => racional.decimal(NaN), TypeError);
    assert.throws(() => racional.decimal(Infinity), TypeError);
    assert.throws(() => racional.decimal('12a'), TypeError);
    assert.throws(() => racional.decimal('NaN'), TypeError);
    assert.throws(() => racional.decimal('1e5'), TypeError);
    assert.throws(() => racional.decimal(1e-7), TypeError);
  });
});
