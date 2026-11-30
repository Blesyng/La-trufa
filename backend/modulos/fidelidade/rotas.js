'use strict';

const express = require('express');
const { criarExigeLogin } = require('../../middlewares/auth');
const { escopo, idDoParametro } = require('../../middlewares/tenant');
const servico = require('./servico');
const publico = require('./publico');
const painel = require('./painel');

function responder(res, erro) {
  if (erro && erro.status) return res.status(erro.status).json({ error: erro.message });
  throw erro;
}

/** Envolve um handler async: erros de regra viram JSON com status; o resto sobe. */
function rota(fn) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (erro) {
      responder(res, erro);
    }
  };
}

function tokenDe(req) {
  const auth = req.get('authorization') || '';
  if (/^Bearer /i.test(auth)) return auth.slice(7).trim();
  return req.get('x-cartao-token') || '';
}

function criarRotasFidelidade({ pool } = {}) {
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('criarRotasFidelidade({ pool }): informe o pool do Postgres');
  }
  const router = express.Router();
  const exigeLogin = criarExigeLogin(pool);

  // --- Públicas (QR da embalagem). Cache proibido: dados do cliente. ---
  router.use('/publico', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  router.get('/publico/config', rota(async (req, res) => {
    res.json(await publico.consultarConfig(pool, req.query.l));
  }));

  router.post('/publico/cadastro', rota(async (req, res) => {
    const { l, nome, whatsapp } = req.body || {};
    res.status(201).json(await publico.cadastrar(pool, { slug: l, nome, whatsapp, ip: req.ip }));
  }));

  router.get('/publico/cartao', rota(async (req, res) => {
    res.json(await publico.cartao(pool, tokenDe(req), req.ip));
  }));

  router.post('/publico/validar', rota(async (req, res) => {
    res.json(await publico.validarCodigo(pool, tokenDe(req), (req.body || {}).codigo, req.ip));
  }));

  router.post('/publico/resgatar', rota(async (req, res) => {
    res.json(await publico.resgatar(pool, tokenDe(req), req.ip));
  }));

  // --- Autenticadas (painel da Camila) ---
  router.use(exigeLogin);
  const org = (req) => escopo(req).organizationId;

  router.get('/config', rota(async (req, res) => {
    res.json({ config: await servico.obterOuCriarConfig(pool, org(req)) });
  }));
  router.put('/config', rota(async (req, res) => {
    res.json({ config: await servico.atualizarConfig(pool, org(req), req.body || {}) });
  }));

  router.get('/codigos', rota(async (req, res) => {
    res.json({ codigos: await servico.listarCodigos(pool, org(req), { status: req.query.status, dia: req.query.dia }) });
  }));
  router.post('/codigos', rota(async (req, res) => {
    res.status(201).json({ codigos: await servico.gerarCodigos(pool, org(req), req.body || {}) });
  }));
  router.post('/codigos/:id/cancelar', rota(async (req, res) => {
    res.json({ codigo: await servico.cancelarCodigo(pool, org(req), idDoParametro(req.params.id)) });
  }));

  router.get('/leads', rota(async (req, res) => {
    res.json({ leads: await painel.listarLeads(pool, org(req)) });
  }));
  router.get('/leads/:id', rota(async (req, res) => {
    res.json({ lead: await painel.obterLead(pool, org(req), idDoParametro(req.params.id)) });
  }));
  router.post('/leads/:id/ajuste', rota(async (req, res) => {
    res.json({ cliente: await servico.ajustarSelos(pool, org(req), idDoParametro(req.params.id), req.body || {}) });
  }));
  router.post('/leads/:id/link-acesso', rota(async (req, res) => {
    res.json(await painel.gerarLinkAcesso(pool, org(req), idDoParametro(req.params.id)));
  }));

  router.get('/resgates', rota(async (req, res) => {
    res.json({ resgates: await servico.listarResgates(pool, org(req)) });
  }));
  router.post('/resgates/validar', rota(async (req, res) => {
    res.json({ resgate: await servico.validarResgate(pool, org(req), (req.body || {}).codigo) });
  }));

  router.get('/insights', rota(async (req, res) => {
    res.json(await painel.insights(pool, org(req)));
  }));

  return router;
}

module.exports = { criarRotasFidelidade };
