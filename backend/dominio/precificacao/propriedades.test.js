'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const motor = require('./index');
const racional = require('./racional');

// Gerador pseudoaleatório com semente fixa (mulberry32): o mesmo resultado em toda execução.
function gerador(semente) {
  let a = semente >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CASOS = 500;

function inteiro(rnd, min, max) {
  return min + Math.floor(rnd() * (max - min + 1));
}

// Quantidade com uma casa decimal, às vezes com vírgula e às vezes com ponto.
function quantidadeAleatoria(rnd) {
  const parte = inteiro(rnd, 0, 2000);
  const casa = inteiro(rnd, 0, 9);
  return rnd() < 0.5 ? `${parte},${casa}` : `${parte}.${casa}`;
}

// Gera uma receita aleatória com pelo menos um insumo de custo positivo.
function receitaAleatoria(rnd) {
  const unidades = [
    { usada: 'g', base: 'g', tamanho: 1000 },
    { usada: 'kg', base: 'g', tamanho: 1000 },
    { usada: 'ml', base: 'ml', tamanho: 1000 },
    { usada: 'L', base: 'ml', tamanho: 1000 },
    { usada: 'un', base: 'un', tamanho: 12 },
  ];
  const n = inteiro(rnd, 1, 5);
  const insumos = [];
  for (let i = 0; i < n; i += 1) {
    const u = unidades[inteiro(rnd, 0, unidades.length - 1)];
    insumos.push({
      nome: `insumo ${i}`,
      precoEmbalagemCentavos: inteiro(rnd, 1, 100000),
      tamanhoEmbalagemBase: u.tamanho,
      quantidadeUsada: quantidadeAleatoria(rnd),
      unidadeUsada: u.usada,
      unidadeBase: u.base,
      perdaPercentual: inteiro(rnd, 0, 99),
    });
  }
  insumos[0].quantidadeUsada = '1,0';
  insumos[0].unidadeUsada = 'g';
  insumos[0].unidadeBase = 'g';
  insumos[0].tamanhoEmbalagemBase = 1000;
  insumos[0].precoEmbalagemCentavos = Math.max(1, insumos[0].precoEmbalagemCentavos);
  return {
    insumos,
    embalagemPorUnidadeCentavos: inteiro(rnd, 0, 200),
    horas: inteiro(rnd, 0, 10),
    minutos: inteiro(rnd, 0, 59),
    valorHoraCentavos: inteiro(rnd, 0, 20000),
    indiretosPercentual: inteiro(rnd, 0, 50),
    rendimento: inteiro(rnd, 1, 200),
    markupPercentual: inteiro(rnd, 0, 300),
  };
}

function custoDaReceita(r) {
  const receita = motor.custoReceita(r.insumos, {
    embalagemPorUnidadeCentavos: r.embalagemPorUnidadeCentavos,
    rendimento: r.rendimento,
  });
  const mo = motor.maoDeObra(r.horas, r.minutos, r.valorHoraCentavos);
  const producao = motor.custoTotalProducao(receita.totalInsumos, mo, r.indiretosPercentual);
  const cu = motor.custoUnitario(producao.total, r.rendimento);
  return { receita, producao, cu };
}

describe('propriedades em 500 casos pseudoaleatórios (semente fixa)', () => {
  test('o custo nunca é negativo (insumos, total de produção e custo unitário)', () => {
    const rnd = gerador(20260101);
    for (let i = 0; i < CASOS; i += 1) {
      const r = receitaAleatoria(rnd);
      const { receita, producao, cu } = custoDaReceita(r);
      assert.ok(receita.totalInsumos.n >= 0n, `insumos negativos no caso ${i}`);
      assert.ok(producao.total.n >= 0n, `custo total negativo no caso ${i}`);
      assert.ok(cu.n >= 0n, `custo unitário negativo no caso ${i}`);
    }
  });

  test('aumentar o markup nunca reduz o preço (monotônico)', () => {
    const rnd = gerador(20260202);
    for (let i = 0; i < CASOS; i += 1) {
      const r = receitaAleatoria(rnd);
      const { cu } = custoDaReceita(r);
      const m1 = inteiro(rnd, 0, 299);
      const m2 = m1 + inteiro(rnd, 0, 300 - m1);
      const p1 = motor.precoSugerido(cu, m1);
      const p2 = motor.precoSugerido(cu, m2);
      assert.ok(p2 >= p1, `markup ${m1}->${m2} reduziu o preço no caso ${i}: ${p1} -> ${p2}`);
    }
  });

  test('para markup >= 0 e custo positivo, a margem real fica entre 0 e 100', () => {
    const rnd = gerador(20260303);
    let verificados = 0;
    for (let i = 0; i < CASOS; i += 1) {
      const r = receitaAleatoria(rnd);
      const { cu } = custoDaReceita(r);
      if (cu.n === 0n) continue;
      const preco = motor.precoSugerido(cu, r.markupPercentual);
      const margem = motor.margemReal(preco, cu);
      assert.ok(margem >= 0 && margem < 100, `margem ${margem} fora de [0, 100) no caso ${i}`);
      verificados += 1;
    }
    assert.ok(verificados > CASOS / 2, 'quase todos os casos deveriam ter custo positivo');
  });

  test('todo valor em centavos devolvido é inteiro seguro', () => {
    const rnd = gerador(20260404);
    for (let i = 0; i < CASOS; i += 1) {
      const r = receitaAleatoria(rnd);
      const { cu } = custoDaReceita(r);
      const preco = motor.precoSugerido(cu, r.markupPercentual);
      const modo = ['centavo', 'cinquenta', 'inteiro'][i % 3];
      const precoModo = motor.precoSugerido(cu, r.markupPercentual, { modo });
      assert.ok(Number.isSafeInteger(preco), `precoSugerido não inteiro no caso ${i}`);
      assert.ok(Number.isSafeInteger(precoModo), `precoSugerido(${modo}) não inteiro no caso ${i}`);
      assert.ok(Number.isSafeInteger(motor.arredondarPreco(cu)), `arredondarPreco não inteiro no caso ${i}`);
      const minimo = motor.verificarMargemMinima(preco, cu, inteiro(rnd, 0, 90)).precoMinimo;
      assert.ok(Number.isSafeInteger(minimo), `precoMinimo não inteiro no caso ${i}`);
    }
  });

  test('a ficha completa é consistente: lucro = preço - custo unitário (arredondado uma vez)', () => {
    const rnd = gerador(20260505);
    for (let i = 0; i < 100; i += 1) {
      const r = receitaAleatoria(rnd);
      const ficha = motor.fichaCompleta({ ...r, insumos: r.insumos });
      const { cu } = custoDaReceita(r);
      const lucroEsperado = racional.subtrai(racional.criar(BigInt(ficha.precoSugerido.centavos)), cu);
      assert.equal(ficha.lucroPorUnidade.fracao, racional.fracao(lucroEsperado), `lucro inconsistente no caso ${i}`);
    }
  });
});
