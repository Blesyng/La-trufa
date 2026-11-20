'use strict';
/**
 * Retenção de dados (Marco Civil art. 15 e política de 6 meses do La-Doces).
 *
 * - access_logs com mais de 6 meses são apagados.
 * - token_blacklist com expira_em no passado são apagados (token expirado não precisa mais de bloqueio).
 * - activity_logs NÃO é tocado: é trilha de auditoria da loja.
 *
 * Apaga em LOTES (padrão 1000 linhas por instrução), em loop, para não segurar a tabela
 * nem gerar uma transação enorme. É idempotente: rodar de novo não apaga nada além do que
 * já estava vencido.
 *
 * ATENÇÃO: agendarRetencao() NÃO é chamado no boot. Quem decide quando o job roda é o deploy.
 */
const logger = require('../utils/logger');

const LOTE_PADRAO = 1000;
const LOTE_MAXIMO = 10000;
const MESES_RETENCAO_ACESSO = 6;
const INTERVALO_PADRAO_MS = 24 * 60 * 60 * 1000;

// Consultas com parâmetros: a seleção usa os índices (access_logs.criado_em e
// token_blacklist.expira_em) e o LIMIT garante o tamanho do lote.
const SQL_APAGAR_ACESSOS = `
  DELETE FROM access_logs
   WHERE id IN (
     SELECT id FROM access_logs
      WHERE criado_em < $1
      ORDER BY criado_em
      LIMIT $2
   )`;

const SQL_APAGAR_TOKENS = `
  DELETE FROM token_blacklist
   WHERE id IN (
     SELECT id FROM token_blacklist
      WHERE expira_em < $1
      ORDER BY expira_em
      LIMIT $2
   )`;

function validarLote(lote) {
  if (!Number.isSafeInteger(lote) || lote < 1 || lote > LOTE_MAXIMO) {
    throw new TypeError(`lote deve ser um inteiro entre 1 e ${LOTE_MAXIMO}`);
  }
}

function validarAgora(agora) {
  if (!(agora instanceof Date) || Number.isNaN(agora.getTime())) {
    throw new TypeError('agora deve ser uma Date válida');
  }
}

/**
 * Data de corte para access_logs: agora menos 6 meses (calendário, em UTC).
 * Se o dia não existir no mês de destino (31 de março -> setembro), usa o último dia do mês.
 * Sem isso, o JavaScript transbordaria para 1º de outubro.
 */
function corteAcessos(agora) {
  const diaOriginal = agora.getUTCDate();
  const corte = new Date(agora.getTime());
  corte.setUTCDate(1);
  corte.setUTCMonth(corte.getUTCMonth() - MESES_RETENCAO_ACESSO);
  const ultimoDiaDoMes = new Date(Date.UTC(corte.getUTCFullYear(), corte.getUTCMonth() + 1, 0)).getUTCDate();
  corte.setUTCDate(Math.min(diaOriginal, ultimoDiaDoMes));
  return corte;
}

/** Repete o DELETE em lotes até não sobrar nada vencido. Devolve { apagados, lotes }. */
async function apagarEmLotes(pool, sql, corte, lote) {
  let apagados = 0;
  let lotes = 0;
  for (;;) {
    const { rowCount } = await pool.query(sql, [corte, lote]);
    const quantidade = rowCount ?? 0;
    if (quantidade === 0) break;
    apagados += quantidade;
    lotes += 1;
    // Lote incompleto: não há mais linhas vencidas, então não precisa de consulta extra.
    if (quantidade < lote) break;
  }
  return { apagados, lotes };
}

/**
 * Executa a retenção. `agora` define o momento de referência (padrão: agora).
 * Devolve { access_logs: { apagados, lotes }, token_blacklist: { apagados, lotes } }.
 */
async function executarRetencao(pool, { agora = new Date(), lote = LOTE_PADRAO } = {}) {
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('executarRetencao(pool): informe o pool do Postgres');
  }
  validarAgora(agora);
  validarLote(lote);

  const acessos = await apagarEmLotes(pool, SQL_APAGAR_ACESSOS, corteAcessos(agora), lote);
  const tokens = await apagarEmLotes(pool, SQL_APAGAR_TOKENS, agora, lote);
  return { access_logs: acessos, token_blacklist: tokens };
}

/**
 * Agenda a retenção diária com setInterval. O timer é unref(): não impede o processo de sair.
 * Não roda imediatamente. Devolve o timer para quem quiser cancelar (clearInterval).
 */
function agendarRetencao(pool, { intervaloMs = INTERVALO_PADRAO_MS, lote = LOTE_PADRAO } = {}) {
  const timer = setInterval(() => {
    executarRetencao(pool, { lote })
      .then((resultado) => logger.info('Retenção de dados executada', resultado))
      .catch((erro) => logger.error('Falha na retenção de dados:', erro));
  }, intervaloMs);
  timer.unref();
  return timer;
}

module.exports = {
  executarRetencao,
  agendarRetencao,
  corteAcessos,
  LOTE_PADRAO,
  LOTE_MAXIMO,
  MESES_RETENCAO_ACESSO,
};
