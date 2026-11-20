'use strict';
/**
 * Serviço de custo de receita. Testes puros (montagem da entrada e cálculo) e um teste de banco
 * que prova o filtro por organization_id nas consultas de itens e de receitas.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const custo = require('./index');
const { criarBanco } = require('../../tests/tenant/ambiente');

// Trufa de Maracujá (exemplo resolvido, centavos): insumos 2450, MO 2250, indiretos 10%, total 5170.
const receitaTrufa = {
  rendimento_unidades: '25.000',
  horas: 1,
  minutos: 30,
  valor_hora_centavos: 1500,
  indiretos_percentual: '10.00',
  markup_percentual: '100.00',
  embalagem_por_unidade_centavos: 0,
};

function linha(extra = {}) {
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

const linhasTrufa = [
  linha(),
  linha({ nome: 'Creme', preco_embalagem_centavos: '900', tamanho_embalagem_base: '300.000', quantidade: '150.000' }),
];

describe('calcularCustoReceita: Trufa de Maracujá', () => {
  it('custo total 5170 e custo unitário 206,8 centavos exato (1034/5), gravado como 207', () => {
    const r = custo.calcularCustoReceita(receitaTrufa, linhasTrufa);
    assert.equal(r.ficha.custoTotal.centavos, 5170);
    assert.equal(r.cuExato.n, 1034n);
    assert.equal(r.cuExato.d, 5n);
    assert.equal(r.custoUnitarioCentavos, 207);
  });

  it('preço sugerido 414 e margem real 50,05% sobre o preço cobrado', () => {
    const r = custo.calcularCustoReceita(receitaTrufa, linhasTrufa);
    assert.equal(r.ficha.precoSugerido.centavos, 414);
    assert.equal(r.ficha.margemRealPercentual, 50.05);
  });

  it('insumos com custo por linha: 2000 e 450 centavos', () => {
    const r = custo.calcularCustoReceita(receitaTrufa, linhasTrufa);
    assert.equal(r.ficha.insumos[0].custo.centavos, 2000);
    assert.equal(r.ficha.insumos[1].custo.centavos, 450);
  });
});

describe('calcularCustoReceita: casos de erro e de preço zero', () => {
  it('insumo gratuito: custo zero, preço zero e margem null (não é erro)', () => {
    const r = custo.calcularCustoReceita(
      { ...receitaTrufa, horas: 0, minutos: 0, valor_hora_centavos: 0 },
      [linha({ nome: 'Água', preco_embalagem_centavos: '0', tamanho_embalagem_base: '1000.000', unidade_base: 'ml', unidade: 'ml', quantidade: '200.000' })]
    );
    assert.equal(r.cuExato.n, 0n);
    assert.equal(r.custoUnitarioCentavos, 0);
    assert.equal(r.ficha.precoSugerido.centavos, 0);
    assert.equal(r.ficha.margemRealPercentual, null);
  });

  it('unidade de outra família (g em insumo de contagem) lança 400 com a mensagem informada', () => {
    assert.throws(
      () => custo.calcularCustoReceita(receitaTrufa, [linha({ unidade_base: 'un' })], { mensagemErro: 'Mensagem própria.' }),
      (erro) => erro.status === 400 && erro.message === 'Mensagem própria.'
    );
  });

  it('sem mensagem informada usa a mensagem padrão do serviço', () => {
    assert.throws(
      () => custo.calcularCustoReceita(receitaTrufa, [linha({ unidade_base: 'un' })]),
      (erro) => erro.status === 400 && erro.message === custo.MSG_CALCULO_PADRAO
    );
  });

  it('rendimento zero é erro de cálculo (400), nunca custo zero em silêncio', () => {
    assert.throws(
      () => custo.calcularCustoReceita({ ...receitaTrufa, rendimento_unidades: '0' }, linhasTrufa),
      (erro) => erro.status === 400
    );
  });
});

describe('montarEntradaMotor', () => {
  it('converte as colunas do banco para os tipos que o motor espera', () => {
    const entrada = custo.montarEntradaMotor(receitaTrufa, [linha()]);
    assert.equal(entrada.insumos[0].precoEmbalagemCentavos, 5000);
    assert.equal(entrada.insumos[0].tamanhoEmbalagemBase, '1000.000');
    assert.equal(entrada.insumos[0].quantidadeUsada, '400.000');
    assert.equal(entrada.horas, 1);
    assert.equal(entrada.minutos, 30);
    assert.equal(entrada.valorHoraCentavos, 1500);
    assert.equal(entrada.rendimento, '25.000');
    assert.equal(entrada.markupPercentual, '100.00');
  });
});

describe('carregarContexto: isolamento entre lojas', () => {
  let banco;
  let orgA;
  let orgB;
  let receitaA;
  let receitaB;
  let insumoB;

  before(async () => {
    banco = await criarBanco('custo');
    const { pool } = banco;
    const { rows: oa } = await pool.query(
      "INSERT INTO organizations (nome, slug, ativa) VALUES ('Loja A', 'loja-a-custo', true) RETURNING id"
    );
    const { rows: ob } = await pool.query(
      "INSERT INTO organizations (nome, slug, ativa) VALUES ('Loja B', 'loja-b-custo', true) RETURNING id"
    );
    orgA = Number(oa[0].id);
    orgB = Number(ob[0].id);

    const { rows: ia } = await pool.query(
      `INSERT INTO ingredients (organization_id, nome, unidade_base, tamanho_embalagem_base, preco_embalagem_centavos)
       VALUES ($1, 'Farinha A', 'g', 1000, 500) RETURNING id`,
      [orgA]
    );
    const { rows: ib } = await pool.query(
      `INSERT INTO ingredients (organization_id, nome, unidade_base, tamanho_embalagem_base, preco_embalagem_centavos)
       VALUES ($1, 'Farinha B', 'g', 1000, 900) RETURNING id`,
      [orgB]
    );
    insumoB = Number(ib[0].id);

    const { rows: ra } = await pool.query(
      `INSERT INTO recipes (organization_id, nome, rendimento_unidades, markup_percentual)
       VALUES ($1, 'Bolo A', 1, 0) RETURNING id`,
      [orgA]
    );
    receitaA = Number(ra[0].id);
    const { rows: rb } = await pool.query(
      `INSERT INTO recipes (organization_id, nome, rendimento_unidades, markup_percentual)
       VALUES ($1, 'Bolo B', 1, 0) RETURNING id`,
      [orgB]
    );
    receitaB = Number(rb[0].id);

    await pool.query(
      `INSERT INTO recipe_items (organization_id, recipe_id, ingredient_id, quantidade, unidade)
       VALUES ($1, $2, $3, 100, 'g')`,
      [orgA, receitaA, Number(ia[0].id)]
    );
    // Item da loja A apontando para insumo da loja B: a consulta não pode trazê-lo.
    await pool.query(
      `INSERT INTO recipe_items (organization_id, recipe_id, ingredient_id, quantidade, unidade)
       VALUES ($1, $2, $3, 50, 'g')`,
      [orgA, receitaA, insumoB]
    );
    await pool.query(
      `INSERT INTO recipe_items (organization_id, recipe_id, ingredient_id, quantidade, unidade)
       VALUES ($1, $2, $3, 100, 'g')`,
      [orgB, receitaB, insumoB]
    );
  });

  after(async () => {
    await banco.derrubar();
  });

  it('receita de outra loja não aparece no contexto', async () => {
    const ctx = await custo.carregarContexto(banco.pool, orgA, [receitaB]);
    assert.equal(ctx.receitas.size, 0);
    assert.equal(ctx.itens.size, 0);
  });

  it('itens cujo insumo é de outra loja ficam de fora; os da própria loja entram', async () => {
    const ctx = await custo.carregarContexto(banco.pool, orgA, [receitaA]);
    assert.equal(ctx.receitas.get(receitaA).nome, 'Bolo A');
    const itens = ctx.itens.get(receitaA);
    assert.equal(itens.length, 1);
    assert.equal(itens[0].nome, 'Farinha A');
  });

  it('a loja B vê só os próprios itens', async () => {
    const itens = await custo.carregarItens(banco.pool, orgB, [receitaB]);
    assert.equal(itens.get(receitaB).length, 1);
    assert.equal(itens.get(receitaB)[0].nome, 'Farinha B');
  });

  it('lista vazia ou só com null não consulta e devolve vazio', async () => {
    const ctx = await custo.carregarContexto(banco.pool, orgA, [null]);
    assert.equal(ctx.receitas.size, 0);
    assert.equal(ctx.itens.size, 0);
  });
});
