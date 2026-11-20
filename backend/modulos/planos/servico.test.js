'use strict';
/**
 * Regra do motor de planos: trial, expiração na consulta, idempotência, limites e exigeRecurso.
 * Usa banco próprio (criarBanco). O exigeRecurso é testado numa app mínima com exigeLogin de verdade.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieParser = require('cookie-parser');
const {
  criarBanco,
  subir,
  chamar,
  criarOrganizacao,
  criarUsuario,
} = require('../../tests/tenant/ambiente');
const { COOKIE_ACCESS, emitirAccess } = require('../../utils/tokens');
const { criarExigeLogin } = require('../../middlewares/auth');
const { RECURSOS, temRecurso } = require('../../utils/planFeatures');
const {
  DIAS_TRIAL,
  atribuirPlanoInicial,
  planoEfetivo,
  criarExigeRecurso,
  contarLimite,
  verificarLimite,
} = require('./servico');

const ids = {};
let banco;

async function naTransacao(pool, trabalho) {
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    const valor = await trabalho(cliente);
    await cliente.query('COMMIT');
    return valor;
  } catch (erro) {
    await cliente.query('ROLLBACK').catch(() => {});
    throw erro;
  } finally {
    cliente.release();
  }
}

async function assinaturasDa(org) {
  const { rows } = await banco.pool.query(
    'SELECT count(*)::int AS n FROM subscriptions WHERE organization_id = $1',
    [org]
  );
  return rows[0].n;
}

/** Coloca a assinatura da loja em um estado de teste (ex.: trial vencido). */
async function forcarAssinatura(org, { plano, status, trialAte }) {
  await banco.pool.query('DELETE FROM subscriptions WHERE organization_id = $1', [org]);
  const { rows } = await banco.pool.query('SELECT id FROM plans WHERE codigo = $1', [plano]);
  await banco.pool.query(
    'INSERT INTO subscriptions (organization_id, plan_id, status, trial_ate) VALUES ($1, $2, $3, $4)',
    [org, rows[0].id, status, trialAte ?? null]
  );
}

describe('motor de planos: serviço', () => {
  before(async () => {
    banco = await criarBanco('planos_srv');
    const { pool } = banco;
    ids.orgA = await criarOrganizacao(pool, { nome: 'Doces A', slug: 'doces-a-srv' });
    ids.orgB = await criarOrganizacao(pool, { nome: 'Doces B', slug: 'doces-b-srv' });
    ids.orgNova = await criarOrganizacao(pool, { nome: 'Nova', slug: 'nova-srv' });
  });

  after(async () => {
    if (banco) await banco.derrubar();
  });

  describe('atribuirPlanoInicial', () => {
    it('cria trial do plano loja com cerca de 14 dias', async () => {
      const resultado = await naTransacao(banco.pool, (c) => atribuirPlanoInicial(c, ids.orgNova));
      assert.deepEqual(resultado, { criada: true });

      const { rows } = await banco.pool.query(
        `SELECT s.status, p.codigo, extract(epoch FROM (s.trial_ate - now())) AS segundos
           FROM subscriptions s JOIN plans p ON p.id = s.plan_id
          WHERE s.organization_id = $1`,
        [ids.orgNova]
      );
      assert.equal(rows.length, 1);
      assert.equal(rows[0].status, 'trial');
      assert.equal(rows[0].codigo, 'loja');
      const esperado = DIAS_TRIAL * 86400;
      assert.ok(Math.abs(rows[0].segundos - esperado) < 120, `trial fora de 14 dias: ${rows[0].segundos}s`);
    });

    it('chamar duas vezes não duplica a assinatura (idempotente)', async () => {
      const org = await criarOrganizacao(banco.pool, { nome: 'Dupla', slug: 'dupla-srv' });
      const primeira = await naTransacao(banco.pool, (c) => atribuirPlanoInicial(c, org));
      const segunda = await naTransacao(banco.pool, (c) => atribuirPlanoInicial(c, org));
      assert.deepEqual(primeira, { criada: true });
      assert.deepEqual(segunda, { criada: false });
      assert.equal(await assinaturasDa(org), 1);
    });

    it('rollback da transação do cadastro não deixa assinatura órfã', async () => {
      const org = await criarOrganizacao(banco.pool, { nome: 'Desfeita', slug: 'desfeita-srv' });
      await assert.rejects(
        naTransacao(banco.pool, async (c) => {
          await atribuirPlanoInicial(c, org);
          throw new Error('falha depois do trial');
        }),
        /falha depois do trial/
      );
      assert.equal(await assinaturasDa(org), 0);
    });

    it('rejeita organizationId inválido antes de ir ao banco', async () => {
      await assert.rejects(
        naTransacao(banco.pool, (c) => atribuirPlanoInicial(c, '1 OR 1=1')),
        TypeError
      );
      await assert.rejects(
        naTransacao(banco.pool, (c) => atribuirPlanoInicial(c, 0)),
        TypeError
      );
    });
  });

  describe('planoEfetivo e expiração do trial', () => {
    it('trial vigente vale o plano loja, com situação trial', async () => {
      await forcarAssinatura(ids.orgA, { plano: 'loja', status: 'trial', trialAte: new Date(Date.now() + 86400e3) });
      const plano = await planoEfetivo(banco.pool, ids.orgA);
      assert.equal(plano.codigo, 'loja');
      assert.equal(plano.situacao, 'trial');
    });

    it('trial expirado vira gratis na própria consulta, sem job', async () => {
      await forcarAssinatura(ids.orgA, { plano: 'loja', status: 'trial', trialAte: new Date(Date.now() - 1000) });
      const plano = await planoEfetivo(banco.pool, ids.orgA);
      assert.equal(plano.codigo, 'gratis');
      assert.equal(plano.situacao, 'trial_expirado');
      assert.deepEqual(plano.limites, { receitas: 6 });
    });

    it('loja sem assinatura vale gratis', async () => {
      const org = await criarOrganizacao(banco.pool, { nome: 'Sem plano', slug: 'sem-plano-srv' });
      const plano = await planoEfetivo(banco.pool, org);
      assert.equal(plano.codigo, 'gratis');
      assert.equal(plano.situacao, 'sem_assinatura');
    });

    it('assinatura cancelada vale gratis', async () => {
      await forcarAssinatura(ids.orgB, { plano: 'pro', status: 'cancelada' });
      const plano = await planoEfetivo(banco.pool, ids.orgB);
      assert.equal(plano.codigo, 'gratis');
      assert.equal(plano.situacao, 'cancelada');
    });

    it('assinatura ativa paga mantém o plano contratado', async () => {
      await forcarAssinatura(ids.orgB, { plano: 'pro', status: 'ativa' });
      const plano = await planoEfetivo(banco.pool, ids.orgB);
      assert.equal(plano.codigo, 'pro');
      assert.equal(plano.situacao, 'ativa');
    });

    it('isolamento: o plano da loja A não aparece para a loja B', async () => {
      await forcarAssinatura(ids.orgA, { plano: 'essencial', status: 'ativa' });
      await forcarAssinatura(ids.orgB, { plano: 'gratis', status: 'ativa' });
      const a = await planoEfetivo(banco.pool, ids.orgA);
      const b = await planoEfetivo(banco.pool, ids.orgB);
      assert.equal(a.codigo, 'essencial');
      assert.equal(b.codigo, 'gratis');
    });

    it('organizationId inválido é rejeitado', async () => {
      await assert.rejects(planoEfetivo(banco.pool, undefined), TypeError);
      await assert.rejects(planoEfetivo(banco.pool, -4), TypeError);
    });
  });

  describe('exigeRecurso', () => {
    /** App mínima: exigeLogin de verdade + exigeRecurso, em uma rota de teste. */
    async function appComRecurso(recurso) {
      const app = express();
      app.use(express.json());
      app.use(cookieParser());
      const exigeLogin = criarExigeLogin(banco.pool);
      const exigeRecurso = criarExigeRecurso(banco.pool);
      app.get('/teste-recurso', exigeLogin, exigeRecurso(recurso), (req, res) => res.json({ ok: true }));
      return subir(app);
    }

    it('fábrica recusa recurso fora da lista fechada (erro de programação)', () => {
      const exigeRecurso = criarExigeRecurso(banco.pool);
      assert.throws(() => exigeRecurso('inventado'), /recurso desconhecido/);
      assert.throws(() => exigeRecurso(undefined), /recurso desconhecido/);
    });

    it('fábrica recusa pool ausente', () => {
      assert.throws(() => criarExigeRecurso(null), TypeError);
    });

    it('responde 402 com recurso quando o plano não inclui o recurso', async () => {
      await forcarAssinatura(ids.orgA, { plano: 'gratis', status: 'ativa' });
      const usuario = await criarUsuario(banco.pool, { org: ids.orgA, email: 'g402@doces-a.test', papel: 'owner', nome: 'G' });
      const servidor = await appComRecurso('loja_online');
      try {
        const r = await chamar(servidor.base, 'GET', '/teste-recurso', {
          cookies: { [COOKIE_ACCESS]: emitirAccess({ id: usuario }) },
        });
        assert.equal(r.status, 402);
        assert.deepEqual(r.json, { error: 'Recurso não disponível no seu plano', recurso: 'loja_online' });
      } finally {
        await servidor.fechar();
      }
    });

    it('responde 200 quando o plano inclui o recurso', async () => {
      await forcarAssinatura(ids.orgA, { plano: 'loja', status: 'ativa' });
      const usuario = await criarUsuario(banco.pool, { org: ids.orgA, email: 'l200@doces-a.test', papel: 'owner', nome: 'L' });
      const servidor = await appComRecurso('pdv');
      try {
        const r = await chamar(servidor.base, 'GET', '/teste-recurso', {
          cookies: { [COOKIE_ACCESS]: emitirAccess({ id: usuario }) },
        });
        assert.equal(r.status, 200);
        assert.deepEqual(r.json, { ok: true });
      } finally {
        await servidor.fechar();
      }
    });

    it('402 não vaza nome do plano, organização nem detalhes do banco', async () => {
      await forcarAssinatura(ids.orgA, { plano: 'gratis', status: 'ativa' });
      const usuario = await criarUsuario(banco.pool, { org: ids.orgA, email: 'vaza@doces-a.test', papel: 'owner', nome: 'V' });
      const servidor = await appComRecurso('multiusuario');
      try {
        const r = await chamar(servidor.base, 'GET', '/teste-recurso', {
          cookies: { [COOKIE_ACCESS]: emitirAccess({ id: usuario }) },
        });
        assert.equal(r.status, 402);
        assert.deepEqual(Object.keys(r.json).sort(), ['error', 'recurso']);
        assert.ok(!/gratis|essencial|organization|codigo|postgres|select|subscription/i.test(r.texto), r.texto);
      } finally {
        await servidor.fechar();
      }
    });

    it('sem login a rota responde 401 antes de consultar o plano', async () => {
      const servidor = await appComRecurso('pdv');
      try {
        const r = await chamar(servidor.base, 'GET', '/teste-recurso');
        assert.equal(r.status, 401);
      } finally {
        await servidor.fechar();
      }
    });
  });

  describe('limites', () => {
    it('contarLimite devolve 6 receitas no plano gratis e null (sem limite) no loja', async () => {
      await forcarAssinatura(ids.orgA, { plano: 'gratis', status: 'ativa' });
      assert.equal(await contarLimite(banco.pool, ids.orgA, 'receitas'), 6);
      await forcarAssinatura(ids.orgA, { plano: 'loja', status: 'ativa' });
      assert.equal(await contarLimite(banco.pool, ids.orgA, 'receitas'), null);
    });

    it('verificarLimite permite até o limite e bloqueia com 402 na 7ª receita (usoAtual 6)', async () => {
      await forcarAssinatura(ids.orgA, { plano: 'gratis', status: 'ativa' });
      const cinco = await verificarLimite(banco.pool, ids.orgA, 'receitas', 5);
      assert.equal(cinco.permitido, true);
      const seis = await verificarLimite(banco.pool, ids.orgA, 'receitas', 6);
      assert.equal(seis.permitido, false);
      assert.equal(seis.status, 402);
      assert.equal(seis.limite, 6);
    });

    it('limite de receitas sai junto com o trial: plano loja em trial não tem teto', async () => {
      await forcarAssinatura(ids.orgA, { plano: 'loja', status: 'trial', trialAte: new Date(Date.now() + 86400e3) });
      const r = await verificarLimite(banco.pool, ids.orgA, 'receitas', 50);
      assert.deepEqual(r, { permitido: true, limite: null });
    });

    it('verificarLimite rejeita uso negativo, fracionado e chave desconhecida', async () => {
      await assert.rejects(verificarLimite(banco.pool, ids.orgA, 'receitas', -1), TypeError);
      await assert.rejects(verificarLimite(banco.pool, ids.orgA, 'receitas', 1.5), TypeError);
      await assert.rejects(verificarLimite(banco.pool, ids.orgA, 'pedidos', 1), TypeError);
    });
  });

  describe('utils/planFeatures', () => {
    it('lista fechada tem os 6 recursos do La-Doces', () => {
      assert.deepEqual([...RECURSOS], [
        'receitas_ilimitadas',
        'loja_online',
        'pdv',
        'delivery_hub',
        'lote_rastreabilidade',
        'multiusuario',
      ]);
    });

    it('temRecurso confere a lista do plano e lança erro para recurso desconhecido', () => {
      const plano = { recursos: ['pdv'] };
      assert.equal(temRecurso(plano, 'pdv'), true);
      assert.equal(temRecurso(plano, 'loja_online'), false);
      assert.equal(temRecurso(null, 'pdv'), false);
      assert.throws(() => temRecurso(plano, 'pdvv'), /Recurso desconhecido/);
    });
  });
});
