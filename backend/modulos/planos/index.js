'use strict';
/**
 * Módulo de planos (A7). Exporta { caminho, criarRotas } para o carregador de backend/index.js.
 *
 * caminho é '/api/' e não '/api/planos': o módulo expõe /api/planos e /api/assinatura, e o
 * carregador exige caminho começando com '/api/'. O router (rotas.js) cuida dos subcaminhos.
 */
const { criarRotasPlanos } = require('./rotas');

module.exports = { caminho: '/api/', criarRotas: criarRotasPlanos };
