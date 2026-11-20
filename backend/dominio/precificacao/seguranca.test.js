'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const motor = require('./index');

const PASTA = __dirname;
const ARQUIVOS_DO_MODULO = fs
  .readdirSync(PASTA)
  .filter((f) => f.endsWith('.js') && !f.endsWith('.test.js'));

describe('módulo puro: varredura do código-fonte', () => {
  test('nenhum arquivo do módulo usa parseFloat, toFixed ou Math.round (dinheiro é centavo inteiro)', () => {
    const proibidos = /parseFloat|toFixed|Math\.round/;
    const achados = [];
    for (const arquivo of ARQUIVOS_DO_MODULO) {
      const linhas = fs.readFileSync(path.join(PASTA, arquivo), 'utf8').split('\n');
      linhas.forEach((linha, i) => {
        if (proibidos.test(linha)) achados.push(`${arquivo}:${i + 1}: ${linha.trim()}`);
      });
    }
    assert.deepEqual(achados, []);
  });

  test('nenhum arquivo do módulo importa banco, Express ou rede', () => {
    const proibidos = /require\(\s*['"](pg|express|http|https|net|node-fetch|axios|undici)['"]\s*\)|require\(\s*['"]\.\.\/\.\.\/(db|routes|modulos|middlewares)/;
    const achados = [];
    for (const arquivo of ARQUIVOS_DO_MODULO) {
      const fonte = fs.readFileSync(path.join(PASTA, arquivo), 'utf8');
      if (proibidos.test(fonte)) achados.push(arquivo);
    }
    assert.deepEqual(achados, []);
  });

  test('o módulo só usa utils/money.js como dependência fora da pasta', () => {
    const externos = new Set();
    for (const arquivo of ARQUIVOS_DO_MODULO) {
      const fonte = fs.readFileSync(path.join(PASTA, arquivo), 'utf8');
      for (const m of fonte.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)) {
        if (!m[1].startsWith('./')) externos.add(m[1]);
      }
    }
    assert.deepEqual([...externos].sort(), ['../../utils/money']);
  });
});

describe('entradas inválidas lançam erro (nunca viram zero em silêncio)', () => {
  const insumoOk = {
    precoEmbalagemCentavos: 5000,
    tamanhoEmbalagemBase: 1000,
    quantidadeUsada: 400,
    unidadeUsada: 'g',
    unidadeBase: 'g',
  };

  test('NaN, Infinity e texto não numérico em quantidade lançam', () => {
    for (const ruim of [NaN, Infinity, -Infinity, 'abc', '1,2,3', '']) {
      assert.throws(() => motor.custoInsumo({ ...insumoOk, quantidadeUsada: ruim }), TypeError, `deveria recusar ${String(ruim)}`);
    }
  });

  test('negativos lançam RangeError em quantidade, preço e tamanho', () => {
    assert.throws(() => motor.custoInsumo({ ...insumoOk, quantidadeUsada: -1 }), RangeError);
    assert.throws(() => motor.custoInsumo({ ...insumoOk, precoEmbalagemCentavos: -1 }), RangeError);
    assert.throws(() => motor.custoInsumo({ ...insumoOk, tamanhoEmbalagemBase: -1000 }), RangeError);
  });

  test('preço em centavos NaN ou Infinity lança TypeError', () => {
    assert.throws(() => motor.custoInsumo({ ...insumoOk, precoEmbalagemCentavos: NaN }), TypeError);
    assert.throws(() => motor.custoInsumo({ ...insumoOk, precoEmbalagemCentavos: Infinity }), TypeError);
  });

  test('markup, indiretos e rendimento inválidos lançam', () => {
    const cu = motor.custoUnitario(motor.custoTotalProducao(motor.custoReceita([insumoOk], { rendimento: 1 }).totalInsumos, motor.maoDeObra(0, 0, 0), 0).total, 1);
    assert.throws(() => motor.precoSugeridoExato(cu, NaN), TypeError);
    assert.throws(() => motor.precoSugeridoExato(cu, 'dez'), TypeError);
    assert.throws(() => motor.precoSugeridoExato(cu, -10), RangeError);
    assert.throws(() => motor.custoTotalProducao(motor.custoReceita([], { rendimento: 1 }).totalInsumos, motor.maoDeObra(0, 0, 0), Infinity), TypeError);
    assert.throws(() => motor.custoUnitario(cu, NaN), TypeError);
    assert.throws(() => motor.custoUnitario(cu, Infinity), TypeError);
  });

  test('preço inteiro não seguro ou fracionado não entra em arredondarPreco nem na margem', () => {
    assert.throws(() => motor.arredondarPreco(10.5), TypeError);
    assert.throws(() => motor.arredondarPreco(NaN), TypeError);
    assert.throws(() => motor.margemReal(10.5, motor.custoUnitario(motor.custoTotalProducao(motor.custoReceita([insumoOk], { rendimento: 1 }).totalInsumos, motor.maoDeObra(0, 0, 0), 0).total, 1)), TypeError);
  });

  test('horas e minutos fracionados ou não numéricos lançam TypeError', () => {
    assert.throws(() => motor.maoDeObra('1', 0, 1000), TypeError);
    assert.throws(() => motor.maoDeObra(1, NaN, 1000), TypeError);
    assert.throws(() => motor.maoDeObra(Infinity, 0, 1000), TypeError);
  });
});
