'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { semMarkdown } = require('./servico');
const { chamarGemini } = require('./gemini');
const { aplicarAjuste } = require('./lote');

describe('Trufinha: texto e chamada ao Gemini', () => {
  it('tira o markdown que o modelo manda mesmo pedindo texto simples', () => {
    assert.equal(semMarkdown('O **Leite integral** custa __R$ 6,80__.'), 'O Leite integral custa R$ 6,80.');
    assert.equal(semMarkdown('## Resumo\n* um\n- dois'), 'Resumo\n• um\n• dois');
    assert.equal(semMarkdown('preço *novo* hoje'), 'preço novo hoje');
    assert.equal(semMarkdown('3 * 4 = 12'), '3 * 4 = 12');
  });

  const resposta = (status, corpo = {}) => ({ ok: status === 200, status, json: async () => corpo });

  it('repete em falha passageira (503) e devolve a segunda resposta', async () => {
    const chamadas = [];
    const fetchImpl = async () => { chamadas.push(1); return chamadas.length === 1 ? resposta(503) : resposta(200, { ok: true }); };
    const r = await chamarGemini({ apiKey: 'k', modelo: 'm', fetchImpl, corpo: {}, esperaMs: 0 });
    assert.deepEqual(r, { ok: true });
    assert.equal(chamadas.length, 2);
  });

  it('não repete erro de pedido (400) e para depois da terceira falha passageira', async () => {
    let n = 0;
    await assert.rejects(chamarGemini({ apiKey: 'k', modelo: 'm', fetchImpl: async () => { n++; return resposta(400); }, corpo: {}, esperaMs: 0 }), (e) => e.statusHttp === 400);
    assert.equal(n, 1);
    n = 0;
    await assert.rejects(chamarGemini({ apiKey: 'k', modelo: 'm', fetchImpl: async () => { n++; return resposta(429); }, corpo: {}, esperaMs: 0 }), (e) => e.statusHttp === 429);
    assert.equal(n, 3);
  });

  it('cota do dia não repete; sem tempo no prazo também não', async () => {
    let n = 0;
    const diaria = { error: { details: [{ violations: [{ quotaId: 'RequestsPerDay' }] }] } };
    await assert.rejects(chamarGemini({ apiKey: 'k', modelo: 'm', fetchImpl: async () => { n++; return resposta(429, diaria); }, corpo: {}, esperaMs: 0 }));
    assert.equal(n, 1);
    n = 0;
    await assert.rejects(chamarGemini({ apiKey: 'k', modelo: 'm', fetchImpl: async () => { n++; return resposta(503); }, corpo: {}, prazo: Date.now() + 3000 }));
    assert.equal(n, 1);
  });

  it('conta do ajuste em centavos inteiros', () => {
    assert.equal(aplicarAjuste(755, { percentual: 10 }), 831);
    assert.equal(aplicarAjuste(800, { percentual: 12.5, arredondar_para_centavos: 50 }), 900);
    assert.equal(aplicarAjuste(800, { somar_centavos: -50 }), 750);
    assert.throws(() => aplicarAjuste(100, { somar_centavos: -100 }), /zero ou negativo/);
    assert.throws(() => aplicarAjuste(100, {}), /Ajuste vazio/);
  });
});
