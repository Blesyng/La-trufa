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

async function criarInsumo(org, { nome, unidade = 'g', tamanho = 1000, minimo = 0 }) {
  const { rows } = await banco.pool.query(
    `INSERT INTO ingredients
       (organization_id, nome, unidade_base, tamanho_embalagem_base, preco_embalagem_centavos, estoque_minimo_base)
     VALUES ($1, $2, $3, $4, 1000, $5) RETURNING id`,
    [org, nome, unidade, tamanho, minimo]
  );
  return Number(rows[0].id);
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
});
