'use strict';
/** Módulo de ferramentas (v1.2): backup JSON. Contrato do carregador de backend/index.js. */
const { criarRotasFerramentas } = require('./rotas');

module.exports = {
  caminho: '/api/ferramentas',
  criarRotas: ({ pool }) => criarRotasFerramentas({ pool }),
};
