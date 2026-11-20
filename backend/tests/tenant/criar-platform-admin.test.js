'use strict';
/**
 * Testes do script scripts/criar-platform-admin.js: falha sem variáveis, valida a senha
 * (mínimo 12), grava com bcrypt custo 12 e nunca imprime a senha.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const bcrypt = require('bcrypt');
const { lerEntrada, criarPlatformAdmin, MIN_SENHA } = require('../../scripts/criar-platform-admin');
const { criarBanco } = require('./ambiente');

const execArquivo = promisify(execFile);
const SCRIPT = path.join(__dirname, '..', '..', 'scripts', 'criar-platform-admin.js');
const SENHA_VALIDA = 'Senha-admin-longa-2026';

let banco;

/** Roda o script com ambiente controlado. Devolve { codigo, stdout, stderr }. */
async function rodarScript(ambiente) {
  try {
    const { stdout, stderr } = await execArquivo(process.execPath, [SCRIPT], {
      env: { PATH: process.env.PATH, NODE_ENV: 'test', LOG_LEVEL: 'error', ...ambiente },
    });
    return { codigo: 0, stdout, stderr };
  } catch (erro) {
    return { codigo: erro.code, stdout: erro.stdout || '', stderr: erro.stderr || '' };
  }
}

describe('script de criação do administrador da plataforma', () => {
  before(async () => {
    banco = await criarBanco('script');
  });

  after(async () => {
    if (banco) await banco.derrubar();
  });

  it('lerEntrada sem variáveis lança erro citando os nomes, sem valores', () => {
    assert.throws(() => lerEntrada({}), (erro) => {
      assert.match(erro.message, /PLATFORM_ADMIN_EMAIL/);
      assert.match(erro.message, /PLATFORM_ADMIN_PASSWORD/);
      return true;
    });
  });

  it('lerEntrada recusa senha com menos de 12 caracteres e aceita 12', () => {
    assert.equal(MIN_SENHA, 12);
    assert.throws(
      () => lerEntrada({ PLATFORM_ADMIN_EMAIL: 'admin@plataforma.test', PLATFORM_ADMIN_PASSWORD: 'a'.repeat(11) }),
      /pelo menos 12 caracteres/
    );
    const ok = lerEntrada({ PLATFORM_ADMIN_EMAIL: ' Admin@Plataforma.TEST ', PLATFORM_ADMIN_PASSWORD: 'a'.repeat(12) });
    assert.equal(ok.email, 'admin@plataforma.test');
  });

  it('lerEntrada recusa e-mail sem formato válido', () => {
    assert.throws(
      () => lerEntrada({ PLATFORM_ADMIN_EMAIL: 'sem-arroba', PLATFORM_ADMIN_PASSWORD: SENHA_VALIDA }),
      /PLATFORM_ADMIN_EMAIL inválido/
    );
  });

  it('processo sem as variáveis sai com código 1 e mensagem clara', async () => {
    const r = await rodarScript({});
    assert.equal(r.codigo, 1);
    assert.match(r.stderr, /PLATFORM_ADMIN_EMAIL/);
    assert.match(r.stderr, /PLATFORM_ADMIN_PASSWORD/);
  });

  it('processo com senha curta falha sem ecoar a senha', async () => {
    const senhaCurta = 'curta-123';
    const r = await rodarScript({
      PLATFORM_ADMIN_EMAIL: 'admin@plataforma.test',
      PLATFORM_ADMIN_PASSWORD: senhaCurta,
      DATABASE_URL: banco.url,
    });
    assert.equal(r.codigo, 1);
    assert.match(r.stderr, /12 caracteres/);
    assert.ok(!r.stderr.includes(senhaCurta) && !r.stdout.includes(senhaCurta), 'senha apareceu na saída');
  });

  it('processo com variáveis mas sem DATABASE_URL falha com código 1', async () => {
    const r = await rodarScript({
      PLATFORM_ADMIN_EMAIL: 'admin@plataforma.test',
      PLATFORM_ADMIN_PASSWORD: SENHA_VALIDA,
    });
    assert.equal(r.codigo, 1);
    assert.match(r.stderr, /DATABASE_URL/);
  });

  it('processo com dados válidos cria o administrador com hash bcrypt custo 12 e não imprime a senha', async () => {
    const r = await rodarScript({
      PLATFORM_ADMIN_EMAIL: 'Novo@Plataforma.test',
      PLATFORM_ADMIN_PASSWORD: SENHA_VALIDA,
      DATABASE_URL: banco.url,
    });
    assert.equal(r.codigo, 0, `script falhou: ${r.stderr}`);
    assert.ok(!r.stdout.includes(SENHA_VALIDA) && !r.stderr.includes(SENHA_VALIDA), 'senha impressa');

    const { rows } = await banco.pool.query("SELECT email, senha_hash, ativo FROM platform_admins WHERE email = 'novo@plataforma.test'");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].ativo, true);
    assert.ok(rows[0].senha_hash.startsWith('$2b$12$'), 'custo bcrypt diferente de 12');
    assert.equal(await bcrypt.compare(SENHA_VALIDA, rows[0].senha_hash), true);
  });

  it('e-mail de administrador já existente falha com mensagem genérica', async () => {
    const r = await rodarScript({
      PLATFORM_ADMIN_EMAIL: 'NOVO@plataforma.test',
      PLATFORM_ADMIN_PASSWORD: SENHA_VALIDA,
      DATABASE_URL: banco.url,
    });
    assert.equal(r.codigo, 1);
    assert.match(r.stderr, /Já existe administrador/);
  });

  it('erro de banco na gravação não vaza a mensagem original', async () => {
    const poolFalho = {
      query: async () => {
        throw new Error('conexão recusada em 10.0.0.5 segredo-banco');
      },
    };
    await assert.rejects(
      criarPlatformAdmin(poolFalho, { email: 'x@plataforma.test', senha: SENHA_VALIDA }),
      (erro) => {
        assert.match(erro.message, /Falha ao gravar o administrador/);
        assert.ok(!erro.message.includes('segredo-banco'));
        assert.ok(!erro.message.includes('10.0.0.5'));
        return true;
      }
    );
  });
});
