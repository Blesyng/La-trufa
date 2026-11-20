'use strict';
/**
 * Rotas do motor de planos, num router único (o módulo monta em /api/).
 *
 *   GET /api/planos      público: só código, nome, preço, limites e recursos dos planos ativos.
 *   GET /api/assinatura  autenticada, qualquer papel: o plano da PRÓPRIA loja (escopo(req)).
 *
 * Nenhuma rota de escrita de assinatura aqui: a cobrança é a F2.
 */
const express = require('express');
const rateLimit = require('express-rate-limit');
const { ipKeyGenerator } = require('express-rate-limit');
const { criarExigeLogin } = require('../../middlewares/auth');
const { escopo } = require('../../middlewares/tenant');
const { planoEfetivo } = require('./servico');

const JANELA_MS = 60 * 1000;
const IP_MAX_PADRAO = 60;
const MENSAGEM_429 = { error: 'Muitas requisições. Aguarde um minuto e tente novamente.' };

// Colunas públicas. id, created_at e ativo nunca saem.
const SQL_PLANOS_PUBLICOS = `
  SELECT codigo, nome, preco_centavos, limites, recursos
    FROM plans
   WHERE ativo
   ORDER BY preco_centavos, id`;

function montarPlanoPublico(linha) {
  return {
    codigo: linha.codigo,
    nome: linha.nome,
    preco_centavos: Number(linha.preco_centavos),
    limites: linha.limites,
    recursos: linha.recursos,
  };
}

function montarAssinatura(plano) {
  return {
    plano: {
      codigo: plano.codigo,
      nome: plano.nome,
      preco_centavos: plano.preco_centavos,
      limites: plano.limites,
      recursos: plano.recursos,
    },
    situacao: plano.situacao,
    trial_ate: plano.trial_ate ? new Date(plano.trial_ate).toISOString() : null,
  };
}

function criarRotasPlanos({ pool, limites } = {}) {
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('criarRotasPlanos({ pool }): informe o pool do Postgres');
  }
  const exigeLogin = criarExigeLogin(pool);
  // Limite próprio do catálogo público; limites.planosIpMax troca o padrão (testes).
  const limitePublico = rateLimit({
    windowMs: JANELA_MS,
    limit: limites?.planosIpMax ?? IP_MAX_PADRAO,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `planos:${ipKeyGenerator(req.ip)}`,
    message: MENSAGEM_429,
  });

  const router = express.Router();

  router.get('/planos', limitePublico, async (req, res) => {
    const { rows } = await pool.query(SQL_PLANOS_PUBLICOS);
    return res.status(200).json({ planos: rows.map(montarPlanoPublico) });
  });

  router.get('/assinatura', exigeLogin, async (req, res) => {
    const { organizationId } = escopo(req);
    const plano = await planoEfetivo(pool, organizationId);
    return res.status(200).json(montarAssinatura(plano));
  });

  return router;
}

module.exports = { criarRotasPlanos };
