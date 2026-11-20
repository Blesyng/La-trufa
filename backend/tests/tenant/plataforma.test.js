'use strict';
/**
 * Testes do administrador da plataforma (/api/platform) e da separação de tokens.
 * Token de loja nunca vale na plataforma; token de plataforma nunca vale nas lojas.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { criarApp } = require('../../index');
const {
  emitirAccess,
  emitirRefresh,
  emitirPlatform,
  verificarAccess,
  verificarRefresh,
  verificarPlatform,
  COOKIE_PLATFORM,
} = require('../../utils/tokens');
const {
  SENHA_PADRAO,
  LIMITE_ALTO,
  criarBanco,
  subir,
  chamar,
  criarOrganizacao,
  criarUsuario,
} = require('./ambiente');

const SENHA_ADMIN = 'Senha-admin-plataforma-1';
const MENSAGEM_CREDENCIAIS = 'Credenciais inválidas';
const MENSAGEM_429 = 'Muitas tentativas. Aguarde alguns minutos e tente novamente.';

const ids = {};
let banco;
let base;
let fechar;
let baseLimite;
let fecharLimite;

function cookiePlataforma(token) {
  return { [COOKIE_PLATFORM]: token };
}

async function tokenPlataforma() {
  return emitirPlatform({ id: ids.admin });
}

async function loginPlataforma(email = 'admin@plataforma.test', senha = SENHA_ADMIN) {
  return chamar(base, 'POST', '/api/platform/auth/login', { corpo: { email, password: senha } });
}

describe('administração da plataforma', () => {
  before(async () => {
    banco = await criarBanco('plataforma');
    const { pool } = banco;

    const hash = await bcrypt.hash(SENHA_ADMIN, 12);
    const admin = await pool.query(
      'INSERT INTO platform_admins (email, senha_hash) VALUES ($1, $2) RETURNING id',
      ['admin@plataforma.test', hash]
    );
    ids.admin = Number(admin.rows[0].id);
    const inativo = await pool.query(
      'INSERT INTO platform_admins (email, senha_hash, ativo) VALUES ($1, $2, false) RETURNING id',
      ['inativo@plataforma.test', hash]
    );
    ids.adminInativo = Number(inativo.rows[0].id);

    ids.orgAtiva = await criarOrganizacao(pool, { nome: 'Loja Ativa', slug: 'loja-ativa' });
    ids.orgAtivacao = await criarOrganizacao(pool, { nome: 'Loja de Teste', slug: 'loja-teste' });
    ids.donaAtiva = await criarUsuario(pool, { org: ids.orgAtiva, email: 'dona@loja.test', papel: 'owner', nome: 'Dona' });
    await criarUsuario(pool, { org: ids.orgAtiva, email: 'atendente@loja.test', papel: 'staff', nome: 'Atendente' });
    await criarUsuario(pool, { org: ids.orgAtiva, email: 'gerente@loja.test', papel: 'manager', nome: 'Gerente' });
    ids.donaAtivacao = await criarUsuario(pool, { org: ids.orgAtivacao, email: 'dona@ativacao.test', papel: 'owner', nome: 'Dona Teste' });

    ({ base, fechar } = await subir(criarApp({ pool, limites: LIMITE_ALTO })));
    ({ base: baseLimite, fechar: fecharLimite } = await subir(criarApp({
      pool,
      limites: { ...LIMITE_ALTO, plataformaIpMax: 5 },
    })));
  });

  after(async () => {
    if (fechar) await fechar();
    if (fecharLimite) await fecharLimite();
    if (banco) await banco.derrubar();
  });

  describe('separação de tokens', () => {
    it('token de plataforma tem typ próprio, dura 30 minutos e não vale como access nem refresh', async () => {
      const token = await tokenPlataforma();
      assert.ok(verificarPlatform(token), 'token de plataforma deveria ser válido para plataforma');
      assert.equal(verificarAccess(token), null, 'token de plataforma valeu como access');
      assert.equal(verificarRefresh(token), null, 'token de plataforma valeu como refresh');
      const payload = jwt.decode(token);
      assert.equal(payload.exp - payload.iat, 30 * 60);
    });

    it('token de loja (access ou refresh) não vale como token de plataforma', () => {
      assert.equal(verificarPlatform(emitirAccess({ id: ids.donaAtiva })), null);
      assert.equal(verificarPlatform(emitirRefresh({ id: ids.donaAtiva })), null);
    });

    it('token de loja não acessa /api/platform, nem no cookie de acesso nem no de plataforma', async () => {
      const token = emitirAccess({ id: ids.donaAtiva });
      const noCookieDeLoja = await chamar(base, 'GET', '/api/platform/organizations', { cookies: { ladoces_access: token } });
      const noCookieDePlataforma = await chamar(base, 'GET', '/api/platform/organizations', { cookies: cookiePlataforma(token) });
      assert.equal(noCookieDeLoja.status, 401);
      assert.equal(noCookieDePlataforma.status, 401);
    });

    it('token de plataforma não acessa /api/team nem /api/auth/session', async () => {
      const token = await tokenPlataforma();
      const equipe = await chamar(base, 'GET', '/api/team', { cookies: { ladoces_access: token } });
      const sessao = await chamar(base, 'GET', '/api/auth/session', { cookies: { ladoces_access: token } });
      assert.equal(equipe.status, 401);
      assert.equal(sessao.status, 401);
    });

    it('token de plataforma enviado no cookie de plataforma não abre a rota de loja', async () => {
      const token = await tokenPlataforma();
      const r = await chamar(base, 'GET', '/api/team', { cookies: cookiePlataforma(token) });
      assert.equal(r.status, 401);
    });
  });

  describe('login e sessão da plataforma', () => {
    it('login ok define cookie httpOnly com path e duração próprios, sem token no corpo', async () => {
      const r = await loginPlataforma();
      assert.equal(r.status, 200);
      const cookie = r.cookies[COOKIE_PLATFORM];
      assert.ok(cookie && cookie.valor.length > 20, 'cookie de plataforma ausente');
      assert.ok(cookie.atributos.includes('HttpOnly'));
      assert.ok(cookie.atributos.includes('SameSite=Lax'));
      assert.ok(cookie.atributos.includes('Path=/api/platform'));
      assert.ok(cookie.atributos.includes(`Max-Age=${30 * 60}`));
      assert.ok(!r.texto.includes('eyJ'), 'JWT apareceu no corpo');
      assert.deepEqual(r.json.admin, { id: ids.admin, email: 'admin@plataforma.test' });
      assert.ok(!r.texto.includes('senha_hash'));
    });

    it('senha errada e e-mail inexistente recebem a mesma resposta, sem cookie', async () => {
      const senhaErrada = await loginPlataforma('admin@plataforma.test', 'senha-errada-999');
      const inexistente = await loginPlataforma('ninguem@plataforma.test', 'senha-errada-999');
      assert.equal(senhaErrada.status, 401);
      assert.equal(inexistente.status, 401);
      assert.deepEqual(senhaErrada.json, { error: MENSAGEM_CREDENCIAIS });
      assert.equal(inexistente.texto, senhaErrada.texto);
      assert.deepEqual(Object.keys(inexistente.cookies), []);
    });

    it('admin inativo com a senha certa recebe a mesma resposta de credencial errada', async () => {
      const inativo = await loginPlataforma('inativo@plataforma.test', SENHA_ADMIN);
      const errada = await loginPlataforma('admin@plataforma.test', 'senha-errada-999');
      assert.equal(inativo.status, 401);
      assert.equal(inativo.texto, errada.texto);
      assert.deepEqual(Object.keys(inativo.cookies), []);
    });

    it('login da plataforma com corpo inválido devolve 400 genérico', async () => {
      const r = await chamar(base, 'POST', '/api/platform/auth/login', { corpo: { email: 'x' } });
      assert.equal(r.status, 400);
      assert.deepEqual(r.json, { error: 'Dados inválidos' });
    });

    it('limite de login da plataforma: 5 tentativas por IP em 15 minutos, depois 429 genérico', async () => {
      for (let i = 0; i < 5; i++) {
        const r = await chamar(baseLimite, 'POST', '/api/platform/auth/login', {
          corpo: { email: 'admin@plataforma.test', password: `errada-${i}-123456` },
        });
        assert.equal(r.status, 401);
      }
      const bloqueada = await chamar(baseLimite, 'POST', '/api/platform/auth/login', {
        corpo: { email: 'admin@plataforma.test', password: SENHA_ADMIN },
      });
      assert.equal(bloqueada.status, 429);
      assert.deepEqual(bloqueada.json, { error: MENSAGEM_429 });
    });

    it('logout revoga o token de plataforma e apaga o cookie', async () => {
      const login = await loginPlataforma();
      const token = login.cookies[COOKIE_PLATFORM].valor;
      const saida = await chamar(base, 'POST', '/api/platform/auth/logout', { cookies: cookiePlataforma(token) });
      assert.equal(saida.status, 200);
      assert.equal(saida.cookies[COOKIE_PLATFORM].valor, '');
      const depois = await chamar(base, 'GET', '/api/platform/organizations', { cookies: cookiePlataforma(token) });
      assert.equal(depois.status, 401, 'token revogado ainda vale');
    });

    it('admin desativado no meio da sessão perde o acesso na hora', async () => {
      const login = await loginPlataforma();
      const token = login.cookies[COOKIE_PLATFORM].valor;
      await banco.pool.query('UPDATE platform_admins SET ativo = false WHERE id = $1', [ids.admin]);
      try {
        const r = await chamar(base, 'GET', '/api/platform/organizations', { cookies: cookiePlataforma(token) });
        assert.equal(r.status, 401);
      } finally {
        await banco.pool.query('UPDATE platform_admins SET ativo = true WHERE id = $1', [ids.admin]);
      }
    });

    it('token de plataforma de admin inexistente é recusado', async () => {
      const token = emitirPlatform({ id: 999999 });
      const r = await chamar(base, 'GET', '/api/platform/organizations', { cookies: cookiePlataforma(token) });
      assert.equal(r.status, 401);
    });

    it('plataforma não tem refresh: a rota não existe', async () => {
      const r = await chamar(base, 'POST', '/api/platform/auth/refresh', { cookies: cookiePlataforma(await tokenPlataforma()) });
      assert.equal(r.status, 404);
    });
  });

  describe('organizações', () => {
    it('listar organizações sem login devolve 401', async () => {
      const r = await chamar(base, 'GET', '/api/platform/organizations');
      assert.equal(r.status, 401);
    });

    it('listagem traz contagem de usuários e nenhum dado pessoal ou de negócio', async () => {
      const r = await chamar(base, 'GET', '/api/platform/organizations', { cookies: cookiePlataforma(await tokenPlataforma()) });
      assert.equal(r.status, 200);
      const loja = r.json.organizations.find((o) => o.slug === 'loja-ativa');
      assert.equal(loja.total_usuarios, 3);
      assert.deepEqual(Object.keys(loja).sort(), ['ativa', 'created_at', 'id', 'nome', 'slug', 'total_usuarios']);
      assert.ok(!r.texto.includes('dona@loja.test'), 'e-mail de usuário apareceu');
      assert.ok(!r.texto.includes('senha_hash'));
    });

    it('PATCH aceita somente { ativa: boolean }: outros campos, tipos e corpo vazio dão 400', async () => {
      const token = cookiePlataforma(await tokenPlataforma());
      const casos = [
        { ativa: false, nome: 'Trocada' },
        { ativa: 'false' },
        { ativa: 0 },
        {},
        ['ativa'],
        { slug: 'outro' },
      ];
      for (const corpo of casos) {
        const r = await chamar(base, 'PATCH', `/api/platform/organizations/${ids.orgAtivacao}`, { cookies: token, corpo });
        assert.equal(r.status, 400, `esperava 400 para ${JSON.stringify(corpo)}`);
      }
      const { rows } = await banco.pool.query('SELECT nome, slug, ativa FROM organizations WHERE id = $1', [ids.orgAtivacao]);
      assert.equal(rows[0].nome, 'Loja de Teste');
      assert.equal(rows[0].slug, 'loja-teste');
      assert.equal(rows[0].ativa, true);
    });

    it('PATCH com id malicioso devolve 400, e id inexistente devolve 404', async () => {
      const token = cookiePlataforma(await tokenPlataforma());
      const malicioso = await chamar(base, 'PATCH', '/api/platform/organizations/1%20OR%201%3D1', { cookies: token, corpo: { ativa: false } });
      const negativo = await chamar(base, 'PATCH', '/api/platform/organizations/-3', { cookies: token, corpo: { ativa: false } });
      const inexistente = await chamar(base, 'PATCH', '/api/platform/organizations/999999', { cookies: token, corpo: { ativa: false } });
      assert.equal(malicioso.status, 400);
      assert.equal(negativo.status, 400);
      assert.equal(inexistente.status, 404);
    });

    it('desativar a organização derruba login e sessões dos usuários na hora; reativar devolve o acesso', async () => {
      const token = cookiePlataforma(await tokenPlataforma());
      const sessaoDona = emitirAccess({ id: ids.donaAtivacao });
      const antes = await chamar(base, 'GET', '/api/team', { cookies: { ladoces_access: sessaoDona } });
      assert.equal(antes.status, 200);

      const desligar = await chamar(base, 'PATCH', `/api/platform/organizations/${ids.orgAtivacao}`, { cookies: token, corpo: { ativa: false } });
      assert.equal(desligar.status, 200);
      assert.equal(desligar.json.organization.ativa, false);

      const login = await chamar(base, 'POST', '/api/auth/login', { corpo: { email: 'dona@ativacao.test', password: SENHA_PADRAO } });
      assert.equal(login.status, 403, 'login de loja desativada não foi bloqueado');
      const equipe = await chamar(base, 'GET', '/api/team', { cookies: { ladoces_access: sessaoDona } });
      assert.equal(equipe.status, 401, 'sessão de loja desativada ainda acessa');
      const sessao = await chamar(base, 'GET', '/api/auth/session', { cookies: { ladoces_access: sessaoDona } });
      assert.equal(sessao.status, 401);

      const ligar = await chamar(base, 'PATCH', `/api/platform/organizations/${ids.orgAtivacao}`, { cookies: token, corpo: { ativa: true } });
      assert.equal(ligar.status, 200);
      const loginDepois = await chamar(base, 'POST', '/api/auth/login', { corpo: { email: 'dona@ativacao.test', password: SENHA_PADRAO } });
      assert.equal(loginDepois.status, 200);
    });

    it('troca de ativação grava activity_logs com o admin e a organização', async () => {
      const token = cookiePlataforma(await tokenPlataforma());
      const r = await chamar(base, 'PATCH', `/api/platform/organizations/${ids.orgAtivacao}`, { cookies: token, corpo: { ativa: true } });
      assert.equal(r.status, 200);
      const { rows } = await banco.pool.query(
        "SELECT organization_id, detalhes->>'admin_id' AS admin_id FROM activity_logs WHERE acao = 'organizacao_ativa_alterada' ORDER BY id DESC LIMIT 1"
      );
      assert.equal(Number(rows[0].organization_id), ids.orgAtivacao);
      assert.equal(rows[0].admin_id, String(ids.admin));
    });

    it('erro de banco na plataforma devolve 500 genérico, sem a mensagem do banco', async () => {
      const banqueiroFalho = {
        query: (sql, params) => {
          if (sql.includes('FROM organizations o')) throw new Error('relação interna segredo-plataforma');
          return banco.pool.query(sql, params);
        },
        connect: () => banco.pool.connect(),
      };
      const servidor = await subir(criarApp({ pool: banqueiroFalho, limites: LIMITE_ALTO }));
      try {
        const r = await chamar(servidor.base, 'GET', '/api/platform/organizations', { cookies: cookiePlataforma(await tokenPlataforma()) });
        assert.equal(r.status, 500);
        assert.deepEqual(r.json, { error: 'Erro interno' });
        assert.ok(!r.texto.includes('segredo-plataforma'));
      } finally {
        await servidor.fechar();
      }
    });
  });
});
