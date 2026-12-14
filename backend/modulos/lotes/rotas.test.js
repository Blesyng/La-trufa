'use strict';
/** Lote de produção com etiquetas: códigos por unidade, vínculo sabor/lote/cliente, página pública e isolamento. */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { criarApp } = require('../../index');
const { emitirAccess } = require('../../utils/tokens');
const { LIMITE_ALTO, criarBanco, subir, chamar, criarOrganizacao, criarUsuario } = require('../../tests/tenant/ambiente');

let banco;
let base;
let fechar;
const ids = {};
const cookie = (id) => ({ ladoces_access: emitirAccess({ id }) });
const umValor = async (sql, params) => Object.values((await banco.pool.query(sql, params)).rows[0])[0];

const produzir = (usuario, corpo = {}) => chamar(base, 'POST', '/api/estoque/produtos/movimentos', {
  cookies: cookie(usuario),
  corpo: {
    product_id: ids.coco, tipo: 'producao', quantidade: 30, fabricado_em: '2026-01-10', validade_dias: 3650,
    gerar_etiquetas: true, ...corpo,
  },
});

const modo = async (codigoPor) => {
  const r = await chamar(base, 'PATCH', '/api/fidelidade/config', { cookies: cookie(ids.dona), corpo: { codigo_por: codigoPor } });
  assert.equal(r.json.config?.codigo_por, codigoPor, r.texto);
};
const post = (caminho, corpo, usuario = ids.dona) => chamar(base, 'POST', caminho, { cookies: cookie(usuario), corpo });
const lerLote = async (id) => (await chamar(base, 'GET', `/api/lotes/${id}`, { cookies: cookie(ids.dona) })).json.lote;
const vender = async (itens, cliente) => {
  const r = await post('/api/pedidos', {
    canal: 'balcao', tipo_entrega: 'retirada', ...(cliente ? { customer_id: cliente } : {}),
    itens: itens.map(([product_id, quantidade]) => ({ product_id, quantidade })),
  });
  assert.equal(r.status, 201, r.texto);
  return r.json;
};

async function comToken(metodo, caminho, token, corpo) {
  const r = await fetch(base + caminho, {
    method: metodo,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  return { status: r.status, json: await r.json() };
}

async function novoCliente(nome, whatsapp) {
  const r = await comToken('POST', '/api/fidelidade/publico/cadastro', null, { l: 'lote-a', nome, whatsapp });
  assert.equal(r.status, 201);
  return r.json.token;
}

describe('/api/lotes', () => {
  before(async () => {
    banco = await criarBanco('lotes_rotas');
    const { pool } = banco;
    ids.orgA = await criarOrganizacao(pool, { nome: 'Loja A', slug: 'lote-a' });
    ids.orgB = await criarOrganizacao(pool, { nome: 'Loja B', slug: 'lote-b' });
    ids.dona = await criarUsuario(pool, { org: ids.orgA, email: 'dona@a.test', papel: 'owner', nome: 'Dona' });
    ids.staff = await criarUsuario(pool, { org: ids.orgA, email: 'staff@a.test', papel: 'staff', nome: 'Staff' });
    ids.donoB = await criarUsuario(pool, { org: ids.orgB, email: 'dono@b.test', papel: 'owner', nome: 'Dono B' });
    const insumo = (nome, tipo, unidade, alergenos) => umValor(
      `INSERT INTO ingredients (organization_id, nome, tipo, unidade_base, tamanho_embalagem_base, preco_embalagem_centavos, alergenos)
       VALUES ($1, $2, $3, $4, 1000, 500, $5) RETURNING id`, [ids.orgA, nome, tipo, unidade, alergenos]);
    const leite = await insumo('Leite', 'ingrediente', 'ml', ['leite']);
    const coco = await insumo('Coco ralado', 'ingrediente', 'g', []);
    const condensado = await insumo('Leite condensado', 'ingrediente', 'g', ['leite', 'soja']);
    const saquinho = await insumo('Saquinho', 'embalagem', 'un', []);
    const receita = await umValor(
      `INSERT INTO recipes (organization_id, nome, rendimento_unidades) VALUES ($1, 'Dindin de coco', 30) RETURNING id`, [ids.orgA]);
    for (const [ing, qtd, un] of [[coco, 200, 'g'], [leite, 2, 'L'], [condensado, 790, 'g'], [saquinho, 30, 'un']]) {
      await pool.query(
        'INSERT INTO recipe_items (organization_id, recipe_id, ingredient_id, quantidade, unidade) VALUES ($1, $2, $3, $4, $5)',
        [ids.orgA, receita, ing, qtd, un]);
    }
    const produto = async (org, nome, rec) => Number(await umValor(
      `INSERT INTO products (organization_id, nome, preco_centavos, receita_id) VALUES ($1, $2, 500, $3) RETURNING id`, [org, nome, rec]));
    ids.coco = await produto(ids.orgA, 'Coco', receita);
    ids.uva = await produto(ids.orgA, 'Uva', null);
    ids.condensado = condensado;
    const app = criarApp({ pool, limites: LIMITE_ALTO });
    ({ base, fechar } = await subir(app));
    await modo('unidade');
  });

  after(async () => {
    await fechar?.();
    await banco?.derrubar();
  });

  it('lote de 30: 30 códigos diferentes, ligados ao lote, válidos até a validade do produto + 15 dias', async () => {
    const r = await produzir(ids.staff);
    assert.equal(r.status, 201, r.texto);
    assert.equal(r.json.lote.codigo_lote, 'L260110-01');
    assert.equal(r.json.saldo_unidades, 30);
    const d = await chamar(base, 'GET', `/api/lotes/${r.json.lote.id}`, { cookies: cookie(ids.staff) });
    assert.equal(d.status, 200);
    assert.equal(new Set(d.json.lote.codigos.map((c) => c.codigo)).size, 30);
    assert.deepEqual(d.json.lote.ingredientes, ['Leite', 'Leite condensado', 'Coco ralado']);
    assert.deepEqual(d.json.lote.alergenos, ['leite', 'soja']);
    const folga = Number(await umValor(
      `SELECT min((c.expira_em AT TIME ZONE 'America/Sao_Paulo')::date - l.validade_em) FROM fidelidade_codigos c
         JOIN lotes_producao l ON l.id = c.lote_id WHERE l.id = $1`, [r.json.lote.id]));
    assert.equal(folga, 15);
  });

  it('a sequência do lote é por loja e dia, sem repetir em produções simultâneas', async () => {
    const rs = await Promise.all([1, 2, 3].map(() => produzir(ids.dona, { quantidade: 1, fabricado_em: '2026-02-01' })));
    assert.deepEqual(rs.map((r) => r.json.lote.codigo_lote).sort(), ['L260201-01', 'L260201-02', 'L260201-03']);
  });

  it('sem gerar_etiquetas nada muda; sem validade, acima do teto ou em perda é recusado e não grava', async () => {
    const semLote = await produzir(ids.dona, { gerar_etiquetas: undefined });
    assert.equal(semLote.status, 201);
    assert.ok(!('lote' in semLote.json));
    const antes = await umValor('SELECT count(*)::int FROM stock_movements');
    for (const corpo of [
      { fabricado_em: undefined, validade_dias: undefined }, { quantidade: 301 }, { gerar_etiquetas: 'sim' },
      { tipo: 'perda', fabricado_em: undefined, validade_dias: undefined },
    ]) {
      assert.equal((await produzir(ids.dona, corpo)).status, 400, JSON.stringify(corpo));
    }
    assert.equal(await umValor('SELECT count(*)::int FROM stock_movements'), antes);
  });

  it('cliente cadastra o código: painel mostra sabor, lote, data, quantos comprou e o favorito', async () => {
    const coco = (await produzir(ids.dona, { quantidade: 3 })).json.lote;
    const uva = (await produzir(ids.dona, { quantidade: 1, product_id: ids.uva })).json.lote;
    const codigos = async (id) => (await chamar(base, 'GET', `/api/lotes/${id}`, { cookies: cookie(ids.dona) })).json.lote.codigos;
    const doCoco = await codigos(coco.id);
    const token = await novoCliente('Maria Lote', '11988887777');
    for (const c of [doCoco[0], doCoco[1], (await codigos(uva.id))[0]]) {
      assert.equal((await comToken('POST', '/api/fidelidade/publico/validar', token, { codigo: c.codigo })).status, 200);
    }
    assert.equal((await comToken('POST', '/api/fidelidade/publico/validar', token, { codigo: doCoco[0].codigo })).status, 400);

    const { leads } = (await chamar(base, 'GET', '/api/fidelidade/leads', { cookies: cookie(ids.dona) })).json;
    const maria = leads.find((l) => l.nome === 'Maria Lote');
    assert.equal(maria.sabor_favorito, 'Coco');
    assert.equal(maria.selos_atuais, 3);
    const { lead } = (await chamar(base, 'GET', `/api/fidelidade/leads/${maria.id}`, { cookies: cookie(ids.dona) })).json;
    assert.deepEqual(lead.sabores_etiquetas.map((s) => [s.sabor, s.quantidade]), [['Coco', 2], ['Uva', 1]]);
    const ganho = lead.historico.find((h) => h.codigo === doCoco[0].codigo);
    assert.equal(ganho.codigo_lote, coco.codigo_lote);
    assert.equal(ganho.sabores, 'Coco');

    assert.equal((await codigos(coco.id))[0].cliente_nome, 'Maria Lote');
    const { lotes } = (await chamar(base, 'GET', '/api/lotes', { cookies: cookie(ids.dona) })).json;
    assert.equal(lotes.find((l) => l.id === coco.id).cadastrados, 2);
    const lista = (await chamar(base, 'GET', '/api/fidelidade/codigos?status=validado', { cookies: cookie(ids.dona) })).json.codigos;
    assert.equal(lista.find((c) => c.codigo === doCoco[0].codigo).codigo_lote, coco.codigo_lote);
    const ins = (await chamar(base, 'GET', '/api/fidelidade/insights', { cookies: cookie(ids.dona) })).json;
    assert.deepEqual(ins.sabores_etiquetas, [{ sabor: 'Coco', quantidade: 2 }, { sabor: 'Uva', quantidade: 1 }]);
  });

  it('página pública: só dados da etiqueta; token errado é 404', async () => {
    const { lote } = (await produzir(ids.dona, { quantidade: 1 })).json;
    const r = await chamar(base, 'GET', `/api/lotes/publico/${lote.token}`);
    assert.equal(r.status, 200);
    assert.deepEqual(Object.keys(r.json).sort(),
      ['alergenos', 'codigo_lote', 'contem_lactose', 'fabricado_em', 'ingredientes', 'loja', 'nutricao', 'sabor_nome', 'validade_em']);
    assert.equal(r.json.fabricado_em, '2026-01-10');
    for (const t of ['AAAAAAAAAA', 'x', lote.codigo_lote]) {
      assert.equal((await chamar(base, 'GET', `/api/lotes/publico/${t}`)).status, 404);
    }
  });

  it('outra loja recebe 404, lista vazia; sem login é 401', async () => {
    const { lote } = (await produzir(ids.dona, { quantidade: 1 })).json;
    const b = { cookies: cookie(ids.donoB) };
    assert.equal((await chamar(base, 'GET', `/api/lotes/${lote.id}`, b)).status, 404);
    assert.equal((await chamar(base, 'POST', `/api/lotes/${lote.id}/atualizar-composicao`, b)).status, 404);
    assert.deepEqual((await chamar(base, 'GET', '/api/lotes', b)).json.lotes, []);
    assert.equal((await chamar(base, 'GET', `/api/lotes/${lote.id}`)).status, 401);
  });

  it('a composição é uma cópia: só muda quando a loja pede para atualizar', async () => {
    const { lote } = (await produzir(ids.dona, { quantidade: 1 })).json;
    await banco.pool.query("UPDATE ingredients SET alergenos = '{leite,castanhas}' WHERE id = $1", [ids.condensado]);
    const ler = async (m, s = '') => (await chamar(base, m, `/api/lotes/${lote.id}${s}`, { cookies: cookie(ids.dona) })).json.lote.alergenos;
    assert.deepEqual(await ler('GET'), ['leite', 'soja']);
    assert.deepEqual(await ler('POST', '/atualizar-composicao'), ['castanhas', 'leite']);
  });

  it('tabela nutricional: calcula, congela quando completa e se conserta sozinha quando faltava valor', async () => {
    const { lote } = (await produzir(ids.dona, { quantidade: 1 })).json;
    const publica = async () => (await chamar(base, 'GET', `/api/lotes/publico/${lote.token}`)).json;
    const antes = await publica();
    // Leite 2 L (2060 g), condensado 790 g, coco ralado 200 g, 30 unidades: 101,67 g cada.
    assert.equal(antes.nutricao.porcao_g, 102);
    assert.equal(antes.nutricao.linhas.kcal.por_porcao, Math.round((20.6 * 61 + 7.9 * 313 + 2 * 660) / 30));
    assert.equal(antes.contem_lactose, true);
    assert.equal(antes.nutricao.estimado, true);

    const mudar = (nutricao) => chamar(base, 'PATCH', `/api/insumos/${ids.condensado}`, { cookies: cookie(ids.dona), corpo: { nutricao } });
    const por100 = { ...Object.fromEntries(Object.keys(antes.nutricao.linhas).map((n) => [n, 0])), kcal: 300 };
    assert.equal((await mudar({ por_100: { ...por100, acucares_totais_g: 5 } })).status, 400, 'parte maior que o todo');
    assert.equal((await mudar({ por_100: { kcal: 1 } })).status, 400, 'faltam campos');
    assert.equal((await mudar({ por_100: por100 })).json.nutricao.por_100.kcal, 300);
    assert.deepEqual(await publica(), antes, 'o lote completo não muda');
    await post(`/api/lotes/${lote.id}/atualizar-composicao`);
    assert.notDeepEqual((await publica()).nutricao, antes.nutricao);
    assert.equal((await mudar(null)).json.nutricao, null);

    const renomear = (nome) => chamar(base, 'PATCH', `/api/insumos/${ids.condensado}`, { cookies: cookie(ids.dona), corpo: { nome } });
    await renomear('Creme misterioso');
    const falta = (await produzir(ids.dona, { quantidade: 1 })).json.lote;
    assert.deepEqual((await lerLote(falta.id)).nutricao.faltando, [{ nome: 'Creme misterioso', motivo: 'valores' }]);
    assert.equal((await chamar(base, 'GET', `/api/lotes/publico/${falta.token}`)).json.nutricao, null);
    await renomear('Leite condensado');
    assert.equal((await chamar(base, 'GET', `/api/lotes/publico/${falta.token}`)).json.nutricao.porcao_g, 102);
  });

  it('produção antiga sem etiqueta vira lote sem mexer no saldo; não duplica nem vaza para outra loja', async () => {
    await produzir(ids.dona, { gerar_etiquetas: undefined, quantidade: 8, fabricado_em: undefined, validade_dias: undefined });
    const sem = (await chamar(base, 'GET', '/api/lotes/sem-etiqueta', { cookies: cookie(ids.dona) })).json.producoes[0];
    assert.equal(sem.quantidade, 8);
    const doSabor = async (id, rota) => (await chamar(base, 'GET', `/api/lotes${rota}?produto=${id}`, { cookies: cookie(ids.dona) })).json;
    assert.ok((await doSabor(ids.coco, '/sem-etiqueta')).producoes.some((p) => p.movimento_id === sem.movimento_id));
    assert.ok(!(await doSabor(ids.uva, '/sem-etiqueta')).producoes.some((p) => p.movimento_id === sem.movimento_id));
    assert.ok((await doSabor(ids.coco, '')).lotes.every((l) => l.product_id === ids.coco));
    assert.equal((await chamar(base, 'GET', '/api/lotes?produto=x', { cookies: cookie(ids.dona) })).status, 400);
    const saldo = () => umValor("SELECT sum(delta_milesimos) FROM stock_movements WHERE item_tipo = 'produto'");
    const antes = await saldo();
    const corpo = { movimento_id: sem.movimento_id, quantidade: 6, fabricado_em: '2026-03-01', validade_em: '2035-03-01' };
    assert.equal((await post('/api/lotes', corpo, ids.donoB)).status, 404);
    assert.equal((await post('/api/lotes', { ...corpo, validade_em: '2026-03-01' })).status, 400);
    const rs = await Promise.all([post('/api/lotes', corpo), post('/api/lotes', corpo)]);
    assert.deepEqual(rs.map((r) => r.status).sort(), [200, 404]);
    const { lote } = rs.find((r) => r.status === 200).json;
    assert.equal(lote.codigo_lote, 'L260301-01');
    assert.equal(lote.codigos.length, 6);
    assert.equal(await saldo(), antes);
    assert.deepEqual((await chamar(base, 'GET', '/api/lotes/sem-etiqueta', { cookies: cookie(ids.donoB) })).json.producoes, []);
  });

  it('editar lote: datas, prazo dos códigos e quantidade, sem mexer em etiqueta já usada', async () => {
    const { lote } = (await produzir(ids.dona, { quantidade: 3, fabricado_em: '2026-04-01', validade_dias: 3000 })).json;
    const editar = (corpo, quem = ids.dona) => chamar(base, 'PATCH', `/api/lotes/${lote.id}`, { cookies: cookie(quem), corpo });
    const datas = { fabricado_em: '2026-04-02', validade_em: '2035-01-31' };
    const prazo = () => umValor("SELECT min((expira_em AT TIME ZONE 'America/Sao_Paulo')::date - '2035-01-31'::date) FROM fidelidade_codigos WHERE lote_id = $1 AND cancelado_em IS NULL", [lote.id]);
    const primeiros = (await lerLote(lote.id)).codigos.map((c) => c.codigo);
    const maior = await editar({ ...datas, quantidade: 5 });
    assert.equal(maior.status, 200, maior.texto);
    assert.equal(maior.json.lote.codigo_lote, lote.codigo_lote);
    assert.deepEqual(maior.json.lote.codigos.slice(0, 3).map((c) => c.codigo), primeiros);
    assert.equal(maior.json.lote.codigos.length, 5);
    assert.equal(await prazo(), 15);
    const freezer = (await chamar(base, 'GET', '/api/estoque/produtos', { cookies: cookie(ids.dona) })).json.items.find((p) => p.id === ids.coco);
    assert.ok(freezer.lotes.some((l) => l.validade_em === '2035-01-31'));

    const token = await novoCliente('Rita', '11966665555');
    for (const c of primeiros.slice(0, 2)) await comToken('POST', '/api/fidelidade/publico/validar', token, { codigo: c });
    assert.equal((await editar({ ...datas, quantidade: 1 })).status, 409);
    assert.equal((await lerLote(lote.id)).quantidade, 5, 'recusou tudo');
    assert.deepEqual((await editar({ ...datas, quantidade: 2 })).json.lote.codigos.map((c) => c.codigo), primeiros.slice(0, 2));
    assert.equal((await editar({ ...datas, quantidade: 2 }, ids.donoB)).status, 404);
    assert.equal((await editar({ ...datas, quantidade: 301 })).status, 400);
  });

  it('código por venda: lote sai sem código e a venda gera um só; por unidade é o contrário', async () => {
    assert.equal((await chamar(base, 'PATCH', '/api/fidelidade/config', { cookies: cookie(ids.dona), corpo: { codigo_por: 'x' } })).status, 400);
    await modo('venda');
    const { lote } = (await produzir(ids.dona, { quantidade: 5 })).json;
    assert.deepEqual((await lerLote(lote.id)).codigos, []);
    assert.equal((await post(`/api/lotes/${lote.id}/codigos`)).status, 409);
    const venda = await vender([[ids.coco, 5]]);
    assert.equal((await post('/api/fidelidade/codigos', { pedido_id: venda.id })).json.codigos.length, 1);

    await modo('unidade');
    const outra = await vender([[ids.coco, 5]]);
    assert.deepEqual((await post('/api/fidelidade/codigos', { pedido_id: outra.id })).json.codigos, []);
    const [a, b] = await Promise.all([post(`/api/lotes/${lote.id}/codigos`), post(`/api/lotes/${lote.id}/codigos`)]);
    assert.deepEqual([a.status, b.status], [200, 200]);
    assert.equal((await lerLote(lote.id)).codigos.length, 5);
    assert.equal((await post(`/api/lotes/${lote.id}/codigos`, {}, ids.donoB)).status, 404);
  });

  it('vincular etiquetas à venda mostra comprador e data no lote, e recusa o que não bate', async () => {
    const { lote } = (await produzir(ids.dona, { quantidade: 4 })).json;
    const cods = (await lerLote(lote.id)).codigos.map((c) => c.codigo);
    const joana = (await post('/api/clientes', { nome: 'Joana' })).json;
    const venda = await vender([[ids.coco, 2]], joana.id);
    const vincular = (pedido, codigos, quem) => post('/api/fidelidade/codigos/vincular', { pedido_id: pedido, codigos }, quem);

    assert.equal((await vincular(venda.id, cods.slice(0, 3))).status, 409, 'mais etiquetas que unidades');
    assert.equal((await lerLote(lote.id)).codigos[0].vendido_em, null, 'recusou tudo');
    assert.equal((await vincular(venda.id, ['0000'])).status, 404);
    assert.equal((await vincular(venda.id, [cods[0]], ids.donoB)).status, 404);
    assert.equal((await vincular(venda.id, [])).status, 400);
    for (let i = 0; i < 2; i++) assert.equal((await vincular(venda.id, [cods[0].toLowerCase(), cods[1]])).status, 200);
    const depois = (await lerLote(lote.id)).codigos;
    assert.equal(depois[0].comprador_nome, 'Joana');
    assert.ok(depois[0].vendido_em);

    const uva = await vender([[ids.uva, 1]]);
    assert.equal((await vincular(uva.id, [cods[2]])).status, 409, 'sabor diferente');
    const outra = await vender([[ids.coco, 1]]);
    assert.equal((await vincular(outra.id, [cods[0]])).status, 409, 'já em outra venda');
    assert.equal((await post(`/api/pedidos/${venda.id}/cancelar`, { motivo: 'Desistiu da compra' })).status, 200);
    assert.equal((await vincular(outra.id, [cods[0]])).status, 200, 'venda cancelada libera a etiqueta');
  });

  it('comprador só com nome vira o cadastro completo quando a mesma pessoa registra; presente não troca', async () => {
    const { lote } = (await produzir(ids.dona, { quantidade: 2 })).json;
    const cods = (await lerLote(lote.id)).codigos.map((c) => c.codigo);
    const dono = (pedido) => umValor('SELECT c.telefone FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.id = $1', [pedido]);
    const token = await novoCliente('Cláudia Souza', '11977776666');
    for (const [i, nome, esperado] of [[0, 'claudia', '5511977776666'], [1, 'Pedro', null]]) {
      const cli = (await post('/api/clientes', { nome })).json;
      const venda = await vender([[ids.coco, 1]], cli.id);
      assert.equal((await post('/api/fidelidade/codigos/vincular', { pedido_id: venda.id, codigos: [cods[i]] })).status, 200);
      assert.equal((await comToken('POST', '/api/fidelidade/publico/validar', token, { codigo: cods[i] })).status, 200);
      assert.equal(await dono(venda.id), esperado);
    }
  });
});
