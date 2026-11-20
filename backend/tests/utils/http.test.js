const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { serverError, regraDeNegocio, responderErro } = require('../../utils/http.js');

// Resposta falsa que guarda status e corpo para conferência.
function criarRes() {
  return {
    statusCode: null,
    corpo: null,
    status(codigo) { this.statusCode = codigo; return this; },
    json(corpo) { this.corpo = corpo; return this; },
  };
}

describe('regraDeNegocio', () => {
  test('cria erro com status 400 por padrão e marca como regra de negócio', () => {
    const err = regraDeNegocio('Saldo insuficiente');
    assert.ok(err instanceof Error);
    assert.equal(err.message, 'Saldo insuficiente');
    assert.equal(err.status, 400);
    assert.equal(err.isRegraDeNegocio, true);
  });

  test('aceita status explícito na ordem (mensagem, status)', () => {
    const err = regraDeNegocio('Não encontrado', 404);
    assert.equal(err.status, 404);
  });
});

describe('responderErro', () => {
  test('erro de regra de negócio devolve o motivo real com o status dele', () => {
    const res = criarRes();
    responderErro(res, regraDeNegocio('Peça indisponível', 409));
    assert.equal(res.statusCode, 409);
    assert.deepEqual(res.corpo, { error: 'Peça indisponível' });
  });

  test('erro comum vira 500 genérico sem vazar a mensagem interna', () => {
    const res = criarRes();
    responderErro(res, new Error('connection refused em 10.0.0.5:5432'));
    assert.equal(res.statusCode, 500);
    assert.deepEqual(res.corpo, { error: 'Erro interno do servidor.' });
  });

  test('erro sem objeto (undefined) também vira 500', () => {
    const res = criarRes();
    responderErro(res, undefined);
    assert.equal(res.statusCode, 500);
  });
});

describe('serverError', () => {
  test('responde 500 com mensagem padrão', () => {
    const res = criarRes();
    serverError(res, new Error('boom'));
    assert.equal(res.statusCode, 500);
    assert.deepEqual(res.corpo, { error: 'Erro interno do servidor.' });
  });

  test('aceita mensagem personalizada', () => {
    const res = criarRes();
    serverError(res, new Error('boom'), 'Falha ao salvar.');
    assert.deepEqual(res.corpo, { error: 'Falha ao salvar.' });
  });
});
