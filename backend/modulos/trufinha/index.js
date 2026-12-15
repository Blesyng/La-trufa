'use strict';
/**
 * Módulo da Trufinha, assistente global da loja. Contrato do carregador de backend/index.js:
 * exporta { caminho, criarRotas({ pool, limites }) }. A limpeza de 30 dias liga junto com as rotas.
 */
const { criarRotasTrufinha } = require('./rotas');
const { iniciarRetencao } = require('./retencao');

module.exports = {
  caminho: '/api/trufinha',
  criarRotas: ({ pool, limites } = {}) => {
    // Nos testes (banco descartável) a limpeza é chamada direto; o timer só vale em produção/dev.
    if (pool && !process.env.TEST_DATABASE_URL) iniciarRetencao(pool);
    return criarRotasTrufinha({ pool, limites });
  },
};
