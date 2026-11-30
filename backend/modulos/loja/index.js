'use strict';

const express = require('express');

function criarRotasLoja({ pool } = {}) {
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('criarRotasLoja({ pool }): informe o pool do Postgres');
  }
  const router = express.Router();

  router.get('/produtos', async (_req, res) => {
    const { rows: orgs } = await pool.query(
      'SELECT id, nome FROM organizations WHERE ativa = true ORDER BY id ASC LIMIT 1'
    );
    if (orgs.length === 0) {
      return res.json({ loja: null, produtos: [] });
    }
    const org = orgs[0];
    const { rows: produtos } = await pool.query(
      `SELECT id, nome, descricao, categoria, preco_centavos, tipo_venda, antecedencia_horas
       FROM products
       WHERE organization_id = $1 AND ativo = true AND publicado_loja = true
       ORDER BY categoria ASC, nome ASC`,
      [org.id]
    );
    return res.json({ loja: org.nome, produtos });
  });

  return router;
}

module.exports = {
  caminho: '/api/loja',
  criarRotas: criarRotasLoja,
};
