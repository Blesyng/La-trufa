'use strict';
/** Módulo financeiro (v1.2): gastos extras. Contrato do carregador de backend/index.js. */
const { criarRotasFinanceiro } = require('./rotas');

module.exports = {
  caminho: '/api/financeiro',
  criarRotas: ({ pool }) => criarRotasFinanceiro({ pool }),
};
