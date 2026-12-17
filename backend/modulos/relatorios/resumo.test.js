'use strict';
/**
 * "Para onde foi o dinheiro": venda com uma unidade em desconto, cupom e taxas da 99, mão de obra, horas,
 * perda, depósito e cancelamento, pela API. Contas à mão:
 *  Sabor: 1 h rende 10 un.; por unidade: ingrediente 10, mão de obra 200 (R$ 20/h), gás/luz 10% = 21. Custo 231.
 *  Balcão: 3 x 5,00 + 1 x 3,00 = 18,00 (desconto 2,00).
 *  99: 2 x 5,00 = 10,00; cupom 2,00; sobre 8,00: comissão 20% = 1,60 e pagamento 3% = 0,24. Repasse 6,16.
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
let hoje;
const cookieDe = (id) => ({ ladoces_access: emitirAccess({ id }) });
const api = (metodo, caminho, corpo, id = ids.dona) => chamar(base, metodo, `/api${caminho}`, { cookies: cookieDe(id), corpo });
const ok = async (...a) => {
  const r = await api(...a);
  assert.ok(r.status < 300, r.texto);
  return r.json;
};
const resumo = async (id = ids.dona) => {
  const r = await api('GET', `/relatorios/resumo?de=${hoje}&ate=${hoje}`, undefined, id);
  assert.equal(r.status, 200, r.texto);
  return r.json;
};
const vender = async (canal, itens, extra = {}) => (await ok('POST', '/pedidos/venda-rapida', {
  canal, tipo_entrega: 'retirada', forma: 'pix', itens, chave_idempotencia: `resumo-${Math.random()}`, ...extra,
})).pedido;

describe('GET /api/relatorios/resumo', () => {
  before(async () => {
    banco = await criarBanco('relatorios-resumo');
    const { pool } = banco;
    for (const [org, dono, slug] of [['org', 'dona', 'resumo-a'], ['orgB', 'donoB', 'resumo-b']]) {
      ids[org] = await criarOrganizacao(pool, { nome: slug, slug });
      ids[dono] = await criarUsuario(pool, { org: ids[org], email: `d@${slug}.test`, papel: 'owner', nome: 'Dona' });
      await pool.query("INSERT INTO subscriptions (organization_id, plan_id, status) VALUES ($1, (SELECT id FROM plans WHERE codigo = 'pro'), 'ativa')", [ids[org]]);
    }
    ids.staff = await criarUsuario(pool, { org: ids.org, email: 's@resumo-a.test', papel: 'staff', nome: 'Staff' });
    ({ base, fechar } = await subir(criarApp({ pool, limites: LIMITE_ALTO })));
    hoje = (await pool.query("SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date::text AS d")).rows[0].d;
    await ok('PUT', '/custos/config', { valor_hora_centavos: 2000, gas_luz_agua_bp: 1000, comissao_99_bp: 2000, taxa_pagamento_99_bp: 300, cupom_99_bp: 1000 });
    await ok('PUT', '/estoque/configuracao', { permite_negativo: true });
    const leite = (await ok('POST', '/insumos', { nome: 'Leite', embalagem: { quantidade: '1', unidade: 'kg' }, preco: '10,00' })).id;
    const receita = (await ok('POST', '/receitas', {
      nome: 'Coco', rendimento_unidades: '10', horas: 1, minutos: 0, markup_percentual: '0',
      itens: [{ ingrediente_id: leite, quantidade: '100', unidade: 'g' }],
    })).id;
    ids.coco = (await ok('POST', '/produtos', { nome: 'Coco', receita_id: receita, preco: '5,00' })).id;
    ids.vendaA = (await vender('balcao', [
      { product_id: ids.coco, quantidade: 3 }, { product_id: ids.coco, quantidade: 1, preco_praticado: '3,00' },
    ])).id;
    await vender('99food', [{ product_id: ids.coco, quantidade: 2 }], { cupom_99: '2,00' });
  });

  after(async () => {
    await fechar?.();
    await banco?.derrubar();
  });

  it('separa mão de obra, taxas e descontos, e o % de gás/luz só avisa', async () => {
    const r = await resumo();
    assert.equal(r.resumo.faturamento_centavos, 2800);
    assert.equal(r.resumo.ingredientes_centavos, 60);
    assert.equal(r.resumo.mao_obra_centavos, 1200);
    assert.equal(r.resumo.taxas_centavos, 200 + 160 + 24);
    assert.equal(r.resumo.lucro_centavos, 2800 - 60 - 1200 - 384);
    assert.equal(r.resumo.ganho_dona_centavos, 2800 - 60 - 384);
    assert.deepEqual(r.resumo.avisos, { vendas_estimadas: 0, sabores_sem_custo: [], gas_luz_estimado_centavos: 126 });
    assert.equal(r.descontos.total_centavos, 200);
    assert.equal(r.descontos.vendas, 1);
    assert.equal(r.descontos.unidades, 1);
    assert.deepEqual(r.descontos.itens[0].detalhes, [{ nome: 'Coco', quantidade: 1, de_centavos: 500, por_centavos: 300 }]);
    assert.equal(r.food99.cupom_centavos, 200);
    assert.equal(r.food99.taxas_centavos, 184);
    assert.equal(r.food99.repasse_calculado_centavos, 616);
  });

  it('mudar taxa, hora e receita depois não muda a venda já feita; Início e Financeiro dão o mesmo lucro', async () => {
    const antes = await resumo();
    await ok('PUT', '/custos/config', { valor_hora_centavos: 9000, comissao_99_bp: 5000, gas_luz_agua_bp: 5000 });
    const depois = await resumo();
    assert.deepEqual(depois.resumo, antes.resumo);
    assert.deepEqual(depois.food99, antes.food99);
    const fin = await ok('GET', `/relatorios/financeiro?mes=${hoje.slice(0, 7)}&meses=1`);
    const ini = await ok('GET', '/relatorios/inicio');
    assert.equal(fin.resumo.lucro_centavos, antes.resumo.lucro_centavos);
    assert.equal(ini.lucro_liquido_mes_centavos, antes.resumo.lucro_centavos);
    // O simulador ignora a foto só no que a dona mexeu.
    const sim = await ok('POST', '/relatorios/simular', { de: hoje, ate: hoje, comissao_bp: 0 });
    assert.equal(sim.canais['99food'].comissao_99_centavos, 0);
    assert.equal(sim.canais['99food'].pagamento_online_99_centavos, 24);
    await ok('PUT', '/custos/config', { valor_hora_centavos: 2000, comissao_99_bp: 2000, gas_luz_agua_bp: 1000 });
  });

  it('horas: tempo informado na produção + o que foi feito para a venda; perda desconta só o material', async () => {
    const mov = (corpo) => api('POST', '/estoque/produtos/movimentos', { product_id: ids.coco, ...corpo });
    assert.equal((await mov({ tipo: 'producao', quantidade: 20, minutos_producao: 0 })).status, 400);
    assert.equal((await mov({ tipo: 'perda', quantidade: 1, minutos_producao: 10 })).status, 400);
    assert.equal((await mov({ tipo: 'producao', quantidade: 20, minutos_producao: 90 })).status, 201);
    assert.equal((await mov({ tipo: 'perda', quantidade: 2 })).status, 201);
    assert.equal((await mov({ tipo: 'perda', quantidade: 1, motivo: 'Prêmio de fidelidade' })).status, 201);
    const r = await resumo();
    // 6 vendidos x 6 min + 90 informados; pela receita seriam 36 + 120.
    assert.equal(r.horas.minutos, 126);
    assert.equal(r.horas.minutos_previstos, 156);
    assert.equal(r.horas.unidades, 26);
    assert.equal(r.horas.valor_centavos, 4200);
    assert.equal(r.resumo.perdas_centavos, 20);
    // Venda que sai do freezer não soma hora de novo.
    const v = await vender('balcao', [{ product_id: ids.coco, quantidade: 1 }]);
    assert.equal((await resumo()).horas.minutos, 126);
    await ok('POST', `/pedidos/${v.id}/cancelar`, { motivo: 'teste' });
  });

  it('conta de gás lançada entra no lucro e tira o aviso; prêmio entregue conta o material', async () => {
    const antes = (await resumo()).resumo;
    await ok('POST', '/financeiro/gastos', { data: hoje, descricao: 'Botijão', categoria: 'Gás', valor_centavos: 1000 });
    const { pool } = banco;
    const c = await pool.query("INSERT INTO fidelidade_clientes (organization_id, nome, whatsapp) VALUES ($1, 'Ana', '5511999990001') RETURNING id", [ids.org]);
    await pool.query("INSERT INTO fidelidade_resgates (organization_id, cliente_id, codigo, selos_usados, descricao_premio, usado_em) VALUES ($1, $2, 'ABC123', 10, 'Dindin', now())", [ids.org, c.rows[0].id]);
    const { resumo: r } = await resumo();
    assert.equal(r.premios_centavos, 10);
    assert.equal(r.lucro_centavos, antes.lucro_centavos - 1000 - 10);
    assert.equal(r.avisos.gas_luz_estimado_centavos, 0);
  });

  it('depósito da 99 compara com o calculado; só gestão e só a própria loja', async () => {
    const corpo = { data: hoje, valor_centavos: 600 };
    assert.equal((await api('POST', '/financeiro/repasses-99', corpo, ids.staff)).status, 403);
    assert.equal((await api('POST', '/financeiro/repasses-99', { ...corpo, valor_centavos: 0 })).status, 400);
    const { id } = await ok('POST', '/financeiro/repasses-99', corpo);
    const { food99 } = await resumo();
    assert.equal(food99.depositado_centavos, 600);
    assert.equal(food99.diferenca_centavos, -16);
    assert.equal((await api('DELETE', `/financeiro/repasses-99/${id}`, undefined, ids.donoB)).status, 404);
    assert.equal((await api('GET', `/relatorios/resumo?de=${hoje}&ate=${hoje}`, undefined, ids.staff)).status, 403);
    const b = await resumo(ids.donoB);
    assert.deepEqual([b.resumo.faturamento_centavos, b.food99.depositado_centavos, b.horas.minutos], [0, 0, 0]);
    assert.equal((await api('DELETE', `/financeiro/repasses-99/${id}`)).status, 204);
  });

  it('ingredientes em reais: comprado, usado, perdido e o que há em estoque; estorno não conta como uso', async () => {
    const id = (await ok('POST', '/insumos', { nome: 'Nutella', embalagem: { quantidade: '1', unidade: 'kg' }, preco: '40,00' })).id;
    const receita = (await ok('POST', '/receitas', {
      nome: 'Nutella', rendimento_unidades: '10', horas: 0, minutos: 0, markup_percentual: '0',
      itens: [{ ingrediente_id: id, quantidade: '200', unidade: 'g' }],
    })).id;
    const product_id = (await ok('POST', '/produtos', { nome: 'Dindin Nutella', receita_id: receita, preco: '6,00' })).id;
    const item = async () => (await resumo()).materiais.itens.find((i) => i.id === id);
    const inicial = await item();
    await banco.pool.query(`INSERT INTO stock_movements (organization_id, item_tipo, item_id, tipo, delta_milesimos, motivo)
      VALUES ($1, 'insumo', $2, 'ajuste', 2000000, 'contagem'), ($1, 'insumo', $2, 'perda', -100000, 'caiu')`, [ids.org, id]);
    const base = inicial ? inicial.saldo_base : 0;
    const freezer = (await resumo()).materiais;
    await ok('POST', '/estoque/produtos/movimentos', { product_id, tipo: 'producao', quantidade: 10, baixar_insumos: true });
    const i = await item();
    // 200 g usados (R$ 8,00), 100 g perdidos (R$ 4,00), resto em estoque a R$ 0,04/g.
    assert.deepEqual([i.usado_centavos, i.usado_base, i.perdido_centavos], [800, 200, 400]);
    assert.equal(i.saldo_base, base + 1700);
    assert.equal(i.estoque_centavos, (base + 1700) * 4);
    const m = (await resumo()).materiais;
    assert.equal(m.freezer_unidades, freezer.freezer_unidades + 10);
    assert.equal(m.freezer_centavos, freezer.freezer_centavos + 800);
    assert.equal(m.estoque_centavos, m.itens.reduce((s, x) => s + x.estoque_centavos, 0));
    assert.ok(m.itens_negativos >= 1, 'o leite vendido sem compra fica negativo e vale zero');
    const v = await vender('balcao', [{ product_id, quantidade: 1 }]);
    await ok('POST', `/pedidos/${v.id}/cancelar`, { motivo: 'teste' });
    assert.equal((await item()).usado_centavos, 800);
    assert.deepEqual((await resumo(ids.donoB)).materiais.itens, []);
  });

  it('cupom só na 99 e até o total', async () => {
    const itens = [{ product_id: ids.coco, quantidade: 1 }];
    for (const [canal, cupom_99] of [['balcao', '1,00'], ['99food', '5,01'], ['99food', 2]]) {
      const r = await api('POST', '/pedidos/venda-rapida', { canal, tipo_entrega: 'retirada', forma: 'pix', itens, cupom_99, chave_idempotencia: `cupom-${canal}-${cupom_99}` });
      assert.equal(r.status, 400, r.texto);
    }
  });

  it('cancelar a venda entregue tira do faturamento e dos descontos; sabor sem custo é avisado; venda antiga é estimada', async () => {
    await ok('POST', `/pedidos/${ids.vendaA}/cancelar`, { motivo: 'Registrei errado' });
    let r = await resumo();
    assert.equal(r.resumo.faturamento_centavos, 1000);
    assert.equal(r.descontos.total_centavos, 0);
    const surpresa = (await ok('POST', '/produtos', { nome: 'Surpresa', preco: '4,00' })).id;
    await vender('balcao', [{ product_id: surpresa, quantidade: 2 }]);
    r = await resumo();
    assert.deepEqual(r.resumo.avisos.sabores_sem_custo, [{ nome: 'Surpresa', unidades: 2 }]);
    // Venda de antes da migração: sem foto, as partes vêm da receita atual e somam o mesmo custo.
    const antes = r.resumo;
    await banco.pool.query('UPDATE orders SET taxas_venda = NULL, cupom_99_centavos = NULL WHERE organization_id = $1', [ids.org]);
    await banco.pool.query('UPDATE order_items SET minutos_trabalho = NULL, mao_obra_centavos = NULL, indireto_centavos = NULL, embalagem_centavos = NULL, preco_tabela_centavos = NULL WHERE organization_id = $1', [ids.org]);
    r = await resumo();
    assert.equal(r.resumo.avisos.vendas_estimadas, 2);
    assert.ok(Math.abs(r.resumo.mao_obra_centavos - antes.mao_obra_centavos) <= 1);
    assert.ok(Math.abs(r.resumo.custo_producao_centavos - antes.custo_producao_centavos) <= 2);
    assert.equal(r.food99.cupom_centavos, 100, 'sem cupom informado, vale os 10% da configuração');
  });
});
