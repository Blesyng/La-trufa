'use strict';

const express = require('express');
const rateLimit = require('express-rate-limit');
const { criarExigeLogin } = require('../../middlewares/auth');
const { escopo, idDoParametro } = require('../../middlewares/tenant');
const servico = require('./servico');

function responder(res, erro) {
  if (erro && erro.status) return res.status(erro.status).json({ error: erro.message });
  throw erro;
}

function criarRotasFidelidade({ pool } = {}) {
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('criarRotasFidelidade({ pool }): informe o pool do Postgres');
  }

  const router = express.Router();
  const exigeLogin = criarExigeLogin(pool);

  const limitadorPontuacao = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 15,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.' },
  });

  // --- Rotas públicas (QR Code fixo na embalagem) ---
  router.get('/publico/config', async (_req, res) => {
    try {
      const { config } = await servico.consultarCartaoPublico(pool, '11999999999');
      return res.json({ config });
    } catch (erro) {
      return responder(res, erro);
    }
  });

  router.get('/publico/cartao', async (req, res) => {
    try {
      const dados = await servico.consultarCartaoPublico(pool, req.query.whatsapp);
      return res.json(dados);
    } catch (erro) {
      return responder(res, erro);
    }
  });

  router.post('/publico/pontuar', limitadorPontuacao, async (req, res) => {
    try {
      const resultado = await servico.pontuarPublico(pool, req.body || {});
      return res.json(resultado);
    } catch (erro) {
      return responder(res, erro);
    }
  });

  // --- Rotas autenticadas (Painel da Vendedora) ---
  router.use(exigeLogin);

  router.get('/config', async (req, res) => {
    try {
      const config = await servico.obterOuCriarConfig(pool, escopo(req).organizationId);
      return res.json({ config });
    } catch (erro) {
      return responder(res, erro);
    }
  });

  router.put('/config', async (req, res) => {
    try {
      const config = await servico.atualizarConfig(pool, escopo(req).organizationId, req.body || {});
      return res.json({ config });
    } catch (erro) {
      return responder(res, erro);
    }
  });

  router.get('/codigos', async (req, res) => {
    try {
      const codigos = await servico.listarCodigos(pool, escopo(req).organizationId);
      return res.json({ codigos });
    } catch (erro) {
      return responder(res, erro);
    }
  });

  router.post('/codigos', async (req, res) => {
    try {
      const codigos = await servico.gerarCodigos(pool, escopo(req).organizationId, req.body || {});
      return res.status(201).json({ codigos });
    } catch (erro) {
      return responder(res, erro);
    }
  });

  router.get('/leads', async (req, res) => {
    try {
      const leads = await servico.listarLeads(pool, escopo(req).organizationId);
      return res.json({ leads });
    } catch (erro) {
      return responder(res, erro);
    }
  });

  router.post('/leads/:clienteId/resgatar', async (req, res) => {
    try {
      const clienteId = idDoParametro(req.params.clienteId);
      const cliente = await servico.resgatarPremio(pool, escopo(req).organizationId, clienteId);
      return res.json({ cliente });
    } catch (erro) {
      return responder(res, erro);
    }
  });

  return router;
}

module.exports = { criarRotasFidelidade };
