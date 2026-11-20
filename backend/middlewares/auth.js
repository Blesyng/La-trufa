'use strict';
/**
 * Middlewares de autenticação e autorização.
 *
 * exigeLogin: valida o access token (cookie httpOnly) e CONSULTA O BANCO a cada
 * requisição: usuário ativo, organização ativa e jti fora da token_blacklist.
 * Só então preenche req.user = { id, papel, organization_id }, com os valores
 * do banco (nunca do token nem do corpo da requisição).
 *
 * exigePapel(...papeis): 403 se req.user.papel não estiver na lista.
 */
const { verificarAccess, COOKIE_ACCESS } = require('../utils/tokens');

// sessoes_s: instante (em segundos, pelo relógio do banco) a partir do qual as sessões valem.
const SQL_ESTADO_USUARIO = `
  SELECT u.id, u.papel, u.organization_id, u.ativo,
         o.ativa AS organization_ativa,
         floor(extract(epoch from u.sessoes_validas_desde))::bigint AS sessoes_s,
         EXISTS (SELECT 1 FROM token_blacklist b WHERE b.jti = $2) AS revogado
    FROM users u
    JOIN organizations o ON o.id = u.organization_id
   WHERE u.id = $1`;

/**
 * Sessão revogada por troca de senha: token emitido antes de users.sessoes_validas_desde.
 * Compara em segundos (iat do JWT tem resolução de 1 s), sem tolerância.
 */
function sessaoRevogada(payload, sessoesS) {
  return typeof payload.iat !== 'number' || payload.iat < Number(sessoesS);
}

function naoAutenticado(res) {
  return res.status(401).json({ error: 'Não autenticado' });
}

function criarExigeLogin(pool) {
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('criarExigeLogin(pool): informe o pool do Postgres');
  }
  return async function exigeLogin(req, res, next) {
    const payload = verificarAccess(req.cookies ? req.cookies[COOKIE_ACCESS] : undefined);
    if (!payload) return naoAutenticado(res);

    const { rows } = await pool.query(SQL_ESTADO_USUARIO, [Number(payload.sub), payload.jti]);
    const linha = rows[0];
    if (!linha || !linha.ativo || !linha.organization_ativa || linha.revogado) {
      return naoAutenticado(res);
    }
    if (sessaoRevogada(payload, linha.sessoes_s)) {
      return naoAutenticado(res);
    }

    req.user = {
      id: Number(linha.id),
      papel: linha.papel,
      organization_id: Number(linha.organization_id),
    };
    return next();
  };
}

function exigePapel(...papeisPermitidos) {
  return function exigePapelMiddleware(req, res, next) {
    if (!req.user) return naoAutenticado(res);
    if (!papeisPermitidos.includes(req.user.papel)) {
      return res.status(403).json({ error: 'Permissão insuficiente' });
    }
    return next();
  };
}

module.exports = { criarExigeLogin, exigePapel, sessaoRevogada };
