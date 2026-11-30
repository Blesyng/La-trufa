'use strict';
/**
 * Rotas de autenticação do La-Doces: login, sessão, refresh (com rotação) e logout.
 *
 * Contrato com o frontend (frontend/src/services/api/auth.ts): ver docs/arquitetura.md, seção 8.
 * Nenhum token vai no corpo da resposta: só em cookies httpOnly.
 * Erros inesperados viram 500 {error:'Erro interno'} pelo handler central de index.js.
 */
const express = require('express');
const bcrypt = require('bcrypt');
const logger = require('../utils/logger');
const {
  emitirAccess,
  emitirRefresh,
  verificarAccess,
  verificarRefresh,
  COOKIE_ACCESS,
  COOKIE_REFRESH,
  DURACAO_ACCESS_S,
  DURACAO_REFRESH_S,
} = require('../utils/tokens');
const { criarLimitadoresLogin, normalizarEmail } = require('../middlewares/limiters');
const { criarExigeLogin, sessaoRevogada } = require('../middlewares/auth');

// Hash bcrypt (custo 12) de uma senha aleatória descartável, gerado uma vez e fixado aqui.
// Serve SÓ para gastar o mesmo tempo de comparação quando o e-mail não existe, evitando
// enumeração de contas por tempo de resposta. Nunca corresponde a senha de ninguém.
const HASH_FALSO = '$2b$12$Kw1bkTBQUHsBJLtAWReFFunFhYYbvZuQHDpFadj5idY1NIwNIQ9mu';

const MENSAGEM_CREDENCIAIS = 'Credenciais inválidas';
const MENSAGEM_BLOQUEADO = 'Acesso indisponível. Fale com o suporte.';
const MENSAGEM_NAO_AUTENTICADO = 'Não autenticado';
const MENSAGEM_DADOS_INVALIDOS = 'Dados inválidos';
// Exceção deliberada: só é mostrada depois da senha conferir, então não revela a conta.
const MENSAGEM_CONFIRMAR_EMAIL = 'Confirme seu e-mail para entrar.';
const ROTA_LOGIN = '/api/auth/login';
const TAMANHO_MAX_EMAIL = 254;
const TAMANHO_MAX_SENHA = 200;
const TAMANHO_MAX_USER_AGENT = 500;
const FORMATO_EMAIL = /^[^\s@]+@[^\s@]+$/;

const CAMINHO_COOKIE_ACCESS = '/api';
const CAMINHO_COOKIE_REFRESH = '/api/auth';

const SQL_USUARIO_POR_EMAIL = `
  SELECT u.id, u.nome, u.email, u.senha_hash, u.papel, u.organization_id, u.ativo,
         u.email_confirmado_em,
         o.nome AS organization_nome, o.slug AS organization_slug, o.ativa AS organization_ativa
    FROM users u
    JOIN organizations o ON o.id = u.organization_id
   WHERE lower(u.email) = $1`;

const SQL_PERFIL_ATIVO = `
  SELECT u.id, u.nome, u.email, u.papel, u.organization_id,
         floor(extract(epoch from u.sessoes_validas_desde))::bigint AS sessoes_s,
         o.nome AS organization_nome, o.slug AS organization_slug
    FROM users u
    JOIN organizations o ON o.id = u.organization_id
   WHERE u.id = $1 AND u.ativo AND o.ativa`;

/** Valida o corpo do login. Devolve { email, senha } ou null (sem dizer o que faltou). */
function lerCredenciais(corpo) {
  if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) return null;
  const email = normalizarEmail(corpo.email);
  const senha = typeof corpo.password === 'string' ? corpo.password : null;
  if (!email || email.length > TAMANHO_MAX_EMAIL || !FORMATO_EMAIL.test(email)) return null;
  if (!senha || senha.length > TAMANHO_MAX_SENHA) return null;
  return { email, senha };
}

/** Único formato de usuário que sai da API. Lista campos explicitamente: senha_hash nunca passa. */
function montarUsuario(linha) {
  return {
    id: Number(linha.id),
    nome: linha.nome,
    email: linha.email,
    papel: linha.papel,
    organization_id: Number(linha.organization_id),
    organization: {
      id: Number(linha.organization_id),
      nome: linha.organization_nome,
      slug: linha.organization_slug,
    },
  };
}

async function registrarAtividade(pool, { organizationId = null, userId = null, acao, detalhes = {} }) {
  await pool.query(
    'INSERT INTO activity_logs (organization_id, user_id, acao, detalhes) VALUES ($1, $2, $3, $4::jsonb)',
    [organizationId, userId, acao, JSON.stringify(detalhes)]
  );
}

async function revogarToken(pool, payload) {
  const expiraEm = new Date(payload.exp * 1000);
  const { rows } = await pool.query(
    'INSERT INTO token_blacklist (jti, expira_em) VALUES ($1, $2) ON CONFLICT (jti) DO NOTHING RETURNING id',
    [payload.jti, expiraEm]
  );
  // Sem linha de volta = jti já estava revogado. Usado no refresh para rotação atômica.
  return rows.length === 1;
}

function opcoesCookie(caminho) {
  const secure = process.env.COOKIE_SECURE !== undefined
    ? process.env.COOKIE_SECURE === 'true'
    : process.env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: caminho,
  };
}

function definirCookies(res, accessToken, refreshToken) {
  res.cookie(COOKIE_ACCESS, accessToken, {
    ...opcoesCookie(CAMINHO_COOKIE_ACCESS),
    maxAge: DURACAO_ACCESS_S * 1000,
  });
  res.cookie(COOKIE_REFRESH, refreshToken, {
    ...opcoesCookie(CAMINHO_COOKIE_REFRESH),
    maxAge: DURACAO_REFRESH_S * 1000,
  });
}

function limparCookies(res) {
  res.clearCookie(COOKIE_ACCESS, opcoesCookie(CAMINHO_COOKIE_ACCESS));
  res.clearCookie(COOKIE_REFRESH, opcoesCookie(CAMINHO_COOKIE_REFRESH));
}

function criarRotasAuth({ pool, limites } = {}) {
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('criarRotasAuth({ pool }): informe o pool do Postgres');
  }
  const { porIp, porEmail } = criarLimitadoresLogin(limites);
  const exigeLogin = criarExigeLogin(pool);
  const router = express.Router();

  router.post('/login', porIp, porEmail, async (req, res) => {
    const credenciais = lerCredenciais(req.body);
    if (!credenciais) return res.status(400).json({ error: MENSAGEM_DADOS_INVALIDOS });

    const { rows } = await pool.query(SQL_USUARIO_POR_EMAIL, [credenciais.email]);
    const usuario = rows[0] || null;
    // Compara sempre, existindo o e-mail ou não, para o tempo de resposta não denunciar a conta.
    const senhaConfere = await bcrypt.compare(credenciais.senha, usuario ? usuario.senha_hash : HASH_FALSO);

    if (!usuario || !senhaConfere) {
      await registrarAtividade(pool, {
        organizationId: usuario ? Number(usuario.organization_id) : null,
        userId: usuario ? Number(usuario.id) : null,
        acao: 'login_falho',
        detalhes: { motivo: 'credenciais_invalidas' },
      });
      return res.status(401).json({ error: MENSAGEM_CREDENCIAIS });
    }

    // Só checa o estado da conta depois da senha: quem não sabe a senha não descobre
    // se a conta existe ou está desativada.
    if (!usuario.ativo || !usuario.organization_ativa) {
      await registrarAtividade(pool, {
        organizationId: Number(usuario.organization_id),
        userId: Number(usuario.id),
        acao: 'login_bloqueado',
        detalhes: { motivo: usuario.ativo ? 'organizacao_inativa' : 'usuario_inativo' },
      });
      return res.status(403).json({ error: MENSAGEM_BLOQUEADO });
    }

    // Conta sem e-mail confirmado: só após a senha conferir (o 403 não revela a conta a quem não sabe a senha).
    if (!usuario.email_confirmado_em) {
      await registrarAtividade(pool, {
        organizationId: Number(usuario.organization_id),
        userId: Number(usuario.id),
        acao: 'login_bloqueado',
        detalhes: { motivo: 'email_nao_confirmado' },
      });
      return res.status(403).json({ error: MENSAGEM_CONFIRMAR_EMAIL });
    }

    const accessToken = emitirAccess(usuario);
    const refreshToken = emitirRefresh(usuario);

    const userAgent = req.get('user-agent') || null;
    await pool.query(
      'INSERT INTO access_logs (user_id, ip, user_agent, rota) VALUES ($1, $2, $3, $4)',
      [
        Number(usuario.id),
        req.ip || null,
        userAgent ? userAgent.slice(0, TAMANHO_MAX_USER_AGENT) : null,
        ROTA_LOGIN,
      ]
    );
    await registrarAtividade(pool, {
      organizationId: Number(usuario.organization_id),
      userId: Number(usuario.id),
      acao: 'login_sucesso',
    });

    definirCookies(res, accessToken, refreshToken);
    return res.status(200).json({ user: montarUsuario(usuario) });
  });

  router.get('/session', exigeLogin, async (req, res) => {
    const { rows } = await pool.query(SQL_PERFIL_ATIVO, [req.user.id]);
    if (!rows[0]) return res.status(401).json({ error: MENSAGEM_NAO_AUTENTICADO });
    return res.status(200).json({ user: montarUsuario(rows[0]) });
  });

  // Rotação: o refresh atual é revogado (INSERT atômico na blacklist) e um par novo é emitido.
  // Reuso de um refresh já trocado falha com 401.
  router.post('/refresh', async (req, res) => {
    const payload = verificarRefresh(req.cookies ? req.cookies[COOKIE_REFRESH] : undefined);
    if (!payload) {
      limparCookies(res);
      return res.status(401).json({ error: MENSAGEM_NAO_AUTENTICADO });
    }

    const primeiroUso = await revogarToken(pool, payload);
    if (!primeiroUso) {
      limparCookies(res);
      return res.status(401).json({ error: MENSAGEM_NAO_AUTENTICADO });
    }

    const { rows } = await pool.query(SQL_PERFIL_ATIVO, [Number(payload.sub)]);
    if (!rows[0] || sessaoRevogada(payload, rows[0].sessoes_s)) {
      limparCookies(res);
      return res.status(401).json({ error: MENSAGEM_NAO_AUTENTICADO });
    }

    // Papel e organização vêm do banco agora, não do token antigo.
    const accessToken = emitirAccess({ id: rows[0].id });
    const refreshToken = emitirRefresh({ id: rows[0].id });
    definirCookies(res, accessToken, refreshToken);
    return res.status(200).json({ user: montarUsuario(rows[0]) });
  });

  // Sempre 200: logout não pode falhar para o usuário. Se a revogação der erro, o log registra.
  router.post('/logout', async (req, res) => {
    try {
      const access = verificarAccess(req.cookies ? req.cookies[COOKIE_ACCESS] : undefined);
      const refresh = verificarRefresh(req.cookies ? req.cookies[COOKIE_REFRESH] : undefined);

      if (access) await revogarToken(pool, access);
      if (refresh) await revogarToken(pool, refresh);

      const quem = access || refresh;
      if (quem) {
        const { rows } = await pool.query('SELECT organization_id FROM users WHERE id = $1', [Number(quem.sub)]);
        await registrarAtividade(pool, {
          organizationId: rows[0] ? Number(rows[0].organization_id) : null,
          userId: Number(quem.sub),
          acao: 'logout',
        });
      }
    } catch (erro) {
      logger.error('Falha ao revogar sessão no logout:', erro);
    }
    limparCookies(res);
    return res.status(200).json({ ok: true });
  });

  return router;
}

module.exports = { criarRotasAuth, lerCredenciais, montarUsuario, HASH_FALSO };
