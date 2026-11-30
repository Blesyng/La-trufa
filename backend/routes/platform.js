'use strict';
/**
 * Administração da plataforma (superadmin), separada das lojas.
 *
 * - Login em platform_admins, com token próprio (cookie ladoces_platform, path /api/platform,
 *   30 minutos, sem refresh). O token de loja não vale aqui e este não vale nas lojas.
 * - Limite de tentativas mais rígido que o das lojas: 5 por IP a cada 15 minutos.
 * - Rotas de negócio: só listagem de organizações com CONTAGEM de usuários e ativar/desativar
 *   uma organização. Nenhuma rota daqui lê dados de negócio das lojas.
 */
const express = require('express');
const bcrypt = require('bcrypt');
const rateLimit = require('express-rate-limit');
const { ipKeyGenerator } = require('express-rate-limit');
const logger = require('../utils/logger');
const {
  emitirPlatform,
  verificarPlatform,
  COOKIE_PLATFORM,
  DURACAO_PLATFORM_S,
} = require('../utils/tokens');
const { lerCredenciais, HASH_FALSO } = require('./auth');
const { criarExigePlataforma, idDoParametro } = require('../middlewares/tenant');

const JANELA_LOGIN_MS = 15 * 60 * 1000;
const IP_MAX_LOGIN_PADRAO = 5;
const CAMINHO_COOKIE = '/api/platform';
const MENSAGEM_CREDENCIAIS = 'Credenciais inválidas';
const MENSAGEM_DADOS = 'Dados inválidos';
const MENSAGEM_429 = 'Muitas tentativas. Aguarde alguns minutos e tente novamente.';
const MENSAGEM_NAO_ENCONTRADA = 'Organização não encontrada';

function opcoesCookie() {
  const secure = process.env.COOKIE_SECURE !== undefined
    ? process.env.COOKIE_SECURE === 'true'
    : process.env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: CAMINHO_COOKIE,
  };
}

async function registrarAtividade(pool, { organizationId = null, adminId = null, acao, detalhes = {} }) {
  // user_id fica NULL: administrador da plataforma não está em users. O id dele vai em detalhes.
  await pool.query(
    'INSERT INTO activity_logs (organization_id, user_id, acao, detalhes) VALUES ($1, NULL, $2, $3::jsonb)',
    [organizationId, acao, JSON.stringify({ ...detalhes, admin_id: adminId })]
  );
}

function criarRotasPlataforma({ pool, limites } = {}) {
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('criarRotasPlataforma({ pool }): informe o pool do Postgres');
  }
  const exigePlataforma = criarExigePlataforma(pool);
  const router = express.Router();

  const porIp = rateLimit({
    windowMs: JANELA_LOGIN_MS,
    limit: limites && limites.plataformaIpMax !== undefined ? limites.plataformaIpMax : IP_MAX_LOGIN_PADRAO,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `plataforma-ip:${ipKeyGenerator(req.ip)}`,
    message: { error: MENSAGEM_429 },
  });

  router.post('/auth/login', porIp, async (req, res) => {
    const credenciais = lerCredenciais(req.body);
    if (!credenciais) return res.status(400).json({ error: MENSAGEM_DADOS });

    const { rows } = await pool.query(
      'SELECT id, email, senha_hash, ativo FROM platform_admins WHERE lower(email) = $1',
      [credenciais.email]
    );
    const admin = rows[0] || null;
    // Sempre compara o hash, existindo o admin ou não, para o tempo não revelar a conta.
    const senhaConfere = await bcrypt.compare(credenciais.senha, admin ? admin.senha_hash : HASH_FALSO);

    // Admin inativo recebe a MESMA resposta de senha errada: não revela que a conta existe.
    if (!admin || !senhaConfere || !admin.ativo) {
      await registrarAtividade(pool, {
        adminId: admin ? Number(admin.id) : null,
        acao: 'plataforma_login_falho',
      });
      return res.status(401).json({ error: MENSAGEM_CREDENCIAIS });
    }

    const token = emitirPlatform({ id: Number(admin.id) });
    res.cookie(COOKIE_PLATFORM, token, { ...opcoesCookie(), maxAge: DURACAO_PLATFORM_S * 1000 });
    await registrarAtividade(pool, { adminId: Number(admin.id), acao: 'plataforma_login_sucesso' });
    return res.status(200).json({ admin: { id: Number(admin.id), email: admin.email } });
  });

  // Sempre 200: logout não pode falhar para quem está saindo. Revoga o jti na blacklist.
  router.post('/auth/logout', async (req, res) => {
    try {
      const payload = verificarPlatform(req.cookies ? req.cookies[COOKIE_PLATFORM] : undefined);
      if (payload) {
        await pool.query(
          'INSERT INTO token_blacklist (jti, expira_em) VALUES ($1, $2) ON CONFLICT (jti) DO NOTHING',
          [payload.jti, new Date(payload.exp * 1000)]
        );
        await registrarAtividade(pool, { adminId: Number(payload.sub), acao: 'plataforma_logout' });
      }
    } catch (erro) {
      logger.error('Falha ao revogar sessão de plataforma no logout:', erro);
    }
    res.clearCookie(COOKIE_PLATFORM, opcoesCookie());
    return res.status(200).json({ ok: true });
  });

  router.get('/organizations', exigePlataforma, async (req, res) => {
    // Só contagem de usuários: nenhum dado de pessoa ou de negócio da loja sai daqui.
    const { rows } = await pool.query(
      `SELECT o.id, o.nome, o.slug, o.ativa, o.created_at,
              (SELECT count(*)::int FROM users u WHERE u.organization_id = o.id) AS total_usuarios
         FROM organizations o
        ORDER BY o.id`
    );
    return res.status(200).json({
      organizations: rows.map((linha) => ({
        id: Number(linha.id),
        nome: linha.nome,
        slug: linha.slug,
        ativa: linha.ativa,
        created_at: linha.created_at,
        total_usuarios: linha.total_usuarios,
      })),
    });
  });

  router.patch('/organizations/:id', exigePlataforma, async (req, res) => {
    const id = idDoParametro(req.params.id);
    if (id === null) return res.status(400).json({ error: MENSAGEM_DADOS });

    // Corpo aceita exatamente { ativa: boolean }. Qualquer outro campo é recusado.
    const corpo = req.body;
    const chaves = corpo && typeof corpo === 'object' && !Array.isArray(corpo) ? Object.keys(corpo) : [];
    if (chaves.length !== 1 || chaves[0] !== 'ativa' || typeof corpo.ativa !== 'boolean') {
      return res.status(400).json({ error: MENSAGEM_DADOS });
    }

    const { rows } = await pool.query(
      'UPDATE organizations SET ativa = $1 WHERE id = $2 RETURNING id, nome, slug, ativa',
      [corpo.ativa, id]
    );
    if (!rows[0]) return res.status(404).json({ error: MENSAGEM_NAO_ENCONTRADA });

    // Efeito imediato: exigeLogin e a rota de login consultam organizations.ativa a cada chamada.
    await registrarAtividade(pool, {
      organizationId: id,
      adminId: req.platformAdmin.id,
      acao: 'organizacao_ativa_alterada',
      detalhes: { ativa: corpo.ativa },
    });
    return res.status(200).json({
      organization: {
        id: Number(rows[0].id),
        nome: rows[0].nome,
        slug: rows[0].slug,
        ativa: rows[0].ativa,
      },
    });
  });

  return router;
}

module.exports = { criarRotasPlataforma };
