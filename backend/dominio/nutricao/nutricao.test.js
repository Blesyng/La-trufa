'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { buscarReferencia, ehZeroLactose, COLUNAS } = require('./catalogo');
const { NUTRIENTES, VERSAO_TABELA, arredondar, calcularNutricao } = require('./calculo');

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

  it('reconhece os jeitos de escrever zero lactose; baixo teor não é zero', () => {
    for (const nome of ['Leite 0 lactose', 'Leite 0% lactose', 'Leite integral s/ lactose', 'Leite lactose free', 'Leite Zero Lac', 'Creme de leite sem lactose', 'Dindins — 0 Lactose']) {
      assert.equal(ehZeroLactose(nome), true, nome);
    }
    assert.equal(buscarReferencia('Leite 0% lactose').por_100.lactose_g, 0);
    assert.equal(ehZeroLactose('Leite baixa lactose'), false);
    assert.equal(buscarReferencia('Leite baixa lactose').por_100.lactose_g, null);
    assert.equal(ehZeroLactose('Leite condensado'), false);
  });

  it('colunas do catálogo e do cálculo são as mesmas', () => assert.deepEqual(COLUNAS, NUTRIENTES));
});

describe('cálculo', () => {
  it('lactose: zero confirma não ter; um ingrediente comum ou desconhecido impede', () => {
    const lactose = (...itens) => calcularNutricao({ itens, rendimento: 10 }).contem_lactose;
    const zero = [item('Leite zero lactose', 1000, 'ml'), item('Leite condensado zero lactose', 395), item('Coco ralado', 100)];
    assert.equal(lactose(...zero), false);
    assert.equal(lactose(...zero, item('Chantilly zero lactose', 50)), false, 'sem valores, mas o nome garante a lactose');
    assert.equal(lactose(...zero, item('Creme de leite', 200)), true);
    assert.equal(lactose(...zero, item('Pó mágico', 10)), null);
    assert.equal(lactose(), null);
  });

  it('sabor vendido como zero: nome genérico vale como insumo zero; lactose digitada continua valendo', () => {
    const itens = [item('Leite condensado', 395), item('Creme de leite', 200)];
    const comum = calcularNutricao({ itens, rendimento: 10 });
    assert.equal(comum.contem_lactose, true, 'sabor comum não muda');
    const zero = calcularNutricao({ itens, rendimento: 10, vendidoZero: true });
    assert.equal(zero.contem_lactose, false);
    assert.equal(zero.linhas.lactose_g.por_porcao, 0);
    assert.equal(zero.versao, VERSAO_TABELA);
    const por100 = Object.fromEntries(NUTRIENTES.map((n) => [n, 0]));
    const digitado = item('Leite condensado', 395, 'g', { por_100: { ...por100, lactose_g: 11 } });
    assert.equal(calcularNutricao({ itens: [digitado], rendimento: 10, vendidoZero: true }).contem_lactose, true);
    assert.equal(calcularNutricao({ itens: [item('Pó mágico', 10)], rendimento: 10, vendidoZero: true }).contem_lactose, null);
  });

  it('sabor vendido como zero: só laticínio básico vale como zero; chocolate, doce de leite e Nutella pedem confirmação', () => {
    const zero = (nome) => calcularNutricao({ itens: [item(nome, 100)], rendimento: 10, vendidoZero: true }).contem_lactose;
    for (const nome of ['Leite em pó', 'Leite integral', 'Iogurte natural', 'Requeijão', 'Cream cheese']) assert.equal(zero(nome), false, nome);
    for (const nome of ['Chocolate ao leite', 'Chocolate branco', 'Doce de leite', 'Nutella']) assert.equal(zero(nome), true, nome);
    assert.equal(zero('Chocolate ao leite zero lactose'), false);
  });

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

  it('porção fixa em ml: mesma tabela com qualquer rendimento, e mostra o volume que a receita daria', () => {
    const itens = [item('Leite', 1, 'L'), item('Creme de leite', 200)];
    const [a, b] = [10, 6].map((rendimento) => calcularNutricao({ itens, rendimento, pesoUnidadeG: 200, porcaoMl: 120 }));
    assert.equal(a.medida, 'ml');
    assert.equal(a.porcao_g, 120);
    assert.deepEqual(a.linhas, b.linhas);
    // Leite 1030 g (61 kcal) + creme 200 g (221 kcal): 1070,3 kcal em 1200 ml.
    assert.equal(a.linhas.kcal.por_porcao, 107);
    assert.equal(a.linhas.kcal.por_100g, 89);
    assert.deepEqual([a.volume_por_unidade_ml, b.volume_por_unidade_ml], [120, 200]);
  });

  it('arredonda pela IN 75/2020', () => {
    assert.deepEqual([['proteinas_g', 10.5], ['proteinas_g', 9.94], ['proteinas_g', 3.04], ['kcal', 99.5], ['sodio_mg', 4.4]]
      .map(([n, v]) => arredondar(n, v)), [11, 9.9, 3, 100, 4]);
  });
});
