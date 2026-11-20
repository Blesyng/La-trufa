'use strict';
// Utilitários de quantidade e preço (insumos, receitas, produtos e estoque). Puros, sem banco.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const q = require('../../utils/quantidade');

describe('quantidadeParaMilesimos: vírgula e ponto decimal', () => {
  test('vírgula e ponto dão o mesmo valor: 1,5 = 1.5 = 1500 milésimos', () => {
    assert.equal(q.quantidadeParaMilesimos('1,5'), 1500n);
    assert.equal(q.quantidadeParaMilesimos('1.5'), 1500n);
  });

  test('inteiro e número JSON: "2" e 2 = 2000; 1.5 (número) = 1500', () => {
    assert.equal(q.quantidadeParaMilesimos('2'), 2000n);
    assert.equal(q.quantidadeParaMilesimos(2), 2000n);
    assert.equal(q.quantidadeParaMilesimos(1.5), 1500n);
  });

  test('até 3 casas: 0,001 = 1 milésimo', () => {
    assert.equal(q.quantidadeParaMilesimos('0,001'), 1n);
  });

  test('ponto de milhar NÃO é aceito como separador: "1.234,5" é inválido', () => {
    assert.equal(q.quantidadeParaMilesimos('1.234,5'), null);
  });

  test('"1.500" lê o ponto como decimal (1,5), não como milhar', () => {
    assert.equal(q.quantidadeParaMilesimos('1.500'), 1500n);
  });
});

describe('quantidadeParaMilesimos: limites e entradas recusadas', () => {
  test('11 dígitos inteiros passam; 12 são recusados', () => {
    assert.equal(q.quantidadeParaMilesimos('99999999999'), 99999999999000n);
    assert.equal(q.quantidadeParaMilesimos('100000000000'), null);
  });

  test('mais de 3 casas decimais é recusado', () => {
    assert.equal(q.quantidadeParaMilesimos('1,2345'), null);
  });

  test('negativo, texto sem número e vazio são recusados', () => {
    assert.equal(q.quantidadeParaMilesimos('-1'), null);
    assert.equal(q.quantidadeParaMilesimos('abc'), null);
    assert.equal(q.quantidadeParaMilesimos(''), null);
  });

  test('tipos sem leitura numérica: null, undefined, NaN, Infinity e notação científica', () => {
    assert.equal(q.quantidadeParaMilesimos(null), null);
    assert.equal(q.quantidadeParaMilesimos(undefined), null);
    assert.equal(q.quantidadeParaMilesimos(Number.NaN), null);
    assert.equal(q.quantidadeParaMilesimos(Number.POSITIVE_INFINITY), null);
    assert.equal(q.quantidadeParaMilesimos(1e21), null);
  });

  test('espaços em volta do texto são ignorados', () => {
    assert.equal(q.quantidadeParaMilesimos('  2,5  '), 2500n);
  });
});

describe('milesimosDeTexto e formatarMilesimos (texto numeric(14,3) do banco)', () => {
  test('lê o texto do banco com sinal: "1500.000" = 1500000, "-0.500" = -500', () => {
    assert.equal(q.milesimosDeTexto('1500.000'), 1500000n);
    assert.equal(q.milesimosDeTexto('-0.500'), -500n);
  });

  test('lê texto sem casas: "12" = 12000', () => {
    assert.equal(q.milesimosDeTexto('12'), 12000n);
  });

  test('formata com 3 casas: 1500000 = "1500.000", 250 = "0.250", 0 = "0.000"', () => {
    assert.equal(q.formatarMilesimos(1500000n), '1500.000');
    assert.equal(q.formatarMilesimos(250n), '0.250');
    assert.equal(q.formatarMilesimos(0n), '0.000');
  });

  test('formata negativo com sinal: -1500 = "-1.500"', () => {
    assert.equal(q.formatarMilesimos(-1500n), '-1.500');
  });

  test('ida e volta preserva o valor', () => {
    for (const texto of ['0.001', '1500.250', '99999999999.999']) {
      assert.equal(q.formatarMilesimos(q.milesimosDeTexto(texto)), texto);
    }
  });
});

describe('precoParaCentavos: preço em reais como texto', () => {
  test('vírgula decimal e milhar com ponto: "12,50" = 1250; "R$ 1.234,56" = 123456', () => {
    assert.equal(q.precoParaCentavos('12,50'), 1250);
    assert.equal(q.precoParaCentavos('R$ 1.234,56'), 123456);
  });

  test('ponto único é decimal: "12.34" = 1234 centavos', () => {
    assert.equal(q.precoParaCentavos('12.34'), 1234);
  });

  test('zero é válido', () => {
    assert.equal(q.precoParaCentavos('0'), 0);
  });

  test('negativo, vazio, número JSON e texto longo são recusados (null)', () => {
    assert.equal(q.precoParaCentavos('-5'), null);
    assert.equal(q.precoParaCentavos(''), null);
    assert.equal(q.precoParaCentavos(12.5), null);
    assert.equal(q.precoParaCentavos('1'.repeat(21)), null);
  });

  test('texto que não é dinheiro vira null, sem lançar erro', () => {
    assert.equal(q.precoParaCentavos('dez reais'), null);
  });
});
