'use strict';
// Ficha com preço zero (insumos gratuitos) e fórmula única do custo exato.
// Exemplos resolvidos à mão, em centavos.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const preco = require('./preco');

// Água gratuita: 200 ml de um pacote de 1000 ml que custa 0 centavos.
const insumoGratuito = [
  { nome: 'água', precoEmbalagemCentavos: 0, tamanhoEmbalagemBase: 1000, quantidadeUsada: 200, unidadeUsada: 'ml', unidadeBase: 'ml' },
];

// Receita com custo: 1 kg de farinha a R$ 10 (1000 centavos), rendimento 10, markup 100%.
const insumoComCusto = [
  { nome: 'farinha', precoEmbalagemCentavos: 1000, tamanhoEmbalagemBase: 1000, quantidadeUsada: 1, unidadeUsada: 'kg', unidadeBase: 'g' },
];

describe('fichaCompleta com preço zero (insumos gratuitos)', () => {
  test('não lança erro: preço 0, margem real null e custo zero', () => {
    const f = preco.fichaCompleta({ insumos: insumoGratuito, rendimento: 10, markupPercentual: 100 });
    assert.equal(f.custoTotal.centavos, 0);
    assert.equal(f.custoUnitario.centavos, 0);
    assert.equal(f.precoSugerido.centavos, 0);
    assert.equal(f.margemRealPercentual, null);
  });

  test('margem mínima é null quando não há preço, mesmo se a margem foi pedida', () => {
    const f = preco.fichaCompleta({
      insumos: insumoGratuito,
      rendimento: 10,
      markupPercentual: 100,
      margemMinimaPercentual: 50,
    });
    assert.equal(f.margemMinima, null);
  });

  test('a ficha sem preço continua serializável em JSON', () => {
    const f = preco.fichaCompleta({ insumos: insumoGratuito, rendimento: 10, markupPercentual: 100 });
    assert.doesNotThrow(() => JSON.stringify(f));
  });

  test('com preço > 0 a margem real continua calculada: 1000 centavos com markup 100% = 2000 de preço, margem 50%', () => {
    // Custo unitário 1000/10 = 100 centavos; markup 100% = 200 centavos; margem (200 - 100) / 200 = 50%.
    const f = preco.fichaCompleta({ insumos: insumoComCusto, rendimento: 10, markupPercentual: 100 });
    assert.equal(f.precoSugerido.centavos, 200);
    assert.equal(f.margemRealPercentual, 50);
  });
});

describe('custoExatoReceita: fórmula única do custo', () => {
  test('custo unitário exato bate com a ficha (100 centavos exatos, sem fração)', () => {
    const { cu } = preco.custoExatoReceita({ insumos: insumoComCusto, rendimento: 10 });
    assert.equal(`${cu.n}/${cu.d}`, '100/1');
  });

  test('custo unitário com fração: 5170 / 25 = 1034/5 (206,8 centavos), igual ao exemplo da Trufa', () => {
    const insumosTrufa = [
      { nome: 'chocolate', precoEmbalagemCentavos: 5000, tamanhoEmbalagemBase: 1000, quantidadeUsada: 400, unidadeUsada: 'g', unidadeBase: 'g' },
      { nome: 'creme', precoEmbalagemCentavos: 900, tamanhoEmbalagemBase: 300, quantidadeUsada: 150, unidadeUsada: 'g', unidadeBase: 'g' },
    ];
    const { cu, producao } = preco.custoExatoReceita({
      insumos: insumosTrufa,
      horas: 1,
      minutos: 30,
      valorHoraCentavos: 1500,
      indiretosPercentual: 10,
      rendimento: 25,
    });
    assert.equal(producao.total.n, 5170n);
    assert.equal(`${cu.n}/${cu.d}`, '1034/5');
    const f = preco.fichaCompleta({
      insumos: insumosTrufa,
      horas: 1,
      minutos: 30,
      valorHoraCentavos: 1500,
      indiretosPercentual: 10,
      rendimento: 25,
      markupPercentual: 100,
    });
    assert.equal(f.custoUnitario.fracao, '1034/5');
    assert.equal(f.custoTotal.centavos, 5170);
    assert.equal(f.precoSugerido.centavos, 414);
  });

  test('rendimento zero continua sendo erro de entrada', () => {
    assert.throws(() => preco.custoExatoReceita({ insumos: insumoComCusto, rendimento: 0 }), RangeError);
  });
});
