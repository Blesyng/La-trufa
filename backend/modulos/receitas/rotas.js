'use strict';
/**
 * Rotas de receitas e fichas técnicas (/api/receitas). A rota valida o id e o papel e chama o serviço.
 *
 * Leitura (GET): qualquer papel da loja (owner, manager, staff).
 * Escrita (POST, PUT, DELETE, POST /:id/duplicar): só owner e manager (staff recebe 403).
 * Todo acesso passa por escopo(req).organizationId. Receita de outra loja responde 404, igual a
 * id inexistente. DELETE desativa a receita (ativo = false); não apaga.
 */
const express = require('express');
const { criarExigeLogin, exigePapel } = require('../../middlewares/auth');
const { escopo, idDoParametro } = require('../../middlewares/tenant');
const servico = require('./servico');

const somenteGestao = exigePapel('owner', 'manager');

/**
 * Erro de regra de negócio (tem status) vira resposta 4xx. `corpo` (quando existe) é a resposta
 * completa, como no 402 do limite do plano. Outro erro é relançado: o handler central responde 500.
 */
function responder(res, erro) {
  if (erro && erro.status) return res.status(erro.status).json(erro.corpo ?? { error: erro.message });
  throw erro;
}

function criarRotasReceitas({ pool } = {}) {
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('criarRotasReceitas({ pool }): informe o pool do Postgres');
  }
  const router = express.Router();
  router.use(criarExigeLogin(pool));

  router.get('/', async (req, res) => {
    const { organizationId } = escopo(req);
    try {
      const consulta = servico.validarConsulta(req.query);
      const pagina = await servico.listarReceitas(pool, organizationId, consulta);
      return res.status(200).json(pagina);
    } catch (erro) {
      return responder(res, erro);
    }
  });

  router.get('/:id', async (req, res) => {
    const { organizationId } = escopo(req);
    const id = idDoParametro(req.params.id);
    if (id === null) return res.status(400).json({ error: servico.MSG_DADOS });
    const receita = await servico.buscarReceita(pool, organizationId, id);
    if (!receita) return res.status(404).json({ error: servico.MSG_NAO_ENCONTRADA });
    return res.status(200).json(receita);
  });

  router.post('/', somenteGestao, async (req, res) => {
    const { organizationId } = escopo(req);
    try {
      const receita = await servico.criarReceita(pool, organizationId, req.body, req.user.id);
      return res.status(201).json(receita);
    } catch (erro) {
      return responder(res, erro);
    }
  });

  router.put('/:id', somenteGestao, async (req, res) => {
    const { organizationId } = escopo(req);
    const id = idDoParametro(req.params.id);
    if (id === null) return res.status(400).json({ error: servico.MSG_DADOS });
    try {
      const receita = await servico.atualizarReceita(pool, organizationId, id, req.body, req.user.id);
      return res.status(200).json(receita);
    } catch (erro) {
      return responder(res, erro);
    }
  });

  router.delete('/:id', somenteGestao, async (req, res) => {
    const { organizationId } = escopo(req);
    const id = idDoParametro(req.params.id);
    if (id === null) return res.status(400).json({ error: servico.MSG_DADOS });
    try {
      const resultado = await servico.desativarReceita(pool, organizationId, id, req.user.id);
      return res.status(200).json(resultado);
    } catch (erro) {
      return responder(res, erro);
    }
  });

  router.post('/:id/duplicar', somenteGestao, async (req, res) => {
    const { organizationId } = escopo(req);
    const id = idDoParametro(req.params.id);
    if (id === null) return res.status(400).json({ error: servico.MSG_DADOS });
    try {
      const copia = await servico.duplicarReceita(pool, organizationId, id, req.user.id);
      return res.status(201).json(copia);
    } catch (erro) {
      return responder(res, erro);
    }
  });

  return router;
}

module.exports = { criarRotasReceitas };
