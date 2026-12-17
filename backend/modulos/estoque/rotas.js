'use strict';
/**
 * Rotas de estoque (/api/estoque). A rota valida formato, id e papel, e chama o serviço.
 *
 * Acesso:
 *  - GET /saldos, GET /movimentos e GET /produtos: qualquer papel logado (staff lê).
 *  - POST /movimentos: owner e manager, e só os tipos manuais (entrada, perda, ajuste).
 *  - POST /produtos/movimentos: qualquer papel lança PRODUÇÃO (entrada); perda e ajuste só owner e manager.
 *  - PATCH /produtos/:id/minimo: owner e manager.
 *  - GET /configuracao: owner e manager. PUT /configuracao: só owner.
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
      let itemTipo = null;
      if (req.query.item_tipo !== undefined) {
        if (typeof req.query.item_tipo !== 'string') return res.status(400).json({ error: servico.MSG_DADOS });
        itemTipo = req.query.item_tipo;
      }
      const { page, limit } = servico.validarPaginacao(req.query);
      const pagina = await servico.listarMovimentos(pool, organizationId, { itemId, itemTipo, page, limit });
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
        registrar_financeiro: corpo.registrar_financeiro,
        valor_centavos: corpo.valor_centavos,
        data_compra: corpo.data_compra,
        usuarioId: req.user.id,
      });
      return res.status(201).json(movimento);
    } catch (erro) {
      return responder(res, erro);
    }
  });

  router.get('/produtos', async (req, res) => {
    const { organizationId } = escopo(req);
    try {
      const lista = await servico.listarProdutosProntos(pool, organizationId);
      return res.status(200).json(lista);
    } catch (erro) {
      return responder(res, erro);
    }
  });

  router.post('/produtos/movimentos', async (req, res) => {
    const { organizationId } = escopo(req);
    const corpo = objetoSimples(req.body);
    if (!corpo) return res.status(400).json({ error: servico.MSG_DADOS });
    // Staff só lança produção; perda e ajuste (e qualquer outro tipo) ficam com a gestão.
    if (corpo.tipo !== 'producao' && !['owner', 'manager'].includes(req.user.papel)) {
      return res.status(403).json({ error: 'Permissão insuficiente' });
    }
    if (CAMPOS_PROIBIDOS.some((campo) => campo in corpo)) {
      return res.status(400).json({ error: 'Campo não permitido nesta tela.' });
    }
    const productId = idDoParametro(corpo.product_id);
    if (productId === null) return res.status(400).json({ error: servico.MSG_DADOS });
    try {
      const resultado = await servico.registrarMovimentoProduto(pool, organizationId, {
        productId,
        tipo: corpo.tipo,
        quantidade: corpo.quantidade,
        sentido: corpo.sentido,
        motivo: corpo.motivo,
        baixarInsumos: corpo.baixar_insumos,
        fabricadoEm: corpo.fabricado_em,
        validadeDias: corpo.validade_dias,
        gerarEtiquetas: corpo.gerar_etiquetas,
        minutosProducao: corpo.minutos_producao ?? null,
        usuarioId: req.user.id,
      });
      return res.status(201).json(resultado);
    } catch (erro) {
      return responder(res, erro);
    }
  });

  router.patch('/produtos/:id/minimo', somenteGestao, async (req, res) => {
    const { organizationId } = escopo(req);
    const id = idDoParametro(req.params.id);
    if (id === null) return res.status(400).json({ error: servico.MSG_DADOS });
    const corpo = objetoSimples(req.body);
    if (!corpo) return res.status(400).json({ error: servico.MSG_DADOS });
    try {
      const atualizado = await servico.atualizarMinimoProduto(
        pool,
        organizationId,
        id,
        corpo.estoque_minimo,
        req.user.id
      );
      return res.status(200).json(atualizado);
    } catch (erro) {
      return responder(res, erro);
    }
  });

  router.get('/configuracao', somenteGestao, async (req, res) => {
    const { organizationId } = escopo(req);
    return res.status(200).json({ permite_negativo: await servico.permiteNegativo(pool, organizationId) });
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
