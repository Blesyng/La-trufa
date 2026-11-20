'use strict';
/**
 * Templates de e-mail: escape de HTML, versão texto, uso de APP_URL e rejeição de entradas ruins.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { TEMPLATES, escaparHtml, montarMensagem, normalizarAppUrl } = require('./templates');

const APP = 'https://app.exemplo.test';
const MALICIOSO = '<img src=x onerror="alert(1)">';

describe('templates de e-mail', () => {
  it('escapa os caracteres perigosos do HTML', () => {
    assert.equal(escaparHtml(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
  });

  it('escapa o nome do usuário no HTML e mantém o texto puro na versão texto', () => {
    const msg = montarMensagem('confirmacao_email', { nome: MALICIOSO, token: 'abc' }, { appUrl: APP });
    assert.ok(!msg.html.includes('<img'), 'tag do nome apareceu crua no HTML');
    assert.ok(!msg.html.includes('onerror="'), 'atributo perigoso apareceu cru no HTML');
    assert.ok(msg.html.includes('&lt;img'), 'nome não foi escapado');
    assert.ok(msg.text.includes('<img'), 'a versão texto deve trazer o nome sem escape');
  });

  it('o nome não quebra o texto em linhas novas forjadas', () => {
    const msg = montarMensagem('senha_alterada', { nome: 'Ana\r\nBcc: alguem@x.test' }, { appUrl: APP });
    assert.ok(!msg.text.includes('\nBcc:'), 'quebra de linha do nome entrou no corpo');
  });

  it('todo template tem assunto fixo, versão texto e HTML', () => {
    const dados = { nome: 'Ana', token: 'tok_123456789012345678', codigo: '123456' };
    for (const template of TEMPLATES) {
      const msg = montarMensagem(template, dados, { appUrl: APP });
      assert.ok(msg.assunto.length > 5, `${template} sem assunto`);
      assert.ok(msg.text.length > 20, `${template} sem texto`);
      assert.ok(msg.html.includes('<!doctype html>'), `${template} sem HTML`);
      assert.ok(!/<[a-z]/i.test(msg.text), `${template} vazou tag na versão texto`);
    }
  });

  it('o link de confirmação usa APP_URL e o token codificado', () => {
    const msg = montarMensagem('confirmacao_email', { nome: 'Ana', token: 'a+b/c=' }, { appUrl: `${APP}/` });
    assert.ok(msg.text.includes(`${APP}/confirmar-email?token=a%2Bb%2Fc%3D`));
    assert.ok(msg.html.includes(`href="${APP}/confirmar-email?token=a%2Bb%2Fc%3D"`));
  });

  it('código de redefinição aparece nas duas versões e o link de redefinição usa APP_URL', () => {
    const msg = montarMensagem('redefinicao_senha', { nome: 'Ana', codigo: '042917' }, { appUrl: APP });
    assert.ok(msg.text.includes('042917'));
    assert.ok(msg.html.includes('042917'));
    assert.ok(msg.text.includes(`${APP}/redefinir-senha`));
  });

  it('template desconhecido e APP_URL inválida são recusados', () => {
    assert.throws(() => montarMensagem('nao_existe', {}, { appUrl: APP }), TypeError);
    assert.throws(() => montarMensagem('senha_alterada', {}, { appUrl: undefined }), /APP_URL inválida/);
    assert.throws(() => montarMensagem('senha_alterada', {}, { appUrl: 'javascript:alert(1)' }), /http/);
  });

  it('normalizarAppUrl remove a barra final e aceita só http e https', () => {
    assert.equal(normalizarAppUrl('https://x.test///'), 'https://x.test');
    assert.throws(() => normalizarAppUrl('ftp://x.test'), /http/);
    assert.throws(() => normalizarAppUrl('nao-e-url'), /APP_URL inválida/);
  });
});
