'use strict';
/**
 * Preço adicional das opções de receita (R-056), por HTTP, contra o Postgres descartável.
 * Cobre: grava no POST, lê no GET, troca no PUT, copia na duplicação, padrão 0, recusa número
 * JSON e valor negativo, e confere que a ficha NÃO soma as opções (decisão R-048).
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { criarApp } = require('../../index');
const { emitirAccess } = require('../../utils/tokens');
const {
  LIMITE_ALTO,
  criarBanco,
  subir,
  chamar,
  criarOrganizacao,
  criarUsuario,
} = require('../../tests/tenant/ambiente');

let banco;
let base;
let fechar;
const ids = {};
let contador = 0;

function cookieDe(id) {
  return { ladoces_access: emitirAccess({ id }) };
}

/** Receita sem itens (custo zero) com as opções informadas. Campos obrigatórios preenchidos. */
function corpoReceita(opcoes, extra = {}) {
  contador += 1;
  return {
    nome: `Bolo preço adicional ${contador}`,
    rendimento_unidades: '10',
    markup_percentual: '0',
    itens: [],
    opcoes,
    ...extra,
  };
}

function criar(corpo) {
  return chamar(base, 'POST', '/api/receitas', { cookies: cookieDe(ids.dona), corpo });
}

function ver(id) {
  return chamar(base, 'GET', `/api/receitas/${id}`, { cookies: cookieDe(ids.dona) });
}

describe('receitas: preço adicional das opções (R-056)', () => {
  before(async () => {
    banco = await criarBanco('preco_adicional');
    const { pool } = banco;
    ids.org = await criarOrganizacao(pool, { nome: 'Doces Preço', slug: 'doces-preco' });
    await pool.query(
      "INSERT INTO subscriptions (organization_id, plan_id, status) VALUES ($1, (SELECT id FROM plans WHERE codigo = 'essencial'), 'ativa')",
      [ids.org]
    );
    ids.dona = await criarUsuario(pool, { org: ids.org, email: 'dona@doces-preco.test', papel: 'owner', nome: 'Dona' });
    const app = criarApp({ pool, limites: LIMITE_ALTO });
    ({ base, fechar } = await subir(app));
  });

  after(async () => {
    if (fechar) await fechar();
    if (banco) await banco.derrubar();
  });

  it('grava o preço adicional no POST (texto em reais) e devolve em centavos', async () => {
    const r = await criar(corpoReceita([{ grupo: 'cobertura', nome: 'Ganache', preco_adicional: '2,50' }]));
    assert.equal(r.status, 201, r.texto);
    assert.equal(r.json.opcoes[0].preco_adicional_centavos, 250);
  });

  it('lê o mesmo valor no GET', async () => {
    const criada = await criar(corpoReceita([{ grupo: 'recheio', nome: 'Doce de leite', preco_adicional: '1.234,56' }]));
    const lida = await ver(criada.json.id);
    assert.equal(lida.status, 200);
    assert.equal(lida.json.opcoes[0].preco_adicional_centavos, 123456);
  });

  it('troca o valor no PUT (receita inteira é substituída)', async () => {
    const criada = await criar(corpoReceita([{ grupo: 'tamanho', nome: 'Grande', preco_adicional: '3' }]));
    const r = await chamar(base, 'PUT', `/api/receitas/${criada.json.id}`, {
      cookies: cookieDe(ids.dona),
      corpo: corpoReceita([{ grupo: 'tamanho', nome: 'Grande', preco_adicional: '4,75' }], { nome: criada.json.nome }),
    });
    assert.equal(r.status, 200, r.texto);
    assert.equal(r.json.opcoes[0].preco_adicional_centavos, 475);
  });

  it('a duplicação copia o preço adicional das opções', async () => {
    const origem = await criar(corpoReceita([{ grupo: 'massa', nome: 'Integral', preco_adicional: '1,10' }]));
    const copia = await chamar(base, 'POST', `/api/receitas/${origem.json.id}/duplicar`, { cookies: cookieDe(ids.dona) });
    assert.equal(copia.status, 201, copia.texto);
    assert.equal(copia.json.opcoes[0].preco_adicional_centavos, 110);
  });

  it('sem o campo, o padrão é 0', async () => {
    const r = await criar(corpoReceita([{ grupo: 'cobertura', nome: 'Simples' }]));
    assert.equal(r.status, 201, r.texto);
    assert.equal(r.json.opcoes[0].preco_adicional_centavos, 0);
  });

  it('número JSON em dinheiro é recusado (400), como no custo adicional', async () => {
    const r = await criar(corpoReceita([{ grupo: 'cobertura', nome: 'Número', preco_adicional: 2.5 }]));
    assert.equal(r.status, 400);
  });

  it('valor negativo e texto que não é dinheiro são recusados (400)', async () => {
    const negativo = await criar(corpoReceita([{ grupo: 'cobertura', nome: 'Negativo', preco_adicional: '-1,00' }]));
    const texto = await criar(corpoReceita([{ grupo: 'cobertura', nome: 'Texto', preco_adicional: 'dez reais' }]));
    assert.equal(negativo.status, 400);
    assert.equal(texto.status, 400);
  });

  it('a ficha NÃO soma o preço das opções (decisão R-048: quem soma é o pedido)', async () => {
    const semOpcao = await criar(corpoReceita([]));
    const comOpcao = await criar(corpoReceita([{ grupo: 'cobertura', nome: 'Caro', preco_adicional: '10,00' }]));
    assert.equal(comOpcao.json.ficha.custo_total_centavos, semOpcao.json.ficha.custo_total_centavos);
    assert.equal(comOpcao.json.ficha.preco_sugerido_centavos, semOpcao.json.ficha.preco_sugerido_centavos);
  });
});
