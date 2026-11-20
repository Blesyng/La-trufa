'use strict';
/**
 * Testes de isolamento entre lojas e da equipe (/api/team).
 * Cada teste de rota usa tokens de acesso emitidos direto (emitirAccess); o exigeLogin
 * confere usuário, organização e revogação no banco, como em produção.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { criarApp } = require('../../index');
const { emitirAccess } = require('../../utils/tokens');
const { escopo, idDoParametro } = require('../../middlewares/tenant');
const {
  LIMITE_ALTO,
  criarBanco,
  subir,
  chamar,
  criarOrganizacao,
  criarUsuario,
} = require('./ambiente');

const ids = {};
let banco;
let base;
let fechar;

function cookieDe(id) {
  return { ladoces_access: emitirAccess({ id }) };
}

function caminhoUsuario(id) {
  return `/api/team/${id}`;
}

describe('equipe e isolamento entre lojas', () => {
  before(async () => {
    banco = await criarBanco('equipe');
    const { pool } = banco;

    ids.orgA = await criarOrganizacao(pool, { nome: 'Doces A', slug: 'doces-a' });
    ids.orgB = await criarOrganizacao(pool, { nome: 'Doces B', slug: 'doces-b' });

    ids.donaA = await criarUsuario(pool, { org: ids.orgA, email: 'dona@doces-a.test', papel: 'owner', nome: 'Dona A' });
    ids.donoA2 = await criarUsuario(pool, { org: ids.orgA, email: 'socio@doces-a.test', papel: 'owner', nome: 'Sócio A' });
    ids.gerenteA = await criarUsuario(pool, { org: ids.orgA, email: 'gerente@doces-a.test', papel: 'manager', nome: 'Gerente A' });
    ids.atendenteA = await criarUsuario(pool, { org: ids.orgA, email: 'atendente@doces-a.test', papel: 'staff', nome: 'Atendente A' });

    ids.donoB = await criarUsuario(pool, { org: ids.orgB, email: 'dono@doces-b.test', papel: 'owner', nome: 'Dono B' });
    ids.gerenteB = await criarUsuario(pool, { org: ids.orgB, email: 'gerente@doces-b.test', papel: 'manager', nome: 'Gerente B' });
    ids.atendenteB = await criarUsuario(pool, { org: ids.orgB, email: 'atendente@doces-b.test', papel: 'staff', nome: 'Atendente B' });

    const app = criarApp({ pool, limites: LIMITE_ALTO });
    ({ base, fechar } = await subir(app));
  });

  after(async () => {
    if (fechar) await fechar();
    if (banco) await banco.derrubar();
  });

  describe('escopo e idDoParametro', () => {
    it('escopo devolve a organização de req.user', () => {
      assert.deepEqual(escopo({ user: { id: 7, papel: 'owner', organization_id: 42 } }), { organizationId: 42 });
    });

    it('escopo lança erro quando não há usuário autenticado', () => {
      assert.throws(() => escopo({}), /sem usuário autenticado/);
      assert.throws(() => escopo({ user: {} }), /sem usuário autenticado/);
      assert.throws(() => escopo(undefined), /sem usuário autenticado/);
    });

    it('idDoParametro aceita inteiros positivos em texto ou número', () => {
      assert.equal(idDoParametro('1'), 1);
      assert.equal(idDoParametro('981'), 981);
      assert.equal(idDoParametro(15), 15);
    });

    it('idDoParametro rejeita entradas maliciosas, decimais, negativas, zero, arrays e vazias', () => {
      const invalidas = ['1 OR 1=1', '1.5', '-3', '', '0', '01', '1e3', 'abc', '9999999999999999999', [1], ['1'], null, undefined, 2.5, -1];
      for (const valor of invalidas) {
        assert.equal(idDoParametro(valor), null, `deveria rejeitar ${JSON.stringify(valor)}`);
      }
    });
  });

  describe('acesso à equipe', () => {
    it('GET /api/team sem login devolve 401', async () => {
      const r = await chamar(base, 'GET', '/api/team');
      assert.equal(r.status, 401);
    });

    it('staff recebe 403 em GET, POST e PATCH da equipe', async () => {
      const cookies = cookieDe(ids.atendenteA);
      const lista = await chamar(base, 'GET', '/api/team', { cookies });
      const criacao = await chamar(base, 'POST', '/api/team', {
        cookies,
        corpo: { nome: 'Novo', email: 'novo@doces-a.test', senha: 'Senha-longa-1', papel: 'staff' },
      });
      const edicao = await chamar(base, 'PATCH', caminhoUsuario(ids.atendenteA), { cookies, corpo: { nome: 'X' } });
      assert.equal(lista.status, 403);
      assert.equal(criacao.status, 403);
      assert.equal(edicao.status, 403);
    });

    it('GET lista só os usuários da própria organização', async () => {
      const r = await chamar(base, 'GET', '/api/team', { cookies: cookieDe(ids.donaA) });
      assert.equal(r.status, 200);
      const idsDaLista = r.json.users.map((u) => u.id).sort((a, b) => a - b);
      assert.deepEqual(idsDaLista, [ids.donaA, ids.donoA2, ids.gerenteA, ids.atendenteA].sort((a, b) => a - b));
      assert.ok(!idsDaLista.includes(ids.donoB));
      assert.ok(!r.texto.includes('dono@doces-b.test'), 'e-mail da outra loja vazou');
    });

    it('GET nunca devolve senha_hash nem hash bcrypt', async () => {
      const r = await chamar(base, 'GET', '/api/team', { cookies: cookieDe(ids.gerenteA) });
      assert.equal(r.status, 200);
      assert.ok(!r.texto.includes('senha_hash'), 'campo senha_hash apareceu');
      assert.ok(!r.texto.includes('$2b$'), 'hash bcrypt apareceu');
    });
  });

  describe('isolamento: uma loja não enxerga nem altera a outra', () => {
    it('gerente da A não vê nem altera usuário da B: 404 igual a id inexistente', async () => {
      const cookies = cookieDe(ids.gerenteA);
      const daOutraLoja = await chamar(base, 'PATCH', caminhoUsuario(ids.atendenteB), { cookies, corpo: { nome: 'Invadido' } });
      const inexistente = await chamar(base, 'PATCH', caminhoUsuario(999999), { cookies, corpo: { nome: 'Invadido' } });
      assert.equal(daOutraLoja.status, 404);
      assert.equal(inexistente.status, 404);
      assert.equal(daOutraLoja.texto, inexistente.texto, 'resposta muda conforme o usuário existe em outra loja');
    });

    it('PATCH de usuário da B por dono da A não altera nada no banco', async () => {
      const r = await chamar(base, 'PATCH', caminhoUsuario(ids.donoB), {
        cookies: cookieDe(ids.donaA),
        corpo: { nome: 'Trocado', ativo: false },
      });
      assert.equal(r.status, 404);
      const { rows } = await banco.pool.query('SELECT nome, ativo FROM users WHERE id = $1', [ids.donoB]);
      assert.equal(rows[0].nome, 'Dono B');
      assert.equal(rows[0].ativo, true);
    });

    it('ids maliciosos no PATCH devolvem 400 sem erro de SQL', async () => {
      const cookies = cookieDe(ids.donaA);
      const maliciosos = ['1%20OR%201%3D1', '-3', '1.5', 'abc', '0'];
      for (const id of maliciosos) {
        const r = await chamar(base, 'PATCH', `/api/team/${id}`, { cookies, corpo: { nome: 'X' } });
        assert.equal(r.status, 400, `esperava 400 para id ${id}, veio ${r.status}`);
        assert.deepEqual(r.json, { error: 'Dados inválidos' });
        assert.ok(!/syntax|sintaxe|postgres|column|coluna/i.test(r.texto), 'erro de SQL vazou');
      }
    });

    it('POST ignora organization_id forjado no corpo: o usuário nasce na loja de quem criou', async () => {
      const r = await chamar(base, 'POST', '/api/team', {
        cookies: cookieDe(ids.donaA),
        corpo: {
          nome: 'Forjado',
          email: 'forjado@doces-a.test',
          senha: 'Senha-longa-1',
          papel: 'staff',
          organization_id: ids.orgB,
          organizationId: ids.orgB,
        },
      });
      assert.equal(r.status, 201);
      const { rows } = await banco.pool.query('SELECT organization_id FROM users WHERE id = $1', [r.json.user.id]);
      assert.equal(Number(rows[0].organization_id), ids.orgA);
    });

    it('membro criado pela equipe já nasce com e-mail confirmado e consegue entrar (login exige confirmação)', async () => {
      const email = 'novo-membro@doces-a.test';
      const criado = await chamar(base, 'POST', '/api/team', {
        cookies: cookieDe(ids.donaA),
        corpo: { nome: 'Novo Membro', email, senha: 'Senha-longa-1', papel: 'staff' },
      });
      assert.equal(criado.status, 201);
      const { rows } = await banco.pool.query('SELECT email_confirmado_em FROM users WHERE id = $1', [criado.json.user.id]);
      assert.ok(rows[0].email_confirmado_em, 'email_confirmado_em deve estar preenchido');
      const login = await chamar(base, 'POST', '/api/auth/login', { corpo: { email, password: 'Senha-longa-1' } });
      assert.equal(login.status, 200);
    });

    it('PATCH ignora papel e organization_id forjados no corpo', async () => {
      const alvo = await criarUsuario(banco.pool, { org: ids.orgA, email: 'alvo-forjado@doces-a.test', papel: 'staff', nome: 'Alvo' });
      const r = await chamar(base, 'PATCH', caminhoUsuario(alvo), {
        cookies: cookieDe(ids.donaA),
        corpo: { nome: 'Alvo Novo', papel: 'owner', role: 'owner', organization_id: ids.orgB },
      });
      assert.equal(r.status, 200);
      assert.equal(r.json.user.papel, 'staff');
      const { rows } = await banco.pool.query('SELECT papel, organization_id, nome FROM users WHERE id = $1', [alvo]);
      assert.equal(rows[0].papel, 'staff');
      assert.equal(Number(rows[0].organization_id), ids.orgA);
      assert.equal(rows[0].nome, 'Alvo Novo');
    });
  });

  describe('criação de usuário', () => {
    it('owner cria gerente e atendente da própria loja (201)', async () => {
      const gerente = await chamar(base, 'POST', '/api/team', {
        cookies: cookieDe(ids.donaA),
        corpo: { nome: 'Novo Gerente', email: 'novo-gerente@doces-a.test', senha: 'Senha-longa-1', papel: 'manager' },
      });
      const atendente = await chamar(base, 'POST', '/api/team', {
        cookies: cookieDe(ids.donaA),
        corpo: { nome: 'Nova Atendente', email: 'nova-atendente@doces-a.test', senha: 'Senha-longa-1', papel: 'staff' },
      });
      assert.equal(gerente.status, 201);
      assert.equal(gerente.json.user.papel, 'manager');
      assert.equal(atendente.status, 201);
      assert.equal(atendente.json.user.papel, 'staff');
    });

    it('gerente não cria gerente (403), mas cria atendente (201)', async () => {
      const cookies = cookieDe(ids.gerenteA);
      const gerente = await chamar(base, 'POST', '/api/team', {
        cookies,
        corpo: { nome: 'Outro', email: 'outro-gerente@doces-a.test', senha: 'Senha-longa-1', papel: 'manager' },
      });
      const atendente = await chamar(base, 'POST', '/api/team', {
        cookies,
        corpo: { nome: 'Outra', email: 'outra-atendente@doces-a.test', senha: 'Senha-longa-1', papel: 'staff' },
      });
      assert.equal(gerente.status, 403);
      assert.equal(atendente.status, 201);
    });

    it('ninguém cria owner nem superadmin pela equipe: qualquer outro papel é 400', async () => {
      for (const papel of ['owner', 'superadmin', 'admin', '', undefined]) {
        const r = await chamar(base, 'POST', '/api/team', {
          cookies: cookieDe(ids.donaA),
          corpo: { nome: 'Tentativa', email: `tentativa-${String(papel)}@doces-a.test`, senha: 'Senha-longa-1', papel },
        });
        assert.equal(r.status, 400, `papel ${String(papel)} deveria dar 400`);
      }
    });

    it('senha com menos de 10 caracteres é recusada com 400', async () => {
      const r = await chamar(base, 'POST', '/api/team', {
        cookies: cookieDe(ids.donaA),
        corpo: { nome: 'Curta', email: 'curta@doces-a.test', senha: '123456789', papel: 'staff' },
      });
      assert.equal(r.status, 400);
      assert.deepEqual(r.json, { error: 'Dados inválidos' });
    });

    it('e-mail repetido sem diferenciar caixa devolve 409 com mensagem genérica', async () => {
      const r = await chamar(base, 'POST', '/api/team', {
        cookies: cookieDe(ids.donaA),
        corpo: { nome: 'Repetida', email: 'DONA@Doces-A.test', senha: 'Senha-longa-1', papel: 'staff' },
      });
      assert.equal(r.status, 409);
      assert.deepEqual(r.json, { error: 'Não foi possível cadastrar com este e-mail.' });
    });

    it('senha é gravada com bcrypt de custo 12 e nunca volta na resposta', async () => {
      const r = await chamar(base, 'POST', '/api/team', {
        cookies: cookieDe(ids.donaA),
        corpo: { nome: 'Hash', email: 'hash@doces-a.test', senha: 'Senha-longa-1', papel: 'staff' },
      });
      assert.equal(r.status, 201);
      assert.ok(!r.texto.includes('senha_hash'));
      assert.ok(!r.texto.includes('Senha-longa-1'));
      const { rows } = await banco.pool.query('SELECT senha_hash FROM users WHERE id = $1', [r.json.user.id]);
      assert.ok(rows[0].senha_hash.startsWith('$2b$12$'), 'custo bcrypt diferente de 12');
    });

    it('criação grava activity_logs com a organização certa', async () => {
      const r = await chamar(base, 'POST', '/api/team', {
        cookies: cookieDe(ids.donaA),
        corpo: { nome: 'Logada', email: 'logada@doces-a.test', senha: 'Senha-longa-1', papel: 'staff' },
      });
      assert.equal(r.status, 201);
      const { rows } = await banco.pool.query(
        "SELECT organization_id FROM activity_logs WHERE acao = 'usuario_criado' AND detalhes->>'usuario_id' = $1",
        [String(r.json.user.id)]
      );
      assert.equal(rows.length, 1);
      assert.equal(Number(rows[0].organization_id), ids.orgA);
    });
  });

  describe('edição de usuário', () => {
    it('gerente não toca em dono nem em outro gerente (403)', async () => {
      const cookies = cookieDe(ids.gerenteA);
      const dono = await chamar(base, 'PATCH', caminhoUsuario(ids.donaA), { cookies, corpo: { nome: 'X' } });
      const gerente = await chamar(base, 'PATCH', caminhoUsuario(ids.gerenteA), { cookies, corpo: { ativo: false } });
      assert.equal(dono.status, 403);
      assert.equal(gerente.status, 403);
    });

    it('gerente edita nome de atendente (200)', async () => {
      const r = await chamar(base, 'PATCH', caminhoUsuario(ids.atendenteA), {
        cookies: cookieDe(ids.gerenteA),
        corpo: { nome: 'Atendente Renomeada' },
      });
      assert.equal(r.status, 200);
      assert.equal(r.json.user.nome, 'Atendente Renomeada');
    });

    it('ninguém desativa a própria conta: dono recebe 409 e gerente recebe 403', async () => {
      const dono = await chamar(base, 'PATCH', caminhoUsuario(ids.donaA), {
        cookies: cookieDe(ids.donaA),
        corpo: { ativo: false },
      });
      const gerente = await chamar(base, 'PATCH', caminhoUsuario(ids.gerenteA), {
        cookies: cookieDe(ids.gerenteA),
        corpo: { ativo: false },
      });
      assert.equal(dono.status, 409);
      assert.equal(gerente.status, 403);
      const { rows } = await banco.pool.query('SELECT ativo FROM users WHERE id = $1', [ids.donaA]);
      assert.equal(rows[0].ativo, true);
    });

    it('dono desativa outro dono: o token dele deixa de valer na hora e a ação é auditada', async () => {
      const socio = await criarUsuario(banco.pool, { org: ids.orgA, email: 'socio-2@doces-a.test', papel: 'owner', nome: 'Sócio 2' });
      const tokenSocio = cookieDe(socio);
      const antes = await chamar(base, 'GET', '/api/team', { cookies: tokenSocio });
      assert.equal(antes.status, 200);

      const r = await chamar(base, 'PATCH', caminhoUsuario(socio), { cookies: cookieDe(ids.donaA), corpo: { ativo: false } });
      assert.equal(r.status, 200);
      assert.equal(r.json.user.ativo, false);

      const depois = await chamar(base, 'GET', '/api/team', { cookies: tokenSocio });
      assert.equal(depois.status, 401, 'usuário desativado ainda acessa');

      const { rows } = await banco.pool.query(
        "SELECT count(*)::int AS n FROM activity_logs WHERE acao = 'usuario_desativado' AND detalhes->>'usuario_id' = $1",
        [String(socio)]
      );
      assert.equal(rows[0].n, 1);
    });

    it('campo ativo que não é booleano é recusado com 400', async () => {
      const alvo = await criarUsuario(banco.pool, { org: ids.orgA, email: 'texto-ativo@doces-a.test', papel: 'staff', nome: 'Texto' });
      const r = await chamar(base, 'PATCH', caminhoUsuario(alvo), { cookies: cookieDe(ids.donaA), corpo: { ativo: 'false' } });
      assert.equal(r.status, 400);
      const semCampos = await chamar(base, 'PATCH', caminhoUsuario(alvo), { cookies: cookieDe(ids.donaA), corpo: {} });
      assert.equal(semCampos.status, 400);
    });

    it('erro de banco na equipe devolve 500 genérico, sem a mensagem do banco', async () => {
      const banqueiroFalho = {
        query: (sql, params) => {
          if (sql.includes('INSERT INTO users')) throw new Error('falha de disco segredo-banco');
          return banco.pool.query(sql, params);
        },
        connect: () => banco.pool.connect(),
      };
      const app = criarApp({ pool: banqueiroFalho, limites: LIMITE_ALTO });
      const servidor = await subir(app);
      try {
        const r = await chamar(servidor.base, 'POST', '/api/team', {
          cookies: cookieDe(ids.donaA),
          corpo: { nome: 'Erro', email: 'erro-banco@doces-a.test', senha: 'Senha-longa-1', papel: 'staff' },
        });
        assert.equal(r.status, 500);
        assert.deepEqual(r.json, { error: 'Erro interno' });
        assert.ok(!r.texto.includes('segredo-banco'));
      } finally {
        await servidor.fechar();
      }
    });
  });
});
