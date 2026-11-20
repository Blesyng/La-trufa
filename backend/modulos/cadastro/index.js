'use strict';
/**
 * Módulo de cadastro e recuperação de senha (A8). Exporta { caminho, criarRotas } para o
 * carregador de backend/index.js.
 *
 * caminho é '/api/' e não '/api/cadastro': o módulo expõe /api/cadastro e /api/cadastro/...
 * (o carregador exige caminho começando com '/api/'; o router cuida dos subcaminhos).
 */
const { criarRotasCadastro } = require('./rotas');

module.exports = { caminho: '/api/', criarRotas: criarRotasCadastro };
