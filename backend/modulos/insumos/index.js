'use strict';
/**
 * Módulo de insumos (B1). Contrato do carregador de backend/index.js:
 * exporta { caminho, criarRotas({ pool, limites }) }.
 */
const { criarRotasInsumos } = require('./rotas');

module.exports = {
  caminho: '/api/insumos',
  criarRotas: ({ pool }) => criarRotasInsumos({ pool }),
};
