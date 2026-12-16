'use strict';
/**
 * Adaptador de transação: transforma a conexão de UMA transação aberta (cliente do pg) em algo
 * com a cara de um pool ({ query, connect }), para os serviços dos módulos (que abrem a própria
 * transação com pool.connect + BEGIN/COMMIT) rodarem DENTRO da transação da Trufinha.
 * BEGIN/COMMIT/ROLLBACK internos viram SAVEPOINT / RELEASE / ROLLBACK TO: nada é gravado
 * de verdade até o COMMIT externo, e uma falha desfaz tudo junto.
 */
function poolDaTransacao(cliente) {
  let profundidade = 0;
  const query = (sql, params) => {
    if (typeof sql === 'string') {
      const comando = sql.trim().toUpperCase();
      if (comando === 'BEGIN') {
        profundidade += 1;
        return cliente.query(`SAVEPOINT trufinha_sp_${profundidade}`);
      }
      if (comando === 'COMMIT') {
        const nivel = profundidade;
        profundidade = Math.max(0, profundidade - 1);
        return nivel > 0 ? cliente.query(`RELEASE SAVEPOINT trufinha_sp_${nivel}`) : Promise.resolve();
      }
      if (comando === 'ROLLBACK') {
        const nivel = profundidade;
        profundidade = Math.max(0, profundidade - 1);
        return nivel > 0 ? cliente.query(`ROLLBACK TO SAVEPOINT trufinha_sp_${nivel}`) : Promise.resolve();
      }
    }
    return cliente.query(sql, params);
  };
  return {
    query,
    connect: async () => ({ query, release() {} }),
  };
}

/** Roda trabalho(cliente, poolTx) numa transação própria. COMMIT se ok, ROLLBACK se lançar erro. */
async function emTransacao(pool, trabalho) {
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    const resultado = await trabalho(cliente, poolDaTransacao(cliente));
    await cliente.query('COMMIT');
    return resultado;
  } catch (erro) {
    await cliente.query('ROLLBACK').catch(() => {});
    throw erro;
  } finally {
    cliente.release();
  }
}

/** Um passo isolado dentro da transação: se falhar, só ele volta atrás. */
async function emPasso(tx, trabalho) {
  await tx.query('BEGIN');
  try {
    const r = await trabalho();
    await tx.query('COMMIT');
    return r;
  } catch (erro) {
    await tx.query('ROLLBACK');
    throw erro;
  }
}

/** Ensaio: roda de verdade e SEMPRE volta atrás. Serve para achar a recusa antes de propor. */
async function ensaiar(pool, trabalho) {
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    return await trabalho(poolDaTransacao(cliente));
  } finally {
    await cliente.query('ROLLBACK').catch(() => {});
    cliente.release();
  }
}

module.exports = { poolDaTransacao, emTransacao, emPasso, ensaiar };
