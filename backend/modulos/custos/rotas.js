'use strict';
/**
 * Rotas de custos e taxas (/api/custos).
 *
 *  GET /config  qualquer papel da loja: valor da hora, gás/luz/água, taxas de pagamento, entrega
 *               própria, margem desejada e taxas da 99Food (ver servico.js).
 *  PUT /config  só owner e manager. Corpo parcial: o que não vem mantém o valor atual.
 *
 * Todo acesso passa por escopo(req).organizationId.
 */
const express = require('express');
const { criarExigeLogin, exigePapel } = require('../../middlewares/auth');
const { escopo } = require('../../middlewares/tenant');
const servico = require('./servico');

const somenteGestao = exigePapel('owner', 'manager');

function responder(res, erro) {
  if (erro && erro.status) return res.status(erro.status).json({ error: erro.message });
  throw erro;
}

function criarRotasCustos({ pool } = {}) {
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('criarRotasCustos({ pool }): informe o pool do Postgres');
  }
  const router = express.Router();
  router.use(criarExigeLogin(pool));

  router.get('/config', async (req, res) => {
    const { organizationId } = escopo(req);
    return res.status(200).json(await servico.lerConfig(pool, organizationId));
  });

  router.put('/config', somenteGestao, async (req, res) => {
    const { organizationId } = escopo(req);
    try {
      return res.status(200).json(await servico.gravarConfig(pool, organizationId, req.body, req.user.id));
    } catch (erro) {
      return responder(res, erro);
    }
  });

  return router;
}

module.exports = { criarRotasCustos };
