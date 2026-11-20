'use strict';
/**
 * Cria um administrador da plataforma (superadmin). É a ÚNICA forma de criar um, por CLI:
 * não existe rota pública para isso.
 *
 * Uso:
 *   PLATFORM_ADMIN_EMAIL=... PLATFORM_ADMIN_PASSWORD=... DATABASE_URL=... \
 *     node scripts/criar-platform-admin.js
 *
 * Não há valor padrão para nenhuma variável. A senha tem no mínimo 12 caracteres e nunca
 * é impressa. O hash é bcrypt de custo 12.
 */
const bcrypt = require('bcrypt');
const { Pool } = require('pg');

const CUSTO_BCRYPT = 12;
const MIN_SENHA = 12;
const MAX_SENHA = 200;
const FORMATO_EMAIL = /^[^\s@]+@[^\s@]+$/;
const CODIGO_UNIQUE_VIOLATION = '23505';

/**
 * Lê e valida as variáveis de ambiente. Lança Error com mensagem que NÃO contém a senha.
 * Devolve { email, senha }.
 */
function lerEntrada(ambiente) {
  const ausentes = ['PLATFORM_ADMIN_EMAIL', 'PLATFORM_ADMIN_PASSWORD'].filter(
    (nome) => !ambiente[nome] || !String(ambiente[nome]).trim()
  );
  if (ausentes.length > 0) {
    throw new Error(
      `Variáveis ausentes: ${ausentes.join(', ')}. Defina as duas (não há valores padrão).`
    );
  }

  const email = ambiente.PLATFORM_ADMIN_EMAIL.trim().toLowerCase();
  if (email.length > 254 || !FORMATO_EMAIL.test(email)) {
    throw new Error('PLATFORM_ADMIN_EMAIL inválido.');
  }

  const senha = ambiente.PLATFORM_ADMIN_PASSWORD;
  if (senha.length < MIN_SENHA) {
    throw new Error(`PLATFORM_ADMIN_PASSWORD deve ter pelo menos ${MIN_SENHA} caracteres.`);
  }
  if (senha.length > MAX_SENHA) {
    throw new Error(`PLATFORM_ADMIN_PASSWORD deve ter no máximo ${MAX_SENHA} caracteres.`);
  }
  return { email, senha };
}

/** Grava o administrador. Devolve { id, email }. E-mail repetido lança erro com mensagem genérica. */
async function criarPlatformAdmin(pool, { email, senha }) {
  const senhaHash = await bcrypt.hash(senha, CUSTO_BCRYPT);
  try {
    const { rows } = await pool.query(
      'INSERT INTO platform_admins (email, senha_hash) VALUES ($1, $2) RETURNING id, email',
      [email, senhaHash]
    );
    return { id: Number(rows[0].id), email: rows[0].email };
  } catch (erro) {
    if (erro && erro.code === CODIGO_UNIQUE_VIOLATION) {
      throw new Error('Já existe administrador da plataforma com este e-mail.');
    }
    throw new Error('Falha ao gravar o administrador (verifique DATABASE_URL e as migrações).');
  }
}

async function principal(ambiente) {
  let entrada;
  try {
    entrada = lerEntrada(ambiente);
  } catch (erro) {
    console.error(erro.message);
    return 1;
  }

  if (!ambiente.DATABASE_URL) {
    console.error('DATABASE_URL não definida.');
    return 1;
  }

  const pool = new Pool({ connectionString: ambiente.DATABASE_URL });
  try {
    const admin = await criarPlatformAdmin(pool, entrada);
    console.log(`Administrador da plataforma criado (id ${admin.id}, e-mail ${admin.email}).`);
    return 0;
  } catch (erro) {
    console.error(erro.message);
    return 1;
  } finally {
    await pool.end();
  }
}

module.exports = { lerEntrada, criarPlatformAdmin, MIN_SENHA };

if (require.main === module) {
  principal(process.env).then((codigo) => {
    process.exitCode = codigo;
  });
}
