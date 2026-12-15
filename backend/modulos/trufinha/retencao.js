'use strict';
/**
 * Retenção de 30 dias do histórico da Trufinha (mensagens, conversas e ações).
 * Ações executadas antigas perdem o desfazer: é esperado.
 * Roda no boot e a cada 6 h (a box às vezes fica desligada de madrugada, então sem horário fixo).
 */
const logger = require('../../utils/logger');

const DIAS_RETENCAO = 30;
const INTERVALO_MS = 6 * 60 * 60 * 1000;

async function limparHistorico(pool) {
  const corte = `now() - interval '${DIAS_RETENCAO} days'`;
  const mensagens = await pool.query(`DELETE FROM trufinha_mensagens WHERE criada_em < ${corte}`);
  const acoes = await pool.query(`DELETE FROM trufinha_acoes WHERE criada_em < ${corte}`);
  const conversas = await pool.query(`DELETE FROM trufinha_conversas WHERE criada_em < ${corte}`);
  return { mensagens: mensagens.rowCount, acoes: acoes.rowCount, conversas: conversas.rowCount };
}

let temporizador = null;

/** Liga a limpeza (uma vez por processo): roda agora e a cada 6 h. O timer não segura o processo. */
function iniciarRetencao(pool, { intervaloMs = INTERVALO_MS } = {}) {
  if (temporizador) return temporizador;
  const rodar = () => limparHistorico(pool)
    .then((r) => {
      if (r.mensagens + r.acoes + r.conversas > 0) logger.info('Trufinha: retenção de 30 dias aplicada.', r);
    })
    .catch((erro) => logger.warn('Trufinha: falha na retenção.', { motivo: erro && erro.message }));
  rodar();
  temporizador = setInterval(rodar, intervaloMs);
  temporizador.unref();
  return temporizador;
}

function pararRetencao() {
  if (temporizador) clearInterval(temporizador);
  temporizador = null;
}

module.exports = { DIAS_RETENCAO, INTERVALO_MS, limparHistorico, iniciarRetencao, pararRetencao };
