'use strict';

// Servidor do La-Doces. Falha ao iniciar se os segredos obrigatórios faltarem:
// não existe senha ou segredo padrão em lugar nenhum do código.
require('dotenv').config({ quiet: true });

const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const { Pool } = require('pg');
const logger = require('./utils/logger');
const { migrar } = require('./db/migrate');
const { criarRotasAuth } = require('./routes/auth');
const { criarRotasTeam } = require('./routes/team');
const { criarRotasPlataforma } = require('./routes/platform');


const fs = require('node:fs');
const path = require('node:path');

// Monta cada módulo encontrado em backend/modulos/NOME/index.js, em ordem alfabética.
function carregarModulos(app, contexto) {
  const pasta = path.join(__dirname, 'modulos');
  if (!fs.existsSync(pasta)) return;
  const nomes = fs.readdirSync(pasta, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  for (const nome of nomes) {
    if (nome.startsWith('_')) continue; // _exemplo e afins são só referência
    const arquivo = path.join(pasta, nome, 'index.js');
    if (!fs.existsSync(arquivo)) continue;
    const modulo = require(arquivo);
    if (!modulo || typeof modulo.caminho !== 'string' || typeof modulo.criarRotas !== 'function') {
      throw new Error(`Módulo "${nome}" inválido: exporte { caminho, criarRotas }`);
    }
    if (!modulo.caminho.startsWith('/api/')) {
      throw new Error(`Módulo "${nome}": caminho deve começar com /api/`);
    }
    app.use(modulo.caminho, modulo.criarRotas(contexto));
  }
}

const OBRIGATORIAS = ['DATABASE_URL', 'TOKEN_SECRET', 'REFRESH_SECRET'];

// Checagens de boot: rodam só ao executar o servidor (npm start), não ao importar criarApp.
function verificarBoot() {
  const ausentes = OBRIGATORIAS.filter((nome) => {
    const valor = process.env[nome];
    return !valor || !String(valor).trim();
  });

  if (ausentes.length > 0) {
    console.error(
      `[boot] Variáveis obrigatórias ausentes: ${ausentes.join(', ')}. ` +
        'O servidor não sobe sem elas. Defina no .env (dev) ou no ambiente do container.'
    );
    process.exit(1);
  }

  if (process.env.TOKEN_SECRET === process.env.REFRESH_SECRET) {
    console.error('[boot] TOKEN_SECRET e REFRESH_SECRET devem ser diferentes.');
    process.exit(1);
  }
}

// TRUST_PROXY: sem valor = não confia em proxy (req.ip é o socket). Número = quantidade de
// saltos de proxy. Lista de IPs/CIDR ou 'loopback' também é aceita. 'true' é recusado porque
// confiaria no x-forwarded-for inteiro, que o cliente forja.
function interpretarTrustProxy(valor) {
  if (valor === undefined || valor === null) return false;
  const texto = String(valor).trim();
  if (texto === '' || texto === 'false') return false;
  if (texto === 'true') {
    throw new Error('TRUST_PROXY=true é inseguro: use o número de proxies na frente (ex.: 1)');
  }
  if (/^\d+$/.test(texto)) return Number(texto);
  return texto;
}

/**
 * Monta o app Express. `pool` é obrigatório. `limites` (opcional) troca os limites de login
 * (ipMax, emailMax, janelaMs) e de login da plataforma (plataformaIpMax); é usado pelos testes.
 * `trustProxy` sobrepõe TRUST_PROXY.
 */
function criarApp({ pool, limites, trustProxy } = {}) {
  if (!pool) throw new TypeError('criarApp({ pool }): informe o pool do Postgres');

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', interpretarTrustProxy(trustProxy ?? process.env.TRUST_PROXY));
  app.use(helmet());
  // Importação de clientes em JSON ({ csv }) aceita até 1 MB, só nesse caminho. Registrado ANTES do
  // parser global: o body-parser marca o corpo como lido e o global não o relê. Os demais caminhos
  // seguem com 100 KB.
  app.use('/api/clientes/importar', express.json({ limit: '1mb' }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.get('/api/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      return res.json({ status: 'ok' });
    } catch (erro) {
      logger.error('Healthcheck falhou ao consultar o banco:', erro);
      return res.status(503).json({ status: 'error' });
    }
  });

  app.use('/api/auth', criarRotasAuth({ pool, limites }));
  app.use('/api/team', criarRotasTeam({ pool }));
  // Administração da plataforma: token próprio (ver utils/tokens.js) e limite de login próprio.
  app.use('/api/platform', criarRotasPlataforma({ pool, limites }));

  // Módulos de negócio: cada pasta backend/modulos/NOME/index.js exporta
  // { caminho: '/api/...', criarRotas({ pool, limites }) }. Assim cada tarefa mexe só na
  // própria pasta e nenhum agente precisa editar este arquivo.
  carregarModulos(app, { pool, limites });

  // Handler central: erro 4xx (corpo malformado, tamanho) vira 4xx genérico;
  // qualquer outra coisa vira 500 sem detalhe, e o detalhe vai só para o log.
  app.use((erro, req, res, _next) => {
    if (erro && erro.status && erro.status >= 400 && erro.status < 500) {
      return res.status(erro.status).json({ error: 'Requisição inválida' });
    }
    logger.error('Erro não tratado:', erro);
    return res.status(500).json({ error: 'Erro interno' });
  });

  return app;
}

// Só sobe a porta quando executado diretamente (npm start / node index.js).
// Quando importado por testes, só a fábrica é exportada, sem escutar porta.
if (require.main === module) {
  (async () => {
    verificarBoot();
    const PORT = Number(process.env.PORT) || 3100;
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    pool.on('error', (erro) => {
      logger.error('Erro inesperado em conexão ociosa do Postgres:', erro);
    });
    if (process.env.AUTO_MIGRATE !== 'false') {
      await migrar(pool);
    }
    const app = criarApp({ pool });
    app.listen(PORT, () => {
      console.log(`[boot] La-Doces backend escutando na porta ${PORT}`);
    });
  })().catch((erro) => {
    logger.error('Falha fatal ao iniciar backend:', erro);
    process.exit(1);
  });
}

module.exports = { criarApp };
