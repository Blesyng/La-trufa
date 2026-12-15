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
      { canal: 'whatsapp', tipo_entrega: 'entrega', total_centavos: 1000, custo_total_centavos: 100, cartao_centavos: 0, itens },
      { canal: 'whatsapp', tipo_entrega: 'entrega', total_centavos: 1000, custo_total_centavos: 100, cartao_centavos: 1000, itens },
      { canal: '99food', total_centavos: 1000, custo_total_centavos: 100, cartao_centavos: 1000, itens },
    ], cfg, { mensalidade99Centavos: 0 });
    assert.equal(g.whatsapp.taxa_cartao_centavos, 30);
    assert.equal(g.whatsapp.entrega_propria_centavos, 1000);
    assert.equal(g['99food'].taxa_cartao_centavos, 0);
    assert.equal(g['99food'].comissao_99_centavos, 200);
  });
});

describe('balcão e lucro do mês (puro)', () => {
  const cfg = c.configDe({ taxa_pagamento_bp: 300, entrega_propria_centavos: 500, comissao_99_bp: 2000 });
  const itens = [{ nome: 'A', quantidade: 1, total_centavos: 1000, custo_total_centavos: 100 }];
  const ped = (canal, cartao) => ({ canal, tipo_entrega: 'entrega', total_centavos: 1000, custo_total_centavos: 100, cartao_centavos: cartao, itens });

  it('balcão e loja formam o canal Balcão: sem entrega própria nem taxa da 99; cartão 3% como as vendas diretas', () => {
    const g = c.calcularCanais([ped('balcao', 1000), ped('loja', 0), ped('whatsapp', 0), ped('ifood', 0)], cfg, { mensalidade99Centavos: 0 });
    assert.equal(g.balcao.pedidos, 2);
    assert.equal(g.balcao.taxa_cartao_centavos, 30);
    assert.equal(g.balcao.entrega_propria_centavos, 0);
    assert.equal(g.balcao.taxas_99_centavos, 0);
    assert.equal(g.balcao.lucro_liquido_centavos, 2000 - 200 - 30);
    assert.equal(g.whatsapp.entrega_propria_centavos, 500);
    assert.equal(g.outros.pedidos, 1);
  });

  it('vendasDiretas soma WhatsApp + Balcão (950 + 900 = 1850 em 2 un. => 925 por un.)', () => {
    const g = c.calcularCanais([ped('balcao', 0), ped('whatsapp', 0)], cfg, { mensalidade99Centavos: 0 });
    // balcão: 1000 - 100 = 900; whatsapp: 1000 - 100 - 500 = 400 => 1300 em 2 un. = 650
    assert.deepEqual(c.vendasDiretas(g), { unidades: 2, lucro_liquido_centavos: 1300, lucro_por_unidade_centavos: 650 });
  });

  it('resumoDoMes: utensílios e contas descontam; ingredientes só informam', () => {
    const total = {
      pedidos: 2, faturamento_centavos: 10000, custo_producao_centavos: 3000, taxas_99_centavos: 0,
      taxa_cartao_centavos: 100, entrega_propria_centavos: 500, mensalidade_99_centavos: 0, horas_minutos: 60,
    };
    const r = c.resumoDoMes(total, { ingredientes: 2000, utensilios: 500, contas: 300 });
    assert.equal(r.taxas_centavos, 600);
    assert.equal(r.gastos_extras_centavos, 800);
    assert.equal(r.custos_centavos, 3000 + 600 + 800);
    assert.equal(r.lucro_centavos, 10000 - 4400); // 5600
    assert.equal(r.compras_insumos_centavos, 2000);
  });
});

describe('ehCompraDeInsumo', () => {
  it('ingrediente/embalagem sim; utensílio e outros não', () => {
    const { ehCompraDeInsumo } = require('./calculo');
    for (const c of ['Insumos', ' ingredientes ', 'EMBALAGEM']) assert.equal(ehCompraDeInsumo(c), true, c);
    for (const c of ['Utensílios', 'utensilios', 'Aluguel', null, '']) assert.equal(ehCompraDeInsumo(c), false, String(c));
  });
});
