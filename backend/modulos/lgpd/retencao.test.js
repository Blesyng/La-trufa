'use strict';
/**
 * Testes do job de retenção (jobs/retencao.js): access_logs com mais de 6 meses e
 * token_blacklist expirada, em lotes, idempotente, sem tocar em activity_logs.
 * Cada teste usa um banco novo, para não depender da ordem de execução.
 */
const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const {
  executarRetencao,
  agendarRetencao,
  corteAcessos,
} = require('../../jobs/retencao');
const { criarBanco } = require('../../tests/tenant/ambiente');

const AGORA = new Date('2026-11-20T12:00:00Z');

let banco;
let pool;

async function inserirAcesso(criadoEm, rota = '/api/teste') {
  await pool.query('INSERT INTO access_logs (rota, criado_em) VALUES ($1, $2)', [rota, criadoEm]);
}

async function criadosEmAcessos() {
  const { rows } = await pool.query('SELECT criado_em FROM access_logs ORDER BY criado_em');
  return rows.map((r) => r.criado_em.toISOString());
}

async function contar(sql) {
  const { rows } = await pool.query(sql);
  return Number(rows[0].n);
}

describe('retenção de dados (jobs/retencao.js)', () => {
  beforeEach(async () => {
    banco = await criarBanco('retencao');
    pool = banco.pool;
  });

  afterEach(async () => {
    if (banco) await banco.derrubar();
  });

  it('corte de access_logs é exatamente 6 meses antes da data de referência', () => {
    assert.equal(corteAcessos(AGORA).toISOString(), '2026-05-20T12:00:00.000Z');
    assert.equal(corteAcessos(new Date('2026-03-31T00:00:00Z')).toISOString(), '2025-09-30T00:00:00.000Z');
  });

  it('apaga access_logs com mais de 6 meses e mantém os recentes (inclusive no limite)', async () => {
    await inserirAcesso('2025-01-01T00:00:00Z');
    await inserirAcesso('2026-05-19T12:00:00Z'); // mais de 6 meses: apaga
    await inserirAcesso('2026-05-21T12:00:00Z'); // menos de 6 meses: mantém
    await inserirAcesso('2026-11-19T00:00:00Z'); // recente: mantém

    const r = await executarRetencao(pool, { agora: AGORA });
    assert.deepEqual(r.access_logs, { apagados: 2, lotes: 1 });
    assert.deepEqual(await criadosEmAcessos(), ['2026-05-21T12:00:00.000Z', '2026-11-19T00:00:00.000Z']);
  });

  it('apaga em lotes: 2500 vencidos com lote de 1000 viram 3 lotes e nenhum recente some', async () => {
    await pool.query(
      "INSERT INTO access_logs (rota, criado_em) SELECT '/lote', '2025-01-01T00:00:00Z'::timestamptz FROM generate_series(1, 2500)"
    );
    await inserirAcesso('2026-11-01T00:00:00Z');
    await inserirAcesso('2026-11-02T00:00:00Z');
    await inserirAcesso('2026-11-03T00:00:00Z');

    const r = await executarRetencao(pool, { agora: AGORA, lote: 1000 });
    assert.deepEqual(r.access_logs, { apagados: 2500, lotes: 3 });
    assert.equal(await contar('SELECT count(*)::int AS n FROM access_logs'), 3);
  });

  it('quantidade exata de múltiplo do lote não gera lote vazio extra', async () => {
    await pool.query(
      "INSERT INTO access_logs (rota, criado_em) SELECT '/lote', '2025-01-01T00:00:00Z'::timestamptz FROM generate_series(1, 2000)"
    );
    const r = await executarRetencao(pool, { agora: AGORA, lote: 1000 });
    assert.deepEqual(r.access_logs, { apagados: 2000, lotes: 2 });
  });

  it('apaga token_blacklist expirada e mantém a que ainda não expirou', async () => {
    await pool.query(
      `INSERT INTO token_blacklist (jti, expira_em) VALUES
        ('jti-expirado-1', '2026-11-19T00:00:00Z'),
        ('jti-expirado-2', '2026-11-20T11:59:59Z'),
        ('jti-valido', '2026-11-21T00:00:00Z')`
    );
    const r = await executarRetencao(pool, { agora: AGORA });
    assert.deepEqual(r.token_blacklist, { apagados: 2, lotes: 1 });
    const { rows } = await pool.query('SELECT jti FROM token_blacklist');
    assert.deepEqual(rows.map((x) => x.jti), ['jti-valido']);
  });

  it('não toca em activity_logs, mesmo com registros muito antigos', async () => {
    await pool.query(
      "INSERT INTO activity_logs (acao, created_at) VALUES ('venda_antiga', '2019-01-01T00:00:00Z'), ('login_sucesso', '2020-01-01T00:00:00Z')"
    );
    await executarRetencao(pool, { agora: AGORA });
    assert.equal(await contar('SELECT count(*)::int AS n FROM activity_logs'), 2);
  });

  it('é idempotente: rodar de novo não apaga mais nada', async () => {
    await inserirAcesso('2025-01-01T00:00:00Z');
    await pool.query("INSERT INTO token_blacklist (jti, expira_em) VALUES ('jti-x', '2026-01-01T00:00:00Z')");
    const primeira = await executarRetencao(pool, { agora: AGORA });
    const segunda = await executarRetencao(pool, { agora: AGORA });
    assert.equal(primeira.access_logs.apagados, 1);
    assert.deepEqual(segunda, {
      access_logs: { apagados: 0, lotes: 0 },
      token_blacklist: { apagados: 0, lotes: 0 },
    });
  });

  it('lote inválido (zero, acima do máximo, fracionado, texto) é recusado sem apagar nada', async () => {
    await inserirAcesso('2025-01-01T00:00:00Z');
    for (const lote of [0, -1, 10001, 1.5, '1000', NaN]) {
      await assert.rejects(
        executarRetencao(pool, { agora: AGORA, lote }),
        TypeError,
        `deveria recusar lote ${String(lote)}`
      );
    }
    assert.equal(await contar('SELECT count(*)::int AS n FROM access_logs'), 1);
  });

  it('data de referência inválida e pool ausente são recusados', async () => {
    await assert.rejects(executarRetencao(pool, { agora: 'ontem' }), TypeError);
    await assert.rejects(executarRetencao(pool, { agora: new Date('x') }), TypeError);
    await assert.rejects(executarRetencao(null, { agora: AGORA }), TypeError);
  });

  it('agendarRetencao cria um timer sem manter o processo vivo e não roda no ato', async () => {
    await inserirAcesso('2025-01-01T00:00:00Z');
    const timer = agendarRetencao(pool, { intervaloMs: 60 * 60 * 1000 });
    try {
      assert.equal(timer.hasRef(), false, 'timer impede o processo de sair');
      assert.equal(await contar('SELECT count(*)::int AS n FROM access_logs'), 1, 'rodou no ato da criação');
    } finally {
      clearInterval(timer);
    }
  });

  it('agendarRetencao executa no intervalo configurado', async () => {
    await inserirAcesso('2025-01-01T00:00:00Z');
    const timer = agendarRetencao(pool, { intervaloMs: 20 });
    try {
      const prazo = Date.now() + 5000;
      let restantes = 1;
      while (restantes > 0 && Date.now() < prazo) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        restantes = await contar('SELECT count(*)::int AS n FROM access_logs');
      }
      assert.equal(restantes, 0, 'o agendamento não executou a retenção');
    } finally {
      clearInterval(timer);
    }
  });
});
