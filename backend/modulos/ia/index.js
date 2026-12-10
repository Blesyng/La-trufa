'use strict';
/**
 * Módulo do assistente de IA. Contrato do carregador de backend/index.js:
 * exporta { caminho, criarRotas({ pool, limites }) }.
 */
const { criarRotasIa } = require('./rotas');

module.exports = {
  caminho: '/api/ia',
  criarRotas: ({ pool, limites } = {}) => criarRotasIa({ pool, limites }),
};
