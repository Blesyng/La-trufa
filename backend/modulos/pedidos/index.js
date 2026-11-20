'use strict';
/**
 * Módulo de pedidos (B8a). Contrato do carregador de backend/index.js:
 * exporta { caminho, criarRotas({ pool, limites }) }.
 */
const { criarRotasPedidos } = require('./rotas');

module.exports = {
  caminho: '/api/pedidos',
  criarRotas: ({ pool, limites }) => criarRotasPedidos({ pool, limites }),
};
