'use strict';
/**
 * Rotas de relatórios (/api/relatorios), somente leitura.
 *
 *  GET  /inicio?dia=            qualquer papel; staff recebe só vendas (sem custo, lucro e horas)
 *  GET  /canais?de=&ate=        owner/manager: WhatsApp x 99Food, por sabor e veredito
 *  GET  /resumo?de=&ate=       owner/manager: para onde foi o dinheiro, horas, descontos e repasse da 99
 *  POST /simular                owner/manager: lucro do período com taxas/preço hipotéticos da 99
 *  GET  /financeiro?mes=&meses= owner/manager: resumo do mês e série de 1 a 12 meses
 */
const express = require('express');
const { criarExigeLogin, exigePapel } = require('../../middlewares/auth');
const { escopo } = require('../../middlewares/tenant');
const { responderErro } = require('../../utils/http');
const servico = require('./servico');

const somenteGestao = exigePapel('owner', 'manager');

function criarRotasRelatorios({ pool } = {}) {
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('criarRotasRelatorios({ pool }): informe o pool do Postgres');
  }
  const router = express.Router();
  router.use(criarExigeLogin(pool));

  router.get('/inicio', async (req, res) => {
    try {
      const { organizationId } = escopo(req);
      return res.status(200).json(await servico.inicio(pool, organizationId, req.user.papel, req.query.dia));
    } catch (erro) {
      return responderErro(res, erro);
    }
  });

  router.get('/canais', somenteGestao, async (req, res) => {
    try {
      const { organizationId } = escopo(req);
      return res.status(200).json(await servico.relatorioCanais(pool, organizationId, req.query.de, req.query.ate));
    } catch (erro) {
      return responderErro(res, erro);
    }
  });

  router.get('/resumo', somenteGestao, async (req, res) => {
    try {
      const { organizationId } = escopo(req);
      return res.status(200).json(await servico.resumoDoPeriodo(pool, organizationId, req.query.de, req.query.ate));
    } catch (erro) {
      return responderErro(res, erro);
    }
  });

  router.post('/simular', somenteGestao, async (req, res) => {
    try {
      const { organizationId } = escopo(req);
      return res.status(200).json(await servico.simular(pool, organizationId, req.body));
    } catch (erro) {
      return responderErro(res, erro);
    }
  });

  router.get('/financeiro', somenteGestao, async (req, res) => {
    try {
      const { organizationId } = escopo(req);
      return res.status(200).json(await servico.financeiro(pool, organizationId, req.query.mes, req.query.meses));
    } catch (erro) {
      return responderErro(res, erro);
    }
  });

  return router;
}

module.exports = { criarRotasRelatorios };
