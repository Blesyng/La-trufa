'use strict';
/**
 * Testes do serviço de estoque: conversão de unidades, saldo, entrada/perda/ajuste, saldo negativo,
 * baixa com conversão, idempotência, estorno, trigger de imutabilidade, concorrência, isolamento
 * entre lojas e alerta de estoque mínimo. Parte puro, parte contra o Postgres descartável (npm test).
 * Valores esperados calculados à mão (milésimos exatos, sem float).
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const S = require('./servico');
const {
  criarBanco,
  criarOrganizacao,
  criarUsuario,
} = require('../../tests/tenant/ambiente');

const ids = {};
let banco;

function tx(fn) {
  return S.emTransacao(banco.pool, fn);
}

function assert400(fn) {
  assert.throws(fn, (erro) => erro.status === 400);
}

async function assertErro(promessa, status) {
  await assert.rejects(promessa, (erro) => erro.status === status);
}

/** Insumo direto no banco (o cadastro é do módulo insumos). Unidade base g, ml ou un. */
async function criarInsumo(org, { nome, unidade = 'g', tamanho = 1000, minimo = 0, preco = 1000, tipo = 'ingrediente' }) {
  const { rows } = await banco.pool.query(
    `INSERT INTO ingredients
       (organization_id, nome, tipo, unidade_base, tamanho_embalagem_base, preco_embalagem_centavos, estoque_minimo_base)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [org, nome, tipo, unidade, tamanho, preco, minimo]
  );
  return Number(rows[0].id);
}

async function criarProdutoBanco(org, {
  nome,
  precoCentavos = 600,
  preco99Centavos = null,
  receitaId = null,
  categoria = 'Dindin Gourmet',
  estoqueMinimo = 0,
  ativo = true,
}) {
  const { rows } = await banco.pool.query(
    `INSERT INTO products
       (organization_id, nome, receita_id, preco_centavos, preco_99food_centavos, categoria, estoque_minimo, ativo)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [org, nome, receitaId, precoCentavos, preco99Centavos, categoria, estoqueMinimo, ativo]
  );
  return Number(rows[0].id);
}

async function criarReceitaBanco(org, { nome, rendimento = '20', itens = [] }) {
  const { rows } = await banco.pool.query(
    `INSERT INTO recipes (organization_id, nome, rendimento_unidades, categoria)
     VALUES ($1, $2, $3, 'Dindin Gourmet') RETURNING id`,
    [org, nome, rendimento]
  );
  const receitaId = Number(rows[0].id);
  for (const it of itens) {
    await banco.pool.query(
      `INSERT INTO recipe_items (organization_id, recipe_id, ingredient_id, quantidade, unidade, perda_percentual)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [org, receitaId, it.ingredientId, it.quantidade, it.unidade, it.perda ?? '0']
    );
  }
  return receitaId;
}

/** Entrada manual de quantidade positiva (usa o caminho público do serviço). */
function entrar(org, itemId, quantidade, unidade) {
  return S.registrarManual(banco.pool, org, { itemId, tipo: 'entrada', quantidade, unidade, usuarioId: ids.donoA });
}

function saldoDe(org, itemId) {
  return tx((c) => S.saldoDe(c, org, 'insumo', itemId));
}

async function contarMovimentos(org, itemId) {
  const { rows } = await banco.pool.query(
    'SELECT count(*)::int AS n FROM stock_movements WHERE organization_id = $1 AND item_id = $2',
    [org, itemId]
  );
  return rows[0].n;
}

function baixa(org, origemId, itens, origemTipo = 'pedido') {
  return tx((c) => S.baixarInsumos(c, org, { origemTipo, origemId, itens, criadoPor: ids.donoA }));
}

describe('estoque: conversão e validação (puro)', () => {
  it('texto de milésimos vai e volta, com sinal e três casas', () => {
    assert.equal(S.milesimosDeTexto('1500.000'), 1500000n);
    assert.equal(S.milesimosDeTexto('-0.500'), -500n);
    assert.equal(S.formatarMilesimos(-1500n), '-1.500');
    assert.equal(S.formatarMilesimos(250n), '0.250');
  });

  it('200 g em insumo de base g vira 200000 milésimos; 0,2 kg dá o mesmo valor', () => {
    assert.equal(S.milesimosDaBase('200', 'g', 'g'), 200000n);
    assert.equal(S.milesimosDaBase('0,2', 'kg', 'g'), 200000n);
    assert.equal(S.milesimosDaBase('0.2', 'kg', 'g'), 200000n);
  });

  it('150 ml em insumo de base ml vira 150000; 0,15 L dá o mesmo valor', () => {
    assert.equal(S.milesimosDaBase('150', 'ml', 'ml'), 150000n);
    assert.equal(S.milesimosDaBase('0,15', 'L', 'ml'), 150000n);
  });

  it('unidade de outra família (massa com volume ou contagem) e unidade desconhecida dão 400', () => {
    assert400(() => S.milesimosDaBase('1', 'L', 'g'));
    assert400(() => S.milesimosDaBase('1', 'un', 'g'));
    assert400(() => S.milesimosDaBase('1', 'g', 'ml'));
    assert400(() => S.milesimosDaBase('1', 'mg', 'g'));
    assert400(() => S.milesimosDaBase('1', 'l', 'ml'));
  });

  it('quantidade zero, negativa, com 4 casas, com milhar ou texto dá 400', () => {
    assert400(() => S.milesimosDaBase('0', 'g', 'g'));
    assert400(() => S.milesimosDaBase('-1', 'g', 'g'));
    assert400(() => S.milesimosDaBase('0,0000001', 'kg', 'g')); // 0,0001 g: 4 casas, não cabe em milésimos
    assert.equal(S.milesimosDaBase('0,0001', 'kg', 'g'), 100n); // 0,1 g: cabe (100 milésimos)
    assert400(() => S.milesimosDaBase('1.000,5', 'g', 'g'));
    assert400(() => S.milesimosDaBase('abc', 'g', 'g'));
    assert400(() => S.milesimosDaBase('', 'g', 'g'));
  });

  it('paginação: padrão 1/20, teto 100 e 400 para valores inválidos', () => {
    assert.deepEqual(S.validarPaginacao({}), { page: 1, limit: 20 });
    assert.equal(S.validarPaginacao({ limit: '500' }).limit, 100);
    assert400(() => S.validarPaginacao({ page: '0' }));
    assert400(() => S.validarPaginacao({ limit: 'x' }));
  });

  it('filtro abaixo_do_minimo só aceita true ou false', () => {
    assert.equal(S.validarFiltrosSaldos({ abaixo_do_minimo: 'true' }).abaixoDoMinimo, true);
    assert.equal(S.validarFiltrosSaldos({}).abaixoDoMinimo, null);
    assert400(() => S.validarFiltrosSaldos({ abaixo_do_minimo: 'sim' }));
  });
});

// Um banco para o arquivo inteiro: criado antes de todos os blocos e derrubado no fim.
before(async () => {
  banco = await criarBanco('estoque_servico');
  const { pool } = banco;
  ids.orgA = await criarOrganizacao(pool, { nome: 'Doces A', slug: 'doces-a' });
  ids.orgB = await criarOrganizacao(pool, { nome: 'Doces B', slug: 'doces-b' });
  ids.orgN = await criarOrganizacao(pool, { nome: 'Doces N', slug: 'doces-n' });
  ids.donoA = await criarUsuario(pool, { org: ids.orgA, email: 'dona@doces-a.test', papel: 'owner', nome: 'Dona A' });
  ids.donoB = await criarUsuario(pool, { org: ids.orgB, email: 'dono@doces-b.test', papel: 'owner', nome: 'Dono B' });
  ids.donoN = await criarUsuario(pool, { org: ids.orgN, email: 'dona@doces-n.test', papel: 'owner', nome: 'Dona N' });
});

after(async () => {
  if (banco) await banco.derrubar();
});

describe('estoque: saldo, entrada, perda e ajuste', () => {
  it('saldo é a soma: entrada 5 un, perda 1 un, ajuste de redução 0,5 un dá 3,5 un', async () => {
    const item = await criarInsumo(ids.orgA, { nome: 'Ovo', unidade: 'un', tamanho: 12 });
    await entrar(ids.orgA, item, '5', 'un');
    await S.registrarManual(banco.pool, ids.orgA, { itemId: item, tipo: 'perda', quantidade: '1', unidade: 'un', usuarioId: ids.donoA });
    await S.registrarManual(banco.pool, ids.orgA, {
      itemId: item, tipo: 'ajuste', quantidade: '0,5', unidade: 'un', sentido: 'reducao', motivo: 'Contagem', usuarioId: ids.donoA,
    });
    assert.equal(await saldoDe(ids.orgA, item), 3500n);
  });

  it('entrada com vírgula soma exato: 2,5 kg de farinha em g dá 2500 g', async () => {
    const item = await criarInsumo(ids.orgA, { nome: 'Farinha' });
    const movimento = await S.registrarManual(banco.pool, ids.orgA, {
      itemId: item, tipo: 'entrada', quantidade: '2,5', unidade: 'kg', usuarioId: ids.donoA,
    });
    assert.equal(movimento.delta_base, 2500);
    assert.equal(movimento.tipo, 'entrada');
    assert.equal(await saldoDe(ids.orgA, item), 2500000n);
  });

  it('saldo com fração aparece com até 3 casas: entrada de 1,234 g', async () => {
    const item = await criarInsumo(ids.orgA, { nome: 'Fermento' });
    await entrar(ids.orgA, item, '1,234', 'g');
    const { items } = await S.saldos(banco.pool, ids.orgA, S.validarFiltrosSaldos({ q: 'Fermento' }));
    assert.equal(items[0].saldo_base, 1.234);
  });

  it('perda é sempre negativa: tipo perda com delta positivo é recusado pelo serviço e pelo banco', async () => {
    const item = await criarInsumo(ids.orgA, { nome: 'Leite' , unidade: 'ml', tamanho: 1000 });
    await entrar(ids.orgA, item, '500', 'ml');
    await assertErro(tx((c) => S.registrarMovimento(c, ids.orgA, {
      itemId: item, tipo: 'perda', deltaMilesimos: 1000n, criadoPor: ids.donoA,
    })), 400);
    await assert.rejects(banco.pool.query(
      `INSERT INTO stock_movements (organization_id, item_id, tipo, delta_milesimos)
       VALUES ($1, $2, 'perda', 1000)`,
      [ids.orgA, item]
    ), /stock_movements_sinal_por_tipo/);
    assert.equal(await saldoDe(ids.orgA, item), 500000n);
  });

  it('ajuste sem motivo, com motivo só espaços ou sem sentido é 400, e nada é gravado', async () => {
    const item = await criarInsumo(ids.orgA, { nome: 'Açúcar' });
    await entrar(ids.orgA, item, '1000', 'g');
    const antes = await contarMovimentos(ids.orgA, item);
    await assertErro(S.registrarManual(banco.pool, ids.orgA, {
      itemId: item, tipo: 'ajuste', quantidade: '10', unidade: 'g', sentido: 'acrescimo', usuarioId: ids.donoA,
    }), 400);
    await assertErro(S.registrarManual(banco.pool, ids.orgA, {
      itemId: item, tipo: 'ajuste', quantidade: '10', unidade: 'g', sentido: 'acrescimo', motivo: '   ', usuarioId: ids.donoA,
    }), 400);
    await assertErro(S.registrarManual(banco.pool, ids.orgA, {
      itemId: item, tipo: 'ajuste', quantidade: '10', unidade: 'g', motivo: 'Contagem', usuarioId: ids.donoA,
    }), 400);
    assert.equal(await contarMovimentos(ids.orgA, item), antes);
  });

  it('ajuste sobe e desce o saldo conforme o sentido, sempre com motivo', async () => {
    const item = await criarInsumo(ids.orgA, { nome: 'Manteiga' });
    await entrar(ids.orgA, item, '1000', 'g');
    await S.registrarManual(banco.pool, ids.orgA, {
      itemId: item, tipo: 'ajuste', quantidade: '250', unidade: 'g', sentido: 'acrescimo', motivo: 'Achado no estoque', usuarioId: ids.donoA,
    });
    await S.registrarManual(banco.pool, ids.orgA, {
      itemId: item, tipo: 'ajuste', quantidade: '100', unidade: 'g', sentido: 'reducao', motivo: 'Quebra', usuarioId: ids.donoA,
    });
    assert.equal(await saldoDe(ids.orgA, item), 1150000n);
  });

  it('saldo negativo é recusado com 409 e nada é gravado', async () => {
    const item = await criarInsumo(ids.orgA, { nome: 'Chocolate' });
    await entrar(ids.orgA, item, '1', 'kg');
    await assertErro(S.registrarManual(banco.pool, ids.orgA, {
      itemId: item, tipo: 'perda', quantidade: '1,5', unidade: 'kg', usuarioId: ids.donoA,
    }), 409);
    assert.equal(await saldoDe(ids.orgA, item), 1000000n);
  });

  it('saldo negativo passa quando a loja permite: depois volta a ser recusado', async () => {
    const item = await criarInsumo(ids.orgN, { nome: 'Cacau' });
    await S.definirPermiteNegativo(banco.pool, ids.orgN, true, ids.donoN);
    await S.registrarManual(banco.pool, ids.orgN, {
      itemId: item, tipo: 'perda', quantidade: '2', unidade: 'g', usuarioId: ids.donoN,
    });
    assert.equal(await saldoDe(ids.orgN, item), -2000n);

    await S.definirPermiteNegativo(banco.pool, ids.orgN, false, ids.donoN);
    await assertErro(S.registrarManual(banco.pool, ids.orgN, {
      itemId: item, tipo: 'perda', quantidade: '1', unidade: 'g', usuarioId: ids.donoN,
    }), 409);
    assert.equal(await saldoDe(ids.orgN, item), -2000n);
  });

  it('configuração de saldo negativo: valor não booleano dá 400', async () => {
    await assertErro(S.definirPermiteNegativo(banco.pool, ids.orgA, 'sim', ids.donoA), 400);
  });

  it('registrarMovimento não aceita item de outra loja (404) e nada é gravado', async () => {
    const itemDeA = await criarInsumo(ids.orgA, { nome: 'Fubá' });
    await entrar(ids.orgA, itemDeA, '100', 'g');
    await assertErro(tx((c) => S.registrarMovimento(c, ids.orgB, {
      itemId: itemDeA, tipo: 'entrada', deltaMilesimos: 5000n, criadoPor: ids.donoB,
    })), 404);
    assert.equal(await contarMovimentos(ids.orgB, itemDeA), 0);
    assert.equal(await saldoDe(ids.orgA, itemDeA), 100000n);
  });
});

describe('estoque: baixa, idempotência e estorno', () => {
  it('baixa com conversão: insumo em g (embalagem em kg) recebe 0,2 kg e saldo cai 200 g', async () => {
    const item = await criarInsumo(ids.orgA, { nome: 'Trigo kg', tamanho: 1000 });
    await entrar(ids.orgA, item, '1', 'kg');
    const resultado = await baixa(ids.orgA, 101, [{ insumoId: item, quantidade: '0,2', unidade: 'kg' }]);
    assert.equal(resultado.repetido, false);
    assert.equal(resultado.movimentos[0].tipo, 'consumo');
    assert.equal(resultado.movimentos[0].delta_base, -200);
    assert.equal(resultado.movimentos[0].origem_id, 101);
    assert.equal(await saldoDe(ids.orgA, item), 800000n);
  });

  it('baixa de 200 g em insumo de base g e de 150 ml em insumo de base ml', async () => {
    const trigo = await criarInsumo(ids.orgA, { nome: 'Trigo g' });
    await entrar(ids.orgA, trigo, '1000', 'g');
    await baixa(ids.orgA, 102, [{ insumoId: trigo, quantidade: '200', unidade: 'g' }]);
    assert.equal(await saldoDe(ids.orgA, trigo), 800000n);

    const leite = await criarInsumo(ids.orgA, { nome: 'Leite ml', unidade: 'ml', tamanho: 1000 });
    await entrar(ids.orgA, leite, '1', 'L');
    await baixa(ids.orgA, 103, [{ insumoId: leite, quantidade: '150', unidade: 'ml' }]);
    assert.equal(await saldoDe(ids.orgA, leite), 850000n);
  });

  it('unidade incompatível na baixa dá 400 e não grava nem o outro item da mesma origem', async () => {
    const farinha = await criarInsumo(ids.orgA, { nome: 'Farinha incompat' });
    const ovo = await criarInsumo(ids.orgA, { nome: 'Ovo incompat', unidade: 'un', tamanho: 12 });
    await entrar(ids.orgA, farinha, '500', 'g');
    await entrar(ids.orgA, ovo, '12', 'un');
    await assertErro(baixa(ids.orgA, 104, [
      { insumoId: farinha, quantidade: '100', unidade: 'g' },
      { insumoId: ovo, quantidade: '60', unidade: 'g' },
    ]), 400);
    assert.equal(await saldoDe(ids.orgA, farinha), 500000n);
    assert.equal(await saldoDe(ids.orgA, ovo), 12000n);
  });

  it('baixa com dois itens e um sem saldo: 409 e nenhum dos dois é gravado', async () => {
    const sobra = await criarInsumo(ids.orgA, { nome: 'Sobra' });
    const falta = await criarInsumo(ids.orgA, { nome: 'Falta' });
    await entrar(ids.orgA, sobra, '1000', 'g');
    await entrar(ids.orgA, falta, '10', 'g');
    await assertErro(baixa(ids.orgA, 105, [
      { insumoId: sobra, quantidade: '100', unidade: 'g' },
      { insumoId: falta, quantidade: '50', unidade: 'g' },
    ]), 409);
    assert.equal(await saldoDe(ids.orgA, sobra), 1000000n);
    assert.equal(await saldoDe(ids.orgA, falta), 10000n);
  });

  it('baixa idempotente: repetir a mesma origem não grava de novo e devolve repetido', async () => {
    const item = await criarInsumo(ids.orgA, { nome: 'Idempotente' });
    await entrar(ids.orgA, item, '1000', 'g');
    const itens = [{ insumoId: item, quantidade: '300', unidade: 'g' }];
    const primeira = await baixa(ids.orgA, 106, itens);
    const segunda = await baixa(ids.orgA, 106, itens);
    assert.equal(primeira.repetido, false);
    assert.deepEqual(segunda, { repetido: true });
    assert.equal(await contarMovimentos(ids.orgA, item), 2);
    assert.equal(await saldoDe(ids.orgA, item), 700000n);
  });

  it('mesma origem em duas conexões ao mesmo tempo: uma grava, a outra vê repetido', async () => {
    const item = await criarInsumo(ids.orgA, { nome: 'Paralela origem' });
    await entrar(ids.orgA, item, '1000', 'g');
    const itens = [{ insumoId: item, quantidade: '100', unidade: 'g' }];
    const [a, b] = await Promise.all([baixa(ids.orgA, 107, itens), baixa(ids.orgA, 107, itens)]);
    const repetidos = [a, b].filter((r) => r.repetido === true).length;
    assert.equal(repetidos, 1);
    assert.equal(await saldoDe(ids.orgA, item), 900000n);
  });

  it('estorno desfaz a baixa uma única vez, com movimento positivo ligado ao original', async () => {
    const item = await criarInsumo(ids.orgA, { nome: 'Estorno' });
    await entrar(ids.orgA, item, '1000', 'g');
    await baixa(ids.orgA, 108, [{ insumoId: item, quantidade: '200', unidade: 'g' }]);
    const estorno = await tx((c) => S.estornarOrigem(c, ids.orgA, { origemTipo: 'pedido', origemId: 108, criadoPor: ids.donoA }));
    assert.equal(estorno.repetido, false);
    assert.equal(estorno.estornados, 1);
    assert.equal(estorno.movimentos[0].tipo, 'estorno');
    assert.equal(estorno.movimentos[0].delta_base, 200);
    assert.ok(estorno.movimentos[0].estorna_id > 0);
    assert.equal(await saldoDe(ids.orgA, item), 1000000n);
  });

  it('repetir o estorno não faz nada: devolve repetido e o saldo não muda', async () => {
    const item = await criarInsumo(ids.orgA, { nome: 'Estorno repetido' });
    await entrar(ids.orgA, item, '1000', 'g');
    await baixa(ids.orgA, 109, [{ insumoId: item, quantidade: '200', unidade: 'g' }]);
    await tx((c) => S.estornarOrigem(c, ids.orgA, { origemTipo: 'pedido', origemId: 109 }));
    const repetido = await tx((c) => S.estornarOrigem(c, ids.orgA, { origemTipo: 'pedido', origemId: 109 }));
    assert.deepEqual(repetido, { repetido: true });
    assert.equal(await saldoDe(ids.orgA, item), 1000000n);
  });

  it('estornar uma origem que nunca baixou dá 404', async () => {
    await assertErro(tx((c) => S.estornarOrigem(c, ids.orgA, { origemTipo: 'pedido', origemId: 999999 })), 404);
  });

  it('um movimento não é estornado duas vezes: segundo estorno do mesmo original é recusado pelo banco', async () => {
    const item = await criarInsumo(ids.orgA, { nome: 'Dupla estorno' });
    await entrar(ids.orgA, item, '1000', 'g');
    await baixa(ids.orgA, 110, [{ insumoId: item, quantidade: '100', unidade: 'g' }]);
    const { rows } = await banco.pool.query(
      `SELECT id FROM stock_movements WHERE organization_id = $1 AND origem_id = 110 AND tipo = 'consumo'`,
      [ids.orgA]
    );
    const originalId = Number(rows[0].id);
    await tx((c) => S.estornarOrigem(c, ids.orgA, { origemTipo: 'pedido', origemId: 110 }));
    await assert.rejects(banco.pool.query(
      `INSERT INTO stock_movements (organization_id, item_id, tipo, delta_milesimos, estorna_id)
       VALUES ($1, $2, 'estorno', 100000, $3)`,
      [ids.orgA, item, originalId]
    ), (erro) => erro.code === '23505');
  });

  it('dois estornos da mesma origem em paralelo: um estorna, o outro vê repetido', async () => {
    const item = await criarInsumo(ids.orgA, { nome: 'Estorno paralelo' });
    await entrar(ids.orgA, item, '1000', 'g');
    await baixa(ids.orgA, 111, [{ insumoId: item, quantidade: '400', unidade: 'g' }]);
    const estornar = () => tx((c) => S.estornarOrigem(c, ids.orgA, { origemTipo: 'pedido', origemId: 111 }));
    const [a, b] = await Promise.all([estornar(), estornar()]);
    assert.equal([a, b].filter((r) => r.repetido === true).length, 1);
    assert.equal(await saldoDe(ids.orgA, item), 1000000n);
  });
});

describe('estoque: livro-razão imutável', () => {
  it('trigger bloqueia UPDATE e DELETE direto no SQL', async () => {
    const item = await criarInsumo(ids.orgA, { nome: 'Imutável' });
    await entrar(ids.orgA, item, '10', 'g');
    const { rows } = await banco.pool.query(
      'SELECT id FROM stock_movements WHERE organization_id = $1 AND item_id = $2', [ids.orgA, item]
    );
    const id = rows[0].id;
    await assert.rejects(banco.pool.query('UPDATE stock_movements SET delta_milesimos = 1 WHERE id = $1', [id]), /imutável/);
    await assert.rejects(banco.pool.query('DELETE FROM stock_movements WHERE id = $1', [id]), /imutável/);
    assert.equal(await saldoDe(ids.orgA, item), 10000n);
  });

  it('delta zero é recusado pelo banco (CHECK delta_nao_zero)', async () => {
    // Ajuste não tem checagem de sinal, então só o CHECK de delta diferente de zero dispara.
    await assert.rejects(banco.pool.query(
      `INSERT INTO stock_movements (organization_id, item_id, tipo, delta_milesimos, motivo)
       VALUES ($1, 1, 'ajuste', 0, 'teste')`,
      [ids.orgA]
    ), /stock_movements_delta_nao_zero/);
  });
});

describe('estoque: concorrência', () => {
  it('duas baixas simultâneas do mesmo último saldo: só uma passa, a outra recebe 409', async () => {
    const item = await criarInsumo(ids.orgA, { nome: 'Último' });
    await entrar(ids.orgA, item, '1', 'g');
    const pedidos = [
      baixa(ids.orgA, 201, [{ insumoId: item, quantidade: '1', unidade: 'g' }]),
      baixa(ids.orgA, 202, [{ insumoId: item, quantidade: '1', unidade: 'g' }]),
    ];
    const resultados = await Promise.allSettled(pedidos);
    const ok = resultados.filter((r) => r.status === 'fulfilled');
    const recusados = resultados.filter((r) => r.status === 'rejected');
    assert.equal(ok.length, 1);
    assert.equal(recusados.length, 1);
    assert.equal(recusados[0].reason.status, 409);
    assert.equal(await saldoDe(ids.orgA, item), 0n);
  });

  it('dois itens em ordens diferentes, em paralelo, repetidos: sem deadlock e saldo exato', async () => {
    const x = await criarInsumo(ids.orgA, { nome: 'Ordem X' });
    const y = await criarInsumo(ids.orgA, { nome: 'Ordem Y' });
    await entrar(ids.orgA, x, '100', 'g');
    await entrar(ids.orgA, y, '100', 'g');
    for (let rodada = 0; rodada < 5; rodada++) {
      const direta = baixa(ids.orgA, 300 + rodada * 2, [
        { insumoId: x, quantidade: '1', unidade: 'g' },
        { insumoId: y, quantidade: '1', unidade: 'g' },
      ]);
      const invertida = baixa(ids.orgA, 301 + rodada * 2, [
        { insumoId: y, quantidade: '1', unidade: 'g' },
        { insumoId: x, quantidade: '1', unidade: 'g' },
      ]);
      const [a, b] = await Promise.all([direta, invertida]);
      assert.equal(a.repetido, false);
      assert.equal(b.repetido, false);
    }
    assert.equal(await saldoDe(ids.orgA, x), 90000n);
    assert.equal(await saldoDe(ids.orgA, y), 90000n);
  });
});

describe('estoque: isolamento, saldos e paginação', () => {
  it('a loja B não vê saldo nem movimento da loja A', async () => {
    const item = await criarInsumo(ids.orgA, { nome: 'Só da A' });
    await entrar(ids.orgA, item, '3', 'g');
    const { items } = await S.saldos(banco.pool, ids.orgB, S.validarFiltrosSaldos({}));
    assert.equal(items.some((i) => i.id === item), false);
    const extrato = await S.listarMovimentos(banco.pool, ids.orgB, { itemId: item });
    assert.equal(extrato.total, 0);
  });

  it('alerta abaixo_do_minimo: saldo menor que o mínimo marca; igual ao mínimo não marca', async () => {
    const abaixo = await criarInsumo(ids.orgB, { nome: 'Alerta abaixo', minimo: 5 });
    const igual = await criarInsumo(ids.orgB, { nome: 'Alerta igual', minimo: 5 });
    const zero = await criarInsumo(ids.orgB, { nome: 'Alerta zero', minimo: 0 });
    await entrar(ids.orgB, abaixo, '2', 'g');
    await entrar(ids.orgB, igual, '5', 'g');
    const { items } = await S.saldos(banco.pool, ids.orgB, S.validarFiltrosSaldos({ q: 'Alerta' }));
    const porId = new Map(items.map((i) => [i.id, i]));
    assert.equal(porId.get(abaixo).abaixo_do_minimo, true);
    assert.equal(porId.get(igual).abaixo_do_minimo, false);
    assert.equal(porId.get(zero).abaixo_do_minimo, false);
    assert.equal(porId.get(abaixo).saldo_base, 2);
    assert.equal(porId.get(abaixo).estoque_minimo_base, 5);
  });

  it('filtro abaixo_do_minimo=true devolve só os itens em alerta da loja', async () => {
    const filtro = S.validarFiltrosSaldos({ abaixo_do_minimo: 'true', q: 'Alerta' });
    const { items, total } = await S.saldos(banco.pool, ids.orgB, filtro);
    assert.equal(total, 1);
    assert.deepEqual(items.map((i) => i.nome), ['Alerta abaixo']);
  });

  it('paginação de saldos: página de 2 itens, total de 3 e a última página com o resto', async () => {
    const lojaP = await criarOrganizacao(banco.pool, { nome: 'Pag', slug: 'pag-estoque' });
    for (const nome of ['Pão', 'Bolo', 'Creme']) await criarInsumo(lojaP, { nome });
    const primeira = await S.saldos(banco.pool, lojaP, S.validarFiltrosSaldos({ limit: '2', page: '1' }));
    const segunda = await S.saldos(banco.pool, lojaP, S.validarFiltrosSaldos({ limit: '2', page: '2' }));
    assert.equal(primeira.total, 3);
    assert.equal(primeira.items.length, 2);
    assert.equal(segunda.items.length, 1);
    assert.deepEqual([...primeira.items, ...segunda.items].map((i) => i.nome), ['Bolo', 'Creme', 'Pão']);
  });

  it('extrato paginado: do mais novo para o mais antigo, sem passar do limite pedido', async () => {
    const item = await criarInsumo(ids.orgA, { nome: 'Extrato' });
    for (let i = 0; i < 3; i++) await entrar(ids.orgA, item, '1', 'g');
    const pagina = await S.listarMovimentos(banco.pool, ids.orgA, { itemId: item, page: 1, limit: 2 });
    assert.equal(pagina.total, 3);
    assert.equal(pagina.items.length, 2);
    assert.ok(pagina.items[0].id > pagina.items[1].id);
    assert.equal(pagina.items.every((m) => m.item_id === item), true);
  });
});

describe('estoque: entrada com lançamento automático no financeiro', () => {
  it('com registrar_financeiro e valor_centavos/data_compra explícitos grava movimento e gasto na mesma transação', async () => {
    const item = await criarInsumo(ids.orgA, { nome: 'Leite condensado Fin', unidade: 'g', tamanho: 395, preco: 650 });
    const mov = await S.registrarManual(banco.pool, ids.orgA, {
      itemId: item,
      tipo: 'entrada',
      quantidade: '790',
      unidade: 'g',
      registrar_financeiro: true,
      valor_centavos: 1290,
      data_compra: '2026-04-10',
      usuarioId: ids.donoA,
    });
    assert.equal(mov.delta_base, 790);
    assert.ok(mov.gasto_registrado);
    assert.equal(mov.gasto_registrado.valor_centavos, 1290);
    assert.equal(mov.gasto_registrado.data, '2026-04-10');
    assert.equal(mov.gasto_registrado.categoria, 'Insumos');
    assert.equal(mov.gasto_registrado.descricao, 'Reposição: Leite condensado Fin');
    assert.equal(mov.gasto_registrado.origem_tipo, 'estoque_movimento');
    assert.equal(mov.gasto_registrado.origem_id, mov.id);

    const { rows } = await banco.pool.query(
      'SELECT data::text AS data, descricao, categoria, valor_centavos, origem_tipo, origem_id FROM gastos_extras WHERE id = $1 AND organization_id = $2',
      [mov.gasto_registrado.id, ids.orgA]
    );
    assert.equal(rows.length, 1);
    assert.equal(Number(rows[0].valor_centavos), 1290);
    assert.equal(rows[0].categoria, 'Insumos');
    assert.equal(Number(rows[0].origem_id), mov.id);
  });

  it('sem valor_centavos calcula proporcionalmente em centavos inteiros e define categoria por tipo do insumo', async () => {
    // Ingrediente: R$ 10,00 / 1 kg -> 2,5 kg = 2500 centavos, categoria Insumos
    const ing = await criarInsumo(ids.orgA, { nome: 'Ninho Prop', tipo: 'ingrediente', unidade: 'g', tamanho: 1000, preco: 1000 });
    const mIng = await S.registrarManual(banco.pool, ids.orgA, {
      itemId: ing, tipo: 'entrada', quantidade: '2,5', unidade: 'kg', registrar_financeiro: true, usuarioId: ids.donoA,
    });
    assert.equal(mIng.gasto_registrado.valor_centavos, 2500);
    assert.equal(mIng.gasto_registrado.categoria, 'Insumos');
    assert.match(mIng.gasto_registrado.data, /^\d{4}-\d{2}-\d{2}$/);

    // Embalagem: R$ 5,00 / 100 un -> 50 un = 250 centavos, categoria Embalagem
    const emb = await criarInsumo(ids.orgA, { nome: 'Saquinho Prop', tipo: 'embalagem', unidade: 'un', tamanho: 100, preco: 500 });
    const mEmb = await S.registrarManual(banco.pool, ids.orgA, {
      itemId: emb, tipo: 'entrada', quantidade: '50', unidade: 'un', registrar_financeiro: true, usuarioId: ids.donoA,
    });
    assert.equal(mEmb.gasto_registrado.valor_centavos, 250);
    assert.equal(mEmb.gasto_registrado.categoria, 'Embalagem');

    // Utensílio: R$ 35,00 / 1 un -> 2 un = 7000 centavos, categoria Utensílios
    const ute = await criarInsumo(ids.orgA, { nome: 'Funil Inox Prop', tipo: 'utensilio', unidade: 'un', tamanho: 1, preco: 3500 });
    const mUte = await S.registrarManual(banco.pool, ids.orgA, {
      itemId: ute, tipo: 'entrada', quantidade: '2', unidade: 'un', registrar_financeiro: true, usuarioId: ids.donoA,
    });
    assert.equal(mUte.gasto_registrado.valor_centavos, 7000);
    assert.equal(mUte.gasto_registrado.categoria, 'Utensílios');
  });

  it('insumo sem preço cadastrado (0 centavos) e sem valor_centavos dá 400 e desfaz toda a transação', async () => {
    const item = await criarInsumo(ids.orgA, { nome: 'Sem Preço Fin', unidade: 'g', tamanho: 1000, preco: 0 });
    await assert.rejects(
      S.registrarManual(banco.pool, ids.orgA, {
        itemId: item, tipo: 'entrada', quantidade: '500', unidade: 'g', registrar_financeiro: true, usuarioId: ids.donoA,
      }),
      (e) => e.status === 400 && e.message === 'Informe o valor da compra para lançar no financeiro.'
    );
    assert.equal(await contarMovimentos(ids.orgA, item), 0);
  });

  it('valor_centavos ou data_compra inválidos dão 400 e nada é gravado; sem registrar_financeiro não cria gasto', async () => {
    const item = await criarInsumo(ids.orgA, { nome: 'Validação Fin', unidade: 'g', tamanho: 1000, preco: 1000 });
    for (const valor of [0, -50, 12.5, '500', 100000000001]) {
      await assertErro(S.registrarManual(banco.pool, ids.orgA, {
        itemId: item, tipo: 'entrada', quantidade: '100', unidade: 'g',
        registrar_financeiro: true, valor_centavos: valor, usuarioId: ids.donoA,
      }), 400);
    }
    for (const data of ['2026-02-31', '10/04/2026', 20260410]) {
      await assertErro(S.registrarManual(banco.pool, ids.orgA, {
        itemId: item, tipo: 'entrada', quantidade: '100', unidade: 'g',
        registrar_financeiro: true, data_compra: data, usuarioId: ids.donoA,
      }), 400);
    }
    assert.equal(await contarMovimentos(ids.orgA, item), 0);

    const semFin = await S.registrarManual(banco.pool, ids.orgA, {
      itemId: item, tipo: 'entrada', quantidade: '100', unidade: 'g', usuarioId: ids.donoA,
    });
    assert.equal('gasto_registrado' in semFin, false);
  });
});

describe('estoque: produtos prontos (dindins)', () => {
  it('produção sem baixar_insumos soma unidades; perda e ajuste alteram saldo e respeitam saldo negativo', async () => {
    const prod = await criarProdutoBanco(ids.orgA, { nome: 'Dindin Ninho Serv', estoqueMinimo: 5 });
    const r1 = await S.registrarMovimentoProduto(banco.pool, ids.orgA, {
      productId: prod, tipo: 'producao', quantidade: 10, usuarioId: ids.donoA,
    });
    assert.equal(r1.movimento.item_tipo, 'produto');
    assert.equal(r1.movimento.delta_base, 10);
    assert.equal(r1.saldo_unidades, 10);

    const r2 = await S.registrarMovimentoProduto(banco.pool, ids.orgA, {
      productId: prod, tipo: 'perda', quantidade: 3, motivo: 'Derreteu', usuarioId: ids.donoA,
    });
    assert.equal(r2.saldo_unidades, 7);

    const r3 = await S.registrarMovimentoProduto(banco.pool, ids.orgA, {
      productId: prod, tipo: 'ajuste', quantidade: 2, sentido: 'reducao', motivo: 'Contagem freezer', usuarioId: ids.donoA,
    });
    assert.equal(r3.saldo_unidades, 5);

    const r4 = await S.registrarMovimentoProduto(banco.pool, ids.orgA, {
      productId: prod, tipo: 'ajuste', quantidade: 1, sentido: 'acrescimo', motivo: 'Encontrado', usuarioId: ids.donoA,
    });
    assert.equal(r4.saldo_unidades, 6);

    // Perda acima do saldo sem permite_negativo: 409 e nada muda
    await assertErro(S.registrarMovimentoProduto(banco.pool, ids.orgA, {
      productId: prod, tipo: 'perda', quantidade: 10, usuarioId: ids.donoA,
    }), 409);
    assert.equal(await tx((c) => S.saldoDe(c, ids.orgA, 'produto', prod)), 6000n);
  });

  it('produção com baixar_insumos deduz ingredientes proporcionalmente e embalagem por unidade na mesma transação', async () => {
    const leitePo = await criarInsumo(ids.orgA, { nome: 'Leite Pó Prod', tipo: 'ingrediente', unidade: 'g', tamanho: 1000, preco: 2000 });
    const saquinho = await criarInsumo(ids.orgA, { nome: 'Saquinho Prod', tipo: 'embalagem', unidade: 'un', tamanho: 100, preco: 300 });
    await entrar(ids.orgA, leitePo, '1000', 'g');
    await entrar(ids.orgA, saquinho, '50', 'un');

    // Receita rende 20 dindins: 400 g de leite em pó + 1 saquinho por unidade
    const rec = await criarReceitaBanco(ids.orgA, {
      nome: 'Receita Dindin Prod',
      rendimento: '20',
      itens: [
        { ingredientId: leitePo, quantidade: '400', unidade: 'g' },
        { ingredientId: saquinho, quantidade: '1', unidade: 'un' },
      ],
    });
    const prod = await criarProdutoBanco(ids.orgA, { nome: 'Dindin com Receita Prod', receitaId: rec });

    // Produzir 10 dindins -> baixa 200 g de leite em pó (400 * 10 / 20) e 10 saquinhos (1 * 10, sem dividir por 20!)
    const res = await S.registrarMovimentoProduto(banco.pool, ids.orgA, {
      productId: prod, tipo: 'producao', quantidade: 10, baixarInsumos: true, usuarioId: ids.donoA,
    });
    assert.equal(res.saldo_unidades, 10);
    assert.equal(await saldoDe(ids.orgA, leitePo), 800000n);
    assert.equal(await saldoDe(ids.orgA, saquinho), 40000n);

    // Se faltar insumo na produção seguinte (pedir 50 dindins exige 50 saquinhos, só tem 40): 409 e rollback TOTAL!
    await assertErro(S.registrarMovimentoProduto(banco.pool, ids.orgA, {
      productId: prod, tipo: 'producao', quantidade: 50, baixarInsumos: true, usuarioId: ids.donoA,
    }), 409);
    assert.equal(await tx((c) => S.saldoDe(c, ids.orgA, 'produto', prod)), 10000n);
    assert.equal(await saldoDe(ids.orgA, leitePo), 800000n);
    assert.equal(await saldoDe(ids.orgA, saquinho), 40000n);
  });

  it('listarProdutosProntos marca estoque_baixo (saldo <= minimo quando minimo > 0), ignora inativos e isola lojas', async () => {
    const lojaProd = await criarOrganizacao(banco.pool, { nome: 'Loja Dindin', slug: 'loja-dindin' });
    const donaP = await criarUsuario(banco.pool, { org: lojaProd, email: 'dona@loja-dindin.test', papel: 'owner', nome: 'Dona Dindin' });
    const pBaixo = await criarProdutoBanco(lojaProd, { nome: 'Morango', estoqueMinimo: 5, precoCentavos: 600, preco99Centavos: 750 });
    const pOk = await criarProdutoBanco(lojaProd, { nome: 'Abacaxi', estoqueMinimo: 5 });
    const pSemMin = await criarProdutoBanco(lojaProd, { nome: 'Chocolate', estoqueMinimo: 0 });
    await criarProdutoBanco(lojaProd, { nome: 'Desativado', ativo: false });

    await S.registrarMovimentoProduto(banco.pool, lojaProd, { productId: pBaixo, tipo: 'producao', quantidade: 5, usuarioId: donaP });
    await S.registrarMovimentoProduto(banco.pool, lojaProd, { productId: pOk, tipo: 'producao', quantidade: 6, usuarioId: donaP });

    const lista = await S.listarProdutosProntos(banco.pool, lojaProd);
    assert.equal(lista.total, 3);
    assert.deepEqual(lista.items.map((p) => p.nome), ['Abacaxi', 'Chocolate', 'Morango']);
    const porId = new Map(lista.items.map((p) => [p.id, p]));
    assert.equal(porId.get(pBaixo).saldo_unidades, 5);
    assert.equal(porId.get(pBaixo).estoque_baixo, true, 'saldo igual ao mínimo marca estoque_baixo');
    assert.equal(porId.get(pBaixo).preco_99food_centavos, 750);
    assert.equal(porId.get(pOk).estoque_baixo, false);
    assert.equal(porId.get(pSemMin).estoque_baixo, false);

    // Outra loja não vê e não altera (404)
    const listaB = await S.listarProdutosProntos(banco.pool, ids.orgB);
    assert.equal(listaB.items.some((p) => p.id === pBaixo), false);
    await assertErro(S.registrarMovimentoProduto(banco.pool, ids.orgB, {
      productId: pBaixo, tipo: 'producao', quantidade: 1, usuarioId: ids.donoB,
    }), 404);
    await assertErro(S.atualizarMinimoProduto(banco.pool, ids.orgB, pBaixo, 10, ids.donoB), 404);
  });

  it('atualizarMinimoProduto atualiza mínimo e valida faixa 0..100000', async () => {
    const prod = await criarProdutoBanco(ids.orgA, { nome: 'Dindin Minimo', estoqueMinimo: 0 });
    const ok = await S.atualizarMinimoProduto(banco.pool, ids.orgA, prod, 12, ids.donoA);
    assert.deepEqual(ok, { id: prod, estoque_minimo: 12 });
    await assertErro(S.atualizarMinimoProduto(banco.pool, ids.orgA, prod, -1, ids.donoA), 400);
    await assertErro(S.atualizarMinimoProduto(banco.pool, ids.orgA, prod, 1.5, ids.donoA), 400);
    await assertErro(S.atualizarMinimoProduto(banco.pool, ids.orgA, prod, 100001, ids.donoA), 400);
  });
});
