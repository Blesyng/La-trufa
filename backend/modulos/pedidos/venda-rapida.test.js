'use strict';
/**
 * Testes HTTP da venda rápida (v1.2): preço praticado por item (preço da 99Food), nº do pedido
 * externo (migration 0016) e a sequência que a tela faz (criar, pagar, produzir, entregar).
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { criarApp } = require('../../index');
const { emitirAccess } = require('../../utils/tokens');
const { LIMITE_ALTO, criarBanco, subir, chamar, criarOrganizacao, criarUsuario } = require('../../tests/tenant/ambiente');

const MSG_PRECO = 'Preço praticado inválido: informe em reais como texto (ex.: "6,50"), só em vendas de balcão, WhatsApp, 99Food, iFood ou manual.';
const MSG_CODIGO = 'Número do pedido externo inválido: use texto de até 60 caracteres.';

const ids = {};
let banco;
let base;
let fechar;

const cookies = () => ({ ladoces_access: emitirAccess({ id: ids.dona }) });
const criar = (corpo) => chamar(base, 'POST', '/api/pedidos', { cookies: cookies(), corpo });
const venda = (itens, extra = {}) => ({ tipo_entrega: 'retirada', canal: 'whatsapp', itens, ...extra });

describe('pedidos: venda rápida (preço praticado, nº externo, sequência)', () => {
  before(async () => {
    banco = await criarBanco('pedidos-venda-rapida');
    const { pool } = banco;
    ids.org = await criarOrganizacao(pool, { nome: 'Venda Rápida', slug: 'venda-rapida' });
    await pool.query(
      "INSERT INTO subscriptions (organization_id, plan_id, status) VALUES ($1, (SELECT id FROM plans WHERE codigo = 'pro'), 'ativa')",
      [ids.org]
    );
    ids.dona = await criarUsuario(pool, { org: ids.org, email: 'dona@venda-rapida.test', papel: 'owner', nome: 'Dona' });
    ids.staff = await criarUsuario(pool, { org: ids.org, email: 'staff@venda-rapida.test', papel: 'staff', nome: 'Staff' });
    ({ base, fechar } = await subir(criarApp({ pool, limites: LIMITE_ALTO })));
    const r = await chamar(base, 'POST', '/api/produtos', {
      cookies: cookies(), corpo: { nome: 'Ninho', custo_manual: '2,00', preco: '6,00' },
    });
    assert.equal(r.status, 201, r.texto);
    ids.produto = r.json.id;
  });

  after(async () => {
    if (fechar) await fechar();
    if (banco) await banco.derrubar();
  });

  it('sem preço praticado, usa o preço do produto (WhatsApp)', async () => {
    const r = await criar(venda([{ product_id: ids.produto, quantidade: 3 }]));
    assert.equal(r.status, 201, r.texto);
    assert.equal(r.json.total_centavos, 1800);
    assert.equal(r.json.codigo_externo, null);
  });

  it('canal 99food com preço praticado: o item grava o preço da 99 e o custo continua do servidor', async () => {
    const r = await criar(venda([{ product_id: ids.produto, quantidade: 2, preco_praticado: '7,50' }], {
      canal: '99food',
      codigo_externo: '  99-ABC123 ',
    }));
    assert.equal(r.status, 201, r.texto);
    assert.equal(r.json.canal, '99food');
    assert.equal(r.json.itens[0].preco_unitario_centavos, 750);
    assert.equal(r.json.total_centavos, 1500);
    assert.equal(r.json.custo_total_centavos, 400);
    assert.equal(r.json.codigo_externo, '99-ABC123');
    const lista = await chamar(base, 'GET', '/api/pedidos?canal=99food', { cookies: cookies() });
    assert.equal(lista.json.items[0].codigo_externo, '99-ABC123');
  });

  it('preço praticado precisa ser texto em reais; número JSON e valor ruim dão 400', async () => {
    for (const preco_praticado of [7.5, 'abc', '-1', '0', '0,00', '10000,01', '99999999']) {
      const r = await criar(venda([{ product_id: ids.produto, quantidade: 1, preco_praticado }]));
      assert.equal(r.status, 400, JSON.stringify(preco_praticado));
      assert.deepEqual(r.json, { error: MSG_PRECO });
    }
  });

  it('preço praticado: limite de R$ 10 mil aceito, staff recebe 403 e a diferença vai para activity_logs', async () => {
    const ok = await criar(venda([{ product_id: ids.produto, quantidade: 1, preco_praticado: '10000,00' }]));
    assert.equal(ok.status, 201, ok.texto);
    assert.equal(ok.json.total_centavos, 1000000);
    const { rows } = await banco.pool.query(
      "SELECT detalhes FROM activity_logs WHERE organization_id = $1 AND acao = 'pedido_criado' AND (detalhes->>'pedido_id')::bigint = $2",
      [ids.org, ok.json.id]
    );
    assert.deepEqual(rows[0].detalhes.precos_praticados, [{
      product_id: ids.produto, preco_cadastro_centavos: 600, preco_praticado_centavos: 1000000, diferenca_centavos: 999400,
    }]);
    const staff = await chamar(base, 'POST', '/api/pedidos', {
      cookies: { ladoces_access: emitirAccess({ id: ids.staff }) },
      corpo: venda([{ product_id: ids.produto, quantidade: 1, preco_praticado: '5,00' }]),
    });
    assert.equal(staff.status, 403, staff.texto);
    const semPreco = await chamar(base, 'POST', '/api/pedidos', {
      cookies: { ladoces_access: emitirAccess({ id: ids.staff }) },
      corpo: venda([{ product_id: ids.produto, quantidade: 1 }]),
    });
    assert.equal(semPreco.status, 201, semPreco.texto);
  });

  it('canal loja (público) não aceita preço praticado', async () => {
    const r = await criar(venda([{ product_id: ids.produto, quantidade: 1, preco_praticado: '1,00' }], { canal: 'loja' }));
    assert.equal(r.status, 400);
    assert.deepEqual(r.json, { error: MSG_PRECO });
  });

  it('nº externo muito longo ou não texto dá 400', async () => {
    for (const codigo_externo of ['x'.repeat(61), 123]) {
      const r = await criar(venda([{ product_id: ids.produto, quantidade: 1 }], { codigo_externo }));
      assert.equal(r.status, 400);
      assert.deepEqual(r.json, { error: MSG_CODIGO });
    }
  });

  it('sequência da tela: criar, pagar o total, produzir, pronto e entregue deixa o pedido pago e entregue', async () => {
    const criado = await criar(venda([{ product_id: ids.produto, quantidade: 2 }]));
    assert.equal(criado.status, 201, criado.texto);
    const id = criado.json.id;
    const pagamento = await chamar(base, 'POST', `/api/pedidos/${id}/pagamentos`, {
      cookies: cookies(),
      corpo: { tipo: 'saldo', forma: 'pix', valor: '12,00', chave_idempotencia: `venda-${id}-pagamento` },
    });
    assert.equal(pagamento.status, 201, pagamento.texto);
    for (const para of ['em_producao', 'pronto', 'entregue']) {
      const r = await chamar(base, 'POST', `/api/pedidos/${id}/status`, { cookies: cookies(), corpo: { para } });
      assert.equal(r.status, 200, r.texto);
    }
    const final = await chamar(base, 'GET', `/api/pedidos/${id}`, { cookies: cookies() });
    assert.equal(final.json.status, 'entregue');
    assert.equal(final.json.saldo_centavos, 0);
    assert.equal(final.json.pagamentos[0].forma, 'pix');
  });
});
