'use strict';

const { criarRotasFidelidade } = require('./rotas');

module.exports = {
  caminho: '/api/fidelidade',
  criarRotas: criarRotasFidelidade,
};
