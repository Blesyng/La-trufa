'use strict';
/**
 * Testes do runner de migrações e do schema mínimo de conta.
 * Requer TEST_DATABASE_URL (definida por scripts/testar.js, via `npm test`).
 * Cada teste cria o próprio banco e o remove ao final.
 */
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { Pool } = require('pg');
const { migrar, DIR_PADRAO } = require('../../db/migrate');

const URL_ADMIN = process.env.TEST_DATABASE_URL;
if (!URL_ADMIN) throw new Error('TEST_DATABASE_URL ausente: rode os testes com `npm test`');

const pools = [];
const bancos = [];
const pastasTemporarias = [];

function urlDoBanco(nome) {
  const url = new URL(URL_ADMIN);
  url.pathname = `/${nome}`;
  return url.toString();
}

/** Cria um banco novo e vazio e devolve um pool conectado a ele. */
async function novoBanco() {
  const nome = `teste_${crypto.randomBytes(6).toString('hex')}`;
  const admin = new Pool({ connectionString: URL_ADMIN });
  try {
    await admin.query(`CREATE DATABASE "${nome}"`);
  } finally {
    await admin.end();
  }
  bancos.push(nome);
  const pool = new Pool({ connectionString: urlDoBanco(nome) });
  pools.push(pool);
  return pool;
}

/** Cria uma pasta temporária com os arquivos informados ({nome: conteudo}). */
function pastaComMigracoes(arquivos) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ladoces-migr-'));
  pastasTemporarias.push(dir);
  for (const [nome, conteudo] of Object.entries(arquivos)) {
    fs.writeFileSync(path.join(dir, nome), conteudo, 'utf8');
  }
  return dir;
}

async function tabelaExiste(pool, nome) {
  const { rows } = await pool.query('SELECT to_regclass($1) AS oid', [`public.${nome}`]);
  return rows[0].oid !== null;
}

async function criarOrganizacao(pool, slug = 'confeitaria-teste') {
  const { rows } = await pool.query(
    'INSERT INTO organizations (nome, slug) VALUES ($1, $2) RETURNING id',
    ['Confeitaria Teste', slug]
  );
  return rows[0].id;
}

after(async () => {
  for (const pool of pools) {
    await pool.end().catch(() => {});
  }
  const admin = new Pool({ connectionString: URL_ADMIN });
  try {
    for (const nome of bancos) {
      await admin.query(`DROP DATABASE IF EXISTS "${nome}" WITH (FORCE)`);
    }
  } finally {
    await admin.end();
  }
  for (const dir of pastasTemporarias) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/** Pasta temporária só com a migração 0001: estes testes não podem depender das migrações futuras. */
function pastaSo0001() {
  return pastaComMigracoes({
    '0001_conta.sql': fs.readFileSync(path.join(DIR_PADRAO, '0001_conta.sql'), 'utf8'),
  });
}

test('migrar() com a pasta padrão aplica todas as migrações em ordem numérica, começando pela 0001', async () => {
  const pool = await novoBanco();
  const { aplicadas } = await migrar(pool);
  assert.equal(aplicadas[0], '0001_conta.sql');
  assert.deepEqual([...aplicadas], [...aplicadas].sort());
  const segunda = await migrar(pool);
  assert.deepEqual(segunda.aplicadas, [], 'segunda execução não reaplica nada');
});

test('aplica 0001 do zero e cria as tabelas de conta, sem seed', async () => {
  const pool = await novoBanco();
  const { aplicadas } = await migrar(pool, { dir: pastaSo0001() });
  assert.deepEqual(aplicadas, ['0001_conta.sql']);

  for (const tabela of [
    'schema_migrations',
    'organizations',
    'users',
    'platform_admins',
    'token_blacklist',
    'activity_logs',
    'access_logs',
    'user_consents',
    'legal_documents',
  ]) {
    assert.equal(await tabelaExiste(pool, tabela), true, `tabela ${tabela} deveria existir`);
  }

  const { rows } = await pool.query('SELECT count(*)::int AS n FROM organizations');
  assert.equal(rows[0].n, 0, 'não deve haver organizações de seed');
  const admins = await pool.query('SELECT count(*)::int AS n FROM platform_admins');
  assert.equal(admins.rows[0].n, 0, 'não deve haver superadmin de seed');
});

test('segunda execução não reaplica nada', async () => {
  const pool = await novoBanco();
  await migrar(pool);
  const antes = await pool.query('SELECT nome, aplicada_em FROM schema_migrations ORDER BY id');

  const segunda = await migrar(pool);
  assert.deepEqual(segunda.aplicadas, []);

  const depois = await pool.query('SELECT nome, aplicada_em FROM schema_migrations ORDER BY id');
  assert.deepEqual(depois.rows, antes.rows);
});

test('migração com erro faz rollback e não é registrada', async () => {
  const pool = await novoBanco();
  const dir = pastaComMigracoes({
    '0001_base.sql': 'CREATE TABLE base (id int);',
    '0002_quebrada.sql': 'CREATE TABLE parcial (id int); SELECT * FROM tabela_que_nao_existe;',
  });

  await assert.rejects(migrar(pool, { dir }), /Falha na migração 0002_quebrada\.sql/);

  assert.equal(await tabelaExiste(pool, 'base'), true, '0001 deveria ter sido aplicada');
  assert.equal(await tabelaExiste(pool, 'parcial'), false, 'o CREATE da 0002 deveria ter sido desfeito');

  const { rows } = await pool.query('SELECT nome FROM schema_migrations ORDER BY id');
  assert.deepEqual(rows.map((r) => r.nome), ['0001_base.sql']);
});

test('checksum alterado em migração aplicada é detectado', async () => {
  const pool = await novoBanco();
  const dir = pastaComMigracoes({ '0001_base.sql': 'CREATE TABLE base (id int);' });
  await migrar(pool, { dir });

  fs.writeFileSync(path.join(dir, '0001_base.sql'), 'CREATE TABLE base (id bigint);', 'utf8');

  await assert.rejects(migrar(pool, { dir }), /Checksum divergente.*0001_base\.sql/);
});

test('execuções concorrentes não corrompem o controle de migrações', async () => {
  const pool1 = await novoBanco();
  const pool2 = new Pool({ connectionString: urlDoBanco(bancos[bancos.length - 1]) });
  pools.push(pool2);

  const dir = pastaSo0001();
  const [r1, r2] = await Promise.all([migrar(pool1, { dir }), migrar(pool2, { dir })]);
  assert.equal(r1.aplicadas.length + r2.aplicadas.length, 1, 'a 0001 deve ser aplicada uma única vez');

  const { rows } = await pool1.query('SELECT count(*)::int AS n FROM schema_migrations');
  assert.equal(rows[0].n, 1);
});

test('users rejeita papel superadmin (CHECK de papel)', async () => {
  const pool = await novoBanco();
  await migrar(pool);
  const orgId = await criarOrganizacao(pool);

  await assert.rejects(
    pool.query(
      `INSERT INTO users (organization_id, email, senha_hash, nome, papel)
       VALUES ($1, 'x@exemplo.com', 'hash', 'X', 'superadmin')`,
      [orgId]
    ),
    (erro) => erro.code === '23514'
  );
});

test('email duplicado com outra caixa é rejeitado', async () => {
  const pool = await novoBanco();
  await migrar(pool);
  const orgId = await criarOrganizacao(pool);

  await pool.query(
    `INSERT INTO users (organization_id, email, senha_hash, nome, papel)
     VALUES ($1, 'Ana@Exemplo.com', 'hash', 'Ana', 'owner')`,
    [orgId]
  );

  await assert.rejects(
    pool.query(
      `INSERT INTO users (organization_id, email, senha_hash, nome, papel)
       VALUES ($1, 'ana@exemplo.com', 'hash', 'Ana 2', 'staff')`,
      [orgId]
    ),
    (erro) => erro.code === '23505'
  );
});

test('platform_admins existe como tabela separada de users', async () => {
  const pool = await novoBanco();
  await migrar(pool);

  assert.equal(await tabelaExiste(pool, 'platform_admins'), true);
  const { rows } = await pool.query(
    `SELECT column_name FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'platform_admins'`
  );
  const colunas = rows.map((r) => r.column_name);
  assert.ok(!colunas.includes('organization_id'), 'superadmin não pertence a uma loja');
  assert.ok(!colunas.includes('papel'), 'superadmin não tem papel dentro de users');
});

test('user_consents é append-only (UPDATE e DELETE bloqueados)', async () => {
  const pool = await novoBanco();
  await migrar(pool);
  const orgId = await criarOrganizacao(pool);
  const { rows } = await pool.query(
    `INSERT INTO users (organization_id, email, senha_hash, nome, papel)
     VALUES ($1, 'dona@exemplo.com', 'hash', 'Dona', 'owner') RETURNING id`,
    [orgId]
  );
  const userId = rows[0].id;
  await pool.query(
    `INSERT INTO user_consents (user_id, documento, versao, ip) VALUES ($1, 'termos', '1', '127.0.0.1')`,
    [userId]
  );

  await assert.rejects(pool.query('UPDATE user_consents SET versao = $1', ['2']), /append-only/);
  await assert.rejects(pool.query('DELETE FROM user_consents'), /append-only/);
});

test('CLI sem DATABASE_URL falha com mensagem clara', () => {
  const env = { ...process.env };
  delete env.DATABASE_URL;
  const resultado = spawnSync(process.execPath, [path.join(DIR_PADRAO, '..', 'migrate.js')], {
    env,
    encoding: 'utf8',
  });
  assert.equal(resultado.status, 1);
  assert.match(resultado.stderr, /DATABASE_URL não definida/);
});
