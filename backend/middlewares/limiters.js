'use strict';
/**
 * Limites de tentativas de login.
 *
 * - Por IP: 20 tentativas a cada 15 minutos (todas, sucesso ou não).
 * - Por e-mail normalizado: 5 FALHAS a cada 15 minutos. Sucessos não contam.
 *   Ao estourar, a conta fica bloqueada mesmo com a senha certa até a janela passar.
 *
 * Os dois devolvem a mesma mensagem 429, genérica, para não revelar qual limite
 * foi atingido nem se o e-mail existe. Os limites podem ser trocados pela fábrica
 * (usado pelos testes); os padrões são os de produção.
 */
const rateLimit = require('express-rate-limit');
const { ipKeyGenerator } = require('express-rate-limit');

const JANELA_PADRAO_MS = 15 * 60 * 1000;
const IP_MAX_PADRAO = 20;
const EMAIL_MAX_PADRAO = 5;
const MENSAGEM_429 = { error: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.' };

/** E-mail normalizado (trim + minúsculas), ou null se o valor não for string. */
function normalizarEmail(valor) {
  if (typeof valor !== 'string') return null;
  const normalizado = valor.trim().toLowerCase();
  return normalizado.length > 0 ? normalizado : null;
}

function criarLimitadoresLogin(opcoes = {}) {
  const janelaMs = opcoes.janelaMs ?? JANELA_PADRAO_MS;
  const ipMax = opcoes.ipMax ?? IP_MAX_PADRAO;
  const emailMax = opcoes.emailMax ?? EMAIL_MAX_PADRAO;

  const porIp = rateLimit({
    windowMs: janelaMs,
    limit: ipMax,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `ip:${ipKeyGenerator(req.ip)}`,
    message: MENSAGEM_429,
  });

  // Só conta falhas: a requisição bem-sucedida é descontada pelo próprio express-rate-limit.
  // Sem e-mail válido no corpo, o limitador não se aplica (o 400 cuida disso).
  const porEmail = rateLimit({
    windowMs: janelaMs,
    limit: emailMax,
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    skip: (req) => normalizarEmail(req.body && req.body.email) === null,
    keyGenerator: (req) => `email:${normalizarEmail(req.body.email)}`,
    message: MENSAGEM_429,
  });

  return { porIp, porEmail };
}

module.exports = { criarLimitadoresLogin, normalizarEmail };
