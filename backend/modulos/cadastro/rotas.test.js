'use strict';
/**
 * Rotas do cadastro, confirmação, reenvio, redefinição de senha e revogação de sessões.
 *
 * Monta um app com as rotas de auth e de cadastro e um transporte de e-mail que CAPTURA as
 * mensagens (nada sai de verdade). Os códigos e tokens são lidos do e-mail capturado, como um
 * usuário faria.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const express = require('express');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcrypt');
const { Pool } = require('pg');
const { criarRotasAuth } = require('../../routes/auth');
const { criarRotasCadastro } = require('./rotas');
const { criarServicoEmail, registrarNoBanco, hashEmail } = require('../../servicos/email');
const { criarApp } = require('../../index');
const { COOKIE_ACCESS, COOKIE_REFRESH } = require('../../utils/tokens');
const {
  criarBanco,
  criarOrganizacao,
  criarUsuario,
  subir,
  chamar,
  SENHA_PADRAO,
} = require('../../tests/tenant/ambiente');

const APP = 'https://app.exemplo.test';
const SENHA = SENHA_PADRAO;
const NOVA_SENHA = 'Nova-senha-2026';
const SILENCIO = { warn() {}, error() {}, info() {} };
const MENSAGEM_429 = 'Muitas tentativas. Aguarde alguns minutos e tente novamente.';
const MENSAGEM_CADASTRO = 'Se os dados estiverem corretos, enviamos um e-mail de confirmação.';
const LIMITE_ALTO = { ipMax: 1000, emailMax: 1000, cadastroIpMax: 1000, cadastroEmailMax: 1000, confirmarIpMax: 1000, reenviarIpMax: 1000, reenviarEmailMax: 1000, esqueciIpMax: 1000, esqueciEmailMax: 1000, redefinirIpMax: 1000, redefinirEmailMax: 1000 };

let banco;
let pool;
const servidores = [];

function capturador(falhar = false) {
  const enviados = [];
  return {
    enviados,
    transport: {
      async sendMail(msg) {
        if (falhar) {
          const erro = new Error('falha simulada do SMTP');
          erro.code = 'ECONNECTION';
          throw erro;
        }
        enviados.push(msg);
        return { messageId: 'teste' };
      },
    },
  };
}

async function esperarAte(condicao, ms = 4000) {
  const fim = Date.now() + ms;
  while (Date.now() < fim) {
    if (await condicao()) return;
    await new Promise((r) => setTimeout(r, 15));
  }
  throw new Error('condição não ocorreu no prazo');
}

/** Espera a virada do segundo: tokens emitidos depois do reset passam a valer (corte em segundos). */
function aguardarProximoSegundo() {
  const agora = Date.now();
  const proximo = Math.floor(agora / 1000) * 1000 + 1000;
  return new Promise((r) => setTimeout(r, proximo - agora + 30));
}

function tokenDoEmail(msg) {
  const casamento = /token=([A-Za-z0-9_-]+)/.exec(msg.text);
  assert.ok(casamento, 'e-mail sem token de confirmação');
  return casamento[1];
}

function codigoDoEmail(msg) {
  const casamento = /Código: (\d{6})/.exec(msg.text);
  assert.ok(casamento, 'e-mail sem código');
  return casamento[1];
}

function ultimoPara(cap, endereco) {
  const achados = cap.enviados.filter((m) => m.to === endereco);
  return achados[achados.length - 1];
}

/** App de teste: rotas de auth + cadastro, com transporte capturador. */
async function montarApp({ cap, limites = LIMITE_ALTO, atribuirPlano } = {}) {
  const servicoEmail = criarServicoEmail({
    transport: cap.transport,
    from: 'La-Doces <nao-responda@exemplo.test>',
    appUrl: APP,
    log: SILENCIO,
    registrar: registrarNoBanco(pool),
    producao: false,
  });
  const app = express();
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use('/api/auth', criarRotasAuth({ pool, limites }));
  app.use('/api', criarRotasCadastro({ pool, limites, email: servicoEmail, atribuirPlano }));
  app.use((erro, req, res, _next) => res.status(500).json({ error: 'Erro interno' }));
  const servidor = await subir(app);
  servidores.push(servidor);
  return servidor.base;
}

function cadastroBody(extra = {}) {
  return { nomeLoja: 'Doces da Ana', nome: 'Ana Souza', email: 'ana@doces.test', senha: SENHA, ...extra };
}

async function login(base, email, senha = SENHA) {
  return chamar(base, 'POST', '/api/auth/login', { corpo: { email, password: senha } });
}

function cookiesDe(r) {
  return { [COOKIE_ACCESS]: r.cookies[COOKIE_ACCESS].valor, [COOKIE_REFRESH]: r.cookies[COOKIE_REFRESH].valor };
}

async function contar(tabela) {
  const { rows } = await pool.query(`SELECT count(*)::int AS n FROM ${tabela}`);
  return rows[0].n;
}

describe('cadastro (HTTP)', () => {
  let cap;
  let base;

  before(async () => {
    banco = await criarBanco('cadastro_rotas');
    pool = banco.pool;
    cap = capturador();
    base = await montarApp({ cap });
  });

  after(async () => {
    for (const s of servidores.splice(0)) await s.fechar();
    if (banco) await banco.derrubar();
  });

  it('cadastro válido responde 202 com mensagem fixa e envia o link de confirmação', async () => {
    const r = await chamar(base, 'POST', '/api/cadastro', { corpo: cadastroBody({ email: 'ana@doces.test' }) });
    assert.equal(r.status, 202);
    assert.deepEqual(r.json, { mensagem: MENSAGEM_CADASTRO });
    await esperarAte(() => cap.enviados.some((m) => m.to === 'ana@doces.test'));
    const msg = ultimoPara(cap, 'ana@doces.test');
    assert.equal(msg.subject, 'Confirme seu e-mail no La-Doces');
    assert.ok(msg.html.includes(`${APP}/confirmar-email?token=`), 'link não usa APP_URL');
    assert.ok(!r.texto.includes('token'), 'o token não pode aparecer na resposta');
  });

  it('e-mail já cadastrado em outra caixa: nada criado, aviso neutro ao dono, resposta igual à de cadastro novo', async () => {
    const antes = { orgs: await contar('organizations'), users: await contar('users'), tokens: await contar('email_verification_tokens') };
    const duplicado = await chamar(base, 'POST', '/api/cadastro', { corpo: cadastroBody({ email: 'ANA@Doces.TEST', nomeLoja: 'Outra Loja' }) });
    assert.equal(duplicado.status, 202);
    assert.deepEqual(duplicado.json, { mensagem: MENSAGEM_CADASTRO });
    assert.equal(await contar('organizations'), antes.orgs, 'duplicado não pode criar loja');
    assert.equal(await contar('users'), antes.users, 'duplicado não pode criar usuário');
    assert.equal(await contar('email_verification_tokens'), antes.tokens, 'duplicado não pode criar token');

    const novo = await chamar(base, 'POST', '/api/cadastro', { corpo: cadastroBody({ email: 'ana.nova@doces.test', nomeLoja: 'Outra' }) });
    assert.equal(duplicado.status, novo.status);
    assert.equal(duplicado.texto, novo.texto, 'o corpo deve ser idêntico ao de cadastro novo');

    await esperarAte(() => cap.enviados.some((m) => m.subject === 'Tentativa de cadastro no La-Doces'));
    const aviso = cap.enviados.find((m) => m.subject === 'Tentativa de cadastro no La-Doces');
    assert.equal(aviso.to, 'ana@doces.test');
    assert.ok(!aviso.text.includes('Outra Loja'), 'o aviso não pode revelar dados do novo cadastro');
  });

  it('dados inválidos devolvem 400 genérico', async () => {
    const casos = [
      cadastroBody({ senha: 'curta' }),
      cadastroBody({ senha: 'x'.repeat(201) }),
      cadastroBody({ email: 'sem-dominio' }),
      cadastroBody({ nome: '' }),
      cadastroBody({ nomeLoja: 'x'.repeat(121) }),
      ['ana@doces.test'],
    ];
    for (const corpo of casos) {
      const r = await chamar(base, 'POST', '/api/cadastro', { corpo });
      assert.equal(r.status, 400, `esperava 400 para ${JSON.stringify(corpo).slice(0, 60)}`);
      assert.deepEqual(r.json, { error: 'Dados inválidos' });
    }
  });

  it('nome e nome da loja com HTML malicioso chegam escapados ao e-mail', async () => {
    const malicioso = '<img src=x onerror="alert(1)">';
    const r = await chamar(base, 'POST', '/api/cadastro', {
      corpo: cadastroBody({ email: 'xss@doces.test', nome: malicioso, nomeLoja: 'Loja ' + malicioso }),
    });
    assert.equal(r.status, 202);
    await esperarAte(() => cap.enviados.some((m) => m.to === 'xss@doces.test'));
    const msg = ultimoPara(cap, 'xss@doces.test');
    assert.ok(!msg.html.includes('<img'), 'HTML do nome apareceu cru');
    assert.ok(msg.html.includes('&lt;img'));
  });

  it('o log de e-mail guarda o hash do destinatário e nenhum endereço', async () => {
    await esperarAte(async () => (await contar('email_log')) >= 1);
    const { rows } = await pool.query("SELECT * FROM email_log WHERE para_hash = $1", [hashEmail('ana@doces.test')]);
    assert.ok(rows.length >= 1, 'hash do destinatário não foi registrado');
    const { rows: tudo } = await pool.query('SELECT * FROM email_log');
    assert.ok(!JSON.stringify(tudo).includes('@'), 'algum endereço foi gravado no email_log');
    assert.ok(rows.every((r) => r.status === 'enviado'));
  });

  it('limite por IP: depois do máximo, 429 genérico', async () => {
    const restrito = await montarApp({ cap: capturador(), limites: { ...LIMITE_ALTO, cadastroIpMax: 2 } });
    assert.equal((await chamar(restrito, 'POST', '/api/cadastro', { corpo: cadastroBody({ email: 'ip1@doces.test' }) })).status, 202);
    assert.equal((await chamar(restrito, 'POST', '/api/cadastro', { corpo: cadastroBody({ email: 'ip2@doces.test' }) })).status, 202);
    const barrado = await chamar(restrito, 'POST', '/api/cadastro', { corpo: cadastroBody({ email: 'ip3@doces.test' }) });
    assert.equal(barrado.status, 429);
    assert.deepEqual(barrado.json, { error: MENSAGEM_429 });
  });

  it('limite por e-mail: o mesmo e-mail (em outra caixa) estoura, outro e-mail não', async () => {
    const restrito = await montarApp({ cap: capturador(), limites: { ...LIMITE_ALTO, cadastroEmailMax: 1 } });
    assert.equal((await chamar(restrito, 'POST', '/api/cadastro', { corpo: cadastroBody({ email: 'mail@doces.test' }) })).status, 202);
    assert.equal((await chamar(restrito, 'POST', '/api/cadastro', { corpo: cadastroBody({ email: 'MAIL@doces.test', nomeLoja: 'B' }) })).status, 429);
    assert.equal((await chamar(restrito, 'POST', '/api/cadastro', { corpo: cadastroBody({ email: 'outro@doces.test', nomeLoja: 'C' }) })).status, 202);
  });

  it('falha do SMTP não derruba o cadastro: 202, conta criada e log como falhou', async () => {
    const falho = await montarApp({ cap: capturador(true) });
    const r = await chamar(falho, 'POST', '/api/cadastro', { corpo: cadastroBody({ email: 'smtp@doces.test', nomeLoja: 'Loja SMTP' }) });
    assert.equal(r.status, 202);
    assert.deepEqual(r.json, { mensagem: MENSAGEM_CADASTRO });
    const usuario = await pool.query('SELECT id FROM users WHERE lower(email) = $1', ['smtp@doces.test']);
    assert.equal(usuario.rows.length, 1, 'a conta deveria existir mesmo com o e-mail falhando');
    await esperarAte(async () => {
      const { rows } = await pool.query("SELECT erro_resumo FROM email_log WHERE para_hash = $1 AND status = 'falhou'", [hashEmail('smtp@doces.test')]);
      return rows.length >= 1;
    });
    const { rows } = await pool.query("SELECT erro_resumo FROM email_log WHERE para_hash = $1", [hashEmail('smtp@doces.test')]);
    assert.equal(rows[0].erro_resumo, 'ECONNECTION');
  });

  it('erro interno no cadastro: 500 genérico, nada criado e nenhum e-mail enviado', async () => {
    const capErro = capturador();
    const app = await montarApp({
      cap: capErro,
      atribuirPlano: async () => {
        throw new Error('segredo-do-banco na mensagem');
      },
    });
    const antes = { orgs: await contar('organizations'), users: await contar('users') };
    const r = await chamar(app, 'POST', '/api/cadastro', { corpo: cadastroBody({ email: 'erro@doces.test', nomeLoja: 'Loja Erro' }) });
    assert.equal(r.status, 500);
    assert.deepEqual(r.json, { error: 'Erro interno' });
    assert.ok(!r.texto.includes('segredo-do-banco'));
    assert.equal(await contar('organizations'), antes.orgs);
    assert.equal(await contar('users'), antes.users);
    await new Promise((res) => setTimeout(res, 100));
    assert.equal(capErro.enviados.length, 0);
  });

  it('o app real (criarApp) também monta o cadastro: resposta 202', async () => {
    const app = criarApp({ pool, limites: LIMITE_ALTO });
    const servidor = await subir(app);
    servidores.push(servidor);
    const r = await chamar(servidor.base, 'POST', '/api/cadastro', { corpo: cadastroBody({ email: 'real@doces.test', nomeLoja: 'Loja Real' }) });
    assert.equal(r.status, 202);
  });
});

describe('confirmação, reenvio e login (HTTP)', () => {
  let cap;
  let base;

  before(async () => {
    banco = await criarBanco('cadastro_confirma');
    pool = banco.pool;
    cap = capturador();
    base = await montarApp({ cap });
  });

  after(async () => {
    if (banco) await banco.derrubar();
  });

  async function cadastrar(email, nomeLoja) {
    const r = await chamar(base, 'POST', '/api/cadastro', { corpo: cadastroBody({ email, nomeLoja }) });
    assert.equal(r.status, 202);
    await esperarAte(() => cap.enviados.some((m) => m.to === email));
    return tokenDoEmail(ultimoPara(cap, email));
  }

  it('login bloqueado sem confirmação: 403 com a mensagem, só com a senha certa', async () => {
    await cadastrar('bloq@doces.test', 'Loja Bloq');
    const r = await login(base, 'bloq@doces.test');
    assert.equal(r.status, 403);
    assert.deepEqual(r.json, { error: 'Confirme seu e-mail para entrar.' });
    assert.deepEqual(Object.keys(r.cookies), [], 'conta não confirmada não recebe cookie');
  });

  it('senha errada em conta não confirmada responde 401 genérico, não 403', async () => {
    const r = await login(base, 'bloq@doces.test', 'senha-errada-999');
    assert.equal(r.status, 401);
    assert.deepEqual(r.json, { error: 'Credenciais inválidas' });
  });

  it('token válido confirma; login passa a funcionar', async () => {
    const token = await cadastrar('libera@doces.test', 'Loja Libera');
    const r = await chamar(base, 'POST', '/api/cadastro/confirmar', { corpo: { token } });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { mensagem: 'E-mail confirmado. Já pode entrar.' });
    const ok = await login(base, 'libera@doces.test');
    assert.equal(ok.status, 200);
    assert.ok(ok.cookies[COOKIE_ACCESS], 'login liberado deveria emitir cookie');
  });

  it('token usado, inexistente, malformado ou expirado: 400 com a mesma mensagem', async () => {
    const token = await cadastrar('usado@doces.test', 'Loja Usado');
    assert.equal((await chamar(base, 'POST', '/api/cadastro/confirmar', { corpo: { token } })).status, 200);
    const esperado = { error: 'Link inválido ou expirado. Peça um novo e-mail de confirmação.' };
    const usado = await chamar(base, 'POST', '/api/cadastro/confirmar', { corpo: { token } });
    const inexistente = await chamar(base, 'POST', '/api/cadastro/confirmar', { corpo: { token: 'a'.repeat(43) } });
    const malformado = await chamar(base, 'POST', '/api/cadastro/confirmar', { corpo: { token: 123 } });

    const tokenExpirado = await cadastrar('expirado@doces.test', 'Loja Expirado');
    await pool.query(
      "UPDATE email_verification_tokens SET expira_em = now() - interval '1 minute' WHERE user_id = (SELECT id FROM users WHERE email = 'expirado@doces.test')"
    );
    const expirado = await chamar(base, 'POST', '/api/cadastro/confirmar', { corpo: { token: tokenExpirado } });

    for (const r of [usado, inexistente, malformado, expirado]) {
      assert.equal(r.status, 400);
      assert.deepEqual(r.json, esperado);
    }
  });

  it('reenviar: resposta igual para conta inexistente, confirmada ou pendente; só a pendente recebe link', async () => {
    const pendente = 'pend@doces.test';
    await cadastrar(pendente, 'Loja Pend');
    const enviadosAntes = cap.enviados.length;
    const r1 = await chamar(base, 'POST', '/api/cadastro/reenviar', { corpo: { email: 'nao-existe@doces.test' } });
    const r2 = await chamar(base, 'POST', '/api/cadastro/reenviar', { corpo: { email: 'libera@doces.test' } });
    const r3 = await chamar(base, 'POST', '/api/cadastro/reenviar', { corpo: { email: pendente } });
    assert.equal(r1.status, 202);
    assert.equal(r2.status, 202);
    assert.equal(r3.status, 202);
    assert.deepEqual(r1.json, r3.json);
    assert.deepEqual(r2.json, r3.json);
    await esperarAte(() => cap.enviados.length > enviadosAntes);
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(cap.enviados.length, enviadosAntes + 1, 'só a conta pendente deve receber e-mail');
  });

  it('reenviar invalida o link anterior e o novo confirma', async () => {
    const email = 'troca@doces.test';
    const tokenAntigo = await cadastrar(email, 'Loja Troca');
    const enviadosAntes = cap.enviados.length;
    await chamar(base, 'POST', '/api/cadastro/reenviar', { corpo: { email } });
    await esperarAte(() => cap.enviados.length > enviadosAntes);
    const tokenNovo = tokenDoEmail(cap.enviados[cap.enviados.length - 1]);
    assert.equal((await chamar(base, 'POST', '/api/cadastro/confirmar', { corpo: { token: tokenAntigo } })).status, 400);
    assert.equal((await chamar(base, 'POST', '/api/cadastro/confirmar', { corpo: { token: tokenNovo } })).status, 200);
  });

  it('limite de reenvio por e-mail: o segundo pedido seguido vira 429', async () => {
    const restrito = await montarApp({ cap: capturador(), limites: { ...LIMITE_ALTO, reenviarEmailMax: 1 } });
    const r1 = await chamar(restrito, 'POST', '/api/cadastro/reenviar', { corpo: { email: 'lim@doces.test' } });
    const r2 = await chamar(restrito, 'POST', '/api/cadastro/reenviar', { corpo: { email: ' LIM@doces.test ' } });
    assert.equal(r1.status, 202);
    assert.equal(r2.status, 429);
  });
});

describe('recuperação de senha e revogação de sessões (HTTP)', () => {
  let cap;
  let base;
  let donaId;
  let outraId;

  before(async () => {
    banco = await criarBanco('cadastro_senha');
    pool = banco.pool;
    cap = capturador();
    base = await montarApp({ cap });
    const orgA = await criarOrganizacao(pool, { nome: 'Doces A', slug: 'doces-a-senha' });
    const orgB = await criarOrganizacao(pool, { nome: 'Doces B', slug: 'doces-b-senha' });
    donaId = await criarUsuario(pool, { org: orgA, email: 'dona@doces-a.test', papel: 'owner', nome: 'Dona A' });
    outraId = await criarUsuario(pool, { org: orgB, email: 'dona@doces-b.test', papel: 'owner', nome: 'Dona B' });
  });

  after(async () => {
    for (const s of servidores.splice(0)) await s.fechar();
    if (banco) await banco.derrubar();
  });

  async function pedirCodigo(email) {
    const enviadosAntes = cap.enviados.length;
    const r = await chamar(base, 'POST', '/api/cadastro/senha/esqueci', { corpo: { email } });
    assert.equal(r.status, 202);
    await esperarAte(() => cap.enviados.length > enviadosAntes);
    return codigoDoEmail(cap.enviados[cap.enviados.length - 1]);
  }

  it('esqueci responde igual para conta existente e inexistente; só a existente recebe código', async () => {
    const existe = await chamar(base, 'POST', '/api/cadastro/senha/esqueci', { corpo: { email: 'dona@doces-a.test' } });
    const naoExiste = await chamar(base, 'POST', '/api/cadastro/senha/esqueci', { corpo: { email: 'ninguem@doces.test' } });
    assert.equal(existe.status, 202);
    assert.equal(naoExiste.status, 202);
    assert.deepEqual(existe.json, naoExiste.json);
    await esperarAte(() => cap.enviados.some((m) => m.to === 'dona@doces-a.test' && /Código: \d{6}/.test(m.text)));
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(cap.enviados.filter((m) => m.to === 'ninguem@doces.test').length, 0);
  });

  it('o código em claro não aparece no banco (só o HMAC)', async () => {
    const codigo = await pedirCodigo('dona@doces-a.test');
    const { rows } = await pool.query('SELECT * FROM password_reset_codes');
    assert.ok(!JSON.stringify(rows).includes(codigo), 'código em claro no banco');
  });

  it('código errado devolve 400 genérico e 5 erros invalidam o código certo', async () => {
    const codigo = await pedirCodigo('dona@doces-a.test');
    const errado = codigo === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) {
      const r = await chamar(base, 'POST', '/api/cadastro/senha/redefinir', { corpo: { email: 'dona@doces-a.test', codigo: errado, novaSenha: NOVA_SENHA } });
      assert.equal(r.status, 400);
      assert.deepEqual(r.json, { error: 'Código inválido ou expirado.' });
    }
    const certo = await chamar(base, 'POST', '/api/cadastro/senha/redefinir', { corpo: { email: 'dona@doces-a.test', codigo, novaSenha: NOVA_SENHA } });
    assert.equal(certo.status, 400, 'o código não pode ser usado depois de 5 erros');
  });

  it('código expirado não redefine', async () => {
    const codigo = await pedirCodigo('dona@doces-a.test');
    await pool.query("UPDATE password_reset_codes SET expira_em = now() - interval '1 minute' WHERE user_id = $1 AND usado_em IS NULL", [donaId]);
    const r = await chamar(base, 'POST', '/api/cadastro/senha/redefinir', { corpo: { email: 'dona@doces-a.test', codigo, novaSenha: NOVA_SENHA } });
    assert.equal(r.status, 400);
  });

  it('dados inválidos no redefinir devolvem 400 "Dados inválidos" antes de tocar no código', async () => {
    const corpos = [
      { email: 'dona@doces-a.test', codigo: '12345', novaSenha: NOVA_SENHA },
      { email: 'dona@doces-a.test', codigo: '123456', novaSenha: 'curta' },
      { email: 'nao-e-email', codigo: '123456', novaSenha: NOVA_SENHA },
    ];
    for (const corpo of corpos) {
      const r = await chamar(base, 'POST', '/api/cadastro/senha/redefinir', { corpo });
      assert.equal(r.status, 400);
      assert.deepEqual(r.json, { error: 'Dados inválidos' });
    }
  });

  it('redefinir com código certo troca a senha, usa o código uma vez e avisa por e-mail', async () => {
    const codigo = await pedirCodigo('dona@doces-a.test');
    const r = await chamar(base, 'POST', '/api/cadastro/senha/redefinir', { corpo: { email: 'dona@doces-a.test', codigo, novaSenha: NOVA_SENHA } });
    assert.equal(r.status, 200);
    const de_novo = await chamar(base, 'POST', '/api/cadastro/senha/redefinir', { corpo: { email: 'dona@doces-a.test', codigo, novaSenha: 'Outra-senha-2026' } });
    assert.equal(de_novo.status, 400, 'código usado não pode ser reaproveitado');
    await esperarAte(() => cap.enviados.some((m) => m.subject === 'Sua senha do La-Doces foi alterada'));
  });

  it('login com a senha antiga falha; com a nova funciona depois da virada do segundo', async () => {
    await aguardarProximoSegundo();
    assert.equal((await login(base, 'dona@doces-a.test', SENHA)).status, 401);
    const ok = await login(base, 'dona@doces-a.test', NOVA_SENHA);
    assert.equal(ok.status, 200);
  });

  it('redefinir revoga as sessões antigas IMEDIATAMENTE: access e refresh anteriores não valem', async () => {
    const antes = await login(base, 'dona@doces-a.test', NOVA_SENHA);
    assert.equal(antes.status, 200);
    const velhos = cookiesDe(antes);
    assert.equal((await chamar(base, 'GET', '/api/auth/session', { cookies: { [COOKIE_ACCESS]: velhos[COOKIE_ACCESS] } })).status, 200);

    const codigo = await pedirCodigo('dona@doces-a.test');
    const reset = await chamar(base, 'POST', '/api/cadastro/senha/redefinir', { corpo: { email: 'dona@doces-a.test', codigo, novaSenha: 'Terceira-senha-2026' } });
    assert.equal(reset.status, 200);

    const sessao = await chamar(base, 'GET', '/api/auth/session', { cookies: { [COOKIE_ACCESS]: velhos[COOKIE_ACCESS] } });
    assert.equal(sessao.status, 401, 'access antigo ainda vale após a redefinição');
    const refresh = await chamar(base, 'POST', '/api/auth/refresh', { cookies: { [COOKIE_REFRESH]: velhos[COOKIE_REFRESH] } });
    assert.equal(refresh.status, 401, 'refresh antigo ainda vale após a redefinição');

    // Controle: sessão nova (depois da virada do segundo) renova normalmente.
    await aguardarProximoSegundo();
    const nova = await login(base, 'dona@doces-a.test', 'Terceira-senha-2026');
    assert.equal(nova.status, 200);
    const renovada = await chamar(base, 'POST', '/api/auth/refresh', { cookies: { [COOKIE_REFRESH]: cookiesDe(nova)[COOKIE_REFRESH] } });
    assert.equal(renovada.status, 200, 'refresh de sessão nova deveria funcionar');
  });

  it('a revogação não atinge outra conta: a sessão da outra loja continua válida', async () => {
    const outra = await login(base, 'dona@doces-b.test');
    assert.equal(outra.status, 200);
    const codigo = await pedirCodigo('dona@doces-a.test');
    await chamar(base, 'POST', '/api/cadastro/senha/redefinir', { corpo: { email: 'dona@doces-a.test', codigo, novaSenha: 'Quarta-senha-2026' } });
    const sessao = await chamar(base, 'GET', '/api/auth/session', { cookies: { [COOKIE_ACCESS]: cookiesDe(outra)[COOKIE_ACCESS] } });
    assert.equal(sessao.status, 200, 'outra loja foi afetada pela redefinição');
    assert.equal(sessao.json.user.id, Number(outraId));
  });

  it('limite por e-mail no redefinir: depois do máximo, 429', async () => {
    const restrito = await montarApp({ cap: capturador(), limites: { ...LIMITE_ALTO, redefinirEmailMax: 2 } });
    const corpo = { email: 'dona@doces-b.test', codigo: '000001', novaSenha: NOVA_SENHA };
    assert.equal((await chamar(restrito, 'POST', '/api/cadastro/senha/redefinir', { corpo })).status, 400);
    assert.equal((await chamar(restrito, 'POST', '/api/cadastro/senha/redefinir', { corpo })).status, 400);
    const barrado = await chamar(restrito, 'POST', '/api/cadastro/senha/redefinir', { corpo });
    assert.equal(barrado.status, 429);
  });

  it('limite por e-mail no esqueci: o segundo pedido seguido vira 429', async () => {
    const restrito = await montarApp({ cap: capturador(), limites: { ...LIMITE_ALTO, esqueciEmailMax: 1 } });
    assert.equal((await chamar(restrito, 'POST', '/api/cadastro/senha/esqueci', { corpo: { email: 'x@doces.test' } })).status, 202);
    assert.equal((await chamar(restrito, 'POST', '/api/cadastro/senha/esqueci', { corpo: { email: 'x@doces.test' } })).status, 429);
  });

  it('falha de SMTP no esqueci não derruba a resposta', async () => {
    const falho = await montarApp({ cap: capturador(true) });
    const r = await chamar(falho, 'POST', '/api/cadastro/senha/esqueci', { corpo: { email: 'dona@doces-a.test' } });
    assert.equal(r.status, 202);
    await esperarAte(async () => {
      const { rows } = await pool.query("SELECT 1 FROM email_log WHERE para_hash = $1 AND template = 'redefinicao_senha' AND status = 'falhou'", [hashEmail('dona@doces-a.test')]);
      return rows.length >= 1;
    });
  });
});
