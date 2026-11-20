'use strict';
/**
 * Testes de autenticação do La-Doces.
 *
 * Sobe um Postgres DESCARTÁVEL (container ladoces-test-pg, porta 55433), aplica as
 * migrações, cria organizações e usuários por SQL e derruba o container no fim.
 * Os segredos JWT são aleatórios a cada execução (nunca fixos no código).
 */

// Ambiente antes de carregar o app: logger e segredos leem as variáveis na importação/chamada.
process.env.TOKEN_SECRET = require('node:crypto').randomBytes(32).toString('hex');
process.env.REFRESH_SECRET = require('node:crypto').randomBytes(32).toString('hex');
process.env.LOG_LEVEL = 'error';
process.env.NODE_ENV = 'test';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { Pool, Client } = require('pg');
const { migrar } = require('../../db/migrate');
const { criarApp } = require('../../index');
const { criarExigeLogin, exigePapel } = require('../../middlewares/auth');

// O Postgres descartável é subido por scripts/testar.js (npm test), que define TEST_DATABASE_URL.
// Este arquivo cria o PRÓPRIO banco dentro dele, sem tocar nos bancos dos outros testes.
const URL_ADMIN = process.env.TEST_DATABASE_URL;
const NOME_BANCO = `auth_${crypto.randomBytes(6).toString('hex')}`;
let URL_BANCO;
const SENHA = 'Senha-de-teste-123';
const MENSAGEM_429 = 'Muitas tentativas. Aguarde alguns minutos e tente novamente.';
const MENSAGEM_BLOQUEIO = 'Acesso indisponível. Fale com o suporte.';
const LIMITE_ALTO = { ipMax: 1000, emailMax: 1000 };

let pool;
const ids = {};
const servidores = [];

async function aguardarPostgres() {
  for (let tentativa = 0; tentativa < 60; tentativa++) {
    const cliente = new Client({ connectionString: URL_BANCO });
    try {
      await cliente.connect();
      await cliente.query('SELECT 1');
      await cliente.end();
      return;
    } catch {
      await cliente.end().catch(() => {});
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  throw new Error('Postgres de teste não ficou pronto em 60 segundos');
}

async function criarUsuario({ org, email, papel, nome, ativo = true }) {
  const hash = await bcrypt.hash(SENHA, 12);
  const { rows } = await pool.query(
    'INSERT INTO users (organization_id, email, senha_hash, nome, papel, ativo, email_confirmado_em) VALUES ($1, $2, $3, $4, $5, $6, now()) RETURNING id',
    [org, email, hash, nome, papel, ativo]
  );
  return rows[0].id;
}

async function subir(app) {
  return new Promise((resolve) => {
    const servidor = app.listen(0, '127.0.0.1', () => {
      servidores.push(servidor);
      resolve(`http://127.0.0.1:${servidor.address().port}`);
    });
  });
}

// Lê os Set-Cookie da resposta: { nome: { valor, atributos } }.
function lerCookiesSetados(res) {
  const mapa = {};
  for (const linha of res.headers.getSetCookie()) {
    const [par, ...atributos] = linha.split(';');
    const posIgual = par.indexOf('=');
    mapa[par.slice(0, posIgual).trim()] = {
      valor: par.slice(posIgual + 1),
      atributos: atributos.map((a) => a.trim()),
    };
  }
  return mapa;
}

async function chamar(base, metodo, caminho, { corpo, cookies, headers } = {}) {
  const cabecalhos = { ...(headers || {}) };
  if (corpo !== undefined) cabecalhos['content-type'] = 'application/json';
  if (cookies) {
    cabecalhos.cookie = Object.entries(cookies)
      .map(([nome, valor]) => `${nome}=${valor}`)
      .join('; ');
  }
  const res = await fetch(base + caminho, {
    method: metodo,
    headers: cabecalhos,
    body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
    redirect: 'manual',
  });
  const texto = await res.text();
  let json = null;
  try {
    json = JSON.parse(texto);
  } catch {
    json = null;
  }
  return { status: res.status, res, texto, json, cookies: lerCookiesSetados(res) };
}

function tokensDe(resposta) {
  return {
    access: resposta.cookies.ladoces_access.valor,
    refresh: resposta.cookies.ladoces_refresh.valor,
  };
}

function login(base, email, senha = SENHA, extra = {}) {
  return chamar(base, 'POST', '/api/auth/login', { corpo: { email, password: senha, ...extra } });
}

async function loginOk(base, email, senha = SENHA) {
  const r = await login(base, email, senha);
  assert.equal(r.status, 200, `login deveria dar 200, veio ${r.status}`);
  return tokensDe(r);
}

function alterarUltimaLetra(token) {
  const partes = token.split('.');
  const assinatura = partes[2];
  partes[2] = assinatura.slice(0, -1) + (assinatura.endsWith('A') ? 'B' : 'A');
  return partes.join('.');
}

describe('autenticação', () => {
  let base;
  let baseIp;
  let baseEmail;
  let baseProxy;
  let baseFalha;
  let appPrincipal;

  before(async () => {
    if (!URL_ADMIN) throw new Error('TEST_DATABASE_URL ausente: rode os testes com `npm test`');
    const admin = new Pool({ connectionString: URL_ADMIN });
    await admin.query(`CREATE DATABASE "${NOME_BANCO}"`);
    await admin.end();
    const url = new URL(URL_ADMIN);
    url.pathname = `/${NOME_BANCO}`;
    URL_BANCO = url.toString();
    await aguardarPostgres();

    pool = new Pool({ connectionString: URL_BANCO, max: 5 });
    await migrar(pool);

    const { rows } = await pool.query(
      `INSERT INTO organizations (nome, slug, ativa) VALUES ($1, $2, true), ($3, $4, false) RETURNING id, slug`,
      ['Doces Teste', 'doces-teste', 'Loja Desligada', 'loja-desligada']
    );
    ids.org = rows.find((r) => r.slug === 'doces-teste').id;
    ids.orgDesligada = rows.find((r) => r.slug === 'loja-desligada').id;

    ids.dona = await criarUsuario({ org: ids.org, email: 'dona@doces.test', papel: 'owner', nome: 'Dona' });
    ids.gerente = await criarUsuario({ org: ids.org, email: 'gerente@doces.test', papel: 'manager', nome: 'Gerente' });
    ids.atendente = await criarUsuario({ org: ids.org, email: 'atendente@doces.test', papel: 'staff', nome: 'Atendente' });
    ids.inativo = await criarUsuario({ org: ids.org, email: 'inativo@doces.test', papel: 'staff', nome: 'Inativo', ativo: false });
    ids.lojistaDesligada = await criarUsuario({ org: ids.orgDesligada, email: 'lojista@desligada.test', papel: 'owner', nome: 'Lojista' });

    appPrincipal = criarApp({ pool, limites: LIMITE_ALTO });
    appPrincipal.post('/teste/so-dono', criarExigeLogin(pool), exigePapel('owner'), (req, res) => res.json({ ok: true }));
    appPrincipal.post('/teste/dono-ou-gerente', criarExigeLogin(pool), exigePapel('owner', 'manager'), (req, res) => res.json({ ok: true }));
    base = await subir(appPrincipal);
    baseIp = await subir(criarApp({ pool, limites: { ipMax: 3, emailMax: 1000 } }));
    baseEmail = await subir(criarApp({ pool, limites: { ipMax: 1000, emailMax: 2 } }));
    baseProxy = await subir(criarApp({ pool, limites: LIMITE_ALTO, trustProxy: 1 }));
    baseFalha = await subir(criarApp({
      pool: { query: async () => { throw new Error('coluna "senha_hash" não existe (segredo-banco)'); } },
      limites: LIMITE_ALTO,
    }));
  });

  after(async () => {
    for (const servidor of servidores) await new Promise((r) => servidor.close(r));
    if (pool) await pool.end();
    const admin = new Pool({ connectionString: URL_ADMIN });
    await admin.query(`DROP DATABASE IF EXISTS "${NOME_BANCO}" WITH (FORCE)`).catch(() => {});
    await admin.end();
  });

  describe('login', () => {
    it('login ok define cookies httpOnly e não coloca token no corpo', async () => {
      const r = await login(base, 'dona@doces.test');
      assert.equal(r.status, 200);
      assert.ok(r.cookies.ladoces_access.valor.length > 20, 'cookie de acesso ausente');
      assert.ok(r.cookies.ladoces_refresh.valor.length > 20, 'cookie de refresh ausente');
      for (const nome of ['ladoces_access', 'ladoces_refresh']) {
        assert.ok(r.cookies[nome].atributos.includes('HttpOnly'), `${nome} sem HttpOnly`);
        assert.ok(r.cookies[nome].atributos.includes('SameSite=Lax'), `${nome} sem SameSite=Lax`);
        assert.ok(!r.cookies[nome].atributos.includes('Secure'), `${nome} com Secure fora de produção`);
      }
      assert.ok(r.cookies.ladoces_access.atributos.includes('Path=/api'));
      assert.ok(r.cookies.ladoces_refresh.atributos.includes('Path=/api/auth'));
      assert.deepEqual(Object.keys(r.json), ['user']);
      assert.ok(!r.texto.includes('eyJ'), 'JWT apareceu no corpo da resposta');
    });

    it('cookies recebem Secure quando NODE_ENV=production', async () => {
      const anterior = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';
      try {
        const r = await login(base, 'dona@doces.test');
        assert.equal(r.status, 200);
        assert.ok(r.cookies.ladoces_access.atributos.includes('Secure'));
        assert.ok(r.cookies.ladoces_refresh.atributos.includes('Secure'));
      } finally {
        process.env.NODE_ENV = anterior;
      }
    });

    it('login ok devolve user com organização e nunca senha_hash', async () => {
      const r = await login(base, 'dona@doces.test');
      assert.equal(r.status, 200);
      assert.deepEqual(r.json.user, {
        id: Number(ids.dona),
        nome: 'Dona',
        email: 'dona@doces.test',
        papel: 'owner',
        organization_id: Number(ids.org),
        organization: { id: Number(ids.org), nome: 'Doces Teste', slug: 'doces-teste' },
      });
      assert.ok(!r.texto.includes('senha_hash'));
      assert.ok(!r.texto.includes('$2b$'));
    });

    it('senha errada e e-mail inexistente têm a mesma resposta', async () => {
      const senhaErrada = await login(base, 'dona@doces.test', 'senha-errada-999');
      const emailInexistente = await login(base, 'ninguem@doces.test', 'senha-errada-999');
      assert.equal(senhaErrada.status, 401);
      assert.equal(emailInexistente.status, 401);
      assert.deepEqual(senhaErrada.json, { error: 'Credenciais inválidas' });
      assert.deepEqual(emailInexistente.json, senhaErrada.json);
      assert.deepEqual(Object.keys(emailInexistente.cookies), [], 'falha não pode definir cookie');
    });

    it('e-mail com caixa e espaços diferentes loga normalmente', async () => {
      const r = await login(base, '  DONA@Doces.TEST  ');
      assert.equal(r.status, 200);
      assert.equal(r.json.user.email, 'dona@doces.test');
    });

    it('corpo com papel ou role é ignorado: o papel vem do banco', async () => {
      const r = await login(base, 'atendente@doces.test', SENHA, { papel: 'owner', role: 'owner' });
      assert.equal(r.status, 200);
      assert.equal(r.json.user.papel, 'staff');
      const sessao = await chamar(base, 'GET', '/api/auth/session', { cookies: { ladoces_access: tokensDe(r).access } });
      assert.equal(sessao.json.user.papel, 'staff');
    });

    it('organização inativa bloqueia com 403 genérico, mesmo com a senha certa', async () => {
      const r = await login(base, 'lojista@desligada.test');
      assert.equal(r.status, 403);
      assert.deepEqual(r.json, { error: MENSAGEM_BLOQUEIO });
      assert.deepEqual(Object.keys(r.cookies), [], 'conta bloqueada não pode receber cookie');
    });

    it('usuário inativo bloqueia com a mesma resposta genérica de 403', async () => {
      const r = await login(base, 'inativo@doces.test');
      assert.equal(r.status, 403);
      assert.deepEqual(r.json, { error: MENSAGEM_BLOQUEIO });
    });

    it('corpo inválido devolve 400 sem detalhes do que faltou', async () => {
      const casos = [
        {},
        { email: 123, password: SENHA },
        { email: 'dona@doces.test' },
        { email: 'x'.repeat(250) + '@doces.test', password: SENHA },
        { email: 'dona@doces.test', password: 'x'.repeat(201) },
        ['dona@doces.test', SENHA],
        { email: 'sem-arroba', password: SENHA },
      ];
      for (const corpo of casos) {
        const r = await chamar(base, 'POST', '/api/auth/login', { corpo });
        assert.equal(r.status, 400, `esperava 400 para ${JSON.stringify(corpo).slice(0, 60)}`);
        assert.deepEqual(r.json, { error: 'Dados inválidos' });
      }
    });

    it('erro interno devolve 500 genérico sem a mensagem do banco', async () => {
      const r = await chamar(baseFalha, 'POST', '/api/auth/login', { corpo: { email: 'dona@doces.test', password: SENHA } });
      assert.equal(r.status, 500);
      assert.deepEqual(r.json, { error: 'Erro interno' });
      assert.ok(!r.texto.includes('segredo-banco'));
      assert.ok(!r.texto.includes('senha_hash'));
    });

    it('limite por IP devolve 429 genérico depois de 3 tentativas', async () => {
      for (let i = 0; i < 3; i++) {
        const r = await login(baseIp, `nao-existe-${i}@doces.test`, 'errada-123');
        assert.equal(r.status, 401);
      }
      const r = await login(baseIp, 'outro@doces.test', 'errada-123');
      assert.equal(r.status, 429);
      assert.deepEqual(r.json, { error: MENSAGEM_429 });
    });

    it('limite por e-mail bloqueia a conta mesmo com a senha certa, sem afetar as outras', async () => {
      assert.equal((await login(baseEmail, 'gerente@doces.test', 'errada-123')).status, 401);
      assert.equal((await login(baseEmail, 'gerente@doces.test', 'errada-456')).status, 401);
      const bloqueada = await login(baseEmail, 'gerente@doces.test');
      assert.equal(bloqueada.status, 429);
      assert.deepEqual(bloqueada.json, { error: MENSAGEM_429 });

      const outra = await login(baseEmail, 'atendente@doces.test');
      assert.equal(outra.status, 200);
    });

    it('login ok grava access_logs com o IP do socket, não o x-forwarded-for', async () => {
      const r = await login(base, 'dona@doces.test', SENHA);
      assert.equal(r.status, 200);
      const { rows } = await pool.query(
        'SELECT ip, rota, user_agent FROM access_logs WHERE user_id = $1 ORDER BY id DESC LIMIT 1',
        [ids.dona]
      );
      assert.equal(rows[0].rota, '/api/auth/login');
      assert.ok(rows[0].ip, 'IP não gravado');
      const cabecalho = await chamar(base, 'POST', '/api/auth/login', {
        corpo: { email: 'dona@doces.test', password: SENHA },
        headers: { 'x-forwarded-for': '203.0.113.9' },
      });
      assert.equal(cabecalho.status, 200);
      const { rows: depois } = await pool.query(
        'SELECT ip FROM access_logs WHERE user_id = $1 ORDER BY id DESC LIMIT 1',
        [ids.dona]
      );
      assert.notEqual(depois[0].ip, '203.0.113.9', 'x-forwarded-for sem TRUST_PROXY foi confiado');
    });

    it('com trustProxy configurado, o IP vem do cabeçalho do proxy', async () => {
      const r = await chamar(baseProxy, 'POST', '/api/auth/login', {
        corpo: { email: 'gerente@doces.test', password: SENHA },
        headers: { 'x-forwarded-for': '198.51.100.7' },
      });
      assert.equal(r.status, 200);
      const { rows } = await pool.query(
        'SELECT ip FROM access_logs WHERE user_id = $1 ORDER BY id DESC LIMIT 1',
        [ids.gerente]
      );
      assert.equal(rows[0].ip, '198.51.100.7');
    });

    it('sucesso e falha vão para activity_logs sem a senha', async () => {
      await login(base, 'dona@doces.test', 'senha-errada-777');
      const { rows: falhas } = await pool.query(
        "SELECT detalhes::text AS detalhes FROM activity_logs WHERE acao = 'login_falho' AND user_id = $1",
        [ids.dona]
      );
      assert.ok(falhas.length >= 1, 'falha de login não registrada');
      assert.ok(!falhas.some((f) => f.detalhes.includes('senha-errada-777')));

      await loginOk(base, 'dona@doces.test');
      const { rows: sucessos } = await pool.query(
        "SELECT count(*)::int AS n FROM activity_logs WHERE acao = 'login_sucesso' AND user_id = $1",
        [ids.dona]
      );
      assert.ok(sucessos[0].n >= 1, 'login de sucesso não registrado');
    });
  });

  describe('sessão, tokens e logout', () => {
    it('session sem cookie devolve 401', async () => {
      const r = await chamar(base, 'GET', '/api/auth/session');
      assert.equal(r.status, 401);
    });

    it('session com token adulterado devolve 401', async () => {
      const { access } = await loginOk(base, 'dona@doces.test');
      const r = await chamar(base, 'GET', '/api/auth/session', {
        cookies: { ladoces_access: alterarUltimaLetra(access) },
      });
      assert.equal(r.status, 401);
    });

    it('session com token expirado devolve 401', async () => {
      const expirado = jwt.sign(
        { typ: 'access', sub: String(ids.dona), jti: crypto.randomUUID(), exp: Math.floor(Date.now() / 1000) - 60 },
        process.env.TOKEN_SECRET,
        { algorithm: 'HS256' }
      );
      const r = await chamar(base, 'GET', '/api/auth/session', { cookies: { ladoces_access: expirado } });
      assert.equal(r.status, 401);
    });

    it('token com alg none é rejeitado', async () => {
      const cabecalho = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
      const corpo = Buffer.from(JSON.stringify({
        typ: 'access', sub: String(ids.dona), jti: crypto.randomUUID(), exp: Math.floor(Date.now() / 1000) + 600,
      })).toString('base64url');
      const r = await chamar(base, 'GET', '/api/auth/session', { cookies: { ladoces_access: `${cabecalho}.${corpo}.` } });
      assert.equal(r.status, 401);
    });

    it('refresh não vale como access e access não vale como refresh', async () => {
      const { access, refresh } = await loginOk(base, 'dona@doces.test');
      const refreshComoAccess = await chamar(base, 'GET', '/api/auth/session', { cookies: { ladoces_access: refresh } });
      assert.equal(refreshComoAccess.status, 401);

      const accessComoRefresh = await chamar(base, 'POST', '/api/auth/refresh', { cookies: { ladoces_refresh: access } });
      assert.equal(accessComoRefresh.status, 401);
    });

    it('session ok devolve o usuário sem senha_hash', async () => {
      const { access } = await loginOk(base, 'gerente@doces.test');
      const r = await chamar(base, 'GET', '/api/auth/session', { cookies: { ladoces_access: access } });
      assert.equal(r.status, 200);
      assert.equal(r.json.user.papel, 'manager');
      assert.ok(!r.texto.includes('senha_hash'));
    });

    it('refresh rotaciona o par e o refresh antigo deixa de valer', async () => {
      const primeiro = await loginOk(base, 'dona@doces.test');
      const r1 = await chamar(base, 'POST', '/api/auth/refresh', { cookies: { ladoces_refresh: primeiro.refresh } });
      assert.equal(r1.status, 200);
      assert.ok(!r1.texto.includes('eyJ'), 'JWT apareceu no corpo do refresh');
      const novo = tokensDe(r1);
      assert.notEqual(novo.refresh, primeiro.refresh);
      assert.notEqual(novo.access, primeiro.access);

      const reuso = await chamar(base, 'POST', '/api/auth/refresh', { cookies: { ladoces_refresh: primeiro.refresh } });
      assert.equal(reuso.status, 401, 'refresh antigo ainda vale');

      const sessao = await chamar(base, 'GET', '/api/auth/session', { cookies: { ladoces_access: novo.access } });
      assert.equal(sessao.status, 200);

      const r2 = await chamar(base, 'POST', '/api/auth/refresh', { cookies: { ladoces_refresh: novo.refresh } });
      assert.equal(r2.status, 200, 'refresh novo deveria funcionar');
    });

    it('logout revoga access e refresh e apaga os cookies', async () => {
      const { access, refresh } = await loginOk(base, 'gerente@doces.test');
      const r = await chamar(base, 'POST', '/api/auth/logout', { cookies: { ladoces_access: access, ladoces_refresh: refresh } });
      assert.equal(r.status, 200);
      for (const nome of ['ladoces_access', 'ladoces_refresh']) {
        assert.equal(r.cookies[nome].valor, '', `${nome} não foi apagado`);
        assert.ok(
          r.cookies[nome].atributos.some((a) => a.startsWith('Expires=Thu, 01 Jan 1970')),
          `${nome} sem expiração no passado`
        );
      }

      const sessao = await chamar(base, 'GET', '/api/auth/session', { cookies: { ladoces_access: access } });
      assert.equal(sessao.status, 401, 'access revogado ainda vale');
      const refreshDepois = await chamar(base, 'POST', '/api/auth/refresh', { cookies: { ladoces_refresh: refresh } });
      assert.equal(refreshDepois.status, 401, 'refresh revogado ainda vale');
    });

    it('logout responde 200 mesmo sem cookie nenhum', async () => {
      const r = await chamar(base, 'POST', '/api/auth/logout');
      assert.equal(r.status, 200);
    });

    it('desativar o usuário no meio da sessão bloqueia a session', async () => {
      const { access } = await loginOk(base, 'gerente@doces.test');
      await pool.query('UPDATE users SET ativo = false WHERE id = $1', [ids.gerente]);
      try {
        const r = await chamar(base, 'GET', '/api/auth/session', { cookies: { ladoces_access: access } });
        assert.equal(r.status, 401);
      } finally {
        await pool.query('UPDATE users SET ativo = true WHERE id = $1', [ids.gerente]);
      }
    });

    it('papel insuficiente devolve 403 e o papel no corpo é ignorado', async () => {
      const { access } = await loginOk(base, 'atendente@doces.test');
      const semPermissao = await chamar(base, 'POST', '/teste/so-dono', {
        cookies: { ladoces_access: access },
        corpo: { papel: 'owner', role: 'owner' },
      });
      assert.equal(semPermissao.status, 403);

      const gerente = await loginOk(base, 'gerente@doces.test');
      const permitido = await chamar(base, 'POST', '/teste/dono-ou-gerente', { cookies: { ladoces_access: gerente.access } });
      assert.equal(permitido.status, 200);

      const naoPermitido = await chamar(base, 'POST', '/teste/so-dono', { cookies: { ladoces_access: gerente.access } });
      assert.equal(naoPermitido.status, 403);
    });

    it('cookies de acesso e de refresh não vazam o hash de senha em nenhuma resposta', async () => {
      const { access, refresh } = await loginOk(base, 'dona@doces.test');
      const sessao = await chamar(base, 'GET', '/api/auth/session', { cookies: { ladoces_access: access } });
      const renovado = await chamar(base, 'POST', '/api/auth/refresh', { cookies: { ladoces_refresh: refresh } });
      for (const r of [sessao, renovado]) {
        assert.ok(!r.texto.includes('senha_hash'));
        assert.ok(!r.texto.includes('$2b$'));
      }
    });
  });
});
