'use strict';
/**
 * Emissão e verificação dos tokens de sessão (JWT).
 *
 * - Access token: 15 minutos, assinado com TOKEN_SECRET.
 * - Refresh token: 7 dias, assinado com REFRESH_SECRET.
 * - Ambos levam `typ` ('access' ou 'refresh') e `jti` único. A verificação
 *   recusa token com `typ` trocado, então um refresh nunca vale como access e
 *   vice-versa, mesmo que os segredos sejam iguais por engano.
 * - Algoritmo fixado em HS256 na verificação (rejeita `alg: none` e afins).
 *
 * Os segredos são lidos do ambiente a cada chamada e nunca têm valor padrão:
 * sem o segredo, emitir ou verificar lança erro (vira 500 na rota).
 */
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');

const ALGORITMO = 'HS256';
const DURACAO_ACCESS_S = 15 * 60;
const DURACAO_REFRESH_S = 7 * 24 * 60 * 60;
const DURACAO_PLATFORM_S = 30 * 60;
const COOKIE_ACCESS = 'ladoces_access';
const COOKIE_REFRESH = 'ladoces_refresh';
const COOKIE_PLATFORM = 'ladoces_platform';
const TAMANHO_MAX_TOKEN = 4096;

function segredo(nome) {
  const valor = process.env[nome];
  if (!valor || !String(valor).trim()) {
    throw new Error(`${nome} não definido: não é possível emitir ou verificar tokens sem ele`);
  }
  return valor;
}

function emitir(typ, nomeSegredo, duracaoS, usuario) {
  return jwt.sign({ typ, sub: String(usuario.id) }, segredo(nomeSegredo), {
    algorithm: ALGORITMO,
    expiresIn: duracaoS,
    jwtid: crypto.randomUUID(),
  });
}

/** Devolve o JWT de acesso (string) para o usuário { id }. */
function emitirAccess(usuario) {
  return emitir('access', 'TOKEN_SECRET', DURACAO_ACCESS_S, usuario);
}

/** Devolve o JWT de refresh (string) para o usuário { id }. */
function emitirRefresh(usuario) {
  return emitir('refresh', 'REFRESH_SECRET', DURACAO_REFRESH_S, usuario);
}

/**
 * Verifica assinatura, algoritmo, expiração e `typ`. Devolve o payload ou null.
 * Token ausente, malformado, expirado ou de outro tipo vira null (sem detalhes).
 * Falta de segredo no ambiente lança erro, porque é defeito de configuração.
 */
function verificar(token, typEsperado, nomeSegredo) {
  const chave = segredo(nomeSegredo);
  if (typeof token !== 'string' || token.length === 0 || token.length > TAMANHO_MAX_TOKEN) {
    return null;
  }
  let payload;
  try {
    payload = jwt.verify(token, chave, { algorithms: [ALGORITMO] });
  } catch {
    return null;
  }
  if (!payload || typeof payload !== 'object') return null;
  if (payload.typ !== typEsperado) return null;
  if (typeof payload.jti !== 'string' || payload.jti.length === 0) return null;
  if (typeof payload.sub !== 'string' || !/^\d{1,15}$/.test(payload.sub)) return null;
  if (typeof payload.exp !== 'number') return null;
  return payload;
}

function verificarAccess(token) {
  return verificar(token, 'access', 'TOKEN_SECRET');
}

function verificarRefresh(token) {
  return verificar(token, 'refresh', 'REFRESH_SECRET');
}

/**
 * Token do administrador da plataforma (superadmin). Assinado com TOKEN_SECRET, mas com
 * `typ: 'platform'`: a verificação de access exige `typ: 'access'`, então este token nunca
 * vale como sessão de loja, e o de loja nunca vale como sessão de plataforma.
 * Sem refresh: expira em 30 minutos e precisa de novo login.
 */
function emitirPlatform(admin) {
  return emitir('platform', 'TOKEN_SECRET', DURACAO_PLATFORM_S, admin);
}

function verificarPlatform(token) {
  return verificar(token, 'platform', 'TOKEN_SECRET');
}

module.exports = {
  ALGORITMO,
  DURACAO_ACCESS_S,
  DURACAO_REFRESH_S,
  DURACAO_PLATFORM_S,
  COOKIE_ACCESS,
  COOKIE_REFRESH,
  COOKIE_PLATFORM,
  emitirAccess,
  emitirRefresh,
  emitirPlatform,
  verificarAccess,
  verificarRefresh,
  verificarPlatform,
};
