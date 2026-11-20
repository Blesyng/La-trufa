'use strict';
/**
 * Módulo LGPD: documentos legais públicos, aceites versionados, exclusão (anonimização) da
 * conta e exportação dos dados do titular. Contrato: { caminho, criarRotas({ pool, limites }) }.
 * A regra de negócio fica em servico.js; as rotas em rotas.js.
 */
const { criarRotasLgpd } = require('./rotas');

module.exports = {
  caminho: '/api/lgpd',
  criarRotas: ({ pool, limites } = {}) => criarRotasLgpd({ pool, limites }),
};
