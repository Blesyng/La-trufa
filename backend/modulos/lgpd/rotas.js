'use strict';
/**
 * Rotas LGPD (/api/lgpd):
 * - GET  /documentos/:tipo        público: texto vigente de um documento legal (com limite por IP).
 * - POST /consentimentos           autenticado: aceite versionado (IP = req.ip).
 * - GET  /consentimentos           autenticado: aceites do próprio usuário.
 * - POST /exclusao                 autenticado, exige senha atual: anonimiza a conta.
 * - GET  /meus-dados               autenticado: exportação JSON dos dados do próprio usuário.
 *
 * Todo usuário vem de req.user (banco, via exigeLogin). O corpo nunca traz id de usuário.
 * IP: req.ip, que respeita TRUST_PROXY. Nunca o cabeçalho x-forwarded-for inteiro.
 */
const express = require('express');
const rateLimit = require('express-rate-limit');
const { ipKeyGenerator } = require('express-rate-limit');
const { criarExigeLogin } = require('../../middlewares/auth');
const {
  verificarAccess,
  verificarRefresh,
  COOKIE_ACCESS,
  COOKIE_REFRESH,
} = require('../../utils/tokens');
const {
  ErroLgpd,
  obterDocumentoVigente,
  registrarConsentimento,
  listarConsentimentos,
  excluirConta,
  exportarDados,
} = require('./servico');

const JANELA_PADRAO_MS = 15 * 60 * 1000;
const DOCUMENTOS_MAX_PADRAO = 60;
const TAMANHO_MAX_TEXTO = 60;
const TAMANHO_MAX_SENHA = 200;
const PADRAO_TIPO = /^[a-z_]{1,60}$/;
const MENSAGEM_DADOS = 'Dados inválidos';
const MENSAGEM_NAO_ENCONTRADO = 'Documento não encontrado';
const MENSAGEM_429 = { error: 'Muitas requisições. Aguarde alguns minutos e tente novamente.' };
const MENSAGEM_DOCUMENTO_INVALIDO = 'Documento ou versão inválidos';

/** Corpo como objeto simples, ou null (array, texto, ausente). */
function objetoSimples(valor) {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return null;
  return valor;
}

/** Texto curto e não vazio, ou null. */
function textoCurto(valor) {
  if (typeof valor !== 'string') return null;
  const texto = valor.trim();
  return texto.length > 0 && texto.length <= TAMANHO_MAX_TEXTO ? texto : null;
}

/** Converte ErroLgpd em resposta com o status certo; outros erros sobem ao handler central (500). */
function tratarErros(manipulador) {
  return async (req, res) => {
    try {
      await manipulador(req, res);
    } catch (erro) {
      if (erro instanceof ErroLgpd) {
        return res.status(erro.status).json({ error: erro.message });
      }
      throw erro;
    }
  };
}

/** Cookies de sessão são apagados com o mesmo caminho em que foram gravados (ver routes/auth.js). */
function limparCookiesDeSessao(res) {
  const secure = process.env.COOKIE_SECURE !== undefined
    ? process.env.COOKIE_SECURE === 'true'
    : process.env.NODE_ENV === 'production';
  const base = {
    httpOnly: true,
    secure,
    sameSite: 'lax',
  };
  res.clearCookie(COOKIE_ACCESS, { ...base, path: '/api' });
  res.clearCookie(COOKIE_REFRESH, { ...base, path: '/api/auth' });
}

function criarRotasLgpd({ pool, limites } = {}) {
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('criarRotasLgpd({ pool }): informe o pool do Postgres');
  }
  const exigeLogin = criarExigeLogin(pool);
  const limitadorDocumentos = rateLimit({
    windowMs: limites?.janelaMs ?? JANELA_PADRAO_MS,
    limit: limites?.documentosMax ?? DOCUMENTOS_MAX_PADRAO,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `ip:${ipKeyGenerator(req.ip)}`,
    message: MENSAGEM_429,
  });
  const router = express.Router();

  // PÚBLICO: texto vigente. Sem dado pessoal, com limite de requisições.
  router.get('/documentos/:tipo', limitadorDocumentos, tratarErros(async (req, res) => {
    const tipo = req.params.tipo;
    if (!PADRAO_TIPO.test(tipo)) return res.status(404).json({ error: MENSAGEM_NAO_ENCONTRADO });
    const documento = await obterDocumentoVigente(pool, tipo);
    if (!documento) return res.status(404).json({ error: MENSAGEM_NAO_ENCONTRADO });
    return res.status(200).json({
      tipo: documento.tipo,
      versao: documento.versao,
      conteudo: documento.conteudo,
      vigente_desde: documento.vigente_desde,
    });
  }));

  router.post('/consentimentos', exigeLogin, tratarErros(async (req, res) => {
    const corpo = objetoSimples(req.body);
    if (!corpo) return res.status(400).json({ error: MENSAGEM_DADOS });
    const documento = textoCurto(corpo.documento);
    const versao = textoCurto(corpo.versao);
    if (!documento || !versao) return res.status(400).json({ error: MENSAGEM_DADOS });

    const consentimento = await registrarConsentimento(pool, {
      userId: req.user.id,
      documento,
      versao,
      ip: req.ip || null,
    });
    if (!consentimento) return res.status(400).json({ error: MENSAGEM_DOCUMENTO_INVALIDO });
    return res.status(201).json({ consentimento });
  }));

  router.get('/consentimentos', exigeLogin, tratarErros(async (req, res) => {
    const consentimentos = await listarConsentimentos(pool, req.user.id);
    return res.status(200).json({ items: consentimentos, total: consentimentos.length });
  }));

  router.post('/exclusao', exigeLogin, tratarErros(async (req, res) => {
    const corpo = objetoSimples(req.body);
    const senha = corpo && typeof corpo.senha === 'string' ? corpo.senha : null;
    if (!senha || senha.length > TAMANHO_MAX_SENHA) return res.status(400).json({ error: MENSAGEM_DADOS });

    // Tokens desta sessão (access e refresh) entram na blacklist junto com a anonimização.
    const tokens = [
      verificarAccess(req.cookies ? req.cookies[COOKIE_ACCESS] : undefined),
      verificarRefresh(req.cookies ? req.cookies[COOKIE_REFRESH] : undefined),
    ].filter(Boolean);

    await excluirConta(pool, { userId: req.user.id, senha, tokens });
    limparCookiesDeSessao(res);
    return res.status(200).json({ ok: true, mensagem: 'Sua conta foi excluída e seus dados pessoais foram anonimizados.' });
  }));

  router.get('/meus-dados', exigeLogin, tratarErros(async (req, res) => {
    const dados = await exportarDados(pool, req.user.id);
    res.set('Cache-Control', 'no-store');
    return res.status(200).json(dados);
  }));

  return router;
}

module.exports = { criarRotasLgpd };
