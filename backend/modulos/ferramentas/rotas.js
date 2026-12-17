'use strict';
/**
 * Ferramentas (/api/ferramentas).
 *
 *  GET /backup  owner/manager: JSON com os dados DA LOJA (insumos, receitas, produtos, clientes,
 *               pedidos e itens, pagamentos, fidelidade, gastos e configuração de custos).
 *               Nunca inclui outra loja, hashes, tokens nem senhas: cada tabela é lida por
 *               organization_id e as colunas sensíveis são removidas.
 */
const express = require('express');
const { criarExigeLogin, exigePapel } = require('../../middlewares/auth');
const { escopo } = require('../../middlewares/tenant');
const { responderErro } = require('../../utils/http');

// Colunas que nunca saem no backup (além de organization_id, que é redundante dentro da loja).
const COLUNAS_SENSIVEIS = ['token_hash', 'senha_hash', 'token', 'refresh_hash', 'chave_idempotencia'];

const TABELAS = [
  ['configuracao_custos', 'cost_settings'],
  ['insumos', 'ingredients'],
  ['receitas', 'recipes'],
  ['receita_itens', 'recipe_items'],
  ['receita_opcoes', 'recipe_options'],
  ['produtos', 'products'],
  ['produto_canais', 'product_channel_links'],
  ['clientes', 'customers'],
  ['pedidos', 'orders'],
  ['pedido_itens', 'order_items'],
  ['pagamentos', 'payments'],
  ['fidelidade_config', 'fidelidade_config'],
  ['fidelidade_clientes', 'fidelidade_clientes'],
  ['fidelidade_codigos', 'fidelidade_codigos'],
  ['fidelidade_movimentos', 'fidelidade_movimentos'],
  ['fidelidade_resgates', 'fidelidade_resgates'],
  ['gastos_extras', 'gastos_extras'],
  ['repasses_99', 'repasses_99'],
  ['estoque_movimentos', 'stock_movements'],
  ['lotes_producao', 'lotes_producao'],
];

function criarRotasFerramentas({ pool } = {}) {
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('criarRotasFerramentas({ pool }): informe o pool do Postgres');
  }
  const router = express.Router();
  router.use(criarExigeLogin(pool));

  router.get('/backup', exigePapel('owner', 'manager'), async (req, res) => {
    try {
      const { organizationId } = escopo(req);
      const org = await pool.query('SELECT nome FROM organizations WHERE id = $1', [organizationId]);
      const dados = {};
      for (const [chave, tabela] of TABELAS) {
        const { rows } = await pool.query(
          `SELECT to_jsonb(t) - 'organization_id' - $2::text[] AS linha FROM ${tabela} t WHERE t.organization_id = $1 ORDER BY 1`,
          [organizationId, COLUNAS_SENSIVEIS]
        );
        dados[chave] = rows.map((l) => l.linha);
      }
      const agora = new Date();
      const arquivo = `backup-la-truffa-${agora.toISOString().slice(0, 10)}.json`;
      res.setHeader('Content-Disposition', `attachment; filename="${arquivo}"`);
      return res.status(200).json({
        versao: 1, gerado_em: agora.toISOString(), loja: org.rows[0] ? org.rows[0].nome : null, dados,
      });
    } catch (erro) {
      return responderErro(res, erro);
    }
  });

  return router;
}

module.exports = { criarRotasFerramentas };
