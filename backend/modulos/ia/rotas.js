'use strict';
/**
 * Rotas do assistente de IA (/api/ia).
 *
 * Acesso: apenas owner e manager autenticados (deslogado -> 401; staff -> 403).
 * Todo acesso a dados passa por escopo(req).organizationId.
 *
 *  GET  /status     { provedor: 'gemini' | 'local', configurado: boolean, modelo: string }
 *  POST /preencher  { tipo: 'insumo' | 'receita' | 'sabor' | 'gasto' | 'encomenda', texto: string }
 *  POST /preencher-audio?tipo=...  corpo = bytes do áudio (audio/webm, ogg, mp4, m4a, aac, mpeg, wav; até 1 MB)
 */
const express = require('express');
const rateLimit = require('express-rate-limit');
const { ipKeyGenerator } = require('express-rate-limit');
const { criarExigeLogin, exigePapel } = require('../../middlewares/auth');
const { escopo } = require('../../middlewares/tenant');
const { responderErro, regraDeNegocio } = require('../../utils/http');
const servico = require('./servico');

const IA_MAX_PADRAO = 20;
const JANELA_IA_MS = 60 * 1000;
const MSG_LIMITE_IA = 'Muitas consultas à IA em seguida. Aguarde um minuto e tente novamente.';

/** Limite de requisições para POST /preencher (20 req/min por usuário por padrão). */
function criarLimiteIa(limites) {
  if (typeof limites?.escrita === 'function') return limites.escrita;
  return rateLimit({
    windowMs: limites?.iaJanelaMs ?? JANELA_IA_MS,
    limit: limites?.iaMax ?? IA_MAX_PADRAO,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => (req.user ? `usuario:${req.user.id}` : `ip:${ipKeyGenerator(req.ip)}`),
    message: { error: MSG_LIMITE_IA },
  });
}

function criarRotasIa({ pool, limites, fetchImpl } = {}) {
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('criarRotasIa({ pool }): informe o pool do Postgres');
  }

  const router = express.Router();
  router.use(criarExigeLogin(pool));
  router.use(exigePapel('owner', 'manager'));

  const limitePreencher = criarLimiteIa(limites);

  router.get('/status', (_req, res) => {
    try {
      return res.status(200).json(servico.obterStatus());
    } catch (erro) {
      return responderErro(res, erro);
    }
  });

  router.post('/preencher', limitePreencher, async (req, res) => {
    try {
      const { organizationId } = escopo(req);
      const opcoes = fetchImpl ? { fetchImpl } : undefined;
      const resultado = await servico.preencher(pool, organizationId, req.body, opcoes);
      return res.status(200).json(resultado);
    } catch (erro) {
      return responderErro(res, erro);
    }
  });

  /** Valida tipo e Content-Type ANTES de ler o corpo; só então lê bytes brutos (limite 1 MB). */
  const validarAudio = (req, _res, next) => {
    try {
      servico.validarTipoPreenchimento(req.query.tipo);
      if (!servico.mimeAudioBase(req.headers['content-type'])) {
        throw regraDeNegocio(servico.MSG_AUDIO_FORMATO);
      }
      return next();
    } catch (erro) {
      return next(erro);
    }
  };
  const lerAudio = express.raw({ type: () => true, limit: servico.MAX_AUDIO_BYTES });

  router.post('/preencher-audio', limitePreencher, validarAudio, lerAudio, async (req, res) => {
    try {
      const { organizationId } = escopo(req);
      const opcoes = fetchImpl ? { fetchImpl } : undefined;
      const resultado = await servico.preencherAudio(
        pool,
        organizationId,
        { tipo: req.query.tipo, mime: req.headers['content-type'], audio: req.body },
        opcoes
      );
      return res.status(200).json(resultado);
    } catch (erro) {
      return responderErro(res, erro);
    }
  });

  // Erros do middleware de áudio (tipo/mime inválido, corpo grande demais) ficam no padrão { error }.
  router.use((erro, _req, res, next) => {
    if (erro && (erro.type === 'entity.too.large' || erro.status === 413)) {
      return res.status(413).json({ error: servico.MSG_AUDIO_GRANDE });
    }
    if (erro && erro.isRegraDeNegocio) return responderErro(res, erro);
    return next(erro);
  });

  return router;
}

module.exports = { criarRotasIa };
