'use strict';
/**
 * Escopo por organização (multi-tenant) e autenticação do administrador da plataforma.
 *
 * escopo(req): devolve { organizationId } vindo de req.user, que o exigeLogin preenche
 *   com os dados do BANCO. Nunca leia organization_id de corpo, query string ou URL.
 * idDoParametro(valor): valida id inteiro positivo (de URL ou corpo) e devolve Number ou null.
 *   Sem isso, '1 OR 1=1' ou '1.5' chegariam ao SQL ou ao banco como texto inesperado.
 * criarExigePlataforma(pool): exige token de plataforma válido e admin ativo, consultando o
 *   banco a cada requisição (desativar o admin vale na hora).
 */
const { verificarPlatform, COOKIE_PLATFORM } = require('../utils/tokens');

// Até 16 dígitos sem zero à esquerda; o teste de inteiro seguro vem depois.
const PADRAO_ID = /^[1-9][0-9]{0,15}$/;

/**
 * Organização da requisição autenticada. Lança erro se não houver usuário: rota de loja
 * sem exigeLogin é defeito de programação, não resposta ao cliente.
 */
function escopo(req) {
  const organizationId = req && req.user ? req.user.organization_id : undefined;
  if (!Number.isSafeInteger(organizationId) || organizationId <= 0) {
    throw new Error('escopo(req): requisição sem usuário autenticado (falta exigeLogin na rota)');
  }
  return { organizationId };
}

/** Id inteiro positivo seguro ou null. Aceita número ou texto de dígitos; rejeita o resto. */
function idDoParametro(valor) {
  if (typeof valor === 'number') {
    return Number.isSafeInteger(valor) && valor > 0 ? valor : null;
  }
  if (typeof valor !== 'string' || !PADRAO_ID.test(valor)) return null;
  const numero = Number(valor);
  return Number.isSafeInteger(numero) ? numero : null;
}

const SQL_ADMIN_ATIVO = `
  SELECT a.id, a.email,
         EXISTS (SELECT 1 FROM token_blacklist b WHERE b.jti = $2) AS revogado
    FROM platform_admins a
   WHERE a.id = $1 AND a.ativo`;

function naoAutenticado(res) {
  return res.status(401).json({ error: 'Não autenticado' });
}

function criarExigePlataforma(pool) {
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('criarExigePlataforma(pool): informe o pool do Postgres');
  }
  return async function exigePlataforma(req, res, next) {
    const payload = verificarPlatform(req.cookies ? req.cookies[COOKIE_PLATFORM] : undefined);
    if (!payload) return naoAutenticado(res);

    const { rows } = await pool.query(SQL_ADMIN_ATIVO, [Number(payload.sub), payload.jti]);
    const linha = rows[0];
    if (!linha || linha.revogado) return naoAutenticado(res);

    req.platformAdmin = { id: Number(linha.id), email: linha.email };
    return next();
  };
}

module.exports = { escopo, idDoParametro, criarExigePlataforma };
