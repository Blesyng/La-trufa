'use strict';
/**
 * Módulo de clientes (B7): quem compra da confeitaria, separado de fornecedor. Contrato do
 * carregador de backend/index.js: exporta { caminho, criarRotas({ pool, limites }) }.
 */
const { criarRotasClientes } = require('./rotas');

module.exports = {
  caminho: '/api/clientes',
  criarRotas: ({ pool }) => criarRotasClientes({ pool }),
};
