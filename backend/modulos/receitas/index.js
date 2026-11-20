'use strict';
/**
 * Módulo de receitas e fichas técnicas (B3). Contrato do carregador de backend/index.js:
 * exporta { caminho, criarRotas({ pool, limites }) }.
 */
const { criarRotasReceitas } = require('./rotas');

module.exports = {
  caminho: '/api/receitas',
  criarRotas: ({ pool, limites }) => criarRotasReceitas({ pool, limites }),
};
