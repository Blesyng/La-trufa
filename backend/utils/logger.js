const winston = require('winston');

// ============================================================================
// NÍVEL DE LOG
//
// Em produção o padrão é 'info' (o log de tráfego aparece) e o nível é
// configurável por env, para abaixar num pico ou subir para 'debug' numa
// investigação, sem rebuildar a imagem:
//
//     LOG_LEVEL=warn docker compose up -d backend
//
// Isto só é seguro com rotação de log configurada no container (max-size 10m,
// max-file 3). Sem esse limite, log por requisição enche o disco.
// ============================================================================
const NIVEIS_VALIDOS = ['error', 'warn', 'info', 'http', 'verbose', 'debug', 'silly'];
const nivelPedido = (process.env.LOG_LEVEL || '').toLowerCase();
const level = NIVEIS_VALIDOS.includes(nivelPedido)
  ? nivelPedido
  : (process.env.NODE_ENV === 'production' ? 'info' : 'debug');

// ============================================================================
// MASCARAMENTO DE SEGREDOS
//
// Nada que seja senha, token, cookie ou cabeçalho Authorization pode ir para o
// log, nem como campo de objeto nem dentro de uma string de mensagem. A
// máscara é aplicada em TODA linha antes da formatação, então vale para
// logger.info('x', { headers }), para mensagens montadas com template e para
// erros cuja mensagem contenha um token.
// ============================================================================
const REDIGIDO = '[REDIGIDO]';

// Nome de campo que indica segredo (comparado sem diferenciar maiúsculas).
const CHAVE_SENSIVEL = /senha|passw|secret|segredo|token|authorization|cookie|api[-_]?key|private[-_]?key|cvv/i;

// Padrões dentro de texto livre.
const PADROES_TEXTO = [
  // Cabeçalho ou credencial: "Bearer abc.def" / "Basic xyz"
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, `$1 ${REDIGIDO}`],
  // JWT solto: três blocos base64url separados por ponto, começando por "eyJ"
  [/eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, REDIGIDO],
  // Pares chave=valor ou chave: valor com nome sensível
  [/((?:senha|passw(?:ord|d)?|secret|token|access[_-]?token|refresh[_-]?token|api[_-]?key|cookie|authorization)["']?\s*[:=]\s*["']?)[^\s"',;&}]+/gi, `$1${REDIGIDO}`],
];

function mascararTexto(texto) {
  let saida = texto;
  for (const [padrao, troca] of PADROES_TEXTO) saida = saida.replace(padrao, troca);
  return saida;
}

// Aplica a máscara em qualquer valor: objetos e arrays são percorridos (com
// proteção contra referência circular), erros viram cópia com mensagem limpa.
function mascararValor(valor, chave = '', visitados = new WeakSet()) {
  if (chave && CHAVE_SENSIVEL.test(chave) && valor !== undefined && valor !== null) {
    return REDIGIDO;
  }
  if (typeof valor === 'string') return mascararTexto(valor);
  if (valor === null || typeof valor !== 'object') return valor;
  if (visitados.has(valor)) return '[CIRCULAR]';
  visitados.add(valor);

  if (valor instanceof Error) {
    const copia = new Error(mascararTexto(String(valor.message)));
    copia.name = valor.name;
    if (valor.stack) copia.stack = mascararTexto(String(valor.stack));
    return copia;
  }
  if (Array.isArray(valor)) return valor.map(item => mascararValor(item, '', visitados));

  const saida = {};
  for (const k of Object.keys(valor)) {
    saida[k] = mascararValor(valor[k], k, visitados);
  }
  return saida;
}

const mascararSegredos = winston.format((info) => {
  for (const chave of Object.keys(info)) {
    if (chave === 'level' || chave === 'timestamp') continue;
    info[chave] = mascararValor(info[chave], chave);
  }
  const splat = info[Symbol.for('splat')];
  if (Array.isArray(splat)) info[Symbol.for('splat')] = splat.map(v => mascararValor(v));
  return info;
});

const logger = winston.createLogger({
  level,
  format: winston.format.combine(
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    winston.format.errors({ stack: true }),
    mascararSegredos(),
    process.env.NODE_ENV === 'production'
      ? winston.format.json()
      : winston.format.combine(
          winston.format.colorize(),
          winston.format.printf(({ timestamp, level, message, stack }) => {
            return `${timestamp} [${level}]: ${stack || message}`;
          })
        )
  ),
  transports: [
    new winston.transports.Console(),
  ],
});

// Helpers expostos junto com o logger (default export continua sendo o logger),
// para testes e para quem precisar mascarar um valor fora do log.
logger.mascararTexto = mascararTexto;
logger.mascararValor = mascararValor;
logger.REDIGIDO = REDIGIDO;

// Registra o nível efetivo no boot: sem isso, descobrir "por que o log X não
// aparece?" exige ler o código em vez de olhar a primeira linha do container.
logger.info(`[Logger] nível: ${level} (NODE_ENV=${process.env.NODE_ENV || 'development'})`);

module.exports = logger;
