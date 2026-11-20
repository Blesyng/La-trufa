'use strict';
/**
 * Rotas do motor de planos: GET /api/planos (público) e GET /api/assinatura (própria loja).
 * Usa banco próprio e a app real (criarApp), como em produção.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { criarApp } = require('../../index');
const { COOKIE_ACCESS, emitirAccess } = require('../../utils/tokens');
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

function cookieDe(id) {
  return { [COOKIE_ACCESS]: emitirAccess({ id }) };
}

async function definirAssinatura(org, { plano, status, trialAte }) {
  await banco.pool.query('DELETE FROM subscriptions WHERE organization_id = $1', [org]);
  const { rows } = await banco.pool.query('SELECT id FROM plans WHERE codigo = $1', [plano]);
  await banco.pool.query(
    'INSERT INTO subscriptions (organization_id, plan_id, status, trial_ate) VALUES ($1, $2, $3, $4)',
    [org, rows[0].id, status, trialAte ?? null]
  );
}

describe('rotas de planos', () => {
  before(async () => {
    banco = await criarBanco('planos_rotas');
    const { pool } = banco;

    ids.orgA = await criarOrganizacao(pool, { nome: 'Doces A', slug: 'doces-a-rotas' });
    ids.orgB = await criarOrganizacao(pool, { nome: 'Doces B', slug: 'doces-b-rotas' });
    ids.donaA = await criarUsuario(pool, { org: ids.orgA, email: 'dona@doces-a-rotas.test', papel: 'owner', nome: 'Dona A' });
    ids.atendenteA = await criarUsuario(pool, { org: ids.orgA, email: 'atendente@doces-a-rotas.test', papel: 'staff', nome: 'Atendente A' });
    ids.donoB = await criarUsuario(pool, { org: ids.orgB, email: 'dono@doces-b-rotas.test', papel: 'owner', nome: 'Dono B' });

    await definirAssinatura(ids.orgA, { plano: 'essencial', status: 'ativa' });
    await definirAssinatura(ids.orgB, { plano: 'pro', status: 'ativa' });

    const app = criarApp({ pool, limites: LIMITE_ALTO });
    ({ base, fechar } = await subir(app));
  });

  after(async () => {
    if (fechar) await fechar();
    if (banco) await banco.derrubar();
  });

  describe('GET /api/planos (público)', () => {
    it('responde 200 sem login com os 4 planos', async () => {
      const r = await chamar(base, 'GET', '/api/planos');
      assert.equal(r.status, 200);
      assert.deepEqual(r.json.planos.map((p) => p.codigo), ['gratis', 'essencial', 'loja', 'pro']);
    });

    it('traz só codigo, nome, preço, limites e recursos', async () => {
      const r = await chamar(base, 'GET', '/api/planos');
      for (const plano of r.json.planos) {
        assert.deepEqual(Object.keys(plano).sort(), ['codigo', 'limites', 'nome', 'preco_centavos', 'recursos']);
        assert.equal(Number.isInteger(plano.preco_centavos), true);
      }
      const gratis = r.json.planos.find((p) => p.codigo === 'gratis');
      assert.deepEqual(gratis.limites, { receitas: 6 });
      assert.equal(gratis.preco_centavos, 0);
    });

    it('não traz dado interno: id, ativo, created_at, assinaturas ou lojas', async () => {
      const r = await chamar(base, 'GET', '/api/planos');
      assert.ok(!r.texto.includes('"id"'), 'id interno vazou');
      assert.ok(!r.texto.includes('created_at'), 'created_at vazou');
      assert.ok(!r.texto.includes('"ativo"'), 'flag ativo vazou');
      assert.ok(!r.texto.includes('organization'), 'organização vazou');
      assert.ok(!r.texto.includes('doces-a-rotas'), 'slug de loja vazou');
      assert.ok(!r.texto.includes('dona@'), 'e-mail vazou');
    });

    it('limite de requisições por IP responde 429 (limite configurado baixo)', async () => {
      const app = criarApp({ pool: banco.pool, limites: { ...LIMITE_ALTO, planosIpMax: 2 } });
      const servidor = await subir(app);
      try {
        assert.equal((await chamar(servidor.base, 'GET', '/api/planos')).status, 200);
        assert.equal((await chamar(servidor.base, 'GET', '/api/planos')).status, 200);
        const bloqueada = await chamar(servidor.base, 'GET', '/api/planos');
        assert.equal(bloqueada.status, 429);
        assert.ok(bloqueada.json.error, 'mensagem de 429 ausente');
      } finally {
        await servidor.fechar();
      }
    });
  });

  describe('GET /api/assinatura (autenticada)', () => {
    it('sem login responde 401', async () => {
      const r = await chamar(base, 'GET', '/api/assinatura');
      assert.equal(r.status, 401);
    });

    it('staff lê a assinatura da própria loja (qualquer papel pode ler)', async () => {
      const r = await chamar(base, 'GET', '/api/assinatura', { cookies: cookieDe(ids.atendenteA) });
      assert.equal(r.status, 200);
      assert.equal(r.json.plano.codigo, 'essencial');
      assert.equal(r.json.situacao, 'ativa');
    });

    it('owner da loja A vê o plano da A, não o da B', async () => {
      const r = await chamar(base, 'GET', '/api/assinatura', { cookies: cookieDe(ids.donaA) });
      assert.equal(r.status, 200);
      assert.equal(r.json.plano.codigo, 'essencial');
      assert.ok(!r.texto.includes('"pro"'), 'plano da loja B apareceu na resposta da A');
    });

    it('loja B vê o plano da B, não o da A', async () => {
      const r = await chamar(base, 'GET', '/api/assinatura', { cookies: cookieDe(ids.donoB) });
      assert.equal(r.status, 200);
      assert.equal(r.json.plano.codigo, 'pro');
      assert.ok(!r.texto.includes('essencial'), 'plano da loja A apareceu na resposta da B');
    });

    it('resposta não traz ids internos nem organization_id', async () => {
      const r = await chamar(base, 'GET', '/api/assinatura', { cookies: cookieDe(ids.donaA) });
      assert.ok(!r.texto.includes('organization_id'), 'organization_id vazou');
      assert.ok(!r.texto.includes('"id"'), 'id vazou');
    });

    it('trial expirado aparece como gratis com situação trial_expirado', async () => {
      await definirAssinatura(ids.orgA, { plano: 'loja', status: 'trial', trialAte: new Date(Date.now() - 1000) });
      const r = await chamar(base, 'GET', '/api/assinatura', { cookies: cookieDe(ids.donaA) });
      assert.equal(r.status, 200);
      assert.equal(r.json.plano.codigo, 'gratis');
      assert.equal(r.json.situacao, 'trial_expirado');
      await definirAssinatura(ids.orgA, { plano: 'essencial', status: 'ativa' });
    });

    it('trial vigente devolve trial_ate em ISO e situação trial', async () => {
      const futuro = new Date(Date.now() + 5 * 86400e3);
      await definirAssinatura(ids.orgA, { plano: 'loja', status: 'trial', trialAte: futuro });
      const r = await chamar(base, 'GET', '/api/assinatura', { cookies: cookieDe(ids.donaA) });
      assert.equal(r.json.situacao, 'trial');
      assert.equal(r.json.trial_ate, futuro.toISOString());
      await definirAssinatura(ids.orgA, { plano: 'essencial', status: 'ativa' });
    });

    it('sem assinatura a resposta é o gratis, sem erro', async () => {
      const org = await criarOrganizacao(banco.pool, { nome: 'Sem assinatura', slug: 'sem-assinatura-rotas' });
      const dona = await criarUsuario(banco.pool, { org, email: 'sem@doces-sem-rotas.test', papel: 'owner', nome: 'Sem' });
      const r = await chamar(base, 'GET', '/api/assinatura', { cookies: cookieDe(dona) });
      assert.equal(r.status, 200);
      assert.equal(r.json.plano.codigo, 'gratis');
      assert.equal(r.json.situacao, 'sem_assinatura');
      assert.equal(r.json.trial_ate, null);
    });

    it('usuário desativado perde o acesso à assinatura (401)', async () => {
      const alvo = await criarUsuario(banco.pool, { org: ids.orgA, email: 'off@doces-a-rotas.test', papel: 'staff', nome: 'Off', ativo: false });
      const r = await chamar(base, 'GET', '/api/assinatura', { cookies: cookieDe(alvo) });
      assert.equal(r.status, 401);
    });
  });
});
