'use strict';
/**
 * Roda a suíte de testes com um Postgres DESCARTÁVEL.
 * Sobe um container com nome único e porta livre aleatória, define TEST_DATABASE_URL,
 * executa `node --test` em SÉRIE (um arquivo por vez) e SEMPRE derruba o container,
 * mesmo se os testes falharem ou o processo for interrompido.
 * Uso: npm test [-- caminho/dos/testes]
 */
const { spawnSync, execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');

const nome = `ladoces-test-pg-${crypto.randomBytes(4).toString('hex')}`;
const senha = crypto.randomBytes(12).toString('hex');

function portaLivre() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

function derrubar() {
  spawnSync('docker', ['rm', '-f', nome], { stdio: 'ignore' });
}

function coletarTestes(entradas) {
  const arquivos = [];
  const visitar = (alvo) => {
    if (!fs.existsSync(alvo)) return;
    const st = fs.statSync(alvo);
    if (st.isDirectory()) {
      for (const nomeItem of fs.readdirSync(alvo).sort()) {
        visitar(path.join(alvo, nomeItem));
      }
    } else if (alvo.endsWith('.test.js')) {
      arquivos.push(alvo);
    }
  };
  for (const entrada of entradas) visitar(entrada);
  return arquivos;
}

async function principal() {
  const porta = await portaLivre();
  execFileSync('docker', [
    'run', '-d', '--rm', '--name', nome,
    '-e', `POSTGRES_PASSWORD=${senha}`,
    '-p', `127.0.0.1:${porta}:5432`,
    'postgres:15-alpine',
  ], { stdio: 'ignore' });

  for (let i = 0; i < 60; i++) {
    const r = spawnSync('docker', ['exec', nome, 'pg_isready', '-U', 'postgres'], { stdio: 'ignore' });
    if (r.status === 0) break;
    await new Promise((res) => setTimeout(res, 1000));
  }
  await new Promise((res) => setTimeout(res, 1500));

  const alvos = process.argv.slice(2);
  const arquivos = coletarTestes(alvos.length ? alvos : ['tests', 'modulos', 'dominio', 'servicos']);
  const resultado = spawnSync(
    process.execPath,
    ['--test', '--test-concurrency=1', ...arquivos],
    {
      stdio: 'inherit',
      env: {
        ...process.env,
        TEST_DATABASE_URL: `postgresql://postgres:${senha}@127.0.0.1:${porta}/postgres`,
        TOKEN_SECRET: process.env.TOKEN_SECRET || 'segredo-de-teste-access',
        REFRESH_SECRET: process.env.REFRESH_SECRET || 'segredo-de-teste-refresh',
      },
    }
  );
  return resultado.status ?? 1;
}

for (const sinal of ['SIGINT', 'SIGTERM']) {
  process.on(sinal, () => { derrubar(); process.exit(130); });
}

principal()
  .then((codigo) => { derrubar(); process.exit(codigo); })
  .catch((erro) => { console.error(erro.message); derrubar(); process.exit(1); });
