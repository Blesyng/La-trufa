'use strict';
/**
 * Testes HTTP de relatórios, gastos extras e backup contra o Postgres descartável (npm test).
 *
 * Cenário de março/2026, números conferidos à mão. Config: cartão 3%, entrega R$ 5,00,
 * 99: comissão 23% + pagamento online 3,2% + cupom 5% (= 31,2%), taxa fixa R$ 1,00, mensalidade R$ 31,00.
 *
 *  WhatsApp: 3 pedidos, 6 un. Faturamento 3700, custo 835, cartão 3% x 1200 = 36, entrega 3 x 500 = 1500
 *            lucro 3700 - 835 - 36 - 1500 = 1329; por unidade 221,5 => 222; margem 35,92%.
 *  99Food:   2 pedidos, 3 un. Faturamento 2500, custo 424, taxas 31,2%: 499 + 281 = 780, fixa 2 x 100 = 200,
 *            mensalidade do mês cheio 3100: lucro 2500 - 424 - 780 - 200 - 3100 = -2004; por unidade -668.
 *  Empate: preço da 99 que iguala 222/un = ceil((222 + 424/3 + 200/3 + 3100/3) / 0,688) = 2127.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { criarApp } = require('../../index');
const { emitirAccess } = require('../../utils/tokens');
const { LIMITE_ALTO, criarBanco, subir, chamar, criarOrganizacao, criarUsuario } = require('../../tests/tenant/ambiente');

const ids = {};
let banco;
let base;
let fechar;
const cookieDe = (id) => ({ ladoces_access: emitirAccess({ id }) });
const dona = () => cookieDe(ids.donaA);
const MARCO = '/api/relatorios/canais?de=2026-03-01&ate=2026-03-31';

let numero = 0;
async function pedido(org, { canal, status = 'entregue', quando, itens, pagamentos = [], produto = {} }) {
  const { pool } = banco;
  const total = itens.reduce((s, i) => s + i.qtd * i.preco, 0);
  const custo = itens.reduce((s, i) => s + i.custo * i.qtd, 0);
  numero += 1;
  const pago = status === 'recebido' ? 0 : total;
  const { rows } = await pool.query(
    `INSERT INTO orders (organization_id, numero, canal, status, tipo_entrega, subtotal_centavos, total_centavos,
                         pago_centavos, custo_total_centavos, created_at)
     VALUES ($1, $2, $3, $4, 'retirada', $5, $5, $6, $7, $8) RETURNING id`,
    [org, numero, canal, status, total, pago, custo, quando]
  );
  const id = rows[0].id;
  for (const i of itens) {
    await pool.query(
      `INSERT INTO order_items (organization_id, order_id, product_id, nome_produto, quantidade, preco_unitario_centavos,
                                custo_unitario_centavos, custo_total_centavos, total_centavos)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [org, id, produto[i.nome] || null, i.nome, i.qtd, i.preco, i.custo, i.custo * i.qtd, i.qtd * i.preco]
    );
  }
  for (const p of pagamentos) {
    await pool.query(
      "INSERT INTO payments (organization_id, order_id, tipo, forma, valor_centavos) VALUES ($1, $2, $3, $4, $5)",
      [org, id, p.tipo || 'saldo', p.forma, p.valor]
    );
  }
  return id;
}

describe('relatórios, financeiro (gastos) e backup', () => {
  before(async () => {
    banco = await criarBanco('relatorios');
    const { pool } = banco;
    ids.orgA = await criarOrganizacao(pool, { nome: 'Doces A', slug: 'rel-a' });
    ids.orgB = await criarOrganizacao(pool, { nome: 'Doces B', slug: 'rel-b' });
    ids.donaA = await criarUsuario(pool, { org: ids.orgA, email: 'dona@rel-a.test', papel: 'owner', nome: 'Dona A' });
    ids.staffA = await criarUsuario(pool, { org: ids.orgA, email: 'staff@rel-a.test', papel: 'staff', nome: 'Staff A' });
    ids.donoB = await criarUsuario(pool, { org: ids.orgB, email: 'dono@rel-b.test', papel: 'owner', nome: 'Dono B' });
    ({ base, fechar } = await subir(criarApp({ pool, limites: LIMITE_ALTO })));

    await pool.query(
      `INSERT INTO cost_settings (organization_id, valor_hora_centavos, taxa_pagamento_bp, entrega_propria_centavos,
         comissao_99_bp, taxa_pagamento_99_bp, taxa_fixa_99_centavos, mensalidade_99_centavos, cupom_99_bp)
       VALUES ($1, 2000, 300, 500, 2300, 320, 100, 3100, 500)`,
      [ids.orgA]
    );
    // Ninho: receita de 1 h que rende 10 un. (6 min por unidade).
    const rec = await pool.query(
      "INSERT INTO recipes (organization_id, nome, rendimento_unidades, horas, minutos) VALUES ($1, 'Ninho', 10, 1, 0) RETURNING id",
      [ids.orgA]
    );
    const prod = await pool.query(
      "INSERT INTO products (organization_id, nome, preco_centavos, receita_id) VALUES ($1, 'Ninho', 600, $2) RETURNING id",
      [ids.orgA, rec.rows[0].id]
    );
    const produto = { Ninho: prod.rows[0].id };
    const ninho = (qtd, preco) => ({ nome: 'Ninho', qtd, preco, custo: 137 });
    const oreo = (qtd, preco) => ({ nome: 'Oreo', qtd, preco, custo: 150 });

    await pedido(ids.orgA, { canal: 'whatsapp', quando: '2026-03-10T12:00:00-03:00', itens: [ninho(3, 600)], produto, pagamentos: [{ forma: 'pix', valor: 1800 }] });
    await pedido(ids.orgA, { canal: 'whatsapp', quando: '2026-03-12T12:00:00-03:00', itens: [ninho(2, 600)], produto, pagamentos: [{ forma: 'cartao', valor: 1200 }] });
    await pedido(ids.orgA, { canal: 'whatsapp', quando: '2026-03-12T15:00:00-03:00', itens: [oreo(1, 700)], pagamentos: [{ forma: 'pix', valor: 700 }] });
    await pedido(ids.orgA, { canal: '99food', quando: '2026-03-10T13:00:00-03:00', itens: [ninho(2, 800)], produto });
    await pedido(ids.orgA, { canal: '99food', quando: '2026-03-12T18:00:00-03:00', itens: [oreo(1, 900)] });
    // Fora da conta: cancelado, ainda não pago e fora do período.
    await pedido(ids.orgA, { canal: 'whatsapp', status: 'cancelado', quando: '2026-03-11T12:00:00-03:00', itens: [oreo(5, 700)] });
    await pedido(ids.orgA, { canal: '99food', status: 'recebido', quando: '2026-03-11T12:00:00-03:00', itens: [oreo(5, 900)] });
    await pedido(ids.orgA, { canal: 'whatsapp', quando: '2026-04-02T12:00:00-03:00', itens: [oreo(1, 700)] });
    // Outra loja: nunca aparece para a loja A.
    await pedido(ids.orgB, { canal: 'whatsapp', quando: '2026-03-10T12:00:00-03:00', itens: [{ nome: 'Segredo B', qtd: 50, preco: 1000, custo: 100 }] });
    await pool.query("INSERT INTO customers (organization_id, nome) VALUES ($1, 'Cliente Secreta B')", [ids.orgB]);
    await pool.query("INSERT INTO customers (organization_id, nome) VALUES ($1, 'Cliente da A')", [ids.orgA]);

    await pool.query("INSERT INTO ingredients (organization_id, nome, unidade_base, tamanho_embalagem_base, preco_embalagem_centavos, estoque_minimo_base) VALUES ($1, 'Ninho', 'g', 400, 2000, 100)", [ids.orgA]);
    const cli = await pool.query(
      "INSERT INTO fidelidade_clientes (organization_id, nome, whatsapp, token_hash) VALUES ($1, 'Maria', '5511999990000', 'HASH-SECRETO-123') RETURNING id",
      [ids.orgA]
    );
    for (const [codigo, gerado, usado, cancelado] of [
      ['AAAA', '2026-03-10', '2026-03-11', null], ['BBBB', '2026-03-11', '2026-03-12', null],
      ['CCCC', '2026-03-12', null, null], ['DDDD', '2026-03-12', null, '2026-03-13'],
    ]) {
      await pool.query(
        `INSERT INTO fidelidade_codigos (organization_id, codigo, gerado_em, expira_em, usado_em, usado_por_cliente_id, cancelado_em)
         VALUES ($1, $2, $3::timestamptz, $3::timestamptz + interval '15 days', $4::timestamptz, $5, $6::timestamptz)`,
        [ids.orgA, codigo, `${gerado}T12:00:00-03:00`, usado ? `${usado}T12:00:00-03:00` : null, usado ? cli.rows[0].id : null, cancelado ? `${cancelado}T12:00:00-03:00` : null]
      );
    }
  });

  after(async () => {
    if (fechar) await fechar();
    if (banco) await banco.derrubar();
  });

  describe('GET /api/relatorios/canais', () => {
    it('exige login e papel de gestão', async () => {
      assert.equal((await chamar(base, 'GET', MARCO)).status, 401);
      assert.equal((await chamar(base, 'GET', MARCO, { cookies: cookieDe(ids.staffA) })).status, 403);
    });

    it('valida o período', async () => {
      for (const q of ['', '?de=2026-03-01', '?de=2026-13-01&ate=2026-03-31', '?de=2026-03-31&ate=2026-03-01']) {
        const r = await chamar(base, 'GET', `/api/relatorios/canais${q}`, { cookies: dona() });
        assert.equal(r.status, 400, q);
      }
    });

    it('WhatsApp: cartão só sobre pagamento em cartão (Pix sem taxa) e entrega própria por pedido', async () => {
      const r = await chamar(base, 'GET', MARCO, { cookies: dona() });
      assert.equal(r.status, 200, r.texto);
      const w = r.json.canais.whatsapp;
      assert.equal(w.pedidos, 3);
      assert.equal(w.unidades, 6);
      assert.equal(w.faturamento_centavos, 3700);
      assert.equal(w.custo_producao_centavos, 835);
      assert.equal(w.taxa_cartao_centavos, 36);
      assert.equal(w.entrega_propria_centavos, 1500);
      assert.equal(w.taxas_99_centavos, 0);
      assert.equal(w.mensalidade_99_centavos, 0);
      assert.equal(w.lucro_liquido_centavos, 1329);
      assert.equal(w.lucro_por_unidade_centavos, 222);
      assert.equal(w.margem_bp, 3592);
    });

    it('99Food: comissão + pagamento online + cupom + taxa fixa e mensalidade do mês', async () => {
      const r = await chamar(base, 'GET', MARCO, { cookies: dona() });
      const n = r.json.canais['99food'];
      assert.equal(n.pedidos, 2);
      assert.equal(n.unidades, 3);
      assert.equal(n.faturamento_centavos, 2500);
      assert.equal(n.comissao_99_centavos, 368 + 207);
      assert.equal(n.pagamento_online_99_centavos, 51 + 29);
      assert.equal(n.cupom_99_centavos, 80 + 45);
      assert.equal(n.taxa_fixa_99_centavos, 200);
      assert.equal(n.taxas_99_centavos, 780 + 200);
      assert.equal(n.taxa_cartao_centavos, 0);
      assert.equal(n.entrega_propria_centavos, 0);
      assert.equal(n.mensalidade_99_centavos, 3100);
      assert.equal(n.lucro_liquido_centavos, -2004);
      assert.equal(n.lucro_por_unidade_centavos, -668);
    });

    it('não conta cancelado, não pago, fora do período nem pedido de outra loja', async () => {
      const r = await chamar(base, 'GET', MARCO, { cookies: dona() });
      assert.equal(r.json.total.pedidos, 5);
      assert.equal(JSON.stringify(r.json).includes('Segredo B'), false);
      const b = await chamar(base, 'GET', MARCO, { cookies: cookieDe(ids.donoB) });
      assert.equal(b.json.canais.whatsapp.faturamento_centavos, 50000);
      assert.equal(b.json.canais['99food'].pedidos, 0);
    });

    it('por sabor em cada canal, com rateio exato do pedido', async () => {
      const r = await chamar(base, 'GET', MARCO, { cookies: dona() });
      const wNinho = r.json.canais.whatsapp.sabores.find((s) => s.nome === 'Ninho');
      assert.equal(wNinho.unidades, 5);
      assert.equal(wNinho.faturamento_centavos, 3000);
      assert.equal(wNinho.custo_producao_centavos, 685);
      assert.equal(wNinho.taxas_centavos, 500 + 500 + 36);
      assert.equal(wNinho.lucro_liquido_centavos, 3000 - 685 - 1036);
      const somaTaxas = r.json.canais['99food'].sabores.reduce((s, x) => s + x.taxas_centavos, 0);
      assert.equal(somaTaxas, 980);
    });

    it('mensalidade da 99 é proporcional aos dias do mês cobertos', async () => {
      const r = await chamar(base, 'GET', '/api/relatorios/canais?de=2026-03-01&ate=2026-03-15', { cookies: dona() });
      assert.equal(r.json.canais['99food'].mensalidade_99_centavos, 1500);
      const dois = await chamar(base, 'GET', '/api/relatorios/canais?de=2026-02-01&ate=2026-03-31', { cookies: dona() });
      assert.equal(dois.json.canais['99food'].mensalidade_99_centavos, 6200);
    });

    it('veredito com números para o front: WhatsApp ganha e preço de empate na 99', async () => {
      const r = await chamar(base, 'GET', MARCO, { cookies: dona() });
      assert.deepEqual(r.json.veredito, {
        tipo: 'whatsapp_ganha', lucro_unidade_whatsapp_centavos: 222, lucro_unidade_99_centavos: -668,
        diferenca_centavos: 890, preco_medio_99_centavos: 833, preco_empate_99_centavos: 2127,
      });
    });

    it('veredito sem vendas, só WhatsApp, só 99 e 99 ganha', async () => {
      const vazio = await chamar(base, 'GET', '/api/relatorios/canais?de=2025-01-01&ate=2025-01-31', { cookies: dona() });
      assert.equal(vazio.json.veredito.tipo, 'sem_vendas');
      const so99 = await chamar(base, 'GET', '/api/relatorios/canais?de=2026-03-10&ate=2026-03-10', { cookies: dona() });
      assert.equal(so99.json.canais.whatsapp.pedidos, 1);
      assert.equal(so99.json.canais['99food'].pedidos, 1);
      const soW = await chamar(base, 'GET', '/api/relatorios/canais?de=2026-04-01&ate=2026-04-30', { cookies: dona() });
      assert.equal(soW.json.veredito.tipo, 'so_whatsapp');
      const { pool } = banco;
      await pool.query('UPDATE cost_settings SET comissao_99_bp = 0, taxa_pagamento_99_bp = 0, cupom_99_bp = 0, taxa_fixa_99_centavos = 0, mensalidade_99_centavos = 0 WHERE organization_id = $1', [ids.orgA]);
      const ganha = await chamar(base, 'GET', MARCO, { cookies: dona() });
      assert.equal(ganha.json.canais['99food'].lucro_por_unidade_centavos, 692);
      assert.equal(ganha.json.veredito.tipo, '99_ganha');
      await pool.query('UPDATE cost_settings SET comissao_99_bp = 2300, taxa_pagamento_99_bp = 320, cupom_99_bp = 500, taxa_fixa_99_centavos = 100, mensalidade_99_centavos = 3100 WHERE organization_id = $1', [ids.orgA]);
      // Loja B só tem WhatsApp e nenhuma configuração: só_whatsapp; um pedido só da 99 em A (dia 12 tem os dois).
      const soB = await chamar(base, 'GET', MARCO, { cookies: cookieDe(ids.donoB) });
      assert.equal(soB.json.veredito.tipo, 'so_whatsapp');
    });
  });

  describe('POST /api/relatorios/simular', () => {
    const simular = (corpo, cookies = dona()) => chamar(base, 'POST', '/api/relatorios/simular', { cookies, corpo });

    it('sem sobrepor nada, repete o resultado real e não grava', async () => {
      const r = await simular({ de: '2026-03-01', ate: '2026-03-31' });
      assert.equal(r.status, 200, r.texto);
      assert.equal(r.json.canais['99food'].lucro_liquido_centavos, -2004);
      assert.equal(r.json.diferenca_lucro_centavos, 0);
    });

    it('taxas e preço hipotéticos da 99 recalculam o lucro do período', async () => {
      const r = await simular({
        de: '2026-03-01', ate: '2026-03-31', comissao_bp: 0, pagamento_bp: 0, cupom_bp: 0,
        taxa_fixa_centavos: 0, mensalidade_centavos: 0, preco_99_centavos: 1000,
      });
      assert.equal(r.json.canais['99food'].faturamento_centavos, 3000);
      assert.equal(r.json.canais['99food'].lucro_liquido_centavos, 2576);
      assert.equal(r.json.total.lucro_liquido_centavos, 3905);
      assert.equal(r.json.lucro_atual_centavos, -675);
      assert.equal(r.json.diferenca_lucro_centavos, 4580);
      const real = await chamar(base, 'GET', MARCO, { cookies: dona() });
      assert.equal(real.json.canais['99food'].lucro_liquido_centavos, -2004);
    });

    it('só a comissão muda: o resto continua da configuração', async () => {
      const r = await simular({ de: '2026-03-01', ate: '2026-03-31', comissao_bp: 1000 });
      // 18,2%: 1600 -> 291 (291,2) + 900 -> 164 (163,8) = 455; fixa 200; mensalidade 3100.
      assert.equal(r.json.canais['99food'].lucro_liquido_centavos, 2500 - 424 - 455 - 200 - 3100);
    });

    it('valida entrada e exige gestão', async () => {
      assert.equal((await simular({ de: '2026-03-01', ate: '2026-03-31', comissao_bp: -1 })).status, 400);
      assert.equal((await simular({ de: '2026-03-01', ate: '2026-03-31', preco_99_centavos: 5.5 })).status, 400);
      assert.equal((await simular({ de: '2026-03-01', ate: '2026-03-31', cupom_bp: 10001 })).status, 400);
      assert.equal((await simular({ ate: '2026-03-31' })).status, 400);
      assert.equal((await simular({ de: '2026-03-01', ate: '2026-03-31' }, cookieDe(ids.staffA))).status, 403);
      assert.equal((await chamar(base, 'POST', '/api/relatorios/simular', { corpo: {} })).status, 401);
    });
  });

  describe('GET /api/relatorios/inicio', () => {
    const inicio = (cookies, q = '?dia=2026-03-10') => chamar(base, 'GET', `/api/relatorios/inicio${q}`, { cookies });

    it('dono vê vendas, lucro líquido, lucro por hora, sabor campeão, fidelidade e estoque', async () => {
      const r = await inicio(dona());
      assert.equal(r.status, 200, r.texto);
      assert.deepEqual(r.json.vendas_hoje, { pedidos: 2, unidades: 5, faturamento_centavos: 3400 });
      assert.deepEqual(r.json.vendas_mes, { pedidos: 5, unidades: 9, faturamento_centavos: 6200 });
      assert.equal(r.json.lucro_liquido_mes_centavos, 1329 - 2004);
      // Ninho: 7 un. x 6 min = 42 min = 0,7 h; -675 / 0,7 = -964,28 => -964.
      assert.equal(r.json.horas_trabalhadas_mes, 0.7);
      assert.equal(r.json.lucro_por_hora_centavos, -964);
      assert.deepEqual(r.json.sabor_campeao, { nome: 'Ninho', unidades: 7 });
      assert.deepEqual(r.json.fidelidade, { gerados: 3, validados: 2 });
      assert.equal(r.json.alertas_estoque.length, 1);
      assert.equal(r.json.alertas_estoque[0].nome, 'Ninho');
    });

    it('staff vê só vendas: sem lucro, custo nem horas', async () => {
      const r = await inicio(cookieDe(ids.staffA));
      assert.equal(r.status, 200);
      assert.equal(r.json.restrito, true);
      assert.equal(r.json.vendas_mes.faturamento_centavos, 6200);
      for (const campo of ['lucro_liquido_mes_centavos', 'lucro_por_hora_centavos', 'horas_trabalhadas_mes']) {
        assert.equal(campo in r.json, false, campo);
      }
    });

    it('sem dia usa hoje; dia inválido dá 400; outra loja não vê os números da A', async () => {
      assert.equal((await inicio(dona(), '')).status, 200);
      assert.equal((await inicio(dona(), '?dia=ontem')).status, 400);
      const b = await inicio(cookieDe(ids.donoB));
      assert.equal(b.json.vendas_mes.faturamento_centavos, 50000);
      assert.equal(b.json.sabor_campeao.nome, 'Segredo B');
      assert.deepEqual(b.json.fidelidade, { gerados: 0, validados: 0 });
      assert.deepEqual(b.json.alertas_estoque, []);
    });
  });

  describe('gastos extras e GET /api/relatorios/financeiro', () => {
    const g = (metodo, caminho, corpo, cookies = dona()) => chamar(base, metodo, `/api/financeiro/gastos${caminho}`, { cookies, corpo });

    it('CRUD: registra, lista por mês, edita e exclui', async () => {
      const a = await g('POST', '', { data: '2026-03-05', descricao: ' Aluguel do espaço ', categoria: 'fixo', valor_centavos: 5000 });
      assert.equal(a.status, 201, a.texto);
      assert.equal(a.json.descricao, 'Aluguel do espaço');
      assert.equal(a.json.data, '2026-03-05');
      const fev = await g('POST', '', { data: '2026-02-20', descricao: 'Gás', valor_centavos: 1000 });
      assert.equal(fev.json.categoria, 'outros');
      const lista = await g('GET', '?mes=2026-03');
      assert.equal(lista.json.itens.length, 1);
      assert.equal(lista.json.total_centavos, 5000);
      const ed = await g('PATCH', `/${a.json.id}`, { valor_centavos: 6000, descricao: 'Aluguel' });
      assert.equal(ed.status, 200);
      assert.equal(ed.json.valor_centavos, 6000);
      assert.equal(ed.json.categoria, 'fixo');
      const apaga = await g('DELETE', `/${a.json.id}`);
      assert.equal(apaga.status, 204);
      assert.equal((await g('GET', '?mes=2026-03')).json.itens.length, 0);
      assert.equal((await g('DELETE', `/${a.json.id}`)).status, 404);
    });

    it('valida corpo, isola lojas e exige gestão', async () => {
      for (const ruim of [{}, { data: '2026-02-30', descricao: 'x', valor_centavos: 1 }, { data: '2026-03-01', descricao: '', valor_centavos: 1 },
        { data: '2026-03-01', descricao: 'x', valor_centavos: 0 }, { data: '2026-03-01', descricao: 'x', valor_centavos: 1.5 },
        { data: '2026-03-01', descricao: 'x', valor_centavos: '10' }]) {
        assert.equal((await g('POST', '', ruim)).status, 400, JSON.stringify(ruim));
      }
      const meu = await g('POST', '', { data: '2026-03-06', descricao: 'Do A', valor_centavos: 100 });
      assert.equal((await g('PATCH', `/${meu.json.id}`, { valor_centavos: 1 }, cookieDe(ids.donoB))).status, 404);
      assert.equal((await g('DELETE', `/${meu.json.id}`, undefined, cookieDe(ids.donoB))).status, 404);
      assert.equal((await g('GET', '?mes=2026-03', undefined, cookieDe(ids.donoB))).json.itens.length, 0);
      assert.equal((await g('GET', '?mes=2026-03', undefined, cookieDe(ids.staffA))).status, 403);
      assert.equal((await g('POST', '', { data: '2026-03-06', descricao: 'x', valor_centavos: 1 }, cookieDe(ids.staffA))).status, 403);
      assert.equal((await g('GET', '?mes=03-2026')).status, 400);
      await g('DELETE', `/${meu.json.id}`);
    });

    it('financeiro: faturamento, custos (produção + taxas + gastos extras) e lucro, com série de meses', async () => {
      await g('POST', '', { data: '2026-03-05', descricao: 'Aluguel', valor_centavos: 5000 });
      const r = await chamar(base, 'GET', '/api/relatorios/financeiro?mes=2026-03&meses=3', { cookies: dona() });
      assert.equal(r.status, 200, r.texto);
      assert.deepEqual(r.json.serie.map((s) => s.mes), ['2026-01', '2026-02', '2026-03']);
      const mar = r.json.resumo;
      assert.equal(mar.mes, '2026-03');
      assert.equal(mar.faturamento_centavos, 6200);
      assert.equal(mar.custo_producao_centavos, 1259);
      assert.equal(mar.taxas_centavos, 780 + 200 + 36 + 1500 + 3100);
      assert.equal(mar.gastos_extras_centavos, 5000);
      assert.equal(mar.compras_insumos_centavos, 0);
      assert.equal('gastos_insumos_centavos' in mar, false);
      assert.equal('gastos_outros_centavos' in mar, false);
      assert.equal(mar.custos_centavos, 1259 + 5616 + 5000);
      assert.equal(mar.lucro_centavos, 6200 - 11875);
      const fev = r.json.serie[1];
      assert.equal(fev.gastos_extras_centavos, 1000);
      assert.equal(fev.compras_insumos_centavos, 0);
      assert.equal(fev.faturamento_centavos, 0);
      assert.equal(fev.taxas_centavos, 3100);
    });

    it('financeiro: compra de ingrediente/embalagem fica fora do lucro (compras_insumos_centavos), utensílio entra, na série e no resumo, isolando lojas', async () => {
      // Compra registrada pela despensa (utensílio -> categoria Utensílios, 4500 centavos) em 2026-04.
      const compra = await chamar(base, 'POST', '/api/insumos', {
        cookies: dona(),
        corpo: {
          nome: 'Balança digital',
          tipo: 'utensilio',
          embalagem: { quantidade: '1', unidade: 'un' },
          preco: '45,00',
          registrar_financeiro: true,
          data_compra: '2026-04-05',
        },
      });
      assert.equal(compra.status, 201, compra.texto);

      // Gastos variados em 2026-04 na loja A:
      // Compras de insumo (fora do lucro): 1200 + 800 + 550 = 2550
      // Entram no lucro: utensílios 4500 + 350 + 100 = 4950, Aluguel 2500 = 7450
      for (const item of [
        { data: '2026-04-06', descricao: 'Açúcar', categoria: 'Insumos', valor_centavos: 1200 },
        { data: '2026-04-07', descricao: 'Cacau', categoria: 'Ingredientes', valor_centavos: 800 },
        { data: '2026-04-08', descricao: 'Fitas', categoria: 'Embalagem', valor_centavos: 550 },
        { data: '2026-04-09', descricao: 'Colher', categoria: 'utensilios', valor_centavos: 350 },
        { data: '2026-04-10', descricao: 'Espátula', categoria: 'UTENSÍLIOS', valor_centavos: 100 },
        { data: '2026-04-11', descricao: 'Aluguel abril', categoria: 'Aluguel', valor_centavos: 2500 },
      ]) {
        const res = await g('POST', '', item);
        assert.equal(res.status, 201, res.texto);
      }

      // Gasto na loja B no mesmo mês não pode interferir na loja A.
      const gastoB = await g(
        'POST',
        '',
        { data: '2026-04-10', descricao: 'Compra loja B', categoria: 'Insumos', valor_centavos: 99900 },
        cookieDe(ids.donoB)
      );
      assert.equal(gastoB.status, 201);

      const relA = await chamar(base, 'GET', '/api/relatorios/financeiro?mes=2026-04&meses=3', { cookies: dona() });
      assert.equal(relA.status, 200, relA.texto);
      assert.deepEqual(relA.json.serie.map((s) => s.mes), ['2026-02', '2026-03', '2026-04']);

      const abr = relA.json.resumo;
      assert.equal(abr.mes, '2026-04');
      assert.equal(abr.gastos_extras_centavos, 7450);
      assert.equal(abr.compras_insumos_centavos, 2550);
      assert.equal(abr.custos_centavos, abr.custo_producao_centavos + abr.taxas_centavos + 7450);

      // Conferir que meses anteriores da série também expõem o breakdown exato.
      const mar = relA.json.serie[1];
      assert.equal(mar.gastos_extras_centavos, 5000);
      assert.equal(mar.compras_insumos_centavos, 0);
      assert.equal('gastos_insumos_centavos' in mar, false);
      assert.equal('gastos_outros_centavos' in mar, false);

      // Loja B enxerga apenas os próprios gastos.
      const relB = await chamar(base, 'GET', '/api/relatorios/financeiro?mes=2026-04&meses=1', { cookies: cookieDe(ids.donoB) });
      assert.equal(relB.status, 200);
      assert.equal(relB.json.resumo.gastos_extras_centavos, 0);
      assert.equal(relB.json.resumo.compras_insumos_centavos, 99900);
    });

    it('financeiro: compra de ingrediente não conta duas vezes (faturamento 10000, CMV 3000, ingrediente 2000, utensílio 500, outro 300 => lucro 6200)', async () => {
      await pedido(ids.orgA, { canal: 'whatsapp', quando: '2026-10-10T12:00:00-03:00', itens: [{ nome: 'Oreo', qtd: 10, preco: 1000, custo: 300 }], pagamentos: [{ forma: 'pix', valor: 10000 }] });
      for (const item of [
        { data: '2026-10-02', descricao: 'Cacau', categoria: 'Ingredientes', valor_centavos: 2000 },
        { data: '2026-10-03', descricao: 'Espátula', categoria: 'Utensílios', valor_centavos: 500 },
        { data: '2026-10-04', descricao: 'Gás', categoria: 'outros', valor_centavos: 300 },
      ]) assert.equal((await g('POST', '', item)).status, 201);
      const r = await chamar(base, 'GET', '/api/relatorios/financeiro?mes=2026-10&meses=1', { cookies: dona() });
      const m = r.json.resumo;
      assert.equal(m.faturamento_centavos, 10000);
      assert.equal(m.custo_producao_centavos, 3000);
      // taxas da config de teste (entrega própria + mensalidade 99) existem à parte; o resto é a regra nova.
      assert.equal(m.gastos_extras_centavos, 800);
      assert.equal(m.compras_insumos_centavos, 2000);
      assert.equal(m.custos_centavos, 3000 + m.taxas_centavos + 800);
      assert.equal(m.lucro_centavos + m.taxas_centavos, 6200);
    });

    it('financeiro valida mês e quantidade, e exige gestão', async () => {
      assert.equal((await chamar(base, 'GET', '/api/relatorios/financeiro?mes=2026-13', { cookies: dona() })).status, 400);
      assert.equal((await chamar(base, 'GET', '/api/relatorios/financeiro?meses=13', { cookies: dona() })).status, 400);
      assert.equal((await chamar(base, 'GET', '/api/relatorios/financeiro?meses=12', { cookies: dona() })).json.serie.length, 12);
      assert.equal((await chamar(base, 'GET', '/api/relatorios/financeiro', { cookies: cookieDe(ids.staffA) })).status, 403);
    });
  });

  describe('GET /api/ferramentas/backup', () => {
    it('devolve só os dados da loja, sem hashes e sem outra loja', async () => {
      const r = await chamar(base, 'GET', '/api/ferramentas/backup', { cookies: dona() });
      assert.equal(r.status, 200, r.texto);
      assert.equal(r.json.versao, 1);
      for (const chave of ['insumos', 'receitas', 'produtos', 'clientes', 'pedidos', 'pedido_itens', 'pagamentos',
        'fidelidade_clientes', 'fidelidade_codigos', 'gastos_extras', 'configuracao_custos']) {
        assert.ok(Array.isArray(r.json.dados[chave]), chave);
      }
      assert.equal(r.json.dados.pedidos.length, 9);
      assert.equal(r.json.dados.clientes.length, 1);
      assert.equal(r.json.dados.clientes[0].nome, 'Cliente da A');
      assert.equal(r.json.dados.fidelidade_clientes.length, 1);
      assert.equal('token_hash' in r.json.dados.fidelidade_clientes[0], false);
      assert.equal('organization_id' in r.json.dados.pedidos[0], false);
      for (const proibido of ['Segredo B', 'Cliente Secreta B', 'HASH-SECRETO-123', 'senha_hash', 'token_hash']) {
        assert.equal(r.texto.includes(proibido), false, proibido);
      }
      assert.match(r.texto, /Ninho/);
    });

    it('exige login e gestão', async () => {
      assert.equal((await chamar(base, 'GET', '/api/ferramentas/backup')).status, 401);
      assert.equal((await chamar(base, 'GET', '/api/ferramentas/backup', { cookies: cookieDe(ids.staffA) })).status, 403);
    });
  });
});
