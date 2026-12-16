'use strict';
/**
 * Rotas da Trufinha (/api/trufinha). Só owner e manager (staff 403). Limite ~40/min nas rotas de mensagem.
 *
 *  GET    /status                       { configurado, modelo, voz }
 *  POST   /mensagem                     { conversa_id?, texto, tela? }
 *  POST   /mensagem-audio?conversa_id=&tela=   corpo bruto de áudio (até 1 MB)
 *  GET    /conversas | GET /conversas/:id | DELETE /conversas/:id
 *  POST   /acoes/:id/confirmar | /recusar | /desfazer
 *                                       desfazer aceita { itens?: [índices do lote], forcar? }
 *  GET    /acoes?status=executada,desfeita&antes_de=ID   (a dona vê as de todos da loja)
 */
const express = require('express');
const rateLimit = require('express-rate-limit');
const { ipKeyGenerator } = require('express-rate-limit');
const { criarExigeLogin, exigePapel } = require('../../middlewares/auth');
const { escopo } = require('../../middlewares/tenant');
const { responderErro, regraDeNegocio } = require('../../utils/http');
const iaServico = require('../ia/servico');
const servico = require('./servico');
const { MSG_SEM_CHAVE } = require('./gemini');

const MSG_LIMITE = 'Muitas mensagens em seguida. Aguarde um minuto e tente novamente.';

function criarLimite(limites) {
  if (typeof limites?.escrita === 'function') return limites.escrita;
  return rateLimit({
    windowMs: limites?.iaJanelaMs ?? 60 * 1000,
    limit: limites?.iaMax ?? 40,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => (req.user ? `usuario:${req.user.id}` : `ip:${ipKeyGenerator(req.ip)}`),
    message: { error: MSG_LIMITE },
  });
}

function criarRotasTrufinha({ pool, limites, fetchImpl = globalThis.fetch } = {}) {
  if (!pool || typeof pool.query !== 'function') throw new TypeError('criarRotasTrufinha({ pool }): informe o pool do Postgres');
  const router = express.Router();
  router.use(criarExigeLogin(pool));
  router.use(exigePapel('owner', 'manager'));
  const limite = criarLimite(limites);

  const ctxDe = (req) => ({
    pool, fetchImpl, agora: new Date(),
    organizationId: escopo(req).organizationId, userId: req.user.id, papel: req.user.papel,
  });
  const idDe = (req) => {
    const id = servico.idValido(req.params.id);
    if (id === null) throw regraDeNegocio('Não encontrado.', 404);
    return id;
  };
  const rota = (fn, status = 200) => async (req, res) => {
    try {
      const r = await fn(req, ctxDe(req));
      return status === 204 ? res.status(204).end() : res.status(status).json(r);
    } catch (erro) {
      if (erro && erro.isRegraDeNegocio && (erro.codigo || erro.extra)) {
        return res.status(erro.status).json({ error: erro.message, codigo: erro.codigo, ...erro.extra });
      }
      return responderErro(res, erro);
    }
  };

  router.get('/status', rota(() => servico.obterStatus()));

  router.post('/mensagem', limite, rota((req, ctx) => {
    const corpo = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    return servico.enviarMensagem(ctx, { conversaId: corpo.conversa_id, texto: corpo.texto, tela: corpo.tela });
  }));

  const validarAudio = (req, _res, next) => {
    try {
      if (!iaServico.obterChaveGemini()) throw regraDeNegocio(MSG_SEM_CHAVE, 503);
      if (!iaServico.mimeAudioBase(req.headers['content-type'])) throw regraDeNegocio(iaServico.MSG_AUDIO_FORMATO);
      return next();
    } catch (erro) {
      return next(erro);
    }
  };
  const lerAudio = express.raw({ type: () => true, limit: iaServico.MAX_AUDIO_BYTES });
  router.post('/mensagem-audio', limite, validarAudio, lerAudio, rota((req, ctx) => servico.enviarMensagem(ctx, {
    conversaId: req.query.conversa_id,
    tela: typeof req.query.tela === 'string' ? req.query.tela : undefined,
    audio: { mime: req.headers['content-type'], audio: req.body },
  })));

  router.get('/conversas', rota((_req, ctx) => servico.listarConversas(pool, ctx)));
  router.get('/conversas/:id', rota((req, ctx) => servico.detalharConversa(pool, ctx, idDe(req))));
  router.delete('/conversas/:id', rota((req, ctx) => servico.apagarConversa(pool, ctx, idDe(req)), 204));

  router.get('/acoes', rota((req, ctx) => servico.listarAcoes(pool, ctx, typeof req.query.status === 'string' ? req.query.status : undefined, req.query.antes_de)));
  router.post('/acoes/:id/confirmar', rota((req, ctx) => servico.confirmarAcao(ctx, idDe(req))));
  router.post('/acoes/:id/recusar', rota((req, ctx) => servico.recusarAcao(ctx, idDe(req))));
  router.post('/acoes/:id/desfazer', rota((req, ctx) => servico.desfazerAcao(ctx, idDe(req), { itens: req.body?.itens, forcar: req.body?.forcar })));

  router.use((erro, _req, res, next) => {
    if (erro && (erro.type === 'entity.too.large' || erro.status === 413)) return res.status(413).json({ error: iaServico.MSG_AUDIO_GRANDE });
    if (erro && erro.isRegraDeNegocio) return responderErro(res, erro);
    return next(erro);
  });

  return router;
}

module.exports = { criarRotasTrufinha };
