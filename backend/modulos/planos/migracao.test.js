'use strict';
/**
 * Migração 0002_planos: semeadura dos 4 planos, idempotência do runner e constraints do banco.
 * Usa banco próprio (criarBanco), que já roda todas as migrações.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { criarBanco, criarOrganizacao } = require('../../tests/tenant/ambiente');
const { migrar } = require('../../db/migrate');
const { RECURSOS } = require('../../utils/planFeatures');

let banco;
let orgA;
let orgB;

describe('migração 0002_planos', () => {
  before(async () => {
    banco = await criarBanco('planos_mig');
    orgA = await criarOrganizacao(banco.pool, { nome: 'Doces A', slug: 'doces-a-mig' });
    orgB = await criarOrganizacao(banco.pool, { nome: 'Doces B', slug: 'doces-b-mig' });
  });

  after(async () => {
    if (banco) await banco.derrubar();
  });

  it('semeia exatamente os 4 planos do La-Doces', async () => {
    const { rows } = await banco.pool.query('SELECT codigo FROM plans ORDER BY codigo');
    assert.deepEqual(rows.map((r) => r.codigo), ['essencial', 'gratis', 'loja', 'pro']);
  });

  it('preços são inteiros em centavos (coluna integer, valores exatos)', async () => {
    const { rows } = await banco.pool.query(
      'SELECT codigo, preco_centavos, pg_typeof(preco_centavos)::text AS tipo FROM plans ORDER BY codigo'
    );
    const precos = Object.fromEntries(rows.map((r) => [r.codigo, r.preco_centavos]));
    assert.deepEqual(precos, { essencial: 2900, gratis: 0, loja: 6900, pro: 12900 });
    assert.ok(rows.every((r) => r.tipo === 'integer'));
  });

  it('plano Grátis: limite de 6 receitas e sem loja online', async () => {
    const { rows } = await banco.pool.query("SELECT limites, recursos FROM plans WHERE codigo = 'gratis'");
    assert.deepEqual(rows[0].limites, { receitas: 6 });
    assert.ok(!rows[0].recursos.includes('loja_online'));
  });

  it('todo recurso semeado pertence à lista fechada de utils/planFeatures.js', async () => {
    const { rows } = await banco.pool.query('SELECT codigo, recursos FROM plans');
    for (const plano of rows) {
      for (const recurso of plano.recursos) {
        assert.ok(RECURSOS.includes(recurso), `recurso fora da lista em ${plano.codigo}: ${recurso}`);
      }
    }
  });

  it('segunda execução do runner não aplica nada e não duplica planos', async () => {
    const segunda = await migrar(banco.pool);
    assert.deepEqual(segunda.aplicadas, []);
    const { rows } = await banco.pool.query('SELECT count(*)::int AS n FROM plans');
    assert.equal(rows[0].n, 4);
  });

  it('código de plano duplicado é recusado pelo banco', async () => {
    await assert.rejects(
      banco.pool.query("INSERT INTO plans (codigo, nome, preco_centavos) VALUES ('gratis', 'Outro', 0)"),
      (erro) => erro.code === '23505'
    );
  });

  it('recurso fora da lista fechada é recusado pelo banco', async () => {
    await assert.rejects(
      banco.pool.query(
        "INSERT INTO plans (codigo, nome, preco_centavos, recursos) VALUES ('teste_x', 'X', 0, '{inventado}')"
      ),
      (erro) => erro.code === '23514'
    );
  });

  it('preço negativo é recusado pelo banco', async () => {
    await assert.rejects(
      banco.pool.query("INSERT INTO plans (codigo, nome, preco_centavos) VALUES ('teste_neg', 'N', -1)"),
      (erro) => erro.code === '23514'
    );
  });

  it('status fora de trial/ativa/inadimplente/cancelada é recusado', async () => {
    const planoId = (await banco.pool.query("SELECT id FROM plans WHERE codigo = 'loja'")).rows[0].id;
    await assert.rejects(
      banco.pool.query(
        "INSERT INTO subscriptions (organization_id, plan_id, status) VALUES ($1, $2, 'gratuita')",
        [orgA, planoId]
      ),
      (erro) => erro.code === '23514'
    );
  });

  it('trial sem data de fim é recusado pelo banco', async () => {
    const planoId = (await banco.pool.query("SELECT id FROM plans WHERE codigo = 'loja'")).rows[0].id;
    await assert.rejects(
      banco.pool.query(
        "INSERT INTO subscriptions (organization_id, plan_id, status) VALUES ($1, $2, 'trial')",
        [orgA, planoId]
      ),
      (erro) => erro.code === '23514'
    );
  });

  it('índice parcial: segunda assinatura vigente da mesma loja é recusada', async () => {
    const planoId = (await banco.pool.query("SELECT id FROM plans WHERE codigo = 'gratis'")).rows[0].id;
    await banco.pool.query(
      "INSERT INTO subscriptions (organization_id, plan_id, status) VALUES ($1, $2, 'ativa')",
      [orgB, planoId]
    );
    await assert.rejects(
      banco.pool.query(
        "INSERT INTO subscriptions (organization_id, plan_id, status) VALUES ($1, $2, 'inadimplente')",
        [orgB, planoId]
      ),
      (erro) => erro.code === '23505'
    );
  });

  it('índice parcial ignora assinatura cancelada: loja pode ter histórico cancelado', async () => {
    const planoId = (await banco.pool.query("SELECT id FROM plans WHERE codigo = 'gratis'")).rows[0].id;
    const org = await criarOrganizacao(banco.pool, { nome: 'Histórico', slug: 'historico-mig' });
    await banco.pool.query(
      "INSERT INTO subscriptions (organization_id, plan_id, status) VALUES ($1, $2, 'cancelada')",
      [org, planoId]
    );
    await banco.pool.query(
      "INSERT INTO subscriptions (organization_id, plan_id, status) VALUES ($1, $2, 'ativa')",
      [org, planoId]
    );
    const { rows } = await banco.pool.query(
      'SELECT count(*)::int AS n FROM subscriptions WHERE organization_id = $1',
      [org]
    );
    assert.equal(rows[0].n, 2);
  });
});
