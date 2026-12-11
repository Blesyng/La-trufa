'use strict';
/**
 * Testes puros do serviço de insumos: conversão de unidades, preço, custo por unidade base,
 * escape de LIKE e validação de entrada. Sem banco e sem HTTP. Os valores esperados foram
 * calculados à mão aqui, com centavos e milésimos exatos.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const servico = require('./servico');

/** Confere que a função lança erro de regra de negócio com status 400. */
function assert400(fn) {
  assert.throws(fn, (erro) => erro.status === 400);
}

test('quantidade com vírgula ou ponto vira milésimos exatos', () => {
  assert.equal(servico.quantidadeParaMilesimos('1,5'), 1500n);
  assert.equal(servico.quantidadeParaMilesimos('2'), 2000n);
  assert.equal(servico.quantidadeParaMilesimos('0,001'), 1n);
  assert.equal(servico.quantidadeParaMilesimos(1.5), 1500n);
});

test('quantidade inválida (4 casas, negativa, texto, NaN, vazia) não converte', () => {
  for (const valor of ['0,0001', '-1', 'abc', '', '1.000,5', NaN, Infinity, null, undefined, ['1']]) {
    assert.equal(servico.quantidadeParaMilesimos(valor), null, `deveria recusar ${String(valor)}`);
  }
});

test('kg vira g: 1,5 kg dá 1500 g (1500000 milésimos)', () => {
  assert.deepEqual(servico.converterParaBase('1,5', 'kg'), { unidade_base: 'g', milesimos: 1500000n });
});

test('L vira ml: 2 L dá 2000 ml', () => {
  assert.deepEqual(servico.converterParaBase('2', 'L'), { unidade_base: 'ml', milesimos: 2000000n });
});

test('g, ml e un passam sem fator; unidade desconhecida (mg, l minúsculo) não converte', () => {
  assert.deepEqual(servico.converterParaBase('250', 'g'), { unidade_base: 'g', milesimos: 250000n });
  assert.deepEqual(servico.converterParaBase('12', 'un'), { unidade_base: 'un', milesimos: 12000n });
  assert.equal(servico.converterParaBase('1', 'mg'), null);
  assert.equal(servico.converterParaBase('1', 'l'), null);
  assert.equal(servico.converterParaBase('1', undefined), null);
});

test('resultado que não cabe em numeric(14,3) é recusado', () => {
  assert.equal(servico.converterParaBase('99999999999', 'kg'), null);
});

test('preço em reais como texto vira centavos exatos', () => {
  assert.equal(servico.precoParaCentavos('12,50'), 1250);
  assert.equal(servico.precoParaCentavos('R$ 1.234,56'), 123456);
  assert.equal(servico.precoParaCentavos('0'), 0);
});

test('preço negativo, vazio ou número JSON (float) não entra', () => {
  assert.equal(servico.precoParaCentavos('-5'), null);
  assert.equal(servico.precoParaCentavos(''), null);
  assert.equal(servico.precoParaCentavos(12.5), null);
});

test('custo por unidade base: 1250 centavos / 1500 g = 0.8333 (4 casas, meio para cima)', () => {
  assert.equal(servico.custoPorUnidadeBase(1250, 1500000n), '0.8333');
  assert.equal(servico.custoPorUnidadeBase(5000, 1000000n), '5.0000');
  // 1000 centavos / 3 un = 333,3333 centavos por un (tamanho 3 un = 3000 milésimos).
  assert.equal(servico.custoPorUnidadeBase(1000, 3000n), '333.3333');
  assert.equal(servico.custoPorUnidadeBase(2, 3000n), '0.6667');
  // 1 centavo / 32 g = 0,03125 exato: o quinto dígito cai no meio e sobe.
  assert.equal(servico.custoPorUnidadeBase(1, 32000n), '0.0313');
});

test('escape de LIKE: %, _ e o próprio ! ficam literais', () => {
  assert.equal(servico.escaparLike('100%_a!b'), '100!%!_a!!b');
  assert.equal(servico.escaparLike('texto comum'), 'texto comum');
});

test('alérgenos: normaliza caixa e espaço, remove repetidos e segue a ordem da lista', () => {
  assert.deepEqual(servico.validarAlergenos(['Leite', ' ovos ', 'ovos']), ['leite', 'ovos']);
  assert.deepEqual(servico.validarAlergenos(['amendoim', 'leite']), ['leite', 'amendoim']);
  assert.deepEqual(servico.validarAlergenos([]), []);
});

test('alérgeno fora da lista, tipo errado ou não-lista dá 400', () => {
  assert400(() => servico.validarAlergenos(['peixe']));
  assert400(() => servico.validarAlergenos(['leite', 1]));
  assert400(() => servico.validarAlergenos('leite'));
});

test('consulta: valores padrão e teto de 100 no limite', () => {
  assert.deepEqual(servico.validarConsulta({}), {
    q: null, page: 1, limit: 20, ordem: 'nome', direcao: 'asc', incluirInativos: false, tipo: null, estoqueBaixo: false,
  });
  assert.equal(servico.validarConsulta({ limit: '500' }).limit, 100);
  assert.equal(servico.validarConsulta({ limit: '100' }).limit, 100);
});

test('consulta: page e limit zero, negativos ou não numéricos dão 400', () => {
  assert400(() => servico.validarConsulta({ page: '0' }));
  assert400(() => servico.validarConsulta({ limit: '0' }));
  assert400(() => servico.validarConsulta({ page: 'x' }));
  assert400(() => servico.validarConsulta({ limit: '-3' }));
});

test('consulta: ordenação fora da lista permitida dá 400 (nada de SQL na ordenação)', () => {
  assert400(() => servico.validarConsulta({ ordem: 'id; DROP TABLE ingredients' }));
  assert400(() => servico.validarConsulta({ ordem: 'organization_id' }));
  assert400(() => servico.validarConsulta({ ordem: ['nome'] }));
  assert400(() => servico.validarConsulta({ direcao: 'up' }));
  assert.equal(servico.validarConsulta({ ordem: 'preco', direcao: 'desc' }).ordem, 'preco');
});

test('consulta: busca longa ou repetida dá 400', () => {
  assert400(() => servico.validarConsulta({ q: 'a'.repeat(101) }));
  assert400(() => servico.validarConsulta({ q: ['a', 'b'] }));
});

test('criação exige nome, embalagem e preço; organization_id do corpo não entra no resultado', () => {
  const dados = servico.validarCorpo(
    { nome: ' Trigo ', embalagem: { quantidade: '1', unidade: 'kg' }, preco: '12,50', organization_id: 999 },
    { criacao: true }
  );
  assert.equal(dados.nome, 'Trigo');
  assert.equal(dados.preco_embalagem_centavos, 1250);
  assert.equal(dados.embalagem.milesimos, 1000000n);
  assert.equal('organization_id' in dados, false);
  assert400(() => servico.validarCorpo({ nome: 'Trigo', preco: '12,50' }, { criacao: true }));
});

test('embalagem com quantidade zero ou unidade inválida dá 400', () => {
  assert400(() => servico.validarCorpo(
    { nome: 'Ovo', embalagem: { quantidade: '0', unidade: 'un' }, preco: '1,00' }, { criacao: true }
  ));
  assert400(() => servico.validarCorpo(
    { nome: 'Ovo', embalagem: { quantidade: '1', unidade: 'dúzia' }, preco: '1,00' }, { criacao: true }
  ));
});

test('edição: corpo sem campo conhecido dá 400, e ativo precisa ser booleano', () => {
  assert400(() => servico.validarCorpo({ organization_id: 5 }, { criacao: false }));
  assert400(() => servico.validarCorpo({ ativo: 'false' }, { criacao: false }));
});

test('tipo aceita ingrediente, embalagem e utensilio na criação, edição e consulta', () => {
  assert.deepEqual(servico.TIPOS, ['ingrediente', 'embalagem', 'utensilio']);
  for (const tipo of ['ingrediente', 'embalagem', 'utensilio']) {
    const criado = servico.validarCorpo(
      { nome: 'Forma', embalagem: { quantidade: '1', unidade: 'un' }, preco: '25,00', tipo },
      { criacao: true }
    );
    assert.equal(criado.tipo, tipo);
    assert.equal(servico.validarCorpo({ tipo }, { criacao: false }).tipo, tipo);
    assert.equal(servico.validarConsulta({ tipo }).tipo, tipo);
  }
  assert.throws(
    () => servico.validarCorpo({ tipo: 'equipamento' }, { criacao: false }),
    (erro) => erro.status === 400 && /utensilio/.test(erro.message)
  );
  assert400(() => servico.validarConsulta({ tipo: 'equipamento' }));
});

test('descricaoCompra prefixa e limita em 120 caracteres sem espaço sobrando', () => {
  assert.equal(servico.descricaoCompra('Forma de silicone'), 'Compra: Forma de silicone');
  const longo = 'A'.repeat(120);
  const desc = servico.descricaoCompra(longo);
  assert.equal(desc.length, 120);
  assert.equal(desc, `Compra: ${'A'.repeat(112)}`);
  const comEspacoNoCorte = `${'A'.repeat(111)} BBBB`;
  assert.equal(servico.descricaoCompra(comEspacoNoCorte), `Compra: ${'A'.repeat(111)}`);
});

test('validarCorpo: registro de compra no financeiro usa preço da embalagem ou valor explícito', () => {
  const base = { nome: 'Espátula', tipo: 'utensilio', embalagem: { quantidade: '1', unidade: 'un' }, preco: '18,90' };

  const padrao = servico.validarCorpo({ ...base, registrar_financeiro: true }, { criacao: true });
  assert.deepEqual(padrao.compra_financeiro, { data: null, valor_centavos: 1890 });

  const explicito = servico.validarCorpo(
    { ...base, registrar_financeiro: true, data_compra: '2026-03-15', valor_compra_centavos: 3780 },
    { criacao: true }
  );
  assert.deepEqual(explicito.compra_financeiro, { data: '2026-03-15', valor_centavos: 3780 });

  const precoZeroComValor = servico.validarCorpo(
    { ...base, preco: '0,00', registrar_financeiro: true, valor_compra_centavos: 500 },
    { criacao: true }
  );
  assert.deepEqual(precoZeroComValor.compra_financeiro, { data: null, valor_centavos: 500 });

  const desligado = servico.validarCorpo({ ...base, registrar_financeiro: false }, { criacao: true });
  assert.equal('compra_financeiro' in desligado, false);
});

test('validarCorpo: rejeita registrar_financeiro, data_compra e valor_compra_centavos inválidos', () => {
  const base = { nome: 'Espátula', embalagem: { quantidade: '1', unidade: 'un' }, preco: '10,00' };

  for (const flag of ['true', 1, null, {}]) {
    assert400(() => servico.validarCorpo({ ...base, registrar_financeiro: flag }, { criacao: true }));
  }
  for (const data of ['2026-02-30', '15/03/2026', '', 'ontem', 20260315, ['2026-03-15'], null]) {
    assert400(() => servico.validarCorpo({ ...base, registrar_financeiro: true, data_compra: data }, { criacao: true }));
  }
  for (const valor of [0, -100, 12.5, '1000', null, 100000000001]) {
    assert400(() => servico.validarCorpo({ ...base, registrar_financeiro: true, valor_compra_centavos: valor }, { criacao: true }));
  }
  // Preço 0 sem valor_compra_centavos exige valor > 0 ao registrar no financeiro.
  assert400(() => servico.validarCorpo({ ...base, preco: '0,00', registrar_financeiro: true }, { criacao: true }));
});
