'use strict';
/**
 * Módulo de custos e taxas (v1.2). Contrato do carregador de backend/index.js:
 * exporta { caminho, criarRotas({ pool, limites }) }.
 */
const { criarRotasCustos } = require('./rotas');

module.exports = {
  caminho: '/api/custos',
  criarRotas: ({ pool }) => criarRotasCustos({ pool }),
};
