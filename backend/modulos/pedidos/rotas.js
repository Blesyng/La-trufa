'use strict';
/**
 * Rotas de pedidos (/api/pedidos). A rota valida o id e chama o serviço; o serviço faz as regras.
 *
 * Todos os papéis da loja (owner, manager, staff) criam, leem e editam a entrega e as observações.
 * Desconto é só de owner e manager (staff recebe 403). Todo acesso passa por escopo(req).organizationId:
 * pedido de outra loja responde 404, igual a inexistente.
 */
const express = require('express');
const { criarExigeLogin, exigePapel } = require('../../middlewares/auth');
const { escopo, idDoParametro } = require('../../middlewares/tenant');
const servico = require('./servico');

const TODOS_OS_PAPEIS = exigePapel('owner', 'manager', 'staff');

/** Erro de regra de negócio (com status) vira resposta 4xx; `corpo` é a resposta completa quando existe. */
function responder(res, erro) {
  if (erro && erro.status) return res.status(erro.status).json(erro.corpo ?? { error: erro.message });
  throw erro;
}

function criarRotasPedidos({ pool } = {}) {
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('criarRotasPedidos({ pool }): informe o pool do Postgres');
  }
  const router = express.Router();
  router.use(criarExigeLogin(pool));

  router.get('/', TODOS_OS_PAPEIS, async (req, res) => {
    try {
      const { organizationId } = escopo(req);
      const consulta = servico.validarConsulta(req.query);
      const pagina = await servico.listarPedidos(pool, organizationId, consulta);
      return res.status(200).json(pagina);
    } catch (erro) {
      return responder(res, erro);
    }
  });

  router.post('/', TODOS_OS_PAPEIS, async (req, res) => {
    try {
      const { organizationId } = escopo(req);
      const pedido = await servico.criarPedido(pool, organizationId, req.body, {
        usuarioId: req.user.id,
        papel: req.user.papel,
      });
      return res.status(201).json(pedido);
    } catch (erro) {
      return responder(res, erro);
    }
  });

  router.get('/:id', TODOS_OS_PAPEIS, async (req, res) => {
    const { organizationId } = escopo(req);
    const id = idDoParametro(req.params.id);
    if (id === null) return res.status(400).json({ error: servico.MSG_DADOS });
    const pedido = await servico.buscarPedido(pool, organizationId, id);
    if (!pedido) return res.status(404).json({ error: servico.MSG_NAO_ENCONTRADO });
    return res.status(200).json(pedido);
  });

  router.patch('/:id', TODOS_OS_PAPEIS, async (req, res) => {
    try {
      const { organizationId } = escopo(req);
      const id = idDoParametro(req.params.id);
      if (id === null) return res.status(400).json({ error: servico.MSG_DADOS });
      const pedido = await servico.atualizarPedido(pool, organizationId, id, req.body, {
        usuarioId: req.user.id,
        papel: req.user.papel,
      });
      return res.status(200).json(pedido);
    } catch (erro) {
      return responder(res, erro);
    }
  });

  return router;
}

module.exports = { criarRotasPedidos };
