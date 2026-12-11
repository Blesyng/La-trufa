'use strict';
/**
 * Testes HTTP de /api/loja/produtos contra o Postgres descartável (npm test):
 * resolução segura de loja (?l=slug opcional), retorno de foto, saldo_unidades,
 * contato público (fidelidade_config), ausência de custo/margem, isolamento multi-loja e rate limit.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { criarApp } = require('../../index');
const { emitirAccess } = require('../../utils/tokens');
const {
  LIMITE_ALTO, criarBanco, subir, chamar, criarOrganizacao, criarUsuario,
} = require('../../tests/tenant/ambiente');

let banco;
let base;
let fechar;
let seq = 0;
const A = {};
const B = {};

const cookieDe = (id) => ({ ladoces_access: emitirAccess({ id }) });

function ipNovo() {
  seq += 1;
  return `10.90.${(seq >> 8) & 255}.${(seq & 254) + 1}`;
}

async function getLoja(caminho, ip = ipNovo()) {
  const res = await fetch(base + caminho, { headers: { 'x-forwarded-for': ip } });
  const texto = await res.text();
  let json = null;
  try { json = JSON.parse(texto); } catch { json = null; }
  return { status: res.status, json, texto };
}

async function inserirProduto(org, {
  nome,
  descricao = null,
  categoria = 'Outros',
  preco = 600,
  custoManual = 220,
  tipoVenda = 'pronta_entrega',
  antecedencia = 0,
  foto = null,
  publicadoLoja = false,
  ativo = true,
  receitaId = null,
}) {
  const { rows } = await banco.pool.query(
    `INSERT INTO products
       (organization_id, nome, descricao, categoria, receita_id, custo_manual_centavos,
        preco_centavos, tipo_venda, antecedencia_horas, foto, publicado_loja, ativo)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     RETURNING id`,
    [
      org, nome, descricao, categoria, receitaId, receitaId ? null : custoManual,
      preco, tipoVenda, antecedencia, foto, publicadoLoja, ativo,
    ]
  );
  return Number(rows[0].id);
}

describe('loja: /api/loja/produtos', () => {
  before(async () => {
    banco = await criarBanco('loja');
    const { pool } = banco;
    A.org = await criarOrganizacao(pool, { nome: 'La Truffa Centro', slug: 'la-truffa-centro' });
    B.org = await criarOrganizacao(pool, { nome: 'Outra Doceira', slug: 'outra-doceira' });
    A.cookies = cookieDe(await criarUsuario(pool, { org: A.org, email: 'a@loja.test', papel: 'owner', nome: 'A' }));
    ({ base, fechar } = await subir(criarApp({ pool, limites: LIMITE_ALTO, trustProxy: 1 })));
  });

  after(async () => {
    if (fechar) await fechar();
    if (banco) await banco.derrubar();
  });

  it('resolve loja por ?l=slug, retorna foto, saldo_unidades e contato sem vazar custo nem outra loja', async () => {
    const cfgRes = await chamar(base, 'PATCH', '/api/fidelidade/config', {
      cookies: A.cookies,
      corpo: {
        whatsapp_loja: '(11) 97777-6666',
        instagram_loja: '@latruffacentro',
        horario_funcionamento: 'Seg a Sáb, 9h às 19h',
        mensagem_cliente: 'Entregamos geladinho na sua casa!',
      },
    });
    assert.equal(cfgRes.status, 200, cfgRes.texto);

    const { rows: [receita] } = await banco.pool.query(
      `INSERT INTO recipes (organization_id, nome, rendimento_unidades, categoria)
       VALUES ($1, 'Receita Maracujá', 12, 'Dindins — Tradicionais') RETURNING id`,
      [A.org]
    );
    const foto = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
    const p1 = await inserirProduto(A.org, {
      nome: 'Maracujá Cremoso',
      descricao: 'Polpa natural',
      categoria: 'Outros',
      preco: 550,
      receitaId: Number(receita.id),
      tipoVenda: 'pronta_entrega',
      antecedencia: 0,
      foto,
      publicadoLoja: true,
    });
    const p2 = await inserirProduto(A.org, {
      nome: 'Bolo de Pote Chocolate',
      categoria: 'Bolos e bolos de pote',
      preco: 1200,
      tipoVenda: 'encomenda',
      antecedencia: 24,
      publicadoLoja: false,
    });
    await inserirProduto(A.org, { nome: 'Produto Inativo', preco: 500, ativo: false });
    await inserirProduto(A.org, { nome: 'Produto Sem Preço', preco: 0, ativo: true });
    const pB = await inserirProduto(B.org, {
      nome: 'Doce Exclusivo B', preco: 900, publicadoLoja: true,
    });

    // Estoque em stock_movements (1000 milésimos = 1 unidade)
    await banco.pool.query(
      `INSERT INTO stock_movements (organization_id, item_tipo, item_id, tipo, delta_milesimos)
       VALUES ($1, 'produto', $2, 'producao', 20000),
              ($1, 'produto', $2, 'venda', -4000),
              ($1, 'insumo',  $2, 'entrada', 50000),
              ($3, 'produto', $2, 'producao', 80000),
              ($3, 'produto', $4, 'producao', 5000)`,
      [A.org, p1, B.org, pB]
    );

    const rA = await getLoja('/api/loja/produtos?l=la-truffa-centro');
    assert.equal(rA.status, 200, rA.texto);
    assert.equal(rA.json.loja, 'La Truffa Centro');
    assert.deepEqual(rA.json.contato, {
      whatsapp_loja: '5511977776666',
      instagram_loja: 'latruffacentro',
      horario_funcionamento: 'Seg a Sáb, 9h às 19h',
      mensagem_cliente: 'Entregamos geladinho na sua casa!',
    });

    assert.equal(rA.json.produtos.length, 2);
    assert.deepEqual(rA.json.produtos[0], {
      id: p1,
      nome: 'Maracujá Cremoso',
      descricao: 'Polpa natural',
      categoria: 'Dindins — Tradicionais',
      preco_centavos: 550,
      tipo_venda: 'pronta_entrega',
      antecedencia_horas: 0,
      foto,
      disponivel_agora: true,
    });
    assert.deepEqual(rA.json.produtos[1], {
      id: p2,
      nome: 'Bolo de Pote Chocolate',
      descricao: null,
      categoria: 'Bolos e bolos de pote',
      preco_centavos: 1200,
      tipo_venda: 'encomenda',
      antecedencia_horas: 24,
      foto: null,
      disponivel_agora: false,
    });
    assert.ok(!rA.texto.includes('custo_'));
    assert.ok(!rA.texto.includes('margem_'));
    assert.ok(!rA.texto.includes('Doce Exclusivo B'));

    // Loja B sem config criada: contato com nulls e apenas produtos/saldos da Loja B.
    const rB = await getLoja('/api/loja/produtos?l=outra-doceira');
    assert.equal(rB.status, 200, rB.texto);
    assert.equal(rB.json.loja, 'Outra Doceira');
    assert.deepEqual(rB.json.contato, {
      whatsapp_loja: null,
      instagram_loja: null,
      horario_funcionamento: null,
      mensagem_cliente: null,
    });
    assert.equal(rB.json.produtos.length, 1);
    assert.equal(rB.json.produtos[0].nome, 'Doce Exclusivo B');
    assert.equal(rB.json.produtos[0].disponivel_agora, true);
    assert.ok(!rA.texto.includes('saldo_unidades'));
  });

  it('resolução segura sem slug: 400 com duas lojas ativas, 404 para slug inexistente, 200 com uma única loja ativa', async () => {
    assert.equal((await getLoja('/api/loja/produtos')).status, 400);
    assert.equal((await getLoja('/api/loja/produtos?l=nao-existe')).status, 404);

    await banco.pool.query('UPDATE organizations SET ativa = false WHERE id = $1', [B.org]);
    try {
      const unica = await getLoja('/api/loja/produtos');
      assert.equal(unica.status, 200, unica.texto);
      assert.equal(unica.json.loja, 'La Truffa Centro');
      assert.ok(Array.isArray(unica.json.produtos));
      assert.ok(unica.json.contato);
    } finally {
      await banco.pool.query('UPDATE organizations SET ativa = true WHERE id = $1', [B.org]);
    }
  });

  it('aplica rate limit (429) configurado via limites', async () => {
    const limitado = await subir(criarApp({ pool: banco.pool, limites: { publicoIpMax: 2 }, trustProxy: 1 }));
    try {
      const ip = ipNovo();
      const url = `${limitado.base}/api/loja/produtos?l=la-truffa-centro`;
      const r1 = await fetch(url, { headers: { 'x-forwarded-for': ip } });
      const r2 = await fetch(url, { headers: { 'x-forwarded-for': ip } });
      const r3 = await fetch(url, { headers: { 'x-forwarded-for': ip } });
      assert.equal(r1.status, 200);
      assert.equal(r2.status, 200);
      assert.equal(r3.status, 429);
    } finally {
      await limitado.fechar();
    }
  });
});
