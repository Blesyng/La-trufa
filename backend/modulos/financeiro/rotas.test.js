'use strict';
/**
 * Testes do módulo financeiro (/api/financeiro/gastos): classificação de gastos de insumos vs
 * outros, rastreabilidade de origem (origem_tipo / origem_id), papéis e isolamento entre lojas.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { criarApp } = require('../../index');
const { emitirAccess } = require('../../utils/tokens');
const { ehCompraDeInsumo, grupoDoGasto } = require('../relatorios/calculo');
const {
  LIMITE_ALTO,
  criarBanco,
  subir,
  chamar,
  criarOrganizacao,
  criarUsuario,
} = require('../../tests/tenant/ambiente');

const ids = {};
let banco;
let base;
let fechar;

const cookieDe = (id) => ({ ladoces_access: emitirAccess({ id }) });

describe('financeiro: classificação de categorias (puro)', () => {
  it('reconhece compra de ingrediente/embalagem sem diferenciar maiúsculas, acento nem espaços; utensílio não é', () => {
    for (const cat of ['Insumos', 'insumos', 'INSUMOS', 'Ingredientes', 'Embalagem', '  embalagem  ', 'EMBALAGENS']) {
      assert.equal(ehCompraDeInsumo(cat), true, cat);
    }
    for (const cat of ['Utensílios', 'UTENSÍLIOS', 'utensilios', 'Aluguel', 'fixo', 'outros', 'Gás', 'Energia', '', null, undefined]) {
      assert.equal(ehCompraDeInsumo(cat), false, String(cat));
    }
  });
});

describe('financeiro: grupos fixos de gasto (puro)', () => {
  it('dados antigos caem nos três grupos; utensílio ganha da categoria e da origem na Despensa', () => {
    for (const cat of ['Insumo', 'Insumos', 'Ingrediente', 'Ingredientes', 'EMBALAGEM', 'embalagens']) {
      assert.equal(grupoDoGasto(cat), 'ingredientes', cat);
    }
    for (const cat of ['Utensílio', 'Utensílios', 'utensilios']) assert.equal(grupoDoGasto(cat), 'utensilios', cat);
    for (const cat of ['Gás', 'Energia', 'Anúncios', 'Aluguel', 'outros', '', null]) assert.equal(grupoDoGasto(cat), 'contas', String(cat));
    // Origem na Despensa: item do tipo utensílio vence a categoria; ingrediente/embalagem sem categoria conhecida também.
    assert.equal(grupoDoGasto('Insumos', 'utensilio'), 'utensilios');
    assert.equal(grupoDoGasto('Outros', 'utensilio'), 'utensilios');
    assert.equal(grupoDoGasto('Outros', 'ingrediente'), 'ingredientes');
    assert.equal(grupoDoGasto('Outros', 'embalagem'), 'ingredientes');
  });
});

describe('financeiro: /api/financeiro/gastos', () => {
  before(async () => {
    banco = await criarBanco('financeiro');
    const { pool } = banco;

    ids.orgA = await criarOrganizacao(pool, { nome: 'Doces Fin A', slug: 'fin-a' });
    ids.orgB = await criarOrganizacao(pool, { nome: 'Doces Fin B', slug: 'fin-b' });
    ids.donaA = await criarUsuario(pool, { org: ids.orgA, email: 'dona@fin-a.test', papel: 'owner', nome: 'Dona A' });
    ids.gerenteA = await criarUsuario(pool, { org: ids.orgA, email: 'gerente@fin-a.test', papel: 'manager', nome: 'Gerente A' });
    ids.staffA = await criarUsuario(pool, { org: ids.orgA, email: 'staff@fin-a.test', papel: 'staff', nome: 'Staff A' });
    ids.donoB = await criarUsuario(pool, { org: ids.orgB, email: 'dono@fin-b.test', papel: 'owner', nome: 'Dono B' });

    ({ base, fechar } = await subir(criarApp({ pool, limites: LIMITE_ALTO })));
  });

  after(async () => {
    if (fechar) await fechar();
    if (banco) await banco.derrubar();
  });

  const gastos = (metodo, caminho, corpo, cookies = cookieDe(ids.donaA)) =>
    chamar(base, metodo, `/api/financeiro/gastos${caminho}`, { cookies, corpo });

  it('POST aceita Insumos, Utensílios, Ingredientes, Embalagem e retorna origem_tipo/origem_id nulos', async () => {
    const r = await gastos('POST', '', {
      data: '2026-07-02',
      descricao: 'Compra avulsa de leite condensado',
      categoria: 'Insumos',
      valor_centavos: 1850,
      // Tentativa de forjar origem e loja deve ser ignorada.
      origem_tipo: 'insumo',
      origem_id: 999,
      organization_id: ids.orgB,
    });
    assert.equal(r.status, 201, r.texto);
    assert.equal(r.json.categoria, 'Insumos');
    assert.equal(r.json.valor_centavos, 1850);
    assert.equal(r.json.origem_tipo, null);
    assert.equal(r.json.origem_id, null);
    assert.equal('organization_id' in r.json, false);

    for (const [descricao, categoria, valor] of [
      ['Chocolate em pó', 'Ingredientes', 2400],
      ['Saquinhos gourmet', 'Embalagem', 1100],
      ['Espátula de silicone', 'Utensílios', 1950],
      ['Peneira fina', 'utensilios', 700],
      ['Tigela inox', 'UTENSÍLIOS', 1500],
      ['Conta de energia', 'Energia', 9500],
      ['Anúncio Instagram', 'outros', 3000],
    ]) {
      const criado = await gastos('POST', '', { data: '2026-07-05', descricao, categoria, valor_centavos: valor });
      assert.equal(criado.status, 201, `${categoria}: ${criado.texto}`);
    }

    // Também registra uma compra pela Despensa para conferir origem_tipo='insumo' e origem_id no GET.
    const insumo = await chamar(base, 'POST', '/api/insumos', {
      cookies: cookieDe(ids.donaA),
      corpo: {
        nome: 'Termômetro culinário',
        tipo: 'utensilio',
        embalagem: { quantidade: '1', unidade: 'un' },
        preco: '55,00',
        registrar_financeiro: true,
        data_compra: '2026-07-10',
      },
    });
    assert.equal(insumo.status, 201, insumo.texto);

    // Gasto da loja B no mesmo mês não entra nos totais da loja A.
    const daB = await gastos(
      'POST',
      '',
      { data: '2026-07-05', descricao: 'Compra da loja B', categoria: 'Insumos', valor_centavos: 99999 },
      cookieDe(ids.donoB)
    );
    assert.equal(daB.status, 201);

    // Totais da loja A em 2026-07 conferidos à mão:
    // Compras de ingrediente/embalagem: 1850 + 2400 + 1100 = 5350 (utensílios e outros não entram)
    // Total:   27500
    const lista = await gastos('GET', '?mes=2026-07');
    assert.equal(lista.status, 200);
    assert.equal(lista.json.mes, '2026-07');
    assert.equal(lista.json.total_centavos, 27500);
    assert.equal(lista.json.total_compras_insumos_centavos, 5350);
    assert.equal('total_insumos_centavos' in lista.json, false);
    assert.equal('total_outros_centavos' in lista.json, false);
    assert.equal(lista.json.itens.length, 9);
    // Três grupos fixos (conta à mão): ingredientes 1850+2400+1100 = 5350; utensílios 1950+700+1500+5500 = 9650;
    // contas da casa 9500+3000 = 12500; soma 27500. O filtro, os subtotais e o lucro usam este mesmo grupo.
    assert.deepEqual(lista.json.subtotais, { ingredientes: 5350, utensilios: 9650, contas: 12500 });
    const grupoDe = (descricao) => lista.json.itens.find((i) => i.descricao === descricao).grupo;
    assert.equal(grupoDe('Compra avulsa de leite condensado'), 'ingredientes');
    assert.equal(grupoDe('Saquinhos gourmet'), 'ingredientes');
    assert.equal(grupoDe('Tigela inox'), 'utensilios');
    assert.equal(grupoDe('Conta de energia'), 'contas');
    assert.equal(grupoDe('Anúncio Instagram'), 'contas');

    const vindoDaDespensa = lista.json.itens.find((i) => i.origem_id === insumo.json.id);
    assert.ok(vindoDaDespensa);
    assert.equal(vindoDaDespensa.origem_tipo, 'insumo');
    assert.equal(vindoDaDespensa.categoria, 'Utensílios');
    assert.equal(vindoDaDespensa.valor_centavos, 5500);

    // Mês vazio devolve zeros.
    const vazio = await gastos('GET', '?mes=2026-01');
    assert.equal(vazio.status, 200);
    assert.deepEqual(vazio.json, {
      mes: '2026-01',
      total_centavos: 0,
      total_compras_insumos_centavos: 0,
      subtotais: { ingredientes: 0, utensilios: 0, contas: 0 },
      itens: [],
    });
  });

  it('papéis e isolamento entre lojas: manager pode gerenciar, staff recebe 403 e loja B recebe 404', async () => {
    const semLogin = await chamar(base, 'GET', '/api/financeiro/gastos?mes=2026-08');
    assert.equal(semLogin.status, 401);

    const staffGet = await gastos('GET', '?mes=2026-08', undefined, cookieDe(ids.staffA));
    const staffPost = await gastos(
      'POST',
      '',
      { data: '2026-08-01', descricao: 'Teste staff', categoria: 'Insumos', valor_centavos: 100 },
      cookieDe(ids.staffA)
    );
    assert.equal(staffGet.status, 403);
    assert.equal(staffPost.status, 403);

    const gerente = await gastos(
      'POST',
      '',
      { data: '2026-08-01', descricao: 'Gasto do gerente', categoria: 'Embalagem', valor_centavos: 1200 },
      cookieDe(ids.gerenteA)
    );
    assert.equal(gerente.status, 201);

    assert.equal((await gastos('PATCH', `/${gerente.json.id}`, { valor_centavos: 1500 }, cookieDe(ids.donoB))).status, 404);
    assert.equal((await gastos('DELETE', `/${gerente.json.id}`, undefined, cookieDe(ids.donoB))).status, 404);
    assert.equal((await gastos('GET', '?mes=2026-08', undefined, cookieDe(ids.donoB))).json.total_centavos, 0);

    const editado = await gastos('PATCH', `/${gerente.json.id}`, { valor_centavos: 1500 }, cookieDe(ids.gerenteA));
    assert.equal(editado.status, 200);
    assert.equal(editado.json.origem_tipo, null);
    assert.equal(editado.json.origem_id, null);

    assert.equal((await gastos('DELETE', `/${gerente.json.id}`, undefined, cookieDe(ids.gerenteA))).status, 204);
  });

  it('gasto vindo da Despensa não pode ser editado nem apagado (409); gasto manual pode', async () => {
    const msg = 'Este lançamento veio da Despensa. Para corrigir, ajuste pela Despensa.';
    const insumo = await chamar(base, 'POST', '/api/insumos', {
      cookies: cookieDe(ids.donaA),
      corpo: {
        nome: 'Colher de pau', tipo: 'utensilio', embalagem: { quantidade: '1', unidade: 'un' },
        preco: '10,00', registrar_financeiro: true, data_compra: '2026-09-03',
      },
    });
    assert.equal(insumo.status, 201, insumo.texto);
    const gid = insumo.json.gasto_registrado.id;
    for (const m of ['PATCH', 'PUT']) {
      const r = await gastos(m, `/${gid}`, { valor_centavos: 5 });
      assert.equal(r.status, 409, m);
      assert.equal(r.json.error, msg);
    }
    const d = await gastos('DELETE', `/${gid}`);
    assert.equal(d.status, 409);
    assert.equal(d.json.error, msg);
    const { rows } = await banco.pool.query('SELECT valor_centavos FROM gastos_extras WHERE id = $1', [gid]);
    assert.equal(Number(rows[0].valor_centavos), 1000);
    assert.equal((await gastos('PATCH', '/999999', { valor_centavos: 5 })).status, 404);
  });
});
