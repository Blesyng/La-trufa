'use strict';

const express = require('express');
const rateLimit = require('express-rate-limit');
const { ipKeyGenerator } = require('express-rate-limit');
const { criarExigeLogin, exigePapel } = require('../../middlewares/auth');
const { escopo, idDoParametro } = require('../../middlewares/tenant');
const { responderErro } = require('../../utils/http');
const servico = require('./servico');
const publico = require('./publico');
const painel = require('./painel');

const JANELA_PUBLICA_MS = 15 * 60 * 1000;
const LIMITE_PUBLICO_PADRAO = 120;
const MENSAGEM_429 = { error: 'Muitas requisições. Aguarde alguns minutos e tente novamente.' };
const somenteGestao = exigePapel('owner', 'manager');

/** Envolve um handler async: erros de regra viram JSON com status; o resto vira 500 genérico. */
function rota(fn) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (erro) {
      responderErro(res, erro);
    }
  };
}

function tokenDe(req) {
  const auth = req.get('authorization') || '';
  if (/^Bearer /i.test(auth)) return auth.slice(7).trim();
  const fidelidade = req.get('x-fidelidade-token');
  if (fidelidade) return fidelidade.trim();
  const cartao = req.get('x-cartao-token');
  return cartao ? cartao.trim() : '';
}

function criarLimitePublico(limites) {
  const janelaMs = (limites && limites.janelaMs) ?? JANELA_PUBLICA_MS;
  const max = (limites && (limites.publicoIpMax ?? limites.ipMax)) ?? LIMITE_PUBLICO_PADRAO;
  return rateLimit({
    windowMs: janelaMs,
    limit: max,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `fid-pub:${ipKeyGenerator(req.ip)}`,
    message: MENSAGEM_429,
  });
}

function criarRotasFidelidade({ pool, limites } = {}) {
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('criarRotasFidelidade({ pool }): informe o pool do Postgres');
  }
  const router = express.Router();
  const exigeLogin = criarExigeLogin(pool);
  const limitePublico = criarLimitePublico(limites);

  // --- Públicas (QR da embalagem / portal do cliente). Cache proibido: dados do cliente e estoque vivo. ---
  router.use('/publico', limitePublico, (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  router.get('/publico/config', rota(async (req, res) => {
    res.json(await publico.consultarConfig(pool, req.query.l));
  }));

  router.get('/publico/cardapio', rota(async (req, res) => {
    res.json(await publico.listarCardapio(pool, req.query.l));
  }));

  router.post('/publico/cadastro', rota(async (req, res) => {
    const { l, nome, whatsapp } = req.body || {};
    res.status(201).json(await publico.cadastrar(pool, { slug: l, nome, whatsapp, ip: req.ip }));
  }));

  router.get('/publico/cartao', rota(async (req, res) => {
    res.json(await publico.cartao(pool, tokenDe(req), req.ip));
  }));

  router.get('/publico/pedidos', rota(async (req, res) => {
    res.json(await publico.listarPedidosCliente(pool, tokenDe(req), req.ip));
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

  const salvarConfig = rota(async (req, res) => {
    res.json({ config: await servico.atualizarConfig(pool, org(req), req.body || {}) });
  });
  router.put('/config', somenteGestao, salvarConfig);
  router.patch('/config', somenteGestao, salvarConfig);

  router.get('/codigos', rota(async (req, res) => {
    res.json({ codigos: await servico.listarCodigos(pool, org(req), { status: req.query.status, dia: req.query.dia }) });
  }));
  router.post('/codigos', rota(async (req, res) => {
    res.status(201).json({ codigos: await servico.gerarCodigos(pool, org(req), req.body || {}) });
  }));
  router.post('/codigos/vincular', rota(async (req, res) => {
    res.json(await servico.vincularCodigosAVenda(pool, org(req), req.body || {}));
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
