'use strict';
/**
 * Runner de migrações versionadas do La-Doces SaaS.
 *
 * Uso:
 *   const { migrar } = require('./db/migrate');
 *   await migrar(pool);              // aplica as migrações pendentes
 *   DATABASE_URL=... node db/migrate.js   // CLI (sem valor padrão para DATABASE_URL)
 *
 * Regras:
 *  - Arquivos em db/migrations/NNNN_nome.sql, aplicados em ordem numérica.
 *  - Cada migração roda numa transação própria (ROLLBACK em erro, sem registro).
 *  - pg_advisory_lock impede dois processos de migrarem ao mesmo tempo.
 *  - Migração já aplicada nunca é editada: o sha256 fica registrado e divergência é erro.
 *  - O arquivo SQL não deve conter BEGIN/COMMIT/ROLLBACK: a transação é do runner.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DIR_PADRAO = path.join(__dirname, 'migrations');
// Chave fixa do advisory lock (bigint). Qualquer processo que migra segura este lock.
const LOCK_ID = 727274001;
const PADRAO_ARQUIVO = /^(\d{4})_([a-z0-9_]+)\.sql$/;
// Comandos de transação dentro do arquivo: proibidos, porque quebrariam o ROLLBACK do runner.
const PADRAO_CONTROLE_TRANSACAO = /^\s*(BEGIN|COMMIT|ROLLBACK|START\s+TRANSACTION)\s*;/im;

function sha256(texto) {
  return crypto.createHash('sha256').update(texto, 'utf8').digest('hex');
}

/** Lê e valida os arquivos de migração, já ordenados. Lança erro em nome inválido ou número repetido. */
function lerMigracoes(dir = DIR_PADRAO) {
  if (!fs.existsSync(dir)) {
    throw new Error(`Pasta de migrações não encontrada: ${dir}`);
  }
  const lista = fs
    .readdirSync(dir)
    .filter((nome) => nome.endsWith('.sql'))
    .map((nome) => {
      const casamento = PADRAO_ARQUIVO.exec(nome);
      if (!casamento) {
        throw new Error(`Nome de migração inválido: "${nome}" (use NNNN_nome.sql, com minúsculas)`);
      }
      const sql = fs.readFileSync(path.join(dir, nome), 'utf8');
      if (PADRAO_CONTROLE_TRANSACAO.test(sql)) {
        throw new Error(`${nome}: não use BEGIN/COMMIT/ROLLBACK no arquivo; o runner abre a transação`);
      }
      return { nome, numero: Number(casamento[1]), sql, checksum: sha256(sql) };
    })
    .sort((a, b) => a.numero - b.numero);

  for (let i = 1; i < lista.length; i++) {
    if (lista[i].numero === lista[i - 1].numero) {
      throw new Error(
        `Número de migração repetido: ${lista[i].numero} (${lista[i - 1].nome} e ${lista[i].nome})`
      );
    }
  }
  return lista;
}

async function garantirTabelaControle(cliente) {
  await cliente.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id integer PRIMARY KEY,
      nome text NOT NULL UNIQUE,
      checksum text NOT NULL,
      aplicada_em timestamptz NOT NULL DEFAULT now()
    )
  `);
}

async function lerAplicadas(cliente) {
  const { rows } = await cliente.query('SELECT nome, checksum FROM schema_migrations');
  return new Map(rows.map((linha) => [linha.nome, linha.checksum]));
}

/** Falha se alguma migração aplicada sumiu do disco ou teve o conteúdo alterado. */
function verificarIntegridade(migracoes, aplicadas) {
  const porNome = new Map(migracoes.map((m) => [m.nome, m]));
  for (const [nome, checksumBanco] of aplicadas) {
    const arquivo = porNome.get(nome);
    if (!arquivo) {
      throw new Error(`Migração já aplicada não existe mais no disco: ${nome}`);
    }
    if (arquivo.checksum !== checksumBanco) {
      throw new Error(
        `Checksum divergente em migração já aplicada: ${nome}. ` +
          'Nunca edite migração aplicada; crie uma nova migração.'
      );
    }
  }
}

async function aplicarUma(cliente, migracao) {
  await cliente.query('BEGIN');
  try {
    await cliente.query(migracao.sql);
    await cliente.query(
      'INSERT INTO schema_migrations (id, nome, checksum) VALUES ($1, $2, $3)',
      [migracao.numero, migracao.nome, migracao.checksum]
    );
    await cliente.query('COMMIT');
  } catch (erro) {
    await cliente.query('ROLLBACK').catch(() => {});
    throw new Error(`Falha na migração ${migracao.nome}: ${erro.message}`, { cause: erro });
  }
}

/**
 * Aplica as migrações pendentes usando o pool informado.
 * opcoes.dir: pasta alternativa (usada pelos testes).
 * Retorna { aplicadas: [nomes aplicadas nesta execução] }.
 */
async function migrar(pool, opcoes = {}) {
  if (!pool || typeof pool.connect !== 'function') {
    throw new TypeError('migrar(pool): informe um pool do pg');
  }
  const migracoes = lerMigracoes(opcoes.dir || DIR_PADRAO);
  const aplicadas = [];

  const cliente = await pool.connect();
  let lockObtido = false;
  let devolverDestruindo = false;
  try {
    await cliente.query('SELECT pg_advisory_lock($1)', [LOCK_ID]);
    lockObtido = true;

    await garantirTabelaControle(cliente);
    const jaAplicadas = await lerAplicadas(cliente);
    verificarIntegridade(migracoes, jaAplicadas);

    for (const migracao of migracoes) {
      if (jaAplicadas.has(migracao.nome)) continue;
      await aplicarUma(cliente, migracao);
      aplicadas.push(migracao.nome);
    }
  } finally {
    if (lockObtido) {
      try {
        await cliente.query('SELECT pg_advisory_unlock($1)', [LOCK_ID]);
      } catch (erroUnlock) {
        // Sem unlock a sessão continuaria com o lock: destrói a conexão em vez de devolvê-la ao pool.
        devolverDestruindo = true;
      }
    }
    cliente.release(devolverDestruindo ? new Error('falha ao liberar advisory lock') : undefined);
  }
  return { aplicadas };
}

module.exports = { migrar, lerMigracoes, DIR_PADRAO, LOCK_ID };

// CLI: node db/migrate.js (exige DATABASE_URL, sem valor padrão)
if (require.main === module) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error(
      'DATABASE_URL não definida. Exemplo: DATABASE_URL=postgresql://usuario:senha@host:5432/banco node db/migrate.js'
    );
    process.exit(1);
  }
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: url });
  migrar(pool)
    .then(({ aplicadas }) => {
      if (aplicadas.length === 0) {
        console.log('Nenhuma migração pendente.');
      } else {
        console.log(`Migrações aplicadas: ${aplicadas.join(', ')}`);
      }
    })
    .catch((erro) => {
      console.error(erro.message);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
