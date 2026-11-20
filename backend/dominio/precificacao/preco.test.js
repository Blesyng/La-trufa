'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const preco = require('./preco');
const { custoReceita } = require('./custo');
const racional = require('./racional');

const exato = (r) => `${r.n}/${r.d}`;
const cent = (n) => racional.criar(BigInt(n));

// Exemplo resolvido da seção 3.2 do doc de regras (Trufa de Maracujá), em centavos.
const insumosTrufa = [
  { nome: 'chocolate', precoEmbalagemCentavos: 5000, tamanhoEmbalagemBase: 1000, quantidadeUsada: 400, unidadeUsada: 'g', unidadeBase: 'g' },
  { nome: 'creme de leite', precoEmbalagemCentavos: 900, tamanhoEmbalagemBase: 300, quantidadeUsada: 150, unidadeUsada: 'g', unidadeBase: 'g' },
];

function trufa() {
  const receita = custoReceita(insumosTrufa, { rendimento: 25 });
  const mo = preco.maoDeObra(1, 30, 1500); // 1h30 a R$ 15/h
  const producao = preco.custoTotalProducao(receita.totalInsumos, mo, 10);
  const cu = preco.custoUnitario(producao.total, 25);
  return { receita, mo, producao, cu };
}

describe('exemplo resolvido da Trufa de Maracujá (centavos)', () => {
  test('insumos 2450 = 2000 (chocolate) + 450 (creme de leite)', () => {
    const { receita } = trufa();
    assert.equal(exato(receita.itens[0].custo), '2000/1');
    assert.equal(exato(receita.itens[1].custo), '450/1');
    assert.equal(exato(receita.totalInsumos), '2450/1');
  });

  test('mão de obra 1h30 a 1500 centavos/h = 2250', () => {
    assert.equal(exato(trufa().mo), '2250/1');
  });

  test('parcial 4700, indiretos 10% = 470, custo total 5170', () => {
    const { producao } = trufa();
    assert.equal(exato(producao.parcial), '4700/1');
    assert.equal(exato(producao.indiretos), '470/1');
    assert.equal(exato(producao.total), '5170/1');
  });

  test('custo unitário = 5170 / 25 = 206,8 centavos (2,068 reais), sem arredondar', () => {
    assert.equal(exato(trufa().cu), '1034/5');
  });

  test('markup 100% dá preço exato 413,6 e preço cobrado 414 centavos', () => {
    const { cu } = trufa();
    assert.equal(exato(preco.precoSugeridoExato(cu, 100)), '2068/5');
    assert.equal(preco.precoSugerido(cu, 100), 414);
  });

  test('margem real sobre o preço cobrado (414): 50,05%; sobre o exato 413,6 seria 50,00%', () => {
    const { cu } = trufa();
    assert.equal(preco.margemReal(414, cu), 50.05);
    assert.equal(preco.margemReal(preco.precoSugeridoExato(cu, 100), cu), 50);
  });

  test('ficha completa reproduz todos os números do exemplo', () => {
    const f = preco.fichaCompleta({
      insumos: insumosTrufa,
      horas: 1,
      minutos: 30,
      valorHoraCentavos: 1500,
      indiretosPercentual: 10,
      rendimento: 25,
      markupPercentual: 100,
    });
    assert.equal(f.totalInsumos.centavos, 2450);
    assert.equal(f.maoDeObra.centavos, 2250);
    assert.equal(f.parcial.centavos, 4700);
    assert.equal(f.indiretos.centavos, 470);
    assert.equal(f.custoTotal.centavos, 5170);
    assert.equal(f.custoUnitario.fracao, '1034/5');
    assert.equal(f.precoSugerido.centavos, 414);
    assert.equal(f.precoSugerido.fracao, '2068/5');
    assert.equal(f.margemRealPercentual, 50.05);
    assert.equal(f.lucroPorUnidade.fracao, '1036/5');
    assert.equal(f.insumos[0].custo.centavos, 2000);
    assert.equal(f.insumos[1].nome, 'creme de leite');
  });
});

describe('arredondar só no fim x arredondar a cada passo', () => {
  test('markup 50%: arredondando só no fim, 206,8 x 1,5 = 310,2 -> 310 centavos', () => {
    const { cu } = trufa();
    assert.equal(preco.precoSugerido(cu, 50), 310);
  });

  test('markup 50%: arredondando o custo antes (207), 207 x 1,5 = 310,5 -> 311 centavos', () => {
    const cuArredondado = cent(preco.arredondarPreco(trufa().cu));
    assert.equal(exato(cuArredondado), '207/1');
    assert.equal(preco.precoSugerido(cuArredondado, 50), 311);
  });

  test('a diferença de 1 centavo existe e é o motivo da regra "só no fim"', () => {
    const { cu } = trufa();
    const aoFim = preco.precoSugerido(cu, 50);
    const aCadaPasso = preco.precoSugerido(cent(preco.arredondarPreco(cu)), 50);
    assert.notEqual(aoFim, aCadaPasso);
    assert.equal(aCadaPasso - aoFim, 1);
  });
});

describe('maoDeObra', () => {
  test('horas e minutos viram fração exata do valor da hora', () => {
    assert.equal(exato(preco.maoDeObra(0, 30, 1000)), '500/1');
    assert.equal(exato(preco.maoDeObra(2, 0, 1000)), '2000/1');
    assert.equal(exato(preco.maoDeObra(0, 20, 1000)), '1000/3');
  });

  test('minutos fora de 0 a 59 e horas negativas lançam', () => {
    assert.throws(() => preco.maoDeObra(0, 60, 1000), RangeError);
    assert.throws(() => preco.maoDeObra(-1, 0, 1000), RangeError);
    assert.throws(() => preco.maoDeObra(1.5, 0, 1000), TypeError);
  });

  test('valor da hora negativo ou fracionado lança', () => {
    assert.throws(() => preco.maoDeObra(1, 0, -1), RangeError);
    assert.throws(() => preco.maoDeObra(1, 0, 10.5), TypeError);
  });
});

describe('custo unitário, preço e margem: bordas', () => {
  test('rendimento zero ou negativo lança em custoUnitario (sem devolver zero)', () => {
    assert.throws(() => preco.custoUnitario(cent(5170), 0), RangeError);
    assert.throws(() => preco.custoUnitario(cent(5170), -2), RangeError);
  });

  test('margem zero: preço igual ao custo', () => {
    assert.equal(preco.precoSugerido(cent(1000), 0), 1000);
  });

  test('margem real: preço zero lança (margem indefinida)', () => {
    assert.throws(() => preco.margemReal(0, cent(100)), RangeError);
  });

  test('preço abaixo do custo dá margem negativa (informação, não erro)', () => {
    assert.equal(preco.margemReal(50, cent(100)), -100);
  });

  test('markup negativo é recusado', () => {
    assert.throws(() => preco.precoSugeridoExato(cent(100), -1), RangeError);
  });

  test('piso: arredondamento nunca deixa o preço abaixo do custo', () => {
    // custo 100,4 centavos com markup 0: arredondar daria 100 (abaixo do custo); o piso sobe para 101
    const cu = racional.criar(502n, 5n);
    assert.equal(preco.precoSugerido(cu, 0), 101);
  });
});

describe('precoSugerido e arredondarPreco (passos de arredondamento)', () => {
  test('modo centavo arredonda meio para cima (413,6 -> 414; 413,4 -> 413)', () => {
    assert.equal(preco.arredondarPreco(racional.criar(4136n, 10n), { modo: 'centavo' }), 414);
    assert.equal(preco.arredondarPreco(racional.criar(4134n, 10n), { modo: 'centavo' }), 413);
  });

  test('modo cinquenta leva ao múltiplo de 50 mais próximo (1224,6 -> 1200; 1225 -> 1250)', () => {
    assert.equal(preco.arredondarPreco(racional.criar(12246n, 10n), { modo: 'cinquenta' }), 1200);
    assert.equal(preco.arredondarPreco(1225, { modo: 'cinquenta' }), 1250);
  });

  test('modo inteiro leva ao real mais próximo', () => {
    assert.equal(preco.arredondarPreco(1450, { modo: 'inteiro' }), 1500);
    assert.equal(preco.arredondarPreco(racional.criar(1449n), { modo: 'inteiro' }), 1400);
  });

  test('modo desconhecido ou valor de tipo errado lança', () => {
    assert.throws(() => preco.arredondarPreco(100, { modo: 'dezena' }), RangeError);
    assert.throws(() => preco.arredondarPreco(1.5), TypeError);
  });

  test('precoSugerido no modo cinquenta: 206,8 arredonda para 200, abaixo do custo, então o piso sobe para 250', () => {
    assert.equal(preco.precoSugerido(racional.criar(2068n, 10n), 0, { modo: 'cinquenta' }), 250);
  });
});

describe('markup e margem (conversão)', () => {
  test('margem desejada de 50% exige markup de 100%; markup de 100% dá margem de 50%', () => {
    assert.equal(preco.markupParaMargem(50), 100);
    assert.equal(preco.margemParaMarkup(100), 50);
  });

  test('margem de 20% exige markup de 25%; markup de 25% dá margem de 20%', () => {
    assert.equal(preco.markupParaMargem(20), 25);
    assert.equal(preco.margemParaMarkup(25), 20);
  });

  test('margem desejada de 100% ou mais é recusada (não existe markup); markup negativo também', () => {
    assert.throws(() => preco.markupParaMargem(100), RangeError);
    assert.throws(() => preco.margemParaMarkup(-5), RangeError);
  });
});

describe('verificarMargemMinima', () => {
  test('preço 414 atinge margem mínima de 50% sobre custo 206,8; preço mínimo é 414', () => {
    const { cu } = trufa();
    assert.deepEqual(preco.verificarMargemMinima(414, cu, 50), { ok: true, precoMinimo: 414 });
  });

  test('preço 413 não atinge a margem mínima de 50%', () => {
    const { cu } = trufa();
    assert.deepEqual(preco.verificarMargemMinima(413, cu, 50), { ok: false, precoMinimo: 414 });
  });

  test('margem mínima 100% ou mais lança', () => {
    assert.throws(() => preco.verificarMargemMinima(100, cent(50), 100), RangeError);
  });
});

describe('fichaCompleta: entradas inválidas e campos opcionais', () => {
  const base = {
    insumos: insumosTrufa,
    horas: 1,
    minutos: 30,
    valorHoraCentavos: 1500,
    indiretosPercentual: 10,
    rendimento: 25,
    markupPercentual: 100,
  };

  test('inclui a verificação de margem mínima quando pedida', () => {
    const f = preco.fichaCompleta({ ...base, margemMinimaPercentual: 50 });
    assert.deepEqual(f.margemMinima, { ok: true, precoMinimo: 414 });
  });

  test('sem margem mínima, o campo não aparece', () => {
    assert.equal(preco.fichaCompleta(base).margemMinima, undefined);
  });

  test('a ficha é serializável em JSON (sem BigInt)', () => {
    assert.doesNotThrow(() => JSON.stringify(preco.fichaCompleta(base)));
  });

  test('rendimento zero na ficha lança', () => {
    assert.throws(() => preco.fichaCompleta({ ...base, rendimento: 0 }), RangeError);
  });

  test('modo de arredondamento desconhecido na ficha lança', () => {
    assert.throws(() => preco.fichaCompleta({ ...base, modoArredondamento: 'dezena' }), RangeError);
  });
});
