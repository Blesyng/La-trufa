'use strict';
/**
 * Serviço de e-mail: envio com transporte injetado, falha que não derruba, descarte silencioso
 * fora de produção, e log sem endereço em claro (gravado num Postgres descartável).
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { criarServicoEmail, configurarEmailDoAmbiente, registrarNoBanco, hashEmail } = require('./index');
const { criarBanco } = require('../../tests/tenant/ambiente');

const APP = 'https://app.exemplo.test';
const DESTINO = 'Lojista.Teste@Exemplo.test';
const SILENCIO_LOG = { warn() {}, error() {}, info() {} };

function transportCapturador() {
  const enviados = [];
  return {
    enviados,
    transport: {
      async sendMail(mensagem) {
        enviados.push(mensagem);
        return { messageId: 'teste' };
      },
    },
  };
}

function transportQueFalha() {
  return {
    async sendMail() {
      const erro = new Error(`Recipient rejected: ${DESTINO}`);
      erro.code = 'EENVELOPE';
      throw erro;
    },
  };
}

describe('serviço de e-mail (sem banco)', () => {
  it('envia com from, destinatário e corpo, e devolve enviado', async () => {
    const cap = transportCapturador();
    const servico = criarServicoEmail({ transport: cap.transport, from: 'La-Doces <nao-responda@exemplo.test>', appUrl: APP, log: SILENCIO_LOG });
    const r = await servico.enviar({ para: DESTINO, template: 'senha_alterada', dados: { nome: 'Ana' } });
    assert.equal(r.status, 'enviado');
    assert.equal(cap.enviados.length, 1);
    const [msg] = cap.enviados;
    assert.equal(msg.from, 'La-Doces <nao-responda@exemplo.test>');
    assert.equal(msg.to, DESTINO.trim());
    assert.ok(msg.subject.length > 0);
    assert.ok(msg.html.includes(`${APP}/entrar`));
  });

  it('falha do transporte não lança: devolve falhou com código curto, sem o endereço', async () => {
    const logs = [];
    const log = { warn: (m, meta) => logs.push([m, meta]), error: (m, meta) => logs.push([m, meta]), info() {} };
    const servico = criarServicoEmail({ transport: transportQueFalha(), from: 'x@exemplo.test', appUrl: APP, log });
    const r = await servico.enviar({ para: DESTINO, template: 'confirmacao_email', dados: { nome: 'Ana', token: 't'.repeat(30) } });
    assert.equal(r.status, 'falhou');
    assert.equal(r.erroResumo, 'EENVELOPE');
    const textoDosLogs = JSON.stringify(logs);
    assert.ok(!textoDosLogs.includes('Lojista.Teste'), 'endereço apareceu no log');
    assert.ok(!textoDosLogs.includes('exemplo.test'), 'domínio do destinatário apareceu no log');
    assert.ok(!textoDosLogs.includes('t'.repeat(30)), 'token apareceu no log');
  });

  it('sem transporte fora de produção: descarta sem imprimir nada', async () => {
    const anterior = process.env.NODE_ENV;
    process.env.NODE_ENV = 'development';
    const impressos = [];
    const original = { log: console.log, warn: console.warn, error: console.error, info: console.info, out: process.stdout.write };
    console.log = (...a) => impressos.push(a);
    console.warn = (...a) => impressos.push(a);
    console.error = (...a) => impressos.push(a);
    console.info = (...a) => impressos.push(a);
    process.stdout.write = (...a) => { impressos.push(a); return true; };
    try {
      const servico = criarServicoEmail({ transport: null, appUrl: APP, from: 'x@exemplo.test', log: SILENCIO_LOG });
      const r = await servico.enviar({ para: DESTINO, template: 'confirmacao_email', dados: { nome: 'Ana', token: 'segredo-do-link-123456789' } });
      assert.equal(r.status, 'descartado');
    } finally {
      console.log = original.log;
      console.warn = original.warn;
      console.error = original.error;
      console.info = original.info;
      process.stdout.write = original.out;
      process.env.NODE_ENV = anterior;
    }
    assert.equal(impressos.length, 0, `saída indevida no console: ${JSON.stringify(impressos).slice(0, 200)}`);
  });

  it('sem transporte em produção: registra falhou (SMTP não configurado)', async () => {
    const servico = criarServicoEmail({ transport: null, appUrl: APP, from: 'x@exemplo.test', log: SILENCIO_LOG, producao: true });
    const r = await servico.enviar({ para: DESTINO, template: 'senha_alterada', dados: { nome: 'Ana' } });
    assert.deepEqual(r, { status: 'falhou', erroResumo: 'SMTP_NAO_CONFIGURADO' });
  });

  it('sem APP_URL não envia nada e registra falhou', async () => {
    const cap = transportCapturador();
    const servico = criarServicoEmail({ transport: cap.transport, from: 'x@exemplo.test', appUrl: null, log: SILENCIO_LOG });
    const r = await servico.enviar({ para: DESTINO, template: 'senha_alterada', dados: { nome: 'Ana' } });
    assert.equal(r.status, 'falhou');
    assert.equal(r.erroResumo, 'APP_URL_AUSENTE');
    assert.equal(cap.enviados.length, 0);
  });

  it('template desconhecido e destinatário vazio são erros de programação', async () => {
    const servico = criarServicoEmail({ appUrl: APP, log: SILENCIO_LOG });
    await assert.rejects(servico.enviar({ para: DESTINO, template: 'inventado' }), TypeError);
    await assert.rejects(servico.enviar({ para: '  ', template: 'senha_alterada' }), TypeError);
  });

  it('o registro recebe o hash do e-mail normalizado e nunca o endereço', async () => {
    const gravados = [];
    const servico = criarServicoEmail({
      transport: transportCapturador().transport,
      from: 'x@exemplo.test',
      appUrl: APP,
      log: SILENCIO_LOG,
      registrar: async (c) => gravados.push(c),
    });
    await servico.enviar({ para: DESTINO, template: 'senha_alterada', dados: { nome: 'Ana' }, organizationId: 7 });
    assert.equal(gravados.length, 1);
    assert.equal(gravados[0].paraHash, crypto.createHash('sha256').update('lojista.teste@exemplo.test').digest('hex'));
    assert.equal(gravados[0].organizationId, 7);
    assert.ok(!JSON.stringify(gravados).includes('Lojista'), 'endereço em claro no registro');
  });

  it('hashEmail ignora caixa e espaços nas bordas', () => {
    assert.equal(hashEmail('  A@X.test '), hashEmail('a@x.test'));
    assert.notEqual(hashEmail('a@x.test'), hashEmail('b@x.test'));
  });

  it('configurarEmailDoAmbiente sem SMTP devolve transporte nulo; porta inválida falha sem expor a senha', () => {
    const semSmtp = configurarEmailDoAmbiente({ APP_URL: APP });
    assert.equal(semSmtp.transport, null);
    assert.equal(semSmtp.appUrl, APP);
    assert.throws(
      () => configurarEmailDoAmbiente({ SMTP_HOST: 'smtp.exemplo.test', SMTP_PORT: 'abc', SMTP_PASS: 'senha-secreta-999' }),
      (erro) => /SMTP_PORT/.test(erro.message) && !erro.message.includes('senha-secreta-999')
    );
  });
});

describe('serviço de e-mail: registro no Postgres', () => {
  let banco;

  before(async () => {
    banco = await criarBanco('email_log');
    await banco.pool.query(
      "INSERT INTO organizations (nome, slug) VALUES ('Doces E', 'doces-e')"
    );
  });

  after(async () => {
    if (banco) await banco.derrubar();
  });

  it('email_log grava status e hash, sem o endereço em nenhuma coluna', async () => {
    const servico = criarServicoEmail({
      transport: transportQueFalha(),
      from: 'x@exemplo.test',
      appUrl: APP,
      log: SILENCIO_LOG,
      registrar: registrarNoBanco(banco.pool),
    });
    const r = await servico.enviar({ para: DESTINO, template: 'redefinicao_senha', dados: { nome: 'Ana', codigo: '111222' }, organizationId: 1 });
    assert.equal(r.status, 'falhou');

    const { rows } = await banco.pool.query('SELECT * FROM email_log');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].para_hash, hashEmail(DESTINO));
    assert.equal(rows[0].status, 'falhou');
    assert.equal(rows[0].erro_resumo, 'EENVELOPE');
    const despejo = JSON.stringify(rows);
    assert.ok(!despejo.includes('Lojista'), 'endereço em claro no email_log');
    assert.ok(!despejo.includes('@'), 'algum "@" foi gravado no email_log');
  });

  it('a tabela recusa status fora de enviado, falhou e descartado', async () => {
    await assert.rejects(
      banco.pool.query("INSERT INTO email_log (para_hash, template, status) VALUES ('h', 't', 'pendente')"),
      /check|violates/i
    );
  });
});
