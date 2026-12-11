'use strict';

const express = require('express');
const rateLimit = require('express-rate-limit');
const { ipKeyGenerator } = require('express-rate-limit');
const { responderErro } = require('../../utils/http');
const { resolverLoja } = require('../fidelidade/publico');

const JANELA_PUBLICA_MS = 15 * 60 * 1000;
const LIMITE_PUBLICO_PADRAO = 120;
const MENSAGEM_429 = { error: 'Muitas requisições. Aguarde alguns minutos e tente novamente.' };

function criarLimitePublico(limites) {
  const janelaMs = (limites && limites.janelaMs) ?? JANELA_PUBLICA_MS;
  const max = (limites && (limites.publicoIpMax ?? limites.ipMax)) ?? LIMITE_PUBLICO_PADRAO;
  return rateLimit({
    windowMs: janelaMs,
    limit: max,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `loja-pub:${ipKeyGenerator(req.ip)}`,
    message: MENSAGEM_429,
  });
}

function criarRotasLoja({ pool, limites } = {}) {
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('criarRotasLoja({ pool }): informe o pool do Postgres');
  }
  const router = express.Router();
  const limitePublico = criarLimitePublico(limites);

  router.use(limitePublico, (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  /**
   * Vitrine pública da loja (?l=slug opcional; sem slug exige única loja ativa ou FIDELIDADE_LOJA_PADRAO).
   * Regra de visibilidade: exibe todos os produtos ativos com `preco_centavos > 0` da loja,
   * priorizando `publicado_loja = true` na ordenação (na v1.2, sabores novos nascem com publicado_loja = false).
   * Sem dados internos de custo/margem.
   */
  router.get('/produtos', async (req, res) => {
    try {
      const org = await resolverLoja(pool, req.query.l);
      const [{ rows: produtos }, { rows: configs }] = await Promise.all([
        pool.query(
          `SELECT p.id, p.nome, p.descricao,
                  COALESCE(NULLIF(r.categoria, 'Outros'), NULLIF(p.categoria, 'Outros'), r.categoria, p.categoria, 'Outros') AS categoria,
                  p.preco_centavos, p.tipo_venda, p.antecedencia_horas, p.foto,
                  FLOOR(GREATEST(0, COALESCE(sm.saldo_milesimos, 0)) / 1000)::int AS saldo_unidades
             FROM products p
             LEFT JOIN recipes r
               ON r.id = p.receita_id AND r.organization_id = p.organization_id
             LEFT JOIN (
               SELECT item_id, SUM(delta_milesimos) AS saldo_milesimos
                 FROM stock_movements
                WHERE organization_id = $1 AND item_tipo = 'produto'
                GROUP BY item_id
             ) sm ON sm.item_id = p.id
            WHERE p.organization_id = $1 AND p.ativo = true AND p.preco_centavos > 0
            ORDER BY p.publicado_loja DESC, categoria ASC, lower(p.nome) ASC, p.id ASC`,
          [org.id]
        ),
        pool.query(
          `SELECT whatsapp_loja, instagram_loja, horario_funcionamento, mensagem_cliente
             FROM fidelidade_config
            WHERE organization_id = $1`,
          [org.id]
        ),
      ]);

      const cfg = configs[0] || {};
      const contato = {
        whatsapp_loja: cfg.whatsapp_loja ?? null,
        instagram_loja: cfg.instagram_loja ?? null,
        horario_funcionamento: cfg.horario_funcionamento ?? null,
        mensagem_cliente: cfg.mensagem_cliente ?? null,
      };

      return res.json({
        loja: org.nome,
        produtos: produtos.map((p) => ({
          id: Number(p.id),
          nome: p.nome,
          descricao: p.descricao ?? null,
          categoria: p.categoria,
          preco_centavos: Number(p.preco_centavos),
          tipo_venda: p.tipo_venda ?? null,
          antecedencia_horas: Number(p.antecedencia_horas),
          foto: p.foto ?? null,
          disponivel_agora: Number(p.saldo_unidades) > 0,
        })),
        contato,
      });
    } catch (erro) {
      return responderErro(res, erro);
    }
  });

  return router;
}

module.exports = {
  caminho: '/api/loja',
  criarRotas: criarRotasLoja,
};
