'use strict';
/**
 * Testes HTTP do módulo LGPD (/api/lgpd): documento público, aceite, exclusão e exportação.
 * Usa o banco descartável de TEST_DATABASE_URL e o app real (criarApp), como os testes de tenant.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');
const { criarApp } = require('../../index');
const { emitirAccess, emitirRefresh, verificarRefresh } = require('../../utils/tokens');
const {
  SENHA_PADRAO,
  LIMITE_ALTO,
  criarBanco,
  subir,
  chamar,
  criarOrganizacao,
  criarUsuario,
} = require('../../tests/tenant/ambiente');

const ids = {};
let banco;
let base;
let fechar;
let baseProxy;
let fecharProxy;
let baseLimitada;
let fecharLimitada;

const EMAIL_ANONIMO = /@anonimizado\.invalid$/;

function cookieDe(id) {
  return { ladoces_access: emitirAccess({ id }) };
}

/** POST com cabeçalhos extras (x-forwarded-for), que o helper `chamar` não aceita. */
async function postComCabecalhos(url, { corpo, cookies, cabecalhos = {} }) {
  const headers = { 'content-type': 'application/json', ...cabecalhos };
  if (cookies) headers.cookie = Object.entries(cookies).map(([n, v]) => `${n}=${v}`).join('; ');
  const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(corpo) });
  return { status: res.status, json: await res.json().catch(() => null) };
}

async function linhaUsuario(id) {
  const { rows } = await banco.pool.query(
    'SELECT nome, email, senha_hash, ativo, anonimizado_em FROM users WHERE id = $1',
    [id]
  );
  return rows[0];
}

describe('LGPD: documentos, aceite, exclusão e exportação', () => {
  before(async () => {
    banco = await criarBanco('lgpd');
    const { pool } = banco;

    ids.orgA = await criarOrganizacao(pool, { nome: 'Doces A', slug: 'doces-a' });
    ids.orgB = await criarOrganizacao(pool, { nome: 'Doces B', slug: 'doces-b' });

    ids.donaA = await criarUsuario(pool, { org: ids.orgA, email: 'dona@doces-a.test', papel: 'owner', nome: 'Dona A' });
    ids.socioA = await criarUsuario(pool, { org: ids.orgA, email: 'socio@doces-a.test', papel: 'owner', nome: 'Sócio A' });
    ids.donoB = await criarUsuario(pool, { org: ids.orgB, email: 'dono@doces-b.test', papel: 'owner', nome: 'Dono B' });

    // Duas versões de termos (a de 2099 ainda não está em vigor) e uma só de política.
    await pool.query(
      `INSERT INTO legal_documents (tipo, versao, conteudo, vigente_desde) VALUES
        ('termos_uso', 'v1', 'Termos versão 1', '2026-01-01T00:00:00Z'),
        ('termos_uso', 'v2', 'Termos versão 2', '2026-06-01T00:00:00Z'),
        ('termos_uso', 'v3', 'Termos futuros', '2099-01-01T00:00:00Z'),
        ('politica_privacidade', 'v1', 'Privacidade v1', '2026-01-01T00:00:00Z'),
        ('contrato_futuro', 'v1', 'Ainda não vigente', '2099-01-01T00:00:00Z')`
    );

    const app = criarApp({ pool, limites: LIMITE_ALTO, trustProxy: false });
    ({ base, fechar } = await subir(app));

    const appProxy = criarApp({ pool, limites: LIMITE_ALTO, trustProxy: 1 });
    ({ base: baseProxy, fechar: fecharProxy } = await subir(appProxy));

    const appLimitada = criarApp({ pool, limites: { ...LIMITE_ALTO, documentosMax: 2 }, trustProxy: false });
    ({ base: baseLimitada, fechar: fecharLimitada } = await subir(appLimitada));
  });

  after(async () => {
    if (fechar) await fechar();
    if (fecharProxy) await fecharProxy();
    if (fecharLimitada) await fecharLimitada();
    if (banco) await banco.derrubar();
  });

  describe('documento vigente (público)', () => {
    it('sem login, devolve a versão vigente entre duas versões (ignora a futura e a antiga)', async () => {
      const r = await chamar(base, 'GET', '/api/lgpd/documentos/termos_uso');
      assert.equal(r.status, 200);
      assert.equal(r.json.tipo, 'termos_uso');
      assert.equal(r.json.versao, 'v2');
      assert.equal(r.json.conteudo, 'Termos versão 2');
    });

    it('devolve a única versão vigente de outro tipo', async () => {
      const r = await chamar(base, 'GET', '/api/lgpd/documentos/politica_privacidade');
      assert.equal(r.status, 200);
      assert.equal(r.json.versao, 'v1');
    });

    it('tipo sem versão em vigor responde 404', async () => {
      const r = await chamar(base, 'GET', '/api/lgpd/documentos/contrato_futuro');
      assert.equal(r.status, 404);
      assert.deepEqual(r.json, { error: 'Documento não encontrado' });
    });

    it('tipo inexistente e tipo malicioso respondem igual, sem erro de SQL', async () => {
      const inexistente = await chamar(base, 'GET', '/api/lgpd/documentos/nao_existe');
      const malicioso = await chamar(base, 'GET', '/api/lgpd/documentos/1%20OR%201%3D1');
      assert.equal(inexistente.status, 404);
      assert.equal(malicioso.status, 404);
      assert.equal(malicioso.texto, inexistente.texto);
      assert.ok(!/syntax|sintaxe|postgres|column|coluna/i.test(malicioso.texto), 'erro de SQL vazou');
    });

    it('aplica limite de requisições por IP e responde 429 genérico', async () => {
      const caminho = '/api/lgpd/documentos/termos_uso';
      assert.equal((await chamar(baseLimitada, 'GET', caminho)).status, 200);
      assert.equal((await chamar(baseLimitada, 'GET', caminho)).status, 200);
      const bloqueada = await chamar(baseLimitada, 'GET', caminho);
      assert.equal(bloqueada.status, 429);
      assert.equal(bloqueada.json.error, 'Muitas requisições. Aguarde alguns minutos e tente novamente.');
    });
  });

  describe('aceite versionado (user_consents)', () => {
    it('POST sem login responde 401', async () => {
      const r = await chamar(base, 'POST', '/api/lgpd/consentimentos', {
        corpo: { documento: 'termos_uso', versao: 'v2' },
      });
      assert.equal(r.status, 401);
    });

    it('registra o aceite com o usuário do token, documento e versão validados', async () => {
      const r = await chamar(base, 'POST', '/api/lgpd/consentimentos', {
        cookies: cookieDe(ids.donaA),
        corpo: { documento: 'termos_uso', versao: 'v2' },
      });
      assert.equal(r.status, 201);
      assert.equal(r.json.consentimento.documento, 'termos_uso');
      assert.equal(r.json.consentimento.versao, 'v2');
      const { rows } = await banco.pool.query(
        'SELECT user_id, documento, versao FROM user_consents WHERE user_id = $1 AND versao = $2',
        [ids.donaA, 'v2']
      );
      assert.equal(rows.length, 1);
      assert.equal(rows[0].documento, 'termos_uso');
    });

    it('versão inexistente, versão ainda não vigente e documento inexistente são recusados sem gravar', async () => {
      const antes = await banco.pool.query('SELECT count(*)::int AS n FROM user_consents WHERE user_id = $1', [ids.socioA]);
      const inexistente = await chamar(base, 'POST', '/api/lgpd/consentimentos', {
        cookies: cookieDe(ids.socioA), corpo: { documento: 'termos_uso', versao: 'v99' },
      });
      const futura = await chamar(base, 'POST', '/api/lgpd/consentimentos', {
        cookies: cookieDe(ids.socioA), corpo: { documento: 'termos_uso', versao: 'v3' },
      });
      const documento = await chamar(base, 'POST', '/api/lgpd/consentimentos', {
        cookies: cookieDe(ids.socioA), corpo: { documento: 'nao_existe', versao: 'v1' },
      });
      for (const r of [inexistente, futura, documento]) {
        assert.equal(r.status, 400);
        assert.deepEqual(r.json, { error: 'Documento ou versão inválidos' });
      }
      const depois = await banco.pool.query('SELECT count(*)::int AS n FROM user_consents WHERE user_id = $1', [ids.socioA]);
      assert.equal(depois.rows[0].n, antes.rows[0].n);
    });

    it('corpo ausente, array ou sem campos responde 400', async () => {
      const semCorpo = await chamar(base, 'POST', '/api/lgpd/consentimentos', { cookies: cookieDe(ids.donaA) });
      const array = await chamar(base, 'POST', '/api/lgpd/consentimentos', { cookies: cookieDe(ids.donaA), corpo: [1, 2] });
      const vazio = await chamar(base, 'POST', '/api/lgpd/consentimentos', { cookies: cookieDe(ids.donaA), corpo: {} });
      assert.equal(semCorpo.status, 400);
      assert.equal(array.status, 400);
      assert.equal(vazio.status, 400);
    });

    it('campos extras no corpo (user_id, ip, aceito_em) são ignorados', async () => {
      const r = await postComCabecalhos(`${base}/api/lgpd/consentimentos`, {
        cookies: cookieDe(ids.socioA),
        corpo: { documento: 'politica_privacidade', versao: 'v1', user_id: ids.donaA, ip: '9.9.9.9', aceito_em: '2001-01-01' },
      });
      assert.equal(r.status, 201);
      const { rows } = await banco.pool.query(
        'SELECT user_id, ip, aceito_em FROM user_consents WHERE documento = $1 AND versao = $2 AND user_id = $3',
        ['politica_privacidade', 'v1', ids.socioA]
      );
      assert.equal(rows.length, 1);
      assert.notEqual(rows[0].ip, '9.9.9.9');
      assert.ok(rows[0].aceito_em.getFullYear() > 2001, 'aceito_em veio do corpo');
    });

    it('IP gravado é o req.ip (socket), e não a lista inteira do x-forwarded-for', async () => {
      const r = await postComCabecalhos(`${base}/api/lgpd/consentimentos`, {
        cookies: cookieDe(ids.donaA),
        corpo: { documento: 'termos_uso', versao: 'v1' },
        cabecalhos: { 'x-forwarded-for': '1.2.3.4, 5.6.7.8' },
      });
      assert.equal(r.status, 201);
      const { rows } = await banco.pool.query(
        "SELECT ip FROM user_consents WHERE user_id = $1 AND versao = 'v1' ORDER BY id DESC LIMIT 1",
        [ids.donaA]
      );
      assert.ok(['127.0.0.1', '::ffff:127.0.0.1'].includes(rows[0].ip), `ip gravado: ${rows[0].ip}`);
      assert.ok(!rows[0].ip.includes(','), 'a lista do x-forwarded-for foi gravada');
      assert.ok(!rows[0].ip.includes('1.2.3.4'), 'cabeçalho forjado foi gravado');
    });

    it('com TRUST_PROXY de 1 salto, o IP gravado é o último da cadeia (o que o proxy confiável anotou)', async () => {
      const r = await postComCabecalhos(`${baseProxy}/api/lgpd/consentimentos`, {
        cookies: cookieDe(ids.socioA),
        corpo: { documento: 'termos_uso', versao: 'v2' },
        cabecalhos: { 'x-forwarded-for': '1.2.3.4, 5.6.7.8' },
      });
      assert.equal(r.status, 201);
      const { rows } = await banco.pool.query(
        "SELECT ip FROM user_consents WHERE user_id = $1 AND versao = 'v2' ORDER BY id DESC LIMIT 1",
        [ids.socioA]
      );
      assert.equal(rows[0].ip, '5.6.7.8');
    });

    it('GET /consentimentos sem login responde 401', async () => {
      const r = await chamar(base, 'GET', '/api/lgpd/consentimentos');
      assert.equal(r.status, 401);
    });

    it('GET /consentimentos lista só os aceites do próprio usuário', async () => {
      const r = await chamar(base, 'GET', '/api/lgpd/consentimentos', { cookies: cookieDe(ids.socioA) });
      assert.equal(r.status, 200);
      assert.ok(r.json.items.length >= 1);
      assert.ok(r.json.items.every((c) => c.documento !== undefined && c.versao !== undefined));
      assert.ok(!r.texto.includes('dona@doces-a.test'));
      assert.ok(!r.texto.includes('"ip"'), 'IP não deve aparecer na listagem do próprio aceite');
      const { rows } = await banco.pool.query('SELECT count(*)::int AS n FROM user_consents WHERE user_id = $1', [ids.socioA]);
      assert.equal(r.json.total, rows[0].n);
    });
  });

  describe('exclusão da conta (anonimização)', () => {
    it('POST /exclusao sem login responde 401', async () => {
      const r = await chamar(base, 'POST', '/api/lgpd/exclusao', { corpo: { senha: SENHA_PADRAO } });
      assert.equal(r.status, 401);
    });

    it('exige senha: ausente, vazia ou não-texto responde 400 e não altera a conta', async () => {
      const id = await criarUsuario(banco.pool, { org: ids.orgA, email: 'sem-senha@doces-a.test', papel: 'staff', nome: 'Sem Senha' });
      const cookies = cookieDe(id);
      const ausente = await chamar(base, 'POST', '/api/lgpd/exclusao', { cookies, corpo: {} });
      const vazia = await chamar(base, 'POST', '/api/lgpd/exclusao', { cookies, corpo: { senha: '' } });
      const numero = await chamar(base, 'POST', '/api/lgpd/exclusao', { cookies, corpo: { senha: 12345 } });
      assert.equal(ausente.status, 400);
      assert.equal(vazia.status, 400);
      assert.equal(numero.status, 400);
      assert.equal((await linhaUsuario(id)).ativo, true);
    });

    it('senha errada é recusada com mensagem genérica e nada muda', async () => {
      const id = await criarUsuario(banco.pool, { org: ids.orgA, email: 'senha-errada@doces-a.test', papel: 'staff', nome: 'Senha Errada' });
      const antes = await linhaUsuario(id);
      const r = await chamar(base, 'POST', '/api/lgpd/exclusao', { cookies: cookieDe(id), corpo: { senha: 'outra-senha-123' } });
      assert.equal(r.status, 401);
      assert.match(r.json.error, /Verifique a senha/);
      const depois = await linhaUsuario(id);
      assert.equal(depois.nome, 'Senha Errada');
      assert.equal(depois.email, antes.email);
      assert.equal(depois.ativo, true);
      assert.equal(depois.anonimizado_em, null);
    });

    it('único dono ativo da loja não exclui: 409 explicando a transferência', async () => {
      const r = await chamar(base, 'POST', '/api/lgpd/exclusao', { cookies: cookieDe(ids.donoB), corpo: { senha: SENHA_PADRAO } });
      assert.equal(r.status, 409);
      assert.match(r.json.error, /único dono ativo/);
      assert.match(r.json.error, /Transfira a titularidade/);
      const depois = await linhaUsuario(ids.donoB);
      assert.equal(depois.nome, 'Dono B');
      assert.equal(depois.ativo, true);
    });

    it('funcionário é anonimizado: nome, e-mail e senha trocados, conta inativa, resposta sem hash', async () => {
      const email = 'anonimo-1@doces-a.test';
      const id = await criarUsuario(banco.pool, { org: ids.orgA, email, papel: 'staff', nome: 'Maria Silva' });
      const r = await chamar(base, 'POST', '/api/lgpd/exclusao', { cookies: cookieDe(id), corpo: { senha: SENHA_PADRAO } });
      assert.equal(r.status, 200);
      assert.equal(r.json.ok, true);
      assert.ok(!r.texto.includes('senha_hash') && !r.texto.includes('$2b$'), 'hash vazou na resposta');

      const depois = await linhaUsuario(id);
      assert.equal(depois.nome, 'Usuário anonimizado');
      assert.notEqual(depois.email, email);
      assert.match(depois.email, EMAIL_ANONIMO);
      assert.equal(depois.ativo, false);
      assert.ok(depois.anonimizado_em instanceof Date);
      assert.equal(await bcrypt.compare(SENHA_PADRAO, depois.senha_hash), false, 'senha antiga ainda valida');

      const restos = await banco.pool.query(
        'SELECT count(*)::int AS n FROM users WHERE lower(email) = $1 OR (id = $2 AND nome = $3)',
        [email, id, 'Maria Silva']
      );
      assert.equal(restos.rows[0].n, 0, 'e-mail ou nome originais permaneceram');

      const pedido = await banco.pool.query(
        "SELECT tipo, status, atendido_em FROM data_subject_requests WHERE user_id = $1",
        [id]
      );
      assert.equal(pedido.rows.length, 1);
      assert.equal(pedido.rows[0].tipo, 'exclusao');
      assert.equal(pedido.rows[0].status, 'atendido');
      assert.ok(pedido.rows[0].atendido_em instanceof Date);
    });

    it('após excluir, login com e-mail e senha antigos é impossível', async () => {
      const email = 'login-depois@doces-a.test';
      const id = await criarUsuario(banco.pool, { org: ids.orgA, email, papel: 'manager', nome: 'Gerente Saiu' });
      const exclusao = await chamar(base, 'POST', '/api/lgpd/exclusao', { cookies: cookieDe(id), corpo: { senha: SENHA_PADRAO } });
      assert.equal(exclusao.status, 200);
      const login = await chamar(base, 'POST', '/api/auth/login', { corpo: { email, password: SENHA_PADRAO } });
      assert.equal(login.status, 401);
    });

    it('o token da sessão excluída é revogado (blacklist), mesmo se a conta for reativada', async () => {
      const id = await criarUsuario(banco.pool, { org: ids.orgA, email: 'revoga@doces-a.test', papel: 'staff', nome: 'Revoga' });
      const access = emitirAccess({ id });
      const refresh = emitirRefresh({ id });
      const r = await chamar(base, 'POST', '/api/lgpd/exclusao', {
        cookies: { ladoces_access: access, ladoces_refresh: refresh },
        corpo: { senha: SENHA_PADRAO },
      });
      assert.equal(r.status, 200);
      assert.ok(r.cookies.ladoces_access, 'cookie de acesso não foi apagado');

      // Reativação forçada no banco: só a blacklist pode barrar o token antigo.
      await banco.pool.query('UPDATE users SET ativo = true WHERE id = $1', [id]);
      const sessao = await chamar(base, 'GET', '/api/auth/session', { cookies: { ladoces_access: access } });
      assert.equal(sessao.status, 401);

      const jtiRefresh = verificarRefresh(refresh).jti;
      const { rows } = await banco.pool.query('SELECT count(*)::int AS n FROM token_blacklist WHERE jti = $1', [jtiRefresh]);
      assert.equal(rows[0].n, 1, 'refresh token não foi para a blacklist');
    });

    it('a exclusão não apaga registros de consentimento, acesso ou atividade do usuário', async () => {
      const id = await criarUsuario(banco.pool, { org: ids.orgA, email: 'historico@doces-a.test', papel: 'staff', nome: 'Histórico' });
      await chamar(base, 'POST', '/api/lgpd/consentimentos', { cookies: cookieDe(id), corpo: { documento: 'termos_uso', versao: 'v2' } });
      await banco.pool.query(
        "INSERT INTO access_logs (user_id, ip, user_agent, rota) VALUES ($1, '10.0.0.5', 'teste', '/api/x')",
        [id]
      );
      await banco.pool.query(
        "INSERT INTO activity_logs (organization_id, user_id, acao) VALUES ($1, $2, 'venda_teste')",
        [ids.orgA, id]
      );
      const r = await chamar(base, 'POST', '/api/lgpd/exclusao', { cookies: cookieDe(id), corpo: { senha: SENHA_PADRAO } });
      assert.equal(r.status, 200);

      const consentimentos = await banco.pool.query('SELECT count(*)::int AS n FROM user_consents WHERE user_id = $1', [id]);
      const acessos = await banco.pool.query('SELECT count(*)::int AS n FROM access_logs WHERE user_id = $1', [id]);
      const atividade = await banco.pool.query(
        "SELECT acao FROM activity_logs WHERE user_id = $1 ORDER BY id",
        [id]
      );
      assert.equal(consentimentos.rows[0].n, 1);
      assert.ok(acessos.rows[0].n >= 1);
      const acoes = atividade.rows.map((a) => a.acao);
      assert.ok(acoes.includes('venda_teste'));
      assert.ok(acoes.includes('conta_anonimizada'));
    });

    it('nem o e-mail nem o nome antigos aparecem em activity_logs, data_subject_requests ou user_consents', async () => {
      const email = 'vazamento@doces-a.test';
      const id = await criarUsuario(banco.pool, { org: ids.orgA, email, papel: 'staff', nome: 'Nome Sigiloso' });
      await chamar(base, 'POST', '/api/lgpd/consentimentos', { cookies: cookieDe(id), corpo: { documento: 'termos_uso', versao: 'v2' } });
      await chamar(base, 'POST', '/api/lgpd/exclusao', { cookies: cookieDe(id), corpo: { senha: SENHA_PADRAO } });
      const { rows } = await banco.pool.query(
        `SELECT (SELECT count(*) FROM activity_logs WHERE detalhes::text ILIKE '%vazamento@%' OR detalhes::text ILIKE '%Nome Sigiloso%' OR acao ILIKE '%Nome Sigiloso%') +
                (SELECT count(*) FROM data_subject_requests WHERE user_id = $1 AND tipo <> 'exclusao') +
                (SELECT count(*) FROM user_consents WHERE documento ILIKE '%vazamento@%' OR versao ILIKE '%Nome Sigiloso%') AS n`,
        [id]
      );
      assert.equal(Number(rows[0].n), 0);
    });

    it('depois de excluída, a mesma sessão não exclui de novo (401)', async () => {
      const id = await criarUsuario(banco.pool, { org: ids.orgA, email: 'duas-vezes@doces-a.test', papel: 'staff', nome: 'Duas Vezes' });
      const cookies = cookieDe(id);
      assert.equal((await chamar(base, 'POST', '/api/lgpd/exclusao', { cookies, corpo: { senha: SENHA_PADRAO } })).status, 200);
      const segunda = await chamar(base, 'POST', '/api/lgpd/exclusao', { cookies, corpo: { senha: SENHA_PADRAO } });
      assert.equal(segunda.status, 401);
    });

    it('um dono com outro dono ativo na loja pode excluir a própria conta', async () => {
      const orgC = await criarOrganizacao(banco.pool, { nome: 'Doces C', slug: 'doces-c' });
      const primeiro = await criarUsuario(banco.pool, { org: orgC, email: 'dono1@doces-c.test', papel: 'owner', nome: 'Dono 1' });
      await criarUsuario(banco.pool, { org: orgC, email: 'dono2@doces-c.test', papel: 'owner', nome: 'Dono 2' });
      const r = await chamar(base, 'POST', '/api/lgpd/exclusao', { cookies: cookieDe(primeiro), corpo: { senha: SENHA_PADRAO } });
      assert.equal(r.status, 200);
      assert.equal((await linhaUsuario(primeiro)).ativo, false);
    });
  });

  describe('exportação dos dados do titular (meus-dados)', () => {
    it('sem login responde 401', async () => {
      const r = await chamar(base, 'GET', '/api/lgpd/meus-dados');
      assert.equal(r.status, 401);
    });

    it('exporta perfil, consentimentos e últimos acessos, sem senha_hash', async () => {
      const r = await chamar(base, 'GET', '/api/lgpd/meus-dados', { cookies: cookieDe(ids.donaA) });
      assert.equal(r.status, 200);
      assert.equal(r.json.perfil.email, 'dona@doces-a.test');
      assert.equal(r.json.perfil.nome, 'Dona A');
      assert.equal(r.json.perfil.conta_anonimizada, false);
      assert.ok(Array.isArray(r.json.consentimentos));
      assert.ok(r.json.consentimentos.length >= 1);
      assert.ok(Array.isArray(r.json.ultimos_acessos));
      assert.ok(!r.texto.includes('senha_hash'), 'campo senha_hash apareceu');
      assert.ok(!r.texto.includes('$2b$'), 'hash bcrypt apareceu');
      assert.equal(r.cookies.ladoces_access, undefined);
      assert.equal(r.json.perfil.senha_hash, undefined);
    });

    it('usuário A não lê os dados do B nem de outra loja', async () => {
      const daA = await chamar(base, 'GET', '/api/lgpd/meus-dados', { cookies: cookieDe(ids.socioA) });
      const daB = await chamar(base, 'GET', '/api/lgpd/meus-dados', { cookies: cookieDe(ids.donoB) });
      assert.equal(daA.json.perfil.email, 'socio@doces-a.test');
      assert.equal(daB.json.perfil.email, 'dono@doces-b.test');
      assert.ok(!daA.texto.includes('dono@doces-b.test'), 'dado do B vazou para A');
      assert.ok(!daB.texto.includes('socio@doces-a.test'), 'dado de A vazou para B');
    });

    it('após a exclusão, a mesma sessão não consegue mais exportar dados (401)', async () => {
      const id = await criarUsuario(banco.pool, { org: ids.orgA, email: 'exporta-depois@doces-a.test', papel: 'staff', nome: 'Exporta Depois' });
      const cookies = cookieDe(id);
      const exclusao = await chamar(base, 'POST', '/api/lgpd/exclusao', { cookies, corpo: { senha: SENHA_PADRAO } });
      assert.equal(exclusao.status, 200);
      const r = await chamar(base, 'GET', '/api/lgpd/meus-dados', { cookies });
      assert.equal(r.status, 401);
      assert.ok(!r.texto.includes('exporta-depois@doces-a.test'), 'e-mail antigo apareceu');
    });
  });
});
