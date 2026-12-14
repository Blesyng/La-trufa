'use strict';
/**
 * Rotas de clientes (/api/clientes). A rota valida id e papel e chama o serviço.
 *
 * Acesso: staff, manager e owner leem, criam e editam (balcão). DELETE (anonimização),
 * exclusão de endereço, importação e exportação só owner e manager. Todo acesso passa por
 * escopo(req).organizationId; cliente ou endereço de outra loja responde 404.
 *
 * Importação: o corpo é text/csv (limite de 1 MB, lido aqui) ou JSON { csv }. O JSON tem parser
 * próprio de 1 MB registrado em index.js para este caminho (R-038); as demais rotas seguem em 100 KB.
 */
const express = require('express');
const { criarExigeLogin, exigePapel } = require('../../middlewares/auth');
const { escopo, idDoParametro } = require('../../middlewares/tenant');
const servico = require('./servico');
const perfil = require('./perfil');

const LIMITE_CSV = '1mb';

/**
 * Erro de regra de negócio (tem status) vira resposta 4xx com a mensagem curta.
 * Outro erro é relançado: o handler central de index.js responde 500 genérico.
 */
function responder(res, erro) {
  if (erro && erro.status) return res.status(erro.status).json({ error: erro.message });
  throw erro;
}

/** Envolve o handler: erro de regra vira resposta; o resto segue para o handler central. */
function rota(acao) {
  return async (req, res) => {
    try {
      return await acao(req, res);
    } catch (erro) {
      return responder(res, erro);
    }
  };
}

/** Texto do CSV a partir do corpo: text/csv (string) ou JSON { csv }. Null se não veio. */
function textoDoCorpo(corpo) {
  if (typeof corpo === 'string') return corpo;
  if (corpo && typeof corpo === 'object' && !Array.isArray(corpo) && typeof corpo.csv === 'string') {
    return corpo.csv;
  }
  return null;
}

/** ?simular=true|false. Qualquer outro valor é 400 (não vira simulação por engano). */
function lerSimular(query) {
  if (query.simular === undefined || query.simular === 'false') return false;
  if (query.simular === 'true') return true;
  throw Object.assign(new Error('Parâmetro simular inválido.'), { status: 400 });
}

function criarRotasClientes({ pool } = {}) {
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('criarRotasClientes({ pool }): informe o pool do Postgres');
  }
  const router = express.Router();
  router.use(criarExigeLogin(pool));

  const leitura = exigePapel('owner', 'manager', 'staff');
  const gestao = exigePapel('owner', 'manager');

  // Rotas fixas antes de /:id, para que "exportar" nunca caia como id.
  router.get('/exportar', gestao, rota(async (req, res) => {
    const { organizationId } = escopo(req);
    const csv = await servico.exportarClientes(pool, organizationId, req.user.id);
    res.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="clientes.csv"',
      'Cache-Control': 'no-store',
    });
    return res.status(200).send(csv);
  }));

  router.post('/importar', gestao, express.text({ type: 'text/csv', limit: LIMITE_CSV }), rota(async (req, res) => {
    const { organizationId } = escopo(req);
    const simular = lerSimular(req.query);
    const texto = textoDoCorpo(req.body);
    if (texto === null) {
      return res.status(400).json({ error: 'Envie o arquivo como text/csv ou JSON com o campo csv.' });
    }
    const relatorio = await servico.importarClientes(pool, organizationId, texto, {
      simular,
      usuarioId: req.user.id,
    });
    return res.status(200).json(relatorio);
  }));

  router.get('/', leitura, rota(async (req, res) => {
    const { organizationId } = escopo(req);
    const consulta = servico.validarConsulta(req.query);
    const pagina = await servico.listarClientes(pool, organizationId, consulta);
    return res.status(200).json(pagina);
  }));

  router.post('/', leitura, rota(async (req, res) => {
    const { organizationId } = escopo(req);
    const cliente = await servico.criarCliente(pool, organizationId, req.body, req.user.id);
    return res.status(201).json(cliente);
  }));

  // Ficha única (cadastro, compras, preferências e cartão). Antes de /:id.
  router.get('/perfis', leitura, rota(async (req, res) =>
    res.status(200).json(await perfil.listarPerfis(pool, escopo(req).organizationId, req.query))));

  router.get('/:id/perfil', leitura, rota(async (req, res) => {
    const id = idDoParametro(req.params.id);
    if (id === null) return res.status(400).json({ error: servico.MSG_DADOS });
    return res.status(200).json(await perfil.obterPerfil(pool, escopo(req).organizationId, id));
  }));

  router.get('/:id', leitura, rota(async (req, res) => {
    const { organizationId } = escopo(req);
    const id = idDoParametro(req.params.id);
    if (id === null) return res.status(400).json({ error: servico.MSG_DADOS });
    const cliente = await servico.buscarCliente(pool, organizationId, id);
    if (!cliente) return res.status(404).json({ error: servico.MSG_NAO_ENCONTRADO });
    return res.status(200).json(cliente);
  }));

  router.patch('/:id', leitura, rota(async (req, res) => {
    const { organizationId } = escopo(req);
    const id = idDoParametro(req.params.id);
    if (id === null) return res.status(400).json({ error: servico.MSG_DADOS });
    const cliente = await servico.atualizarCliente(pool, organizationId, id, req.body, req.user.id);
    return res.status(200).json(cliente);
  }));

  // DELETE = anonimização (LGPD). Idempotente.
  router.delete('/:id', gestao, rota(async (req, res) => {
    const { organizationId } = escopo(req);
    const id = idDoParametro(req.params.id);
    if (id === null) return res.status(400).json({ error: servico.MSG_DADOS });
    const resultado = await servico.anonimizarCliente(pool, organizationId, id, req.user.id);
    return res.status(200).json(resultado);
  }));

  router.post('/:id/enderecos', leitura, rota(async (req, res) => {
    const { organizationId } = escopo(req);
    const id = idDoParametro(req.params.id);
    if (id === null) return res.status(400).json({ error: servico.MSG_DADOS });
    const endereco = await servico.criarEndereco(pool, organizationId, id, req.body, req.user.id);
    return res.status(201).json(endereco);
  }));

  router.patch('/:id/enderecos/:enderecoId', leitura, rota(async (req, res) => {
    const { organizationId } = escopo(req);
    const id = idDoParametro(req.params.id);
    const enderecoId = idDoParametro(req.params.enderecoId);
    if (id === null || enderecoId === null) return res.status(400).json({ error: servico.MSG_DADOS });
    const endereco = await servico.atualizarEndereco(
      pool, organizationId, id, enderecoId, req.body, req.user.id
    );
    return res.status(200).json(endereco);
  }));

  router.delete('/:id/enderecos/:enderecoId', gestao, rota(async (req, res) => {
    const { organizationId } = escopo(req);
    const id = idDoParametro(req.params.id);
    const enderecoId = idDoParametro(req.params.enderecoId);
    if (id === null || enderecoId === null) return res.status(400).json({ error: servico.MSG_DADOS });
    const resultado = await servico.removerEndereco(pool, organizationId, id, enderecoId, req.user.id);
    return res.status(200).json(resultado);
  }));

  return router;
}

module.exports = { criarRotasClientes };
