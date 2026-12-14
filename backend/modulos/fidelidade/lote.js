'use strict';
/** Códigos de fidelidade das etiquetas de um lote: um por unidade, vinculados ao lote (e por ele ao sabor). */
const { gerarTexto } = require('./comum');
const { obterOuCriarConfig, inserirCodigoUnico } = require('./servico');

/**
 * Recebe o cliente da transação. O código vale até a validade do produto mais o prazo configurado
 * (quem compra no último dia ainda tem tempo de cadastrar), sempre contado a partir de hoje.
 */
async function gerarCodigosDoLote(cliente, organizationId, lote, quantidade = lote.quantidade, pedidoId = null) {
  const config = await obterOuCriarConfig(cliente, organizationId);
  const { rows } = await cliente.query(
    "SELECT GREATEST(0, $1::date - (now() AT TIME ZONE 'America/Sao_Paulo')::date) AS dias",
    [lote.validade_em]
  );
  const dias = rows[0].dias + config.validade_codigo_dias;
  const codigos = [];
  for (let i = 0; i < quantidade; i++) {
    codigos.push((await inserirCodigoUnico(cliente, organizationId, dias, `Lote ${lote.codigo_lote}`, pedidoId, lote.id)).codigo);
  }
  return codigos;
}

module.exports = { gerarTexto, gerarCodigosDoLote };
