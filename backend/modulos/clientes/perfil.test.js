'use strict';
/** Ficha única do cliente: totais, preferências, cartão, filtros, isolamento e migração dos cartões antigos. */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { criarApp } = require('../../index');
const { emitirAccess } = require('../../utils/tokens');
const { LIMITE_ALTO, criarBanco, subir, chamar, criarOrganizacao, criarUsuario } = require('../../tests/tenant/ambiente');

let banco;
let base;
let fechar;
const ids = {};
const um = async (sql, p) => Number(Object.values((await banco.pool.query(sql, p)).rows[0])[0]);
const get = (caminho, usuario = ids.dona) => chamar(base, 'GET', `/api/clientes${caminho}`, { cookies: { ladoces_access: emitirAccess({ id: usuario }) } });
let numero = 0;
async function pedido(cliente, quando, itens, { status = 'entregue', canal = 'whatsapp', org = ids.a } = {}) {
  const total = itens.reduce((t, [, q]) => t + q * 500, 0);
  numero += 1;
  const id = await um(
    `INSERT INTO orders (organization_id, numero, customer_id, canal, status, tipo_entrega, subtotal_centavos, total_centavos, custo_total_centavos, created_at)
     VALUES ($1, $2, $3, $4, $5, 'retirada', $6, $6, 0, $7) RETURNING id`, [org, numero, cliente, canal, status, total, quando]);
  for (const [nome, q] of itens) {
    await banco.pool.query(
      `INSERT INTO order_items (organization_id, order_id, nome_produto, quantidade, preco_unitario_centavos, total_centavos, custo_unitario_centavos, custo_total_centavos)
       VALUES ($1, $2, $3, $4, 500, $5, 0, 0)`, [org, id, nome, q, q * 500]);
  }
  return id;
}

describe('/api/clientes: ficha única', () => {
  before(async () => {
    banco = await criarBanco('clientes_perfil');
    const { pool } = banco;
    ids.a = await criarOrganizacao(pool, { nome: 'A', slug: 'perfil-a' });
    ids.b = await criarOrganizacao(pool, { nome: 'B', slug: 'perfil-b' });
    ids.dona = await criarUsuario(pool, { org: ids.a, email: 'a@perfil.test', papel: 'owner', nome: 'Dona' });
    ids.outra = await criarUsuario(pool, { org: ids.b, email: 'b@perfil.test', papel: 'owner', nome: 'Outra' });
    const cli = (org, nome, tel, nasc = null) => um(
      'INSERT INTO customers (organization_id, nome, telefone, data_nascimento) VALUES ($1, $2, $3, $4) RETURNING id', [org, nome, tel, nasc]);
    ids.maria = await cli(ids.a, 'Maria', '5511911112222');
    ids.joao = await cli(ids.a, 'João', null);
    ids.alheio = await cli(ids.b, 'Alheio', '5511911112222');
    ids.cartao = await um(
      `INSERT INTO fidelidade_clientes (organization_id, nome, whatsapp, selos_atuais, total_selos_historico)
       VALUES ($1, 'Maria', '5511911112222', 10, 10) RETURNING id`, [ids.a]);
    await um(`INSERT INTO fidelidade_clientes (organization_id, nome, whatsapp, selos_atuais) VALUES ($1, 'Bia', '5511933334444', 2) RETURNING id`, [ids.a]);
    // Reaplica a migração sobre cartões sem vínculo, como em um banco antigo.
    await pool.query(fs.readFileSync(path.join(__dirname, '../../db/migrations/0027_cartao_com_cliente.sql'), 'utf8'));
    // Segundas-feiras à tarde no horário de Brasília.
    await pedido(ids.maria, '2026-01-05T18:00:00Z', [['Coco', 2]]);
    ids.venda = await pedido(ids.maria, '2026-01-12T18:00:00Z', [['Coco', 1], ['Uva', 1]]);
    await pedido(ids.maria, '2026-01-19T18:00:00Z', [['Uva', 9]], { status: 'cancelado' });
    await pedido(ids.maria, '2026-01-20T18:00:00Z', [['Uva', 9]], { status: 'recebido' });
    await pedido(ids.alheio, '2026-01-05T18:00:00Z', [['Uva', 50]], { org: ids.b });
    ({ base, fechar } = await subir(criarApp({ pool, limites: LIMITE_ALTO })));
  });
  after(async () => {
    await fechar?.();
    await banco?.derrubar();
  });

  it('a migração liga o cartão ao cadastro do mesmo telefone e cria o que falta, sem duplicar', async () => {
    const { rows } = await banco.pool.query('SELECT nome, customer_id FROM fidelidade_clientes WHERE organization_id = $1 ORDER BY nome', [ids.a]);
    assert.equal(Number(rows[1].customer_id), ids.maria);
    assert.ok(rows[0].customer_id);
    assert.equal(await um('SELECT count(*) FROM customers WHERE organization_id = $1', [ids.a]), 3);
  });

  it('lista junta compras concretizadas, favorito e selos; a outra loja não aparece', async () => {
    const r = await get('/perfis');
    assert.equal(r.status, 200, r.texto);
    assert.deepEqual(r.json.items.map((c) => c.nome), ['Bia', 'João', 'Maria']);
    const maria = r.json.items[2];
    assert.equal(maria.compras, 2);
    assert.equal(maria.total_gasto_centavos, 2000);
    assert.equal(maria.sabor_favorito, 'Coco');
    assert.equal(maria.cartao.selos_atuais, 10);
    assert.equal(r.json.items[1].cartao, null);
    assert.equal(r.json.fidelidade.selos_necessarios, 10);
  });

  it('filtros, ordem e busca por telefone com máscara', async () => {
    const nomes = async (q) => (await get(`/perfis?${q}`)).json.items.map((c) => c.nome);
    assert.deepEqual(await nomes('filtro=premio'), ['Maria']);
    assert.deepEqual(await nomes('filtro=cartao&ordem=selos'), ['Maria', 'Bia']);
    assert.deepEqual(await nomes('filtro=sumidos'), ['Maria']);
    assert.deepEqual(await nomes('filtro=aniversario'), []);
    assert.deepEqual(await nomes(`q=${encodeURIComponent('(11) 91111-2222')}`), ['Maria']);
    assert.deepEqual(await nomes('q=jo'), ['João']);
    assert.equal((await get('/perfis?filtro=constructor')).status, 400);
    assert.equal((await get('/perfis?ordem=id')).status, 400);
  });

  it('a ficha traz preferências, média e compras com itens; pendente e cancelada só no histórico', async () => {
    const { json } = await get(`/${ids.maria}/perfil`);
    assert.deepEqual(json.preferencias.sabores.map((s) => [s.sabor, s.quantidade]), [['Coco', 3], ['Uva', 1]]);
    assert.deepEqual([json.preferencias.canal, json.preferencias.dia_semana, json.preferencias.periodo, json.preferencias.intervalo_dias],
      ['whatsapp', 'segunda', 'tarde', 7]);
    assert.equal(json.ticket_medio_centavos, 1000);
    assert.equal(json.compras_recentes.length, 4);
    assert.deepEqual(json.compras_recentes[2].itens, [{ nome: 'Coco', quantidade: 1 }, { nome: 'Uva', quantidade: 1 }]);
  });

  it('etiqueta do cartão soma no sabor, mas não em dobro quando já está na venda dele', async () => {
    const { pool } = banco;
    const produto = await um(`INSERT INTO products (organization_id, nome, preco_centavos) VALUES ($1, 'Uva', 500) RETURNING id`, [ids.a]);
    const mov = await chamar(base, 'POST', '/api/estoque/produtos/movimentos', {
      cookies: { ladoces_access: emitirAccess({ id: ids.dona }) },
      corpo: { product_id: produto, tipo: 'producao', quantidade: 3, fabricado_em: '2026-01-10', validade_dias: 3000, gerar_etiquetas: true },
    });
    assert.equal(mov.status, 201, mov.texto);
    const codigo = (c, venda) => pool.query(
      `INSERT INTO fidelidade_codigos (organization_id, codigo, expira_em, usado_em, usado_por_cliente_id, lote_id, pedido_id)
       VALUES ($1, $2, now() + interval '9 days', now(), $3, $4, $5)`, [ids.a, c, ids.cartao, mov.json.lote.id, venda]);
    await codigo('ZZZ2', ids.venda);
    await codigo('ZZZ3', null);
    const { json } = await get(`/${ids.maria}/perfil`);
    assert.equal(json.preferencias.sabores.find((s) => s.sabor === 'Uva').quantidade, 2);
    assert.deepEqual(json.compras_recentes[2].lotes, [mov.json.lote.codigo_lote]);
  });

  it('ficha de outra loja é 404; id inválido 400; sem login 401', async () => {
    assert.equal((await get(`/${ids.alheio}/perfil`)).status, 404);
    assert.equal((await get('/abc/perfil')).status, 400);
    assert.equal((await chamar(base, 'GET', '/api/clientes/perfis')).status, 401);
  });
});
