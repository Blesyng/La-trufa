'use strict';
/**
 * Rotas de insumos (/api/insumos). A rota valida o id e o papel e chama o serviço.
 *
 * Acesso: leitura para owner, manager e staff; escrita (POST, PATCH, DELETE) só owner e
 * manager (staff recebe 403). Todo acesso passa por escopo(req).organizationId, e id de
 * outra loja responde 404, igual a id inexistente.
 *
 * DELETE desativa o insumo (ativo = false). Não apaga: insumo em uso responde 409.
 */
const express = require('express');
const { criarExigeLogin, exigePapel } = require('../../middlewares/auth');
const { escopo, idDoParametro } = require('../../middlewares/tenant');
const servico = require('./servico');
const { buscarReferencia } = require('../../dominio/nutricao/catalogo');

const somenteGestao = exigePapel('owner', 'manager');

/**
 * Erro de regra de negócio (tem status) vira resposta 4xx com a mensagem curta.
 * Qualquer outro erro é relançado: o handler central de index.js responde 500 genérico.
 */
function responder(res, erro) {
  if (erro && erro.status) return res.status(erro.status).json({ error: erro.message });
  throw erro;
}

/**
 * `emUso` é o gancho da B3 (padrão: servico.insumoEmUso, que consulta as receitas ativas da loja).
 * Os testes trocam por uma função que devolve true para cobrir o 409.
 */
function criarRotasInsumos({ pool, emUso = servico.insumoEmUso } = {}) {
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('criarRotasInsumos({ pool }): informe o pool do Postgres');
  }
  const router = express.Router();
  router.use(criarExigeLogin(pool));

  router.get('/', async (req, res) => {
    const { organizationId } = escopo(req);
    try {
      const consulta = servico.validarConsulta(req.query);
      const pagina = await servico.listarInsumos(pool, organizationId, consulta);
      return res.status(200).json(pagina);
    } catch (erro) {
      return responder(res, erro);
    }
  });

  // Valores de referência pelo nome digitado (antes de salvar o item).
  router.get('/referencia-nutricional', (req, res) => {
    const nome = typeof req.query.nome === 'string' ? req.query.nome.slice(0, 120) : '';
    res.json({ referencia: buscarReferencia(nome) });
  });

  router.get('/:id', async (req, res) => {
    const { organizationId } = escopo(req);
    const id = idDoParametro(req.params.id);
    if (id === null) return res.status(400).json({ error: servico.MSG_DADOS });
    const insumo = await servico.buscarInsumo(pool, organizationId, id);
    if (!insumo) return res.status(404).json({ error: servico.MSG_NAO_ENCONTRADO });
    return res.status(200).json(insumo);
  });

  router.post('/', somenteGestao, async (req, res) => {
    const { organizationId } = escopo(req);
    try {
      const insumo = await servico.criarInsumo(pool, organizationId, req.body, req.user.id);
      return res.status(201).json(insumo);
    } catch (erro) {
      return responder(res, erro);
    }
  });

  router.patch('/:id', somenteGestao, async (req, res) => {
    const { organizationId } = escopo(req);
    const id = idDoParametro(req.params.id);
    if (id === null) return res.status(400).json({ error: servico.MSG_DADOS });
    try {
      const insumo = await servico.atualizarInsumo(pool, organizationId, id, req.body, req.user.id, { emUso });
      return res.status(200).json(insumo);
    } catch (erro) {
      return responder(res, erro);
    }
  });

  router.delete('/:id', somenteGestao, async (req, res) => {
    const { organizationId } = escopo(req);
    const id = idDoParametro(req.params.id);
    if (id === null) return res.status(400).json({ error: servico.MSG_DADOS });
    try {
      const insumo = await servico.desativarInsumo(pool, organizationId, id, req.user.id, { emUso });
      return res.status(200).json(insumo);
    } catch (erro) {
      return responder(res, erro);
    }
  });

  return router;
}

module.exports = { criarRotasInsumos };
