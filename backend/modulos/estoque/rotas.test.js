'use strict';
/**
 * Testes HTTP de /api/estoque contra o Postgres descartável (npm test). Passam pela aplicação
 * completa (criarApp), então também provam que o módulo é montado sozinho.
 * Cobrem papéis (staff lê, só gestão grava, só owner muda a configuração), isolamento entre
 * lojas, campos de sistema recusados, validação de quantidade e unidade, saldo negativo,
 * paginação com teto e o formato da resposta.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { criarApp } = require('../../index');
const { emitirAccess } = require('../../utils/tokens');
const {
  LIMITE_ALTO,
  criarBanco,
  subir,
  chamar,
  criarOrganizacao,
  criarUsuario,
} = require('../../tests/tenant/ambiente');

const ids = {};
let banco;
let base;
let fechar;

const CAMPOS_MOVIMENTO = [
  'id', 'item_tipo', 'item_id', 'tipo', 'delta_base', 'origem_tipo', 'origem_id',
  'estorna_id', 'motivo', 'criado_por', 'created_at',
].sort();

const CAMPOS_SALDO = ['abaixo_do_minimo', 'estoque_minimo_base', 'id', 'nome', 'saldo_base', 'unidade_base'].sort();
const CAMPOS_PRODUTO_PRONTO = [
  'categoria', 'estoque_baixo', 'estoque_minimo', 'foto', 'id', 'minutos_unidade', 'nome',
  'preco_99food_centavos', 'preco_centavos', 'recipe_id', 'saldo_unidades', 'validade_dias', 'lotes',
].sort();

function cookieDe(id) {
  return { ladoces_access: emitirAccess({ id }) };
}

function manual(cookies, corpo) {
  return chamar(base, 'POST', '/api/estoque/movimentos', { cookies, corpo });
}

function saldos(cookies, query = '') {
  return chamar(base, 'GET', `/api/estoque/saldos${query}`, { cookies });
}

function movimentos(cookies, query = '') {
  return chamar(base, 'GET', `/api/estoque/movimentos${query}`, { cookies });
}

function configurar(cookies, corpo) {
  return chamar(base, 'PUT', '/api/estoque/configuracao', { cookies, corpo });
}

function produtosProntos(cookies) {
  return chamar(base, 'GET', '/api/estoque/produtos', { cookies });
}

function movimentarProduto(cookies, corpo) {
  return chamar(base, 'POST', '/api/estoque/produtos/movimentos', { cookies, corpo });
}

function atualizarMinimo(cookies, id, corpo) {
  return chamar(base, 'PATCH', `/api/estoque/produtos/${id}/minimo`, { cookies, corpo });
}

async function criarInsumo(org, { nome, unidade = 'g', tamanho = 1000, minimo = 0, preco = 1000, tipo = 'ingrediente' }) {
  const { rows } = await banco.pool.query(
    `INSERT INTO ingredients
       (organization_id, nome, tipo, unidade_base, tamanho_embalagem_base, preco_embalagem_centavos, estoque_minimo_base)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [org, nome, tipo, unidade, tamanho, preco, minimo]
  );
  return Number(rows[0].id);
}

async function criarProdutoBanco(org, { nome, receitaId = null, precoCentavos = 600, estoqueMinimo = 0 }) {
  const { rows } = await banco.pool.query(
    `INSERT INTO products (organization_id, nome, receita_id, preco_centavos, estoque_minimo)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [org, nome, receitaId, precoCentavos, estoqueMinimo]
  );
  return Number(rows[0].id);
}

async function criarReceitaBanco(org, { nome, rendimento = '10', itens = [] }) {
  const { rows } = await banco.pool.query(
    `INSERT INTO recipes (organization_id, nome, rendimento_unidades, categoria)
     VALUES ($1, $2, $3, 'Dindin Gourmet') RETURNING id`,
    [org, nome, rendimento]
  );
  const receitaId = Number(rows[0].id);
  for (const it of itens) {
    await banco.pool.query(
      `INSERT INTO recipe_items (organization_id, recipe_id, ingredient_id, quantidade, unidade, perda_percentual)
       VALUES ($1, $2, $3, $4, $5, '0')`,
      [org, receitaId, it.ingredientId, it.quantidade, it.unidade]
    );
  }
  return receitaId;
}

async function contarMovimentos(org) {
  const { rows } = await banco.pool.query('SELECT count(*)::int AS n FROM stock_movements WHERE organization_id = $1', [org]);
  return rows[0].n;
}

/** Saldo em unidade base de um item, lido pela API (lista de saldos da própria loja). */
async function saldoApi(cookies, itemId) {
  const r = await saldos(cookies, '?limit=100');
  return r.json.items.find((i) => i.id === itemId).saldo_base;
}

describe('estoque: /api/estoque', () => {
  before(async () => {
    banco = await criarBanco('estoque_rotas');
    const { pool } = banco;
    ids.orgA = await criarOrganizacao(pool, { nome: 'Doces A', slug: 'doces-a' });
    ids.orgB = await criarOrganizacao(pool, { nome: 'Doces B', slug: 'doces-b' });
    ids.donaA = await criarUsuario(pool, { org: ids.orgA, email: 'dona@doces-a.test', papel: 'owner', nome: 'Dona A' });
    ids.gerenteA = await criarUsuario(pool, { org: ids.orgA, email: 'gerente@doces-a.test', papel: 'manager', nome: 'Gerente A' });
    ids.atendenteA = await criarUsuario(pool, { org: ids.orgA, email: 'atendente@doces-a.test', papel: 'staff', nome: 'Atendente A' });
    ids.donoB = await criarUsuario(pool, { org: ids.orgB, email: 'dono@doces-b.test', papel: 'owner', nome: 'Dono B' });
    ids.insumoA = await criarInsumo(ids.orgA, { nome: 'Farinha A', minimo: 5000 });
    ids.insumoB = await criarInsumo(ids.orgB, { nome: 'Farinha B' });

    const app = criarApp({ pool, limites: LIMITE_ALTO });
    ({ base, fechar } = await subir(app));
    // Saldo inicial de 10 g pela própria API (o servidor precisa estar no ar).
    await manual(cookieDe(ids.donaA), { item_id: ids.insumoA, tipo: 'entrada', quantidade: '10', unidade: 'g' });
  });

  after(async () => {
    if (fechar) await fechar();
    if (banco) await banco.derrubar();
  });

  describe('leitura e papéis', () => {
    it('sem login, a leitura dos saldos responde 401', async () => {
      const r = await saldos({});
      assert.equal(r.status, 401);
    });

    it('staff lê os saldos da própria loja (200), com o formato esperado', async () => {
      const r = await saldos(cookieDe(ids.atendenteA));
      assert.equal(r.status, 200);
      assert.equal(r.json.total, 1);
      assert.deepEqual(Object.keys(r.json.items[0]).sort(), CAMPOS_SALDO);
      assert.equal(r.texto.includes('organization_id'), false);
    });

    it('a loja A não vê o insumo da loja B nos saldos', async () => {
      const r = await saldos(cookieDe(ids.donaA));
      assert.equal(r.json.items.some((i) => i.id === ids.insumoB), false);
    });

    it('staff lê o extrato (200) e o extrato tem só o formato público do movimento', async () => {
      const r = await movimentos(cookieDe(ids.atendenteA), `?item_id=${ids.insumoA}`);
      assert.equal(r.status, 200);
      assert.equal(r.json.total, 1);
      assert.deepEqual(Object.keys(r.json.items[0]).sort(), CAMPOS_MOVIMENTO);
      assert.equal(r.json.items[0].delta_base, 10);
    });

    it('extrato de outra loja não aparece (isolamento): loja B não vê o movimento da A', async () => {
      const r = await movimentos(cookieDe(ids.donoB), `?item_id=${ids.insumoA}`);
      assert.equal(r.status, 200);
      assert.equal(r.json.total, 0);
    });

    it('item_id inválido no extrato dá 400 (texto, decimal e lista)', async () => {
      assert.equal((await movimentos(cookieDe(ids.donaA), '?item_id=abc')).status, 400);
      assert.equal((await movimentos(cookieDe(ids.donaA), '?item_id=1.5')).status, 400);
      assert.equal((await movimentos(cookieDe(ids.donaA), '?item_id=1&item_id=2')).status, 400);
    });

    it('paginação do extrato: limit acima de 100 vira 100, limit 0 dá 400, page 2 anda', async () => {
      // Dois movimentos extras para a página 2 existir.
      await manual(cookieDe(ids.donaA), { item_id: ids.insumoA, tipo: 'entrada', quantidade: '1', unidade: 'g' });
      await manual(cookieDe(ids.donaA), { item_id: ids.insumoA, tipo: 'entrada', quantidade: '1', unidade: 'g' });
      const grande = await movimentos(cookieDe(ids.donaA), '?limit=500');
      assert.equal(grande.json.limit, 100);
      assert.equal((await movimentos(cookieDe(ids.donaA), '?limit=0')).status, 400);
      const primeira = await movimentos(cookieDe(ids.donaA), '?limit=1&page=1');
      const segunda = await movimentos(cookieDe(ids.donaA), '?limit=1&page=2');
      assert.equal(primeira.json.items.length, 1);
      assert.notEqual(primeira.json.items[0].id, segunda.json.items[0].id);
    });

    it('filtro abaixo_do_minimo: 10 g com mínimo de 5 kg aparece como alerta; filtro inválido dá 400', async () => {
      const alerta = await saldos(cookieDe(ids.donaA), '?abaixo_do_minimo=true');
      assert.equal(alerta.json.items.length, 1);
      assert.equal(alerta.json.items[0].abaixo_do_minimo, true);
      assert.equal(alerta.json.items[0].estoque_minimo_base, 5000);
      assert.equal((await saldos(cookieDe(ids.donaA), '?abaixo_do_minimo=talvez')).status, 400);
    });
  });

  describe('lançamento manual (POST /movimentos)', () => {
    it('sem login, o lançamento responde 401', async () => {
      const r = await manual({}, { item_id: ids.insumoA, tipo: 'entrada', quantidade: '1', unidade: 'g' });
      assert.equal(r.status, 401);
    });

    it('staff não lança movimento (403) e nada é gravado', async () => {
      const antes = await contarMovimentos(ids.orgA);
      const r = await manual(cookieDe(ids.atendenteA), { item_id: ids.insumoA, tipo: 'entrada', quantidade: '1', unidade: 'g' });
      assert.equal(r.status, 403);
      assert.equal(await contarMovimentos(ids.orgA), antes);
    });

    it('gerente lança entrada com vírgula (201): delta positivo, saldo sobe 2,5 kg', async () => {
      const antes = await saldoApi(cookieDe(ids.donaA), ids.insumoA);
      const r = await manual(cookieDe(ids.gerenteA), { item_id: ids.insumoA, tipo: 'entrada', quantidade: '2,5', unidade: 'kg' });
      assert.equal(r.status, 201);
      assert.equal(r.json.tipo, 'entrada');
      assert.equal(r.json.delta_base, 2500);
      assert.equal(r.json.criado_por, ids.gerenteA);
      assert.equal(await saldoApi(cookieDe(ids.donaA), ids.insumoA), antes + 2500);
    });

    it('vírgula e ponto decimal dão o mesmo valor: 1,5 e 1.5 são 1,5 g', async () => {
      const virgula = await manual(cookieDe(ids.donaA), { item_id: ids.insumoA, tipo: 'entrada', quantidade: '1,5', unidade: 'g' });
      const ponto = await manual(cookieDe(ids.donaA), { item_id: ids.insumoA, tipo: 'entrada', quantidade: '1.5', unidade: 'g' });
      assert.equal(virgula.json.delta_base, 1.5);
      assert.equal(ponto.json.delta_base, 1.5);
    });

    it('campo de sistema no corpo (delta, delta_milesimos, origem, estorno, criado_por) é recusado com 400 e nada é gravado', async () => {
      const antes = await contarMovimentos(ids.orgA);
      for (const campo of ['delta', 'delta_milesimos', 'origem_tipo', 'origem_id', 'estorna_id', 'criado_por', 'organization_id']) {
        const r = await manual(cookieDe(ids.donaA), { item_id: ids.insumoA, tipo: 'entrada', quantidade: '1', unidade: 'g', [campo]: 999999 });
        assert.equal(r.status, 400, `campo ${campo} deveria ser recusado`);
      }
      assert.equal(await contarMovimentos(ids.orgA), antes);
    });

    it('tipos de sistema (consumo, venda, producao, estorno) não entram pela tela: 400', async () => {
      for (const tipo of ['consumo', 'venda', 'producao', 'estorno', 'inventado']) {
        const r = await manual(cookieDe(ids.donaA), { item_id: ids.insumoA, tipo, quantidade: '1', unidade: 'g' });
        assert.equal(r.status, 400, `tipo ${tipo} deveria ser recusado`);
      }
    });

    it('ajuste sem motivo dá 400; ajuste sem sentido dá 400; com motivo e sentido dá 201', async () => {
      const base0 = { item_id: ids.insumoA, tipo: 'ajuste', quantidade: '1', unidade: 'g' };
      assert.equal((await manual(cookieDe(ids.donaA), { ...base0, sentido: 'acrescimo' })).status, 400);
      assert.equal((await manual(cookieDe(ids.donaA), { ...base0, motivo: 'Contagem' })).status, 400);
      const ok = await manual(cookieDe(ids.donaA), { ...base0, sentido: 'reducao', motivo: 'Quebra de embalagem' });
      assert.equal(ok.status, 201);
      assert.equal(ok.json.delta_base, -1);
      assert.equal(ok.json.motivo, 'Quebra de embalagem');
    });

    it('perda acima do saldo responde 409 (saldo negativo não permitido)', async () => {
      const r = await manual(cookieDe(ids.donaA), { item_id: ids.insumoA, tipo: 'perda', quantidade: '99999', unidade: 'kg' });
      assert.equal(r.status, 409);
      assert.equal(r.json.error, 'Estoque insuficiente para esta baixa.');
    });

    it('perda dentro do saldo (201) sai com delta negativo', async () => {
      const antes = await saldoApi(cookieDe(ids.donaA), ids.insumoA);
      const r = await manual(cookieDe(ids.donaA), { item_id: ids.insumoA, tipo: 'perda', quantidade: '0,5', unidade: 'g' });
      assert.equal(r.status, 201);
      assert.equal(r.json.delta_base, -0.5);
      assert.equal(await saldoApi(cookieDe(ids.donaA), ids.insumoA), antes - 0.5);
    });

    it('item de outra loja responde 404 e nada é gravado para a loja B', async () => {
      const antesB = await contarMovimentos(ids.orgB);
      const r = await manual(cookieDe(ids.donaA), { item_id: ids.insumoB, tipo: 'entrada', quantidade: '1', unidade: 'g' });
      assert.equal(r.status, 404);
      assert.equal(await contarMovimentos(ids.orgB), antesB);
    });

    it('item_id ausente, zero, decimal ou corpo que não é objeto dá 400', async () => {
      assert.equal((await manual(cookieDe(ids.donaA), { tipo: 'entrada', quantidade: '1', unidade: 'g' })).status, 400);
      assert.equal((await manual(cookieDe(ids.donaA), { item_id: 0, tipo: 'entrada', quantidade: '1', unidade: 'g' })).status, 400);
      assert.equal((await manual(cookieDe(ids.donaA), { item_id: '1.5', tipo: 'entrada', quantidade: '1', unidade: 'g' })).status, 400);
      assert.equal((await manual(cookieDe(ids.donaA), [1, 2])).status, 400);
    });

    it('quantidade zero, negativa, com milhar ou com 4 casas dá 400', async () => {
      const base0 = { item_id: ids.insumoA, tipo: 'entrada' };
      for (const quantidade of ['0', '-1', '1.000,5', '0,0000001']) {
        const unidade = quantidade === '0,0000001' ? 'kg' : 'g';
        const r = await manual(cookieDe(ids.donaA), { ...base0, quantidade, unidade });
        assert.equal(r.status, 400, `quantidade ${quantidade} deveria ser recusada`);
      }
    });

    it('unidade incompatível (un em insumo de g), desconhecida (mg) ou ausente dá 400', async () => {
      const base0 = { item_id: ids.insumoA, tipo: 'entrada', quantidade: '1' };
      assert.equal((await manual(cookieDe(ids.donaA), { ...base0, unidade: 'un' })).status, 400);
      assert.equal((await manual(cookieDe(ids.donaA), { ...base0, unidade: 'mg' })).status, 400);
      assert.equal((await manual(cookieDe(ids.donaA), { ...base0 })).status, 400);
    });
  });

  describe('configuração de saldo negativo (PUT /configuracao)', () => {
    it('staff e gerente não mudam a configuração (403)', async () => {
      assert.equal((await configurar(cookieDe(ids.atendenteA), { permite_negativo: true })).status, 403);
      assert.equal((await configurar(cookieDe(ids.gerenteA), { permite_negativo: true })).status, 403);
    });

    it('valor que não é booleano dá 400 e o owner recebe 200 ao ligar', async () => {
      assert.equal((await configurar(cookieDe(ids.donaA), { permite_negativo: 'sim' })).status, 400);
      const r = await configurar(cookieDe(ids.donaA), { permite_negativo: true });
      assert.equal(r.status, 200);
      assert.deepEqual(r.json, { permite_negativo: true });
      const lida = await chamar(base, 'GET', '/api/estoque/configuracao', { cookies: cookieDe(ids.gerenteA) });
      assert.deepEqual(lida.json, { permite_negativo: true });
      assert.equal((await chamar(base, 'GET', '/api/estoque/configuracao', { cookies: cookieDe(ids.atendenteA) })).status, 403);
    });

    it('com saldo negativo ligado, a perda acima do saldo passa (201) e o saldo fica negativo', async () => {
      const r = await manual(cookieDe(ids.donaA), { item_id: ids.insumoA, tipo: 'perda', quantidade: '99999', unidade: 'kg' });
      assert.equal(r.status, 201);
      assert.ok((await saldoApi(cookieDe(ids.donaA), ids.insumoA)) < 0);
    });

    it('o owner desliga de novo e a perda acima do saldo volta a ser recusada', async () => {
      assert.equal((await configurar(cookieDe(ids.donaA), { permite_negativo: false })).status, 200);
      const r = await manual(cookieDe(ids.donaA), { item_id: ids.insumoA, tipo: 'perda', quantidade: '1', unidade: 'kg' });
      assert.equal(r.status, 409);
    });
  });

  describe('entrada com lançamento no financeiro (POST /movimentos)', () => {
    it('entrada com registrar_financeiro=true grava gasto em gastos_extras e devolve gasto_registrado', async () => {
      const ute = await criarInsumo(ids.orgA, {
        nome: 'Espátula Silicone', tipo: 'utensilio', unidade: 'un', tamanho: 1, preco: 2500,
      });
      const r = await manual(cookieDe(ids.gerenteA), {
        item_id: ute,
        tipo: 'entrada',
        quantidade: '2',
        unidade: 'un',
        registrar_financeiro: true,
        data_compra: '2026-04-12',
      });
      assert.equal(r.status, 201, r.texto);
      assert.equal(r.json.delta_base, 2);
      assert.ok(r.json.gasto_registrado);
      assert.equal(r.json.gasto_registrado.valor_centavos, 5000);
      assert.equal(r.json.gasto_registrado.categoria, 'Utensílios');
      assert.equal(r.json.gasto_registrado.data, '2026-04-12');
      assert.equal(r.json.gasto_registrado.descricao, 'Reposição: Espátula Silicone');
      assert.equal(r.json.gasto_registrado.origem_tipo, 'estoque_movimento');
      assert.equal(r.json.gasto_registrado.origem_id, r.json.id);

      const { rows } = await banco.pool.query(
        'SELECT valor_centavos, categoria FROM gastos_extras WHERE id = $1 AND organization_id = $2',
        [r.json.gasto_registrado.id, ids.orgA]
      );
      assert.equal(rows.length, 1);
      assert.equal(Number(rows[0].valor_centavos), 5000);
      assert.equal(rows[0].categoria, 'Utensílios');
    });

    it('entrada com valor_centavos explícito usa o valor informado; valor ou data inválidos dão 400', async () => {
      const r = await manual(cookieDe(ids.donaA), {
        item_id: ids.insumoA,
        tipo: 'entrada',
        quantidade: '500',
        unidade: 'g',
        registrar_financeiro: true,
        valor_centavos: 1850,
      });
      assert.equal(r.status, 201, r.texto);
      assert.equal(r.json.gasto_registrado.valor_centavos, 1850);
      assert.equal(r.json.gasto_registrado.categoria, 'Insumos');

      const ruimValor = await manual(cookieDe(ids.donaA), {
        item_id: ids.insumoA,
        tipo: 'entrada',
        quantidade: '100',
        unidade: 'g',
        registrar_financeiro: true,
        valor_centavos: -10,
      });
      assert.equal(ruimValor.status, 400);

      const ruimData = await manual(cookieDe(ids.donaA), {
        item_id: ids.insumoA,
        tipo: 'entrada',
        quantidade: '100',
        unidade: 'g',
        registrar_financeiro: true,
        data_compra: '2026-02-30',
      });
      assert.equal(ruimData.status, 400);
    });
  });

  describe('estoque de produtos prontos (/api/estoque/produtos)', () => {
    let prodA;
    let prodReceitaA;
    let prodB;
    let acucarA;
    let saquinhoA;

    before(async () => {
      acucarA = await criarInsumo(ids.orgA, { nome: 'Açúcar Dindin', unidade: 'g', tamanho: 1000, preco: 400 });
      saquinhoA = await criarInsumo(ids.orgA, { nome: 'Saquinho Dindin', tipo: 'embalagem', unidade: 'un', tamanho: 100, preco: 250 });
      await manual(cookieDe(ids.donaA), { item_id: acucarA, tipo: 'entrada', quantidade: '1000', unidade: 'g' });
      await manual(cookieDe(ids.donaA), { item_id: saquinhoA, tipo: 'entrada', quantidade: '100', unidade: 'un' });
      const rec = await criarReceitaBanco(ids.orgA, {
        nome: 'Dindin Ninho Rec',
        rendimento: '10',
        itens: [
          { ingredientId: acucarA, quantidade: '200', unidade: 'g' },
          { ingredientId: saquinhoA, quantidade: '1', unidade: 'un' },
        ],
      });
      prodA = await criarProdutoBanco(ids.orgA, { nome: 'Dindin Morango', precoCentavos: 600, estoqueMinimo: 4 });
      prodReceitaA = await criarProdutoBanco(ids.orgA, { nome: 'Dindin Ninho', receitaId: rec, precoCentavos: 700, estoqueMinimo: 0 });
      prodB = await criarProdutoBanco(ids.orgB, { nome: 'Dindin Loja B', precoCentavos: 600 });
    });

    it('sem login responde 401 nas rotas de produtos prontos', async () => {
      assert.equal((await produtosProntos({})).status, 401);
      assert.equal((await movimentarProduto({}, { product_id: prodA, tipo: 'producao', quantidade: 1 })).status, 401);
      assert.equal((await atualizarMinimo({}, prodA, { estoque_minimo: 5 })).status, 401);
    });

    it('produção com data e validade: mostra os lotes e a saída consome o que vence primeiro', async () => {
      const id = await criarProdutoBanco(ids.orgA, { nome: 'Dindin com validade' });
      const cookies = cookieDe(ids.donaA);
      const produzir = (quantidade, extra) => movimentarProduto(cookies, { product_id: id, tipo: 'producao', quantidade, ...extra });
      const ver = async () => (await produtosProntos(cookies)).json.items.find((p) => p.id === id);

      assert.equal((await produzir(4, {})).status, 201); // sem data, como as antigas
      assert.equal((await produzir(10, { fabricado_em: '2026-01-10', validade_dias: 45 })).status, 201);
      assert.equal((await produzir(5, { fabricado_em: '2026-01-20', validade_dias: 45 })).status, 201);
      const p = await ver();
      assert.equal(p.validade_dias, 45);
      assert.deepEqual(p.lotes, [
        { quantidade: 10, fabricado_em: '2026-01-10', validade_em: '2026-02-24' },
        { quantidade: 5, fabricado_em: '2026-01-20', validade_em: '2026-03-06' },
      ]);

      assert.equal((await movimentarProduto(cookies, { product_id: id, tipo: 'perda', quantidade: 12 })).status, 201);
      assert.deepEqual((await ver()).lotes.map((l) => l.quantidade), [2, 5]);

      for (const ruim of [
        { fabricado_em: '2026-02-30', validade_dias: 45 },
        { fabricado_em: '2999-01-01', validade_dias: 45 },
        { fabricado_em: '2026-01-10', validade_dias: 0 },
        { fabricado_em: '2026-01-10' },
        { validade_dias: 45 },
      ]) assert.equal((await produzir(1, ruim)).status, 400, JSON.stringify(ruim));
    });

    it('staff lê GET /produtos (200, formato exato, sem organization_id), mas só ajuste, perda e mínimo dão 403', async () => {
      const lista = await produtosProntos(cookieDe(ids.atendenteA));
      assert.equal(lista.status, 200, lista.texto);
      assert.equal(lista.texto.includes('organization_id'), false);
      const item = lista.json.items.find((p) => p.id === prodA);
      assert.ok(item);
      assert.deepEqual(Object.keys(item).sort(), CAMPOS_PRODUTO_PRONTO);
      assert.equal(item.saldo_unidades, 0);
      assert.equal(item.estoque_baixo, true);

      const ajuste = await movimentarProduto(cookieDe(ids.atendenteA), { product_id: prodA, tipo: 'ajuste', quantidade: 5, sentido: 'entrada', motivo: 'contagem' });
      assert.equal(ajuste.status, 403);
      const perda = await movimentarProduto(cookieDe(ids.atendenteA), { product_id: prodA, tipo: 'perda', quantidade: 1, motivo: 'caiu' });
      assert.equal(perda.status, 403);
      const min = await atualizarMinimo(cookieDe(ids.atendenteA), prodA, { estoque_minimo: 2 });
      assert.equal(min.status, 403);
    });

    it('staff lança produção de dindin (201) e o saldo sobe', async () => {
      const novo = await criarProdutoBanco(ids.orgA, { nome: 'Dindin Staff', precoCentavos: 600, estoqueMinimo: 0 });
      const mov = await movimentarProduto(cookieDe(ids.atendenteA), { product_id: novo, tipo: 'producao', quantidade: 3 });
      assert.equal(mov.status, 201, mov.texto);
      assert.equal(mov.json.saldo_unidades, 3);
    });

    it('gerente produz dindin sem baixar insumos, registra perda e ajuste, e filtro item_tipo=produto funciona no extrato', async () => {
      const prod = await movimentarProduto(cookieDe(ids.gerenteA), {
        product_id: prodA, tipo: 'producao', quantidade: 10,
      });
      assert.equal(prod.status, 201, prod.texto);
      assert.equal(prod.json.saldo_unidades, 10);
      assert.equal(prod.json.movimento.item_tipo, 'produto');

      const perda = await movimentarProduto(cookieDe(ids.gerenteA), {
        product_id: prodA, tipo: 'perda', quantidade: 2, motivo: 'Embalagem furou',
      });
      assert.equal(perda.status, 201, perda.texto);
      assert.equal(perda.json.saldo_unidades, 8);

      const ajuste = await movimentarProduto(cookieDe(ids.donaA), {
        product_id: prodA, tipo: 'ajuste', quantidade: 1, sentido: 'reducao', motivo: 'Contagem diária',
      });
      assert.equal(ajuste.status, 201, ajuste.texto);
      assert.equal(ajuste.json.saldo_unidades, 7);

      const extrato = await movimentos(cookieDe(ids.donaA), `?item_tipo=produto&item_id=${prodA}`);
      assert.equal(extrato.status, 200);
      assert.equal(extrato.json.total, 3);
      assert.equal(extrato.json.items.every((m) => m.item_tipo === 'produto' && m.item_id === prodA), true);
      assert.equal((await movimentos(cookieDe(ids.donaA), '?item_tipo=invalido')).status, 400);
    });

    it('produção com baixar_insumos=true baixa ingrediente proporcional e embalagem por unidade', async () => {
      const r = await movimentarProduto(cookieDe(ids.donaA), {
        product_id: prodReceitaA, tipo: 'producao', quantidade: 5, baixar_insumos: true,
      });
      assert.equal(r.status, 201, r.texto);
      assert.equal(r.json.saldo_unidades, 5);
      // 200 g / 10 * 5 = 100 g -> 1000 - 100 = 900 g
      assert.equal(await saldoApi(cookieDe(ids.donaA), acucarA), 900);
      // 1 saquinho * 5 = 5 un -> 100 - 5 = 95 un
      assert.equal(await saldoApi(cookieDe(ids.donaA), saquinhoA), 95);
    });

    it('validações: campos proibidos, ajuste sem motivo/sentido, perda acima do saldo (409) e mínimo inválido (400)', async () => {
      assert.equal((await movimentarProduto(cookieDe(ids.donaA), {
        product_id: prodA, tipo: 'producao', quantidade: 1, delta_milesimos: 1000,
      })).status, 400);
      assert.equal((await movimentarProduto(cookieDe(ids.donaA), {
        product_id: prodA, tipo: 'ajuste', quantidade: 1, sentido: 'reducao',
      })).status, 400);
      assert.equal((await movimentarProduto(cookieDe(ids.donaA), {
        product_id: prodA, tipo: 'perda', quantidade: 999,
      })).status, 409);
      assert.equal((await atualizarMinimo(cookieDe(ids.donaA), 'abc', { estoque_minimo: 5 })).status, 400);
      assert.equal((await atualizarMinimo(cookieDe(ids.donaA), prodA, { estoque_minimo: -1 })).status, 400);

      const okMin = await atualizarMinimo(cookieDe(ids.gerenteA), prodA, { estoque_minimo: 10 });
      assert.equal(okMin.status, 200, okMin.texto);
      assert.deepEqual(okMin.json, { id: prodA, estoque_minimo: 10 });
      const lista = await produtosProntos(cookieDe(ids.donaA));
      const p = lista.json.items.find((i) => i.id === prodA);
      assert.equal(p.estoque_minimo, 10);
      assert.equal(p.estoque_baixo, true);
    });

    it('isolamento entre lojas: loja B não vê produto da A e recebe 404 ao movimentar ou mudar mínimo', async () => {
      const listaB = await produtosProntos(cookieDe(ids.donoB));
      assert.equal(listaB.status, 200);
      assert.equal(listaB.json.items.some((p) => p.id === prodA), false);
      assert.equal(listaB.json.items.some((p) => p.id === prodB), true);

      assert.equal((await movimentarProduto(cookieDe(ids.donoB), {
        product_id: prodA, tipo: 'producao', quantidade: 1,
      })).status, 404);
      assert.equal((await atualizarMinimo(cookieDe(ids.donoB), prodA, { estoque_minimo: 2 })).status, 404);
    });
  });
});
