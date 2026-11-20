'use strict';
/**
 * Limite de corpo por rota (R-038). A importação de clientes em JSON ({ csv }) aceita até 1 MB;
 * as demais rotas continuam com 100 KB (413). Testes HTTP contra o Postgres descartável.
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
} = require('../tenant/ambiente');

const KB = 1024;
let banco;
let base;
let fechar;
let dono;

function cookieDe(id) {
  return { ladoces_access: emitirAccess({ id }) };
}

/** CSV de ~200 KB com 1700 linhas (abaixo do teto de 2000 linhas e de 1 MB da importação). */
function csvDe200Kb() {
  const linhas = ['nome'];
  for (let i = 0; i < 1700; i++) linhas.push(`Cliente ${i}`.padEnd(120, 'x'));
  return linhas.join('\n');
}

describe('limite de corpo por rota (R-038)', () => {
  before(async () => {
    banco = await criarBanco('limite_corpo');
    const { pool } = banco;
    const org = await criarOrganizacao(pool, { nome: 'Doces Corpo', slug: 'doces-corpo' });
    dono = await criarUsuario(pool, { org, email: 'dono@doces-corpo.test', papel: 'owner', nome: 'Dono' });
    const app = criarApp({ pool, limites: LIMITE_ALTO });
    ({ base, fechar } = await subir(app));
  });

  after(async () => {
    if (fechar) await fechar();
    if (banco) await banco.derrubar();
  });

  it('importação de clientes em JSON aceita 200 KB (passa do parser de 100 KB)', async () => {
    const corpo = { csv: csvDe200Kb() };
    assert.ok(Buffer.byteLength(JSON.stringify(corpo)) > 190 * KB, 'o corpo de teste precisa passar de 190 KB');
    const r = await chamar(base, 'POST', '/api/clientes/importar', { cookies: cookieDe(dono), corpo });
    assert.notEqual(r.status, 413, r.texto);
    assert.equal(r.status, 200, r.texto);
  });

  it('a mesma importação sem login ainda passa do parser (401, não 413)', async () => {
    const r = await chamar(base, 'POST', '/api/clientes/importar', { corpo: { csv: csvDe200Kb() } });
    assert.equal(r.status, 401);
  });

  it('outra rota com JSON de 200 KB continua em 413', async () => {
    const corpo = { nome: 'x'.repeat(200 * KB) };
    const r = await chamar(base, 'POST', '/api/clientes', { cookies: cookieDe(dono), corpo });
    assert.equal(r.status, 413);
    assert.deepEqual(r.json, { error: 'Requisição inválida' });
  });

  it('importação em JSON acima de 1 MB responde 413', async () => {
    const corpo = { csv: `nome\n${'a'.repeat(1100 * KB)}` };
    const r = await chamar(base, 'POST', '/api/clientes/importar', { cookies: cookieDe(dono), corpo });
    assert.equal(r.status, 413);
  });
});
