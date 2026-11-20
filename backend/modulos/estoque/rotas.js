'use strict';
/**
 * Rotas de estoque (/api/estoque). A rota valida formato, id e papel, e chama o serviço.
 *
 * Acesso:
 *  - GET /saldos e GET /movimentos: qualquer papel logado (staff lê).
 *  - POST /movimentos: owner e manager, e só os tipos manuais (entrada, perda, ajuste).
 *  - PUT /configuracao: só owner.
 *
 * Nenhuma rota aceita delta, origem, estorno ou criado_por do cliente: esses campos são
 * recusados. Insumo de outra loja responde 404, igual a inexistente.
 */
const express = require('express');
const { criarExigeLogin, exigePapel } = require('../../middlewares/auth');
const { escopo, idDoParametro } = require('../../middlewares/tenant');
const servico = require('./servico');

const somenteGestao = exigePapel('owner', 'manager');
const somenteOwner = exigePapel('owner');

// Campos de sistema: nunca vêm de uma tela manual.
const CAMPOS_PROIBIDOS = ['delta', 'delta_milesimos', 'origem_tipo', 'origem_id', 'estorna_id', 'criado_por', 'organization_id'];

/** Erro de regra de negócio (tem status) vira resposta 4xx com a mensagem curta. Outros são relançados (500 genérico). */
function responder(res, erro) {
  if (erro && erro.status) return res.status(erro.status).json({ error: erro.message });
  throw erro;
}

function objetoSimples(valor) {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return null;
  return valor;
}

function criarRotasEstoque({ pool } = {}) {
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('criarRotasEstoque({ pool }): informe o pool do Postgres');
  }
  const router = express.Router();
  router.use(criarExigeLogin(pool));

  router.get('/saldos', async (req, res) => {
    const { organizationId } = escopo(req);
    try {
      const filtros = servico.validarFiltrosSaldos(req.query);
      const pagina = await servico.saldos(pool, organizationId, filtros);
      return res.status(200).json(pagina);
    } catch (erro) {
      return responder(res, erro);
    }
  });

  router.get('/movimentos', async (req, res) => {
    const { organizationId } = escopo(req);
    try {
      let itemId = null;
      if (req.query.item_id !== undefined) {
        itemId = idDoParametro(req.query.item_id);
        if (itemId === null) return res.status(400).json({ error: servico.MSG_DADOS });
      }
      const { page, limit } = servico.validarPaginacao(req.query);
      const pagina = await servico.listarMovimentos(pool, organizationId, { itemId, page, limit });
      return res.status(200).json(pagina);
    } catch (erro) {
      return responder(res, erro);
    }
  });

  router.post('/movimentos', somenteGestao, async (req, res) => {
    const { organizationId } = escopo(req);
    const corpo = objetoSimples(req.body);
    if (!corpo) return res.status(400).json({ error: servico.MSG_DADOS });
    if (CAMPOS_PROIBIDOS.some((campo) => campo in corpo)) {
      return res.status(400).json({ error: 'Campo não permitido nesta tela.' });
    }
    const itemId = idDoParametro(corpo.item_id);
    if (itemId === null) return res.status(400).json({ error: servico.MSG_DADOS });
    try {
      const movimento = await servico.registrarManual(pool, organizationId, {
        itemId,
        tipo: corpo.tipo,
        quantidade: corpo.quantidade,
        unidade: corpo.unidade,
        sentido: corpo.sentido,
        motivo: corpo.motivo,
        usuarioId: req.user.id,
      });
      return res.status(201).json(movimento);
    } catch (erro) {
      return responder(res, erro);
    }
  });

  router.put('/configuracao', somenteOwner, async (req, res) => {
    const { organizationId } = escopo(req);
    const corpo = objetoSimples(req.body);
    if (!corpo || typeof corpo.permite_negativo !== 'boolean') {
      return res.status(400).json({ error: servico.MSG_DADOS });
    }
    try {
      const configuracao = await servico.definirPermiteNegativo(pool, organizationId, corpo.permite_negativo, req.user.id);
      return res.status(200).json(configuracao);
    } catch (erro) {
      return responder(res, erro);
    }
  });

  return router;
}

module.exports = { criarRotasEstoque };
