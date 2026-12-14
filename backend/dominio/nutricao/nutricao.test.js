'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { buscarReferencia, COLUNAS } = require('./catalogo');
const { NUTRIENTES, arredondar, calcularNutricao } = require('./calculo');

const item = (nome, quantidade, unidade = 'g', nutricao = null) => ({ nome, quantidade, unidade, nutricao });

describe('referência pelo nome', () => {
  it('acha o alimento certo, com marca, acento e tamanho', () => {
    for (const [nome, rotulo] of [
      ['Leite Condensado Moça 395g', 'leite condensado'], ['Leite Moça', 'leite condensado'], ['LEITE EM PÓ Ninho', 'leite em po'],
      ['Leite integral Piracanjuba', 'leite integral'], ['Açúcar União', 'acucar'], ['Coco ralado Sococo', 'coco ralado'],
      ['Leite de coco', 'leite de coco'], ['Morango congelado', 'morango'], ['Nutella', 'nutella'], ['Leite Italac 1L', 'leite integral'], ['Leite líquido', 'leite integral'],
      ['Emustab', 'uso em pequena quantidade'], ['Super liga neutra', 'uso em pequena quantidade'], ['Creme de leite', 'creme de leite'],
    ]) assert.equal(buscarReferencia(nome)?.rotulo, rotulo, nome);
  });

  it('na dúvida não chuta: geleia, sabor, diet, vegetal e nome desconhecido', () => {
    for (const nome of ['Geleia de morango', 'Iogurte sabor coco', 'Leite condensado diet', 'Creme de leite vegetal', 'Açúcar light',
      'Chocolate zero açúcar', 'Leite de soja', 'Pó mágico', '']) assert.equal(buscarReferencia(nome), null, nome);
  });

  it('zero lactose usa o mesmo alimento com lactose 0', () => {
    const r = buscarReferencia('Leite condensado zero lactose');
    assert.equal(r.por_100.lactose_g, 0);
    assert.equal(r.por_100.kcal, 313);
  });

  it('colunas do catálogo e do cálculo são as mesmas', () => assert.deepEqual(COLUNAS, NUTRIENTES));
});

describe('cálculo', () => {
  it('conta feita à mão: leite condensado e creme de leite', () => {
    // 790 g de condensado + 400 g de creme, 10 unidades de 119 g.
    const r = calcularNutricao({ itens: [item('Leite condensado', 790), item('Creme de leite', 0.4, 'kg')], rendimento: 10 });
    assert.equal(r.completo, true);
    assert.equal(r.porcao_g, 119);
    // (7,9*313 + 4*221)/10 = 335,67 kcal; por 100 g = 282,08
    assert.deepEqual(r.linhas.kcal, { por_100g: 282, por_porcao: 336, vd: 17 });
    // (7,9*45)/10 = 35,55 g adicionados = 71% de 50 g
    assert.deepEqual(r.linhas.acucares_adicionados_g, { por_100g: 30, por_porcao: 36, vd: 71 });
    // lactose (7,9*11 + 4*4,5)/10 = 10,49
    assert.deepEqual(r.linhas.lactose_g, { por_100g: 8.8, por_porcao: 10, vd: null });
    assert.equal(r.contem_lactose, true);
    assert.equal(r.estimado, true);
  });

  it('o rótulo da loja vale mais que a referência e aceita 100 ml', () => {
    const por100 = Object.fromEntries(NUTRIENTES.map((n) => [n, 0]));
    const r = calcularNutricao({ itens: [item('Leite integral', 1, 'L', { por_100: { ...por100, kcal: 60 } })], rendimento: 10 });
    assert.equal(r.linhas.kcal.por_porcao, 60);
    assert.equal(r.estimado, false);
    assert.equal(r.contem_lactose, false);
  });

  it('sem valores ou sem peso da unidade: não publica números e diz o que falta', () => {
    const r = calcularNutricao({ itens: [item('Pó mágico', 100), item('Nutella', 1, 'un'), item('Leite', 1, 'L')], rendimento: 10 });
    assert.equal(r.completo, false);
    assert.deepEqual(r.faltando, [{ nome: 'Pó mágico', motivo: 'valores' }, { nome: 'Nutella', motivo: 'peso' }]);
    assert.equal(r.linhas, undefined);
    assert.equal(r.contem_lactose, true);
    assert.equal(calcularNutricao({ itens: [item('Pó mágico', 100)], rendimento: 1 }).contem_lactose, null);
    assert.equal(calcularNutricao({ itens: [], rendimento: 1 }).completo, false);
  });

  it('corante e liga neutra contam como zero só em pequena quantidade', () => {
    assert.equal(calcularNutricao({ itens: [item('Leite', 1, 'L'), item('Liga neutra', 10)], rendimento: 10 }).completo, true);
    assert.equal(calcularNutricao({ itens: [item('Leite', 1, 'L'), item('Liga neutra', 100)], rendimento: 10 }).completo, false);
  });

  it('item por unidade usa o peso conhecido; lactose incerta não vira número', () => {
    const r = calcularNutricao({ itens: [item('Ovos', 2, 'un'), item('Oreo', 100)], rendimento: 2 });
    assert.equal(r.porcao_g, 100);
    assert.equal(r.linhas.lactose_g, undefined);
    assert.equal(r.contem_lactose, null);
  });

  it('arredonda pela IN 75/2020', () => {
    assert.deepEqual([['proteinas_g', 10.5], ['proteinas_g', 9.94], ['proteinas_g', 3.04], ['kcal', 99.5], ['sodio_mg', 4.4]]
      .map(([n, v]) => arredondar(n, v)), [11, 9.9, 3, 100, 4]);
  });
});
