'use strict';
/**
 * Módulo de produtos acabados (B6). Contrato do carregador de backend/index.js:
 * exporta { caminho, criarRotas({ pool, limites }) }.
 */
const { criarRotasProdutos } = require('./rotas');

module.exports = {
  caminho: '/api/produtos',
  criarRotas: ({ pool, limites }) => criarRotasProdutos({ pool, limites }),
};
