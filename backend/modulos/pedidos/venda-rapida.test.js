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

  describe('preço da 99Food vem do cadastro', () => {
    const PRECO_99 = { nome: 'Ninho 99', custo_manual: '2,00', preco: '6,00', preco_99food: '8,50' };
    let produto99;
    before(async () => {
      const r = await chamar(base, 'POST', '/api/produtos', { cookies: cookies(), corpo: PRECO_99 });
      assert.equal(r.status, 201, r.texto);
      produto99 = r.json.id;
    });

    it('sem preço praticado: 99food cobra o preço da 99; WhatsApp, o da tabela; sabor sem preço da 99 fica na tabela', async () => {
      for (const [canal, id, esperado] of [['99food', produto99, 850], ['whatsapp', produto99, 600], ['99food', ids.produto, 600]]) {
        const r = await criar(venda([{ product_id: id, quantidade: 1 }], { canal }));
        assert.equal(r.status, 201, r.texto);
        assert.equal(r.json.total_centavos, esperado, `${canal} ${id}`);
      }
    });
  });

  describe('POST /api/pedidos/venda-rapida (tudo ou nada)', () => {
    let n = 0;
    const rapida = (itens, extra = {}, quem = cookies()) => {
      n += 1;
      return chamar(base, 'POST', '/api/pedidos/venda-rapida', {
        cookies: quem, corpo: venda(itens, { forma: 'pix', chave_idempotencia: `teste-rapida-${n}`, ...extra }),
      });
    };
    const contar = async () => {
      const { rows } = await banco.pool.query(
        `SELECT (SELECT count(*) FROM orders WHERE organization_id = $1)::int AS pedidos,
                (SELECT count(*) FROM payments WHERE organization_id = $1)::int AS pagamentos,
                (SELECT count(*) FROM stock_movements WHERE organization_id = $1)::int AS movimentos`, [ids.org]);
      return rows[0];
    };
    let semEstoque;

    before(async () => {
      const post = async (caminho, corpo) => {
        const r = await chamar(base, 'POST', caminho, { cookies: cookies(), corpo });
        assert.equal(r.status, 201, r.texto);
        return r.json.id;
      };
      const leite = await post('/api/insumos', { nome: 'Leite rápido', embalagem: { quantidade: '1', unidade: 'kg' }, preco: '10,00' });
      const receita = await post('/api/receitas', {
        nome: 'Dindin rápido', rendimento_unidades: '10', horas: 1, minutos: 0, markup_percentual: '0',
        itens: [{ ingrediente_id: leite, quantidade: '100', unidade: 'g' }],
      });
      semEstoque = await post('/api/produtos', { nome: 'Sem estoque', receita_id: receita, preco: '6,00' });
    });

    it('registra pago e entregue de uma vez, com entrega sem endereço', async () => {
      const r = await rapida([{ product_id: ids.produto, quantidade: 2 }], { tipo_entrega: 'entrega' });
      assert.equal(r.status, 201, r.texto);
      const { pedido } = r.json;
      assert.equal(pedido.status, 'entregue');
      assert.equal(pedido.tipo_entrega, 'entrega');
      assert.equal(pedido.total_centavos, 1200);
      assert.equal(pedido.saldo_centavos, 0);
      assert.equal(pedido.pagamentos[0].forma, 'pix');
    });

    it('falta de insumo: 409 com o nome e nada gravado; com saldo negativo permitido, passa', async () => {
      const antes = await contar();
      const r = await rapida([{ product_id: semEstoque, quantidade: 1 }]);
      assert.equal(r.status, 409, r.texto);
      assert.match(r.json.error, /Leite rápido/);
      assert.deepEqual(await contar(), antes);
      const ligar = (permite_negativo) => chamar(base, 'PUT', '/api/estoque/configuracao', { cookies: cookies(), corpo: { permite_negativo } });
      assert.equal((await ligar(true)).status, 200);
      const ok = await rapida([{ product_id: semEstoque, quantidade: 1 }]);
      assert.equal(ok.status, 201, ok.texto);
      assert.equal(ok.json.pedido.status, 'entregue');
      await ligar(false);
    });

    it('mesma chave, em seguida ou ao mesmo tempo, não cria outra venda', async () => {
      const antes = await contar();
      const chave = { chave_idempotencia: 'teste-rapida-mesma' };
      const itens = [{ product_id: ids.produto, quantidade: 1 }];
      const juntas = await Promise.all([rapida(itens, chave), rapida(itens, chave)]);
      const depois = await rapida(itens, chave);
      assert.deepEqual(juntas.map((r) => r.status).sort(), [200, 201]);
      assert.equal(depois.status, 200);
      assert.equal(depois.json.repetido, true);
      assert.equal(new Set([...juntas, depois].map((r) => r.json.pedido.id)).size, 1);
      assert.equal((await contar()).pedidos, antes.pedidos + 1);
    });

    it('forma ou chave inválida dá 400; staff vende e não vê o custo', async () => {
      const itens = [{ product_id: ids.produto, quantidade: 1 }];
      assert.equal((await rapida(itens, { forma: 'fiado' })).status, 400);
      assert.equal((await rapida(itens, { chave_idempotencia: 'x' })).status, 400);
      const r = await rapida(itens, {}, { ladoces_access: emitirAccess({ id: ids.staff }) });
      assert.equal(r.status, 201, r.texto);
      assert.equal('custo_total_centavos' in r.json.pedido, false);
    });

    it('o custo gravado usa a hora e os indiretos de Custos e taxas, igual à ficha do sabor', async () => {
      const salvar = await chamar(base, 'PUT', '/api/custos/config', {
        cookies: cookies(), corpo: { valor_hora_centavos: 2000, gas_luz_agua_bp: 1000 },
      });
      assert.equal(salvar.status, 200, salvar.texto);
      const r = await criar(venda([{ product_id: semEstoque, quantidade: 10 }]));
      // Lote de 10: insumo 100 g x R$ 10/kg = 100; 1 h x R$ 20 = 2000; gás/luz/água 10% de 2100 = 210. Total 2310.
      assert.equal(r.json.custo_total_centavos, 2310);
    });
  });
});
