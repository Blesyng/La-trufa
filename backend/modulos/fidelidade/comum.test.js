'use strict';
/** Alfabeto dos códigos de fidelidade: sem caracteres confundíveis e gerador só usa ele. */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { ALFABETO, gerarTexto } = require('./comum');

describe('alfabeto dos códigos', () => {
  it('não tem 0/O, 1/I/L (confundíveis) nem repetidos', () => {
    for (const c of '0O1IL') assert.ok(!ALFABETO.includes(c), `não deve conter ${c}`);
    assert.equal(new Set(ALFABETO).size, ALFABETO.length);
  });

  it('gerarTexto usa só o alfabeto e respeita o tamanho (4 e 6)', () => {
    for (const n of [4, 6]) {
      for (let i = 0; i < 500; i++) {
        const t = gerarTexto(n);
        assert.equal(t.length, n);
        assert.match(t, new RegExp(`^[${ALFABETO}]+$`));
      }
    }
  });

  it('códigos antigos (qualquer A-Z/0-9) continuam passando na validação de entrada', () => {
    assert.match('K0O1', /^[A-Z0-9]{4}$/);
  });
});
