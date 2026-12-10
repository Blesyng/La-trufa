'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const c = require('./calculo');

describe('calculo dos relatórios (puro)', () => {
  it('divArredonda: meio para longe do zero', () => {
    assert.equal(c.divArredonda(443, 2), 222);
    assert.equal(c.divArredonda(-443, 2), -222);
    assert.equal(c.divArredonda(1, 3), 0);
    assert.equal(c.divArredonda(2, 3), 1);
    assert.equal(c.divArredonda(5, 0), 0);
  });

  it('porBp: percentual em pontos-base', () => {
    assert.equal(c.porBp(1600, 3120), 499);
    assert.equal(c.porBp(900, 3120), 281);
    assert.equal(c.porBp(1200, 300), 36);
  });

  it('ratear nunca perde nem cria centavo', () => {
    for (const [total, pesos] of [[100, [1, 1, 1]], [7, [3, 3]], [0, [5, 5]], [99, [0, 0, 0]], [-5, [2, 1]]]) {
      const partes = c.ratear(total, pesos);
      assert.equal(partes.reduce((a, b) => a + b, 0), total, JSON.stringify([total, pesos]));
    }
    assert.deepEqual(c.ratear(100, [1, 1, 1]), [34, 33, 33]);
  });

  it('mensalidadeDoPeriodo é proporcional aos dias de cada mês', () => {
    assert.equal(c.mensalidadeDoPeriodo(3000, '2026-04-01', '2026-04-30'), 3000);
    assert.equal(c.mensalidadeDoPeriodo(3000, '2026-04-01', '2026-04-15'), 1500);
    assert.equal(c.mensalidadeDoPeriodo(3100, '2026-03-16', '2026-04-15'), 1600 + 1550);
    assert.equal(c.mensalidadeDoPeriodo(0, '2026-04-01', '2026-04-30'), 0);
  });

  it('meses: limites, validação e série', () => {
    assert.deepEqual(c.limitesDoMes('2028-02'), { de: '2028-02-01', ate: '2028-02-29' });
    assert.deepEqual(c.ultimosMeses('2026-02', 4), ['2025-11', '2025-12', '2026-01', '2026-02']);
    assert.equal(c.diaValido('2026-02-29'), false);
    assert.equal(c.mesValido('2026-00'), false);
  });

  it('canal 99 com cartão e WhatsApp com Pix: só cartão paga taxa de pagamento', () => {
    const cfg = c.configDe({ taxa_pagamento_bp: 300, entrega_propria_centavos: 500, comissao_99_bp: 2000 });
    const itens = [{ nome: 'A', quantidade: 1, total_centavos: 1000, custo_total_centavos: 100 }];
    const g = c.calcularCanais([
      { canal: 'whatsapp', total_centavos: 1000, custo_total_centavos: 100, cartao_centavos: 0, itens },
      { canal: 'whatsapp', total_centavos: 1000, custo_total_centavos: 100, cartao_centavos: 1000, itens },
      { canal: '99food', total_centavos: 1000, custo_total_centavos: 100, cartao_centavos: 1000, itens },
    ], cfg, { mensalidade99Centavos: 0 });
    assert.equal(g.whatsapp.taxa_cartao_centavos, 30);
    assert.equal(g.whatsapp.entrega_propria_centavos, 1000);
    assert.equal(g['99food'].taxa_cartao_centavos, 0);
    assert.equal(g['99food'].comissao_99_centavos, 200);
  });
});

describe('ehCompraDeInsumo', () => {
  it('ingrediente/embalagem sim; utensílio e outros não', () => {
    const { ehCompraDeInsumo } = require('./calculo');
    for (const c of ['Insumos', ' ingredientes ', 'EMBALAGEM']) assert.equal(ehCompraDeInsumo(c), true, c);
    for (const c of ['Utensílios', 'utensilios', 'Aluguel', null, '']) assert.equal(ehCompraDeInsumo(c), false, String(c));
  });
});
