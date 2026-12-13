'use strict';
/** Testes HTTP de /api/mensagens: padrões, criar/editar/excluir, validação e isolamento entre lojas. */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { criarApp } = require('../../index');
const { emitirAccess } = require('../../utils/tokens');
const { LIMITE_ALTO, criarBanco, subir, chamar, criarOrganizacao, criarUsuario } = require('../../tests/tenant/ambiente');

let banco;
let base;
let fechar;
const cookies = {};

const pedir = (quem, metodo, caminho, corpo) => chamar(base, metodo, `/api/mensagens${caminho}`, { cookies: cookies[quem], corpo });

describe('modelos de mensagem: /api/mensagens', () => {
  before(async () => {
    banco = await criarBanco('mensagens');
    for (const loja of ['a', 'b']) {
      const org = await criarOrganizacao(banco.pool, { nome: `Loja ${loja}`, slug: `loja-msg-${loja}` });
      const id = await criarUsuario(banco.pool, { org, email: `dona@msg-${loja}.test`, papel: 'owner', nome: 'Dona' });
      cookies[loja] = { ladoces_access: emitirAccess({ id }) };
    }
    ({ base, fechar } = await subir(criarApp({ pool: banco.pool, limites: LIMITE_ALTO })));
  });

  after(async () => {
    if (fechar) await fechar();
    if (banco) await banco.derrubar();
  });

  it('a primeira abertura cria os dois modelos padrão, sem duplicar', async () => {
    const [r1, r2] = await Promise.all([pedir('a', 'GET', ''), pedir('a', 'GET', '')]);
    assert.equal(r1.status, 200, r1.texto);
    assert.deepEqual(r2.json.items.map((m) => m.titulo), ['Esqueceu o dindin', 'Nova promoção']);
  });

  it('cria, edita e exclui', async () => {
    const novo = await pedir('a', 'POST', '', { titulo: ' Natal ', texto: 'Oi, {nome}!' });
    assert.equal(novo.status, 201, novo.texto);
    assert.equal(novo.json.titulo, 'Natal');
    const editado = await pedir('a', 'PATCH', `/${novo.json.id}`, { titulo: 'Natal', texto: 'Boas festas' });
    assert.equal(editado.json.texto, 'Boas festas');
    assert.equal((await pedir('a', 'DELETE', `/${novo.json.id}`)).status, 204);
    assert.equal((await pedir('a', 'DELETE', `/${novo.json.id}`)).status, 404);
  });

  it('título ou texto vazio responde 400', async () => {
    assert.equal((await pedir('a', 'POST', '', { titulo: '', texto: 'x' })).status, 400);
    assert.equal((await pedir('a', 'POST', '', { titulo: 'x', texto: '  ' })).status, 400);
  });

  it('outra loja não edita nem exclui', async () => {
    const { json } = await pedir('a', 'GET', '');
    const id = json.items[0].id;
    assert.equal((await pedir('b', 'PATCH', `/${id}`, { titulo: 'x', texto: 'y' })).status, 404);
    assert.equal((await pedir('b', 'DELETE', `/${id}`)).status, 404);
  });

  it('sem login responde 401', async () => {
    assert.equal((await chamar(base, 'GET', '/api/mensagens', {})).status, 401);
  });
});
