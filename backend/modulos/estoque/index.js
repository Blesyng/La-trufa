'use strict';
/**
 * Módulo de estoque por movimentações (B10). Contrato do carregador de backend/index.js:
 * exporta { caminho, criarRotas({ pool, limites }) }.
 */
const { criarRotasEstoque } = require('./rotas');

module.exports = {
  caminho: '/api/estoque',
  criarRotas: ({ pool }) => criarRotasEstoque({ pool }),
};
