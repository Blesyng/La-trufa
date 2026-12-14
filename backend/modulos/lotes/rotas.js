'use strict';

const express = require('express');
const rateLimit = require('express-rate-limit');
const { ipKeyGenerator } = require('express-rate-limit');
const { criarExigeLogin } = require('../../middlewares/auth');
const { escopo, idDoParametro } = require('../../middlewares/tenant');
const { regraDeNegocio, responderErro } = require('../../utils/http');
const servico = require('./servico');

const JANELA_MS = 15 * 60 * 1000;
const LIMITE_PUBLICO = 120;

function rota(fn) {
  return async (req, res) => {
    try {
      res.json(await fn(req));
    } catch (erro) {
      responderErro(res, erro);
    }
  };
}

/** ?produto=: só os lotes daquele sabor. Sem o parâmetro, todos. */
const produtoDaConsulta = (req) => {
  if (req.query.produto === undefined) return null;
  const id = idDoParametro(req.query.produto);
  if (id === null) throw regraDeNegocio('Sabor inválido.');
  return id;
};

function criarRotasLotes({ pool, limites } = {}) {
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('criarRotasLotes({ pool }): informe o pool do Postgres');
  }
  const router = express.Router();

  const limitePublico = rateLimit({
    windowMs: limites?.janelaMs ?? JANELA_MS,
    limit: limites?.publicoIpMax ?? limites?.ipMax ?? LIMITE_PUBLICO,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `lote-pub:${ipKeyGenerator(req.ip)}`,
    message: { error: 'Muitas requisições. Aguarde alguns minutos e tente novamente.' },
  });
  router.get('/publico/:token', limitePublico, rota((req) => servico.lotePublico(pool, req.params.token)));

  router.use(criarExigeLogin(pool));
  const org = (req) => escopo(req).organizationId;

  // Quem produz (inclusive staff) também etiqueta.
  router.get('/', rota(async (req) => ({ lotes: await servico.listarLotes(pool, org(req), produtoDaConsulta(req)) })));
  router.get('/sem-etiqueta', rota(async (req) => ({ producoes: await servico.listarSemEtiqueta(pool, org(req), produtoDaConsulta(req)) })));
  router.post('/', rota(async (req) => ({ lote: await servico.criarDeProducao(pool, org(req), req.body ?? {}, req.user.id) })));
  router.patch('/:id', rota(async (req) => ({
    lote: await servico.editarLote(pool, org(req), idDoParametro(req.params.id), req.body ?? {}),
  })));
  router.get('/:id', rota(async (req) => ({ lote: await servico.obterLote(pool, org(req), idDoParametro(req.params.id)) })));
  router.post('/:id/atualizar-composicao', rota(async (req) => ({
    lote: await servico.atualizarComposicao(pool, org(req), idDoParametro(req.params.id)),
  })));
  router.post('/:id/codigos', rota(async (req) => ({
    lote: await servico.criarCodigos(pool, org(req), idDoParametro(req.params.id)),
  })));

  router.post('/:id/impressao', rota(async (req) => ({
    lote: await servico.marcarImpressao(pool, org(req), idDoParametro(req.params.id), req.body),
  })));
  router.post('/:id/reimprimir', rota((req) => servico.reimprimir(pool, org(req), idDoParametro(req.params.id), req.body)));

  return router;
}

module.exports = { criarRotasLotes };
