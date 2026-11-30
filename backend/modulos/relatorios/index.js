'use strict';
/** Módulo de relatórios (v1.2). Contrato do carregador de backend/index.js. */
const { criarRotasRelatorios } = require('./rotas');

module.exports = {
  caminho: '/api/relatorios',
  criarRotas: ({ pool }) => criarRotasRelatorios({ pool }),
};
