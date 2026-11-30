'use strict';
/**
 * Testes puros do serviço de receitas: validação de entrada, cálculo da ficha (motor B2), nome da
 * cópia e alerta de custo. Sem banco e sem HTTP. Os valores esperados foram calculados à mão,
 * em centavos exatos.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const servico = require('./servico');

/** Corpo válido mínimo: uma receita de um insumo de 100 g. */
function corpoBase(extra = {}) {
  return {
    nome: 'Receita teste',
    rendimento_unidades: '1',
    markup_percentual: '0',
    itens: [{ ingrediente_id: 1, quantidade: '100', unidade: 'g' }],
    ...extra,
  };
}

/** Confere que a entrada é recusada com 400 (regra de negócio). */
function recusa400(corpo) {
  assert.throws(() => servico.validarReceitaEntrada(corpo), (erro) => erro.status === 400);
}

/** Linha de insumo no formato que a consulta devolve (numeric e bigint como texto). */
function linhaInsumo(extra = {}) {
  return {
    nome: 'Chocolate',
    preco_embalagem_centavos: '5000',
    tamanho_embalagem_base: '1000.000',
    unidade_base: 'g',
    quantidade: '400.000',
    unidade: 'g',
    perda_percentual: '0.00',
    ...extra,
  };
}

/** Receita no formato da consulta (numeric e bigint como texto). */
function receitaTrufa(extra = {}) {
  return {
    horas: 1,
    minutos: 30,
    valor_hora_centavos: 1500,
    indiretos_percentual: '10.00',
    markup_percentual: '100.00',
    rendimento_unidades: '25.000',
    embalagem_por_unidade_centavos: 0,
    ...extra,
  };
}

test('valor da hora e embalagem como número JSON são recusados (dinheiro é texto)', () => {
  recusa400(corpoBase({ valor_hora: 15 }));
  recusa400(corpoBase({ embalagem_por_unidade: 0.5 }));
});

test('valor da hora em texto vira centavos exatos: "15,00" = 1500 e "1.234,56" = 123456', () => {
  assert.equal(servico.validarReceitaEntrada(corpoBase({ valor_hora: '15,00' })).valor_hora_centavos, 1500);
  assert.equal(servico.validarReceitaEntrada(corpoBase({ valor_hora: '1.234,56' })).valor_hora_centavos, 123456);
});

test('nome vazio, longo demais ou ausente é recusado', () => {
  recusa400(corpoBase({ nome: '   ' }));
  recusa400(corpoBase({ nome: 'x'.repeat(121) }));
  recusa400(corpoBase({ nome: undefined }));
});

test('rendimento zero, negativo ou com 4 casas é recusado; número JSON inteiro é aceito', () => {
  recusa400(corpoBase({ rendimento_unidades: '0' }));
  recusa400(corpoBase({ rendimento_unidades: '-2' }));
  recusa400(corpoBase({ rendimento_unidades: '2,0001' }));
  assert.equal(servico.validarReceitaEntrada(corpoBase({ rendimento_unidades: 25 })).rendimento_unidades, '25.000');
});

test('tempo de preparo: minutos 60, horas negativas e horas fracionadas são recusados', () => {
  recusa400(corpoBase({ minutos: 60 }));
  recusa400(corpoBase({ horas: -1 }));
  recusa400(corpoBase({ horas: 1.5 }));
  assert.equal(servico.validarReceitaEntrada(corpoBase({ horas: 2, minutos: 59 })).minutos, 59);
});

test('indiretos e markup: percentual com até 2 casas, markup opcional (padrão 0), indiretos até 1000', () => {
  assert.equal(servico.percentualValido('10,5', { maximo: 1000, casas: 2 }), '10.5');
  assert.equal(servico.percentualValido('10.555', { maximo: 1000, casas: 2 }), null);
  assert.equal(servico.percentualValido('1000.01', { maximo: 1000, casas: 2 }), null);
  assert.equal(servico.percentualValido('1e3', { maximo: 1000, casas: 2 }), null);
  assert.equal(servico.validarReceitaEntrada(corpoBase({ markup_percentual: undefined })).markup_percentual, '0');
  recusa400(corpoBase({ indiretos_percentual: '1001' }));
});

test('itens: quantidade zero, unidade fora da lista (mg) e perda de 100% são recusados', () => {
  recusa400(corpoBase({ itens: [{ ingrediente_id: 1, quantidade: '0', unidade: 'g' }] }));
  recusa400(corpoBase({ itens: [{ ingrediente_id: 1, quantidade: '1', unidade: 'mg' }] }));
  recusa400(corpoBase({ itens: [{ ingrediente_id: 1, quantidade: '1', unidade: 'g', perda_percentual: '100' }] }));
  const ok = servico.validarReceitaEntrada(corpoBase({
    itens: [{ ingrediente_id: 1, quantidade: '1,5', unidade: 'kg', perda_percentual: '99,99' }],
  }));
  assert.deepEqual(ok.itens, [{ ingrediente_id: 1, quantidade: '1.500', unidade: 'kg', perda_percentual: '99.99' }]);
});

test('id de insumo que não é inteiro positivo é recusado com a mensagem genérica', () => {
  assert.throws(
    () => servico.validarReceitaEntrada(corpoBase({ itens: [{ ingrediente_id: '1 OR 1=1', quantidade: '1', unidade: 'g' }] })),
    (erro) => erro.status === 400 && erro.message === 'Insumo inválido na receita.'
  );
});

test('opções: grupo fora da lista, nome repetido no mesmo grupo (sem caixa) e custo em número são recusados', () => {
  recusa400(corpoBase({ opcoes: [{ grupo: 'sabor', nome: 'Limão', custo_adicional: '1,00' }] }));
  recusa400(corpoBase({
    opcoes: [
      { grupo: 'tamanho', nome: 'Grande', custo_adicional: '5,00' },
      { grupo: 'tamanho', nome: 'grande', custo_adicional: '6,00' },
    ],
  }));
  recusa400(corpoBase({ opcoes: [{ grupo: 'massa', nome: 'Integral', custo_adicional: 2 }] }));
  const mesmoNomeOutroGrupo = servico.validarReceitaEntrada(corpoBase({
    opcoes: [
      { grupo: 'tamanho', nome: 'Único', custo_adicional: '0' },
      { grupo: 'cobertura', nome: 'Único', custo_adicional: '2,50' },
    ],
  }));
  assert.equal(mesmoNomeOutroGrupo.opcoes.length, 2);
  assert.equal(mesmoNomeOutroGrupo.opcoes[1].custo_adicional_centavos, 250);
});

test('campos desconhecidos do corpo (custo, preço, loja) são ignorados pela validação', () => {
  const dados = servico.validarReceitaEntrada(corpoBase({
    organization_id: 99,
    custo_unitario_ultimo_centavos: 1,
    preco_sugerido_centavos: 1,
  }));
  assert.equal('organization_id' in dados, false);
  assert.equal('custo_unitario_ultimo_centavos' in dados, false);
  assert.equal('preco_sugerido_centavos' in dados, false);
});

test('validarConsulta: teto de 100, ordenação só da lista fixa, direção e parâmetros inválidos', () => {
  assert.equal(servico.validarConsulta({ limit: '500' }).limit, 100);
  assert.equal(servico.validarConsulta({}).limit, 20);
  assert.equal(servico.validarConsulta({ ordem: 'custo' }).ordem, 'custo');
  assert.throws(() => servico.validarConsulta({ ordem: 'id' }), (e) => e.status === 400);
  assert.throws(() => servico.validarConsulta({ ordem: 'custo_unitario_ultimo_centavos; DROP TABLE recipes' }), (e) => e.status === 400);
  assert.throws(() => servico.validarConsulta({ direcao: 'up' }), (e) => e.status === 400);
  assert.throws(() => servico.validarConsulta({ page: '0' }), (e) => e.status === 400);
  assert.throws(() => servico.validarConsulta({ incluir_inativos: 'sim' }), (e) => e.status === 400);
});

test('Trufa de Maracujá: ficha em centavos bate com o exemplo (insumos 2450, MO 2250, total 5170, preço 414)', () => {
  const ficha = servico.calcularFicha(receitaTrufa(), [
    linhaInsumo(),
    linhaInsumo({ nome: 'Creme', preco_embalagem_centavos: '900', tamanho_embalagem_base: '300.000', quantidade: '150.000' }),
  ]);
  assert.equal(ficha.insumos[0].custo_centavos, 2000);
  assert.equal(ficha.insumos[1].custo_centavos, 450);
  assert.equal(ficha.total_insumos_centavos, 2450);
  assert.equal(ficha.mao_de_obra_centavos, 2250);
  assert.equal(ficha.indiretos_centavos, 470);
  assert.equal(ficha.custo_total_centavos, 5170);
  // 5170 / 25 = 206,8: custo unitário gravado com o mesmo arredondamento do B2.
  assert.equal(ficha.custo_unitario_centavos, 207);
  // 206,8 x 2 = 413,6: arredonda para 414.
  assert.equal(ficha.preco_sugerido_centavos, 414);
  // (414 - 206,8) / 414 = 50,048...%: 50,05 com 2 casas.
  assert.equal(ficha.margem_real_percentual, 50.05);
});

test('quilo e grama dão o mesmo custo: 0,4 kg a R$ 50 = 2000 centavos, como 400 g', () => {
  const emKg = servico.calcularFicha(receitaTrufa(), [linhaInsumo({ quantidade: '0.400', unidade: 'kg' })]);
  const emG = servico.calcularFicha(receitaTrufa(), [linhaInsumo({ quantidade: '400.000', unidade: 'g' })]);
  assert.equal(emKg.insumos[0].custo_centavos, 2000);
  assert.equal(emKg.total_insumos_centavos, emG.total_insumos_centavos);
});

test('perda de 10% aumenta o custo do insumo: 500 g de um pacote de R$ 10 com perda 10% = 550 centavos', () => {
  const ficha = servico.calcularFicha(
    receitaTrufa({ horas: 0, minutos: 0, valor_hora_centavos: 0, indiretos_percentual: '0', markup_percentual: '0', rendimento_unidades: '1.000' }),
    [linhaInsumo({ preco_embalagem_centavos: '1000', tamanho_embalagem_base: '1000.000', quantidade: '500.000', perda_percentual: '10.00' })]
  );
  assert.equal(ficha.insumos[0].custo_centavos, 550);
  assert.equal(ficha.custo_total_centavos, 550);
  assert.equal(ficha.preco_sugerido_centavos, 550);
  assert.equal(ficha.margem_real_percentual, 0);
});

test('receita de insumos gratuitos (custo zero) não quebra: preço 0 e margem null', () => {
  const ficha = servico.calcularFicha(
    receitaTrufa({ horas: 0, minutos: 0, valor_hora_centavos: 0 }),
    [linhaInsumo({ nome: 'Água', preco_embalagem_centavos: '0', tamanho_embalagem_base: '1000.000', unidade_base: 'ml', quantidade: '200.000', unidade: 'ml' })]
  );
  assert.equal(ficha.custo_total_centavos, 0);
  assert.equal(ficha.preco_sugerido_centavos, 0);
  assert.equal(ficha.margem_real_percentual, null);
});

test('embalagem por unidade entra no custo: R$ 0,30 por unidade com rendimento 10 = 300 centavos de embalagem', () => {
  const ficha = servico.calcularFicha(
    receitaTrufa({ horas: 0, minutos: 0, valor_hora_centavos: 0, indiretos_percentual: '0', markup_percentual: '0', rendimento_unidades: '10.000', embalagem_por_unidade_centavos: 30 }),
    []
  );
  assert.equal(ficha.embalagem_centavos, 300);
  assert.equal(ficha.custo_total_centavos, 300);
  assert.equal(ficha.custo_unitario_centavos, 30);
});

test('unidade incompatível com a família do insumo é 400 (o cálculo não aceita massa em contagem)', () => {
  assert.throws(
    () => servico.calcularFicha(receitaTrufa(), [linhaInsumo({ unidade_base: 'un', unidade: 'g' })]),
    (erro) => erro.status === 400
  );
});

test('nome da cópia: primeira cópia sem número, depois numerada; corta o nome base para caber em 120', () => {
  assert.equal(servico.candidatoCopia('Trufa', 1), 'Trufa (cópia)');
  assert.equal(servico.candidatoCopia('Trufa', 2), 'Trufa (cópia 2)');
  assert.equal(servico.candidatoCopia('Trufa  ', 1), 'Trufa (cópia)');
  const longo = servico.candidatoCopia('x'.repeat(120), 1);
  assert.equal(longo.length, 120);
  assert.ok(longo.endsWith(' (cópia)'));
});

test('alerta custo_mudou: true quando difere do gravado ou nunca foi gravado, false quando igual', () => {
  assert.equal(servico.custoMudou(207, 207), false);
  assert.equal(servico.custoMudou('207', 208), true);
  assert.equal(servico.custoMudou(null, 207), true);
});
