'use strict';
/**
 * Recursos e limites dos planos do La-Doces.
 *
 * Lista FECHADA: recurso ou limite fora daqui é erro de programação, não é aceito.
 * A migração 0002_planos.sql tem a mesma lista em um CHECK; se mudar uma, mude as duas
 * (o teste em modulos/planos verifica que o que está semeado pertence a esta lista).
 */

const RECURSOS = Object.freeze([
  'receitas_ilimitadas',
  'loja_online',
  'pdv',
  'delivery_hub',
  'lote_rastreabilidade',
  'multiusuario',
]);

// Limites numéricos. Chave ausente no plano = sem limite.
const LIMITES = Object.freeze(['receitas']);

/**
 * Diz se o plano inclui o recurso. `plano` é um objeto com a lista `recursos`
 * (como devolvida por planoEfetivo). Recurso desconhecido lança erro, para que um
 * nome digitado errado apareça na hora e não bloqueie ou libere por engano.
 */
function temRecurso(plano, recurso) {
  if (!RECURSOS.includes(recurso)) {
    throw new TypeError(`Recurso desconhecido: ${String(recurso)}`);
  }
  if (!plano || !Array.isArray(plano.recursos)) return false;
  return plano.recursos.includes(recurso);
}

module.exports = { RECURSOS, LIMITES, temRecurso };
