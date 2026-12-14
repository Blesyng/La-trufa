'use strict';
/** Lotes de produção com etiquetas (/api/lotes): lista, detalhe para impressão e página pública do QR. */
const { criarRotasLotes } = require('./rotas');

module.exports = {
  caminho: '/api/lotes',
  criarRotas: criarRotasLotes,
};
