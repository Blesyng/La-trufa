'use strict';

// Servidor mínimo do La-Doces. Falha ao iniciar se os segredos obrigatórios
// faltarem: não existe senha ou segredo padrão em lugar nenhum do código.
require('dotenv').config({ quiet: true });

const express = require('express');
const helmet = require('helmet');

const OBRIGATORIAS = ['DATABASE_URL', 'TOKEN_SECRET', 'REFRESH_SECRET'];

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

const app = express();
app.disable('x-powered-by');
app.use(helmet());
app.use(express.json({ limit: '100kb' }));

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

// Só sobe a porta quando executado diretamente (npm start / node index.js).
// Quando importado por testes, o app é exportado sem escutar porta.
if (require.main === module) {
  const PORT = Number(process.env.PORT) || 3100;
  app.listen(PORT, () => {
    console.log(`[boot] La-Doces backend escutando na porta ${PORT}`);
  });
}

module.exports = { app };
