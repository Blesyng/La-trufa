'use strict';
/**
 * Rotas de produtos acabados (/api/produtos). A rota valida o id e o papel e chama o serviço.
 *
 * Leitura (GET): qualquer papel da loja (owner, manager, staff).
 * Escrita (POST, PATCH, DELETE, sugestões, canais): só owner e manager (staff recebe 403).
 * Todo acesso passa por escopo(req).organizationId. Produto ou receita de outra loja responde
 * 404 ou 400 genérico, igual a inexistente. DELETE desativa o produto (ativo = false); não apaga.
 */
const express = require('express');
const { criarExigeLogin, exigePapel } = require('../../middlewares/auth');
const { escopo, idDoParametro } = require('../../middlewares/tenant');
const servico = require('./servico');

const somenteGestao = exigePapel('owner', 'manager');

/**
 * Erro de regra de negócio (tem status) vira resposta 4xx. `corpo` (quando existe) é a resposta
 * completa, como no 422 da trava e no 402 do plano. Outro erro é relançado: o handler central responde 500.
 */
function responder(res, erro) {
  if (erro && erro.status) return res.status(erro.status).json(erro.corpo ?? { error: erro.message });
  throw erro;
}

function criarRotasProdutos({ pool } = {}) {
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('criarRotasProdutos({ pool }): informe o pool do Postgres');
  }
  const router = express.Router();
  router.use(criarExigeLogin(pool));

  router.get('/', async (req, res) => {
    const { organizationId } = escopo(req);
    try {
      const consulta = servico.validarConsulta(req.query);
      const pagina = await servico.listarProdutos(pool, organizationId, consulta);
      return res.status(200).json(pagina);
    } catch (erro) {
      return responder(res, erro);
    }
  });

  // Simulação da ficha por canal (não grava nada). Antes de /:id.
  router.post('/simular', async (req, res) => {
    const { organizationId } = escopo(req);
    try {
      const ficha = await servico.simularFicha(pool, organizationId, req.body);
      return res.status(200).json(ficha);
    } catch (erro) {
      return responder(res, erro);
    }
  });

  // Antes de /:id, para que "sugestoes" não seja lido como id.
  router.get('/sugestoes', async (req, res) => {
    const { organizationId } = escopo(req);
    try {
      const lista = await servico.listarSugestoes(pool, organizationId);
      return res.status(200).json(lista);
    } catch (erro) {
      return responder(res, erro);
    }
  });

  router.get('/:id', async (req, res) => {
    const { organizationId } = escopo(req);
    const id = idDoParametro(req.params.id);
    if (id === null) return res.status(400).json({ error: servico.MSG_DADOS });
    const produto = await servico.buscarProduto(pool, organizationId, id);
    if (!produto) return res.status(404).json({ error: servico.MSG_NAO_ENCONTRADO });
    return res.status(200).json(produto);
  });

  router.post('/', somenteGestao, async (req, res) => {
    const { organizationId } = escopo(req);
    try {
      const produto = await servico.criarProduto(pool, organizationId, req.body, req.user.id);
      return res.status(201).json(produto);
    } catch (erro) {
      return responder(res, erro);
    }
  });

  router.patch('/:id', somenteGestao, async (req, res) => {
    const { organizationId } = escopo(req);
    const id = idDoParametro(req.params.id);
    if (id === null) return res.status(400).json({ error: servico.MSG_DADOS });
    try {
      const produto = await servico.atualizarProduto(pool, organizationId, id, req.body, req.user.id);
      return res.status(200).json(produto);
    } catch (erro) {
      return responder(res, erro);
    }
  });

  router.delete('/:id', somenteGestao, async (req, res) => {
    const { organizationId } = escopo(req);
    const id = idDoParametro(req.params.id);
    if (id === null) return res.status(400).json({ error: servico.MSG_DADOS });
    try {
      const resultado = await servico.desativarProduto(pool, organizationId, id, req.user.id);
      return res.status(200).json(resultado);
    } catch (erro) {
      return responder(res, erro);
    }
  });

  router.post('/:id/aplicar-sugestao', somenteGestao, async (req, res) => {
    const { organizationId } = escopo(req);
    const id = idDoParametro(req.params.id);
    if (id === null) return res.status(400).json({ error: servico.MSG_DADOS });
    try {
      const produto = await servico.aplicarSugestao(pool, organizationId, id, req.body, req.user.id);
      return res.status(200).json(produto);
    } catch (erro) {
      return responder(res, erro);
    }
  });

  router.post('/:id/canais', somenteGestao, async (req, res) => {
    const { organizationId } = escopo(req);
    const id = idDoParametro(req.params.id);
    if (id === null) return res.status(400).json({ error: servico.MSG_DADOS });
    try {
      const vinculo = await servico.vincularCanal(pool, organizationId, id, req.body, req.user.id);
      return res.status(201).json(vinculo);
    } catch (erro) {
      return responder(res, erro);
    }
  });

  router.delete('/:id/canais', somenteGestao, async (req, res) => {
    const { organizationId } = escopo(req);
    const id = idDoParametro(req.params.id);
    if (id === null) return res.status(400).json({ error: servico.MSG_DADOS });
    try {
      const resultado = await servico.desvincularCanal(pool, organizationId, id, req.body, req.user.id);
      return res.status(200).json(resultado);
    } catch (erro) {
      return responder(res, erro);
    }
  });

  return router;
}

module.exports = { criarRotasProdutos };
