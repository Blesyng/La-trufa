'use strict';
// Modelo de módulo (a pasta começa com _ para servir de referência; copie para modulos/<nome>/).
// Contrato: exportar { caminho, criarRotas({ pool, limites }) } devolvendo um express.Router.
// Regras: rotas autenticadas usam criarExigeLogin(pool) + exigePapel(...); todo SQL usa
// escopo(req).organizationId; testes ficam ao lado, em *.test.js, e usam o banco de TEST_DATABASE_URL.
module.exports = null;
