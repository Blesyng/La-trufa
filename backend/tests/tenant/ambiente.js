'use strict';
/**
 * Ambiente compartilhado pelos testes de tenant (equipe, plataforma, script).
 * Não termina em .test.js: o runner não executa este arquivo como suíte.
 *
 * Cada arquivo de teste cria o PRÓPRIO banco dentro do Postgres descartável de
 * TEST_DATABASE_URL (subido por scripts/testar.js, via `npm test`) e o derruba no fim.
 * Os segredos JWT são aleatórios a cada execução.
 */
process.env.TOKEN_SECRET = require('node:crypto').randomBytes(32).toString('hex');
process.env.REFRESH_SECRET = require('node:crypto').randomBytes(32).toString('hex');
process.env.LOG_LEVEL = 'error';
process.env.NODE_ENV = 'test';

const crypto = require('node:crypto');
const bcrypt = require('bcrypt');
const { Pool, Client } = require('pg');
const { migrar } = require('../../db/migrate');

const URL_ADMIN = process.env.TEST_DATABASE_URL;
const SENHA_PADRAO = 'Senha-de-teste-123';
const LIMITE_ALTO = { ipMax: 1000, emailMax: 1000, plataformaIpMax: 1000 };

function urlDoBanco(nome) {
  const url = new URL(URL_ADMIN);
  url.pathname = `/${nome}`;
  return url.toString();
}

async function aguardarPostgres(url) {
  for (let tentativa = 0; tentativa < 60; tentativa++) {
    const cliente = new Client({ connectionString: url });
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

/** Cria banco novo, aplica migrações e devolve { pool, url, derrubar }. */
async function criarBanco(prefixo) {
  if (!URL_ADMIN) throw new Error('TEST_DATABASE_URL ausente: rode os testes com `npm test`');
  const nome = `${prefixo}_${crypto.randomBytes(6).toString('hex')}`;
  const admin = new Pool({ connectionString: URL_ADMIN });
  await admin.query(`CREATE DATABASE "${nome}"`);
  await admin.end();

  const url = urlDoBanco(nome);
  await aguardarPostgres(url);
  const pool = new Pool({ connectionString: url, max: 5 });
  await migrar(pool);

  return {
    pool,
    url,
    async derrubar() {
      await pool.end();
      const limpeza = new Pool({ connectionString: URL_ADMIN });
      await limpeza.query(`DROP DATABASE IF EXISTS "${nome}" WITH (FORCE)`).catch(() => {});
      await limpeza.end();
    },
  };
}

/** Sobe o app numa porta livre. Devolve { base, fechar }. */
async function subir(app) {
  return new Promise((resolve) => {
    const servidor = app.listen(0, '127.0.0.1', () => {
      resolve({
        base: `http://127.0.0.1:${servidor.address().port}`,
        fechar: () => new Promise((r) => servidor.close(r)),
      });
    });
  });
}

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

/** Chamada HTTP de teste. `cookies` é objeto { nome: valor }. */
async function chamar(base, metodo, caminho, { corpo, cookies } = {}) {
  const cabecalhos = {};
  if (corpo !== undefined) cabecalhos['content-type'] = 'application/json';
  if (cookies) {
    cabecalhos.cookie = Object.entries(cookies).map(([nome, valor]) => `${nome}=${valor}`).join('; ');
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
  return { status: res.status, texto, json, cookies: lerCookiesSetados(res) };
}

async function criarOrganizacao(pool, { nome, slug, ativa = true }) {
  const { rows } = await pool.query(
    'INSERT INTO organizations (nome, slug, ativa) VALUES ($1, $2, $3) RETURNING id',
    [nome, slug, ativa]
  );
  return Number(rows[0].id);
}

async function criarUsuario(pool, { org, email, papel, nome, ativo = true, senha = SENHA_PADRAO }) {
  const hash = await bcrypt.hash(senha, 12);
  const { rows } = await pool.query(
    'INSERT INTO users (organization_id, email, senha_hash, nome, papel, ativo, email_confirmado_em) VALUES ($1, $2, $3, $4, $5, $6, now()) RETURNING id',
    [org, email, hash, nome, papel, ativo]
  );
  return Number(rows[0].id);
}

module.exports = {
  URL_ADMIN,
  SENHA_PADRAO,
  LIMITE_ALTO,
  criarBanco,
  subir,
  chamar,
  criarOrganizacao,
  criarUsuario,
};
