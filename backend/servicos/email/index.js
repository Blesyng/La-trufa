'use strict';
/**
 * Serviço de e-mail do La-Doces (A8).
 *
 * criarServicoEmail({ transport, from, appUrl, log, registrar, producao }) devolve { enviar }.
 *  - enviar nunca lança por falha de envio: registra 'falhou' e devolve o status. Só lança para
 *    erro de programação (template desconhecido ou destinatário ausente).
 *  - Sem transporte: em produção registra 'falhou'; fora dela registra 'descartado' e não imprime
 *    nada (nem links, nem códigos).
 *  - registrar({ organizationId, paraHash, template, status, erroResumo }) grava o log. Nele vão
 *    só o sha256 do e-mail normalizado e um código curto de erro, nunca o endereço nem o conteúdo.
 *
 * Configuração pelo ambiente (configurarEmailDoAmbiente): SMTP_HOST, SMTP_PORT, SMTP_USER,
 * SMTP_PASS, SMTP_FROM e APP_URL (obrigatória para enviar; sem valor padrão).
 */
const crypto = require('node:crypto');
const nodemailer = require('nodemailer');
const logger = require('../../utils/logger');
const { TEMPLATES, montarMensagem } = require('./templates');

const PORTA_PADRAO = 587;

/** sha256 hex do e-mail normalizado (trim + minúsculas). É o único identificador de destino no log. */
function hashEmail(email) {
  return crypto.createHash('sha256').update(String(email).trim().toLowerCase(), 'utf8').digest('hex');
}

/** Código curto de erro, sem texto livre (mensagens de SMTP podem ecoar o destinatário). */
function codigoErro(erro) {
  const codigo = erro && (erro.code || erro.responseCode);
  if (typeof codigo === 'string' || typeof codigo === 'number') return String(codigo).slice(0, 40);
  return 'ERRO_ENVIO';
}

function criarServicoEmail({
  transport = null,
  from = null,
  appUrl = null,
  log = logger,
  registrar = null,
  producao = null,
} = {}) {
  const modoProducao = () => (producao ?? process.env.NODE_ENV === 'production');

  async function registrarEnvio(campos) {
    if (!registrar) return;
    try {
      await registrar(campos);
    } catch (erro) {
      log.error('Falha ao gravar o log de e-mail', { erro: codigoErro(erro) });
    }
  }

  /**
   * Envia (ou descarta/registra falha) e devolve { status, erroResumo }.
   * Não lança por falha de transporte, de APP_URL ou de montagem.
   */
  async function enviar({ para, template, dados = {}, organizationId = null }) {
    if (!TEMPLATES.includes(template)) throw new TypeError(`template de e-mail desconhecido: ${String(template)}`);
    if (typeof para !== 'string' || para.trim().length === 0) throw new TypeError('destinatário ausente');

    const campos = { organizationId, paraHash: hashEmail(para), template };

    const resultado = (status, erroResumo = null) => {
      return registrarEnvio({ ...campos, status, erroResumo }).then(() => ({ status, erroResumo }));
    };

    if (!transport) {
      if (modoProducao()) {
        log.warn('E-mail não enviado: SMTP não configurado', { template });
        return resultado('falhou', 'SMTP_NAO_CONFIGURADO');
      }
      // Desenvolvimento e testes: descarta em silêncio. Nada de link ou código no console.
      return resultado('descartado');
    }
    if (!appUrl) {
      log.warn('E-mail não enviado: APP_URL ausente', { template });
      return resultado('falhou', 'APP_URL_AUSENTE');
    }
    if (!from) {
      log.warn('E-mail não enviado: SMTP_FROM ausente', { template });
      return resultado('falhou', 'FROM_AUSENTE');
    }

    let mensagem;
    try {
      mensagem = montarMensagem(template, dados, { appUrl });
    } catch (erro) {
      log.error('Falha ao montar o e-mail', { template, erro: codigoErro(erro) });
      return resultado('falhou', 'FALHA_MONTAGEM');
    }

    try {
      await transport.sendMail({
        from,
        to: para.trim(),
        subject: mensagem.assunto,
        text: mensagem.text,
        html: mensagem.html,
      });
    } catch (erro) {
      log.warn('Falha ao enviar e-mail', { template, erro: codigoErro(erro) });
      return resultado('falhou', codigoErro(erro));
    }
    return resultado('enviado');
  }

  return { enviar };
}

/** Transporte SMTP (nodemailer) a partir do ambiente. Sem SMTP_HOST devolve null. */
function transporteDoAmbiente(env) {
  const host = env.SMTP_HOST;
  if (!host || !String(host).trim()) return null;
  const porta = env.SMTP_PORT ? Number(env.SMTP_PORT) : PORTA_PADRAO;
  if (!Number.isSafeInteger(porta) || porta < 1 || porta > 65535) {
    // Mensagem sem valor de segredo: só o nome da variável.
    throw new Error('SMTP_PORT inválida: use um número de 1 a 65535');
  }
  return nodemailer.createTransport({
    host: String(host).trim(),
    port: porta,
    secure: porta === 465,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS || '' } : undefined,
  });
}

/** Opções do serviço lidas do ambiente (SMTP_*, APP_URL). Pode lançar erro de configuração. */
function configurarEmailDoAmbiente(env = process.env) {
  const appUrl = env.APP_URL && String(env.APP_URL).trim() ? String(env.APP_URL).trim() : null;
  return {
    transport: transporteDoAmbiente(env),
    from: env.SMTP_FROM && String(env.SMTP_FROM).trim() ? String(env.SMTP_FROM).trim() : null,
    appUrl,
  };
}

/** Grava o log de envio no Postgres (tabela email_log). Usado pelo módulo de cadastro. */
function registrarNoBanco(pool) {
  return async function registrar({ organizationId, paraHash, template, status, erroResumo }) {
    await pool.query(
      `INSERT INTO email_log (organization_id, para_hash, template, status, erro_resumo)
       VALUES ($1, $2, $3, $4, $5)`,
      [organizationId ?? null, paraHash, template, status, erroResumo ?? null]
    );
  };
}

module.exports = {
  criarServicoEmail,
  configurarEmailDoAmbiente,
  registrarNoBanco,
  hashEmail,
};
