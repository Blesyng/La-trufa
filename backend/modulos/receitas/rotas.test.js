'use strict';
/**
 * Testes HTTP de /api/receitas contra o Postgres descartável (npm test).
 * Cobrem a ficha da Trufa de Maracujá em centavos, validação de entrada, insumos de outra loja,
 * alerta custo_mudou, PUT atômico, desativação, duplicar, limite do plano (402, plano ilimitado,
 * corrida), isolamento entre lojas e papéis.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieParser = require('cookie-parser');
const { criarApp } = require('../../index');
const { emitirAccess } = require('../../utils/tokens');
const { criarRotasReceitas } = require('./rotas');
const {
  LIMITE_ALTO,
  criarBanco,
  subir,
  chamar,
  criarOrganizacao,
  criarUsuario,
} = require('../../tests/tenant/ambiente');

const MSG_INSUMO_INVALIDO = 'Insumo inválido na receita.';
const MSG_INSUMO_INATIVO = 'Insumo desativado não pode entrar numa receita nova.';
const MSG_UNIDADE = 'Unidade incompatível com o insumo: massa (g, kg), volume (ml, L) e contagem (un) não se misturam.';

const ids = {};
let banco;
let base;
let fechar;
let contador = 0;
const servidoresExtras = [];

function cookieDe(id) {
  return { ladoces_access: emitirAccess({ id }) };
}

/** Nome único por teste, para não colidir com outra receita da mesma loja. */
function nomeUnico(prefixo) {
  contador += 1;
  return `${prefixo} ${contador}`;
}

/** Corpo da Trufa de Maracujá (exemplo do doc de regras), com extras opcionais. */
function corpoTrufa(extra = {}) {
  return {
    nome: nomeUnico('Trufa de Maracujá'),
    rendimento_unidades: '25',
    horas: 1,
    minutos: 30,
    valor_hora: '15,00',
    indiretos_percentual: '10',
    markup_percentual: '100',
    itens: [
      { ingrediente_id: ids.chocolate, quantidade: '400', unidade: 'g' },
      { ingrediente_id: ids.creme, quantidade: '150', unidade: 'g' },
    ],
    ...extra,
  };
}

function corpoSimples(nome, ingredienteId, extra = {}) {
  return {
    nome,
    rendimento_unidades: '1',
    markup_percentual: '50',
    itens: [{ ingrediente_id: ingredienteId, quantidade: '100', unidade: 'g' }],
    ...extra,
  };
}

function criarReceita(cookies, corpo) {
  return chamar(base, 'POST', '/api/receitas', { cookies, corpo });
}

function editarReceita(cookies, id, corpo) {
  return chamar(base, 'PUT', `/api/receitas/${id}`, { cookies, corpo });
}

function removerReceita(cookies, id) {
  return chamar(base, 'DELETE', `/api/receitas/${id}`, { cookies });
}

function duplicarReceita(cookies, id) {
  return chamar(base, 'POST', `/api/receitas/${id}/duplicar`, { cookies });
}

function detalhe(cookies, id, url = base) {
  return chamar(url, 'GET', `/api/receitas/${id}`, { cookies });
}

function listar(cookies, query = '') {
  return chamar(base, 'GET', `/api/receitas${query}`, { cookies });
}

async function receitaOk(corpo, cookies = cookieDe(ids.donaA)) {
  const r = await criarReceita(cookies, corpo);
  assert.equal(r.status, 201, r.texto);
  return r.json;
}

async function insumoOk(cookies, nome, embalagem, preco) {
  const r = await chamar(base, 'POST', '/api/insumos', {
    cookies,
    corpo: { nome, embalagem, preco },
  });
  assert.equal(r.status, 201, r.texto);
  return r.json.id;
}

async function linhaReceita(id) {
  const { rows } = await banco.pool.query(
    'SELECT nome, ativo, organization_id, custo_unitario_ultimo_centavos FROM recipes WHERE id = $1',
    [id]
  );
  return rows[0];
}

async function contarItens(id) {
  const { rows } = await banco.pool.query('SELECT count(*)::int AS n FROM recipe_items WHERE recipe_id = $1', [id]);
  return rows[0].n;
}

/** App com o router de receitas sobre um pool que falha num INSERT de opção (para o teste de atomicidade). */
async function subirComFalhaNaOpcao() {
  const pool = banco.pool;
  const poolComFalha = {
    query: (sql, params) => pool.query(sql, params),
    connect: async () => {
      const cliente = await pool.connect();
      return {
        query: (sql, params) => (/INSERT INTO recipe_options/.test(sql)
          ? Promise.reject(new Error('falha simulada na opção'))
          : cliente.query(sql, params)),
        release: () => cliente.release(),
      };
    },
  };
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/receitas', criarRotasReceitas({ pool: poolComFalha }));
  app.use((erro, req, res, _next) => res.status(500).json({ error: 'Erro interno' }));
  const servidor = await subir(app);
  servidoresExtras.push(servidor);
  return servidor.base;
}

describe('receitas: /api/receitas', () => {
  before(async () => {
    banco = await criarBanco('receitas');
    const { pool } = banco;

    ids.orgA = await criarOrganizacao(pool, { nome: 'Doces A', slug: 'doces-a' });
    ids.orgB = await criarOrganizacao(pool, { nome: 'Doces B', slug: 'doces-b' });
    // A loja A usa muitas receitas nos testes: plano com receitas ilimitadas. Os testes de limite usam lojas próprias.
    await pool.query(
      "INSERT INTO subscriptions (organization_id, plan_id, status) VALUES ($1, (SELECT id FROM plans WHERE codigo = 'essencial'), 'ativa')",
      [ids.orgA]
    );
    ids.donaA = await criarUsuario(pool, { org: ids.orgA, email: 'dona@doces-a.test', papel: 'owner', nome: 'Dona A' });
    ids.gerenteA = await criarUsuario(pool, { org: ids.orgA, email: 'gerente@doces-a.test', papel: 'manager', nome: 'Gerente A' });
    ids.atendenteA = await criarUsuario(pool, { org: ids.orgA, email: 'atendente@doces-a.test', papel: 'staff', nome: 'Atendente A' });
    ids.donoB = await criarUsuario(pool, { org: ids.orgB, email: 'dono@doces-b.test', papel: 'owner', nome: 'Dono B' });

    const app = criarApp({ pool, limites: LIMITE_ALTO });
    ({ base, fechar } = await subir(app));

    ids.chocolate = await insumoOk(cookieDe(ids.donaA), 'Chocolate meio amargo', { quantidade: '1', unidade: 'kg' }, '50,00');
    ids.creme = await insumoOk(cookieDe(ids.donaA), 'Creme de leite', { quantidade: '300', unidade: 'g' }, '9,00');
    ids.chocolateB = await insumoOk(cookieDe(ids.donoB), 'Chocolate da loja B', { quantidade: '1', unidade: 'kg' }, '40,00');
  });

  after(async () => {
    for (const servidor of servidoresExtras) await servidor.fechar();
    if (fechar) await fechar();
    if (banco) await banco.derrubar();
  });

  describe('ficha técnica (exemplo da Trufa de Maracujá)', () => {
    it('ficha em centavos bate com o exemplo: insumos 2450, MO 2250, indiretos 470, total 5170, preço 414', async () => {
      const criada = await receitaOk(corpoTrufa());
      const r = await detalhe(cookieDe(ids.donaA), criada.id);
      assert.equal(r.status, 200);
      const { ficha } = r.json;
      assert.deepEqual(ficha.insumos, [
        { nome: 'Chocolate meio amargo', custo_centavos: 2000 },
        { nome: 'Creme de leite', custo_centavos: 450 },
      ]);
      assert.equal(ficha.total_insumos_centavos, 2450);
      assert.equal(ficha.mao_de_obra_centavos, 2250);
      assert.equal(ficha.indiretos_centavos, 470);
      assert.equal(ficha.custo_total_centavos, 5170);
      assert.equal(ficha.custo_unitario_centavos, 207);
      assert.equal(ficha.preco_sugerido_centavos, 414);
      assert.equal(ficha.margem_real_percentual, 50.05);
      assert.equal(r.json.custo_unitario_ultimo_centavos, 207);
    });

    it('quantidade em kg com vírgula ou ponto dá o mesmo custo que em gramas', async () => {
      const comVirgula = await receitaOk(corpoTrufa({
        itens: [
          { ingrediente_id: ids.chocolate, quantidade: '0,4', unidade: 'kg' },
          { ingrediente_id: ids.creme, quantidade: '150', unidade: 'g' },
        ],
      }));
      const comPonto = await receitaOk(corpoTrufa({
        itens: [
          { ingrediente_id: ids.chocolate, quantidade: '0.4', unidade: 'kg' },
          { ingrediente_id: ids.creme, quantidade: 150, unidade: 'g' },
        ],
      }));
      const a = await detalhe(cookieDe(ids.donaA), comVirgula.id);
      const b = await detalhe(cookieDe(ids.donaA), comPonto.id);
      assert.equal(a.json.ficha.total_insumos_centavos, 2450);
      assert.equal(b.json.ficha.total_insumos_centavos, 2450);
    });

    it('perda de 10% no insumo sobe o custo: 500 g de pacote de R$ 10 com perda 10% = R$ 5,50', async () => {
      const pacote = await insumoOk(cookieDe(ids.donaA), 'Pacote de 1 kg', { quantidade: '1', unidade: 'kg' }, '10,00');
      const criada = await receitaOk({
        nome: nomeUnico('Com perda'),
        rendimento_unidades: '1',
        markup_percentual: '0',
        itens: [{ ingrediente_id: pacote, quantidade: '500', unidade: 'g', perda_percentual: '10' }],
      });
      const r = await detalhe(cookieDe(ids.donaA), criada.id);
      assert.equal(r.json.ficha.custo_total_centavos, 550);
      assert.equal(r.json.ficha.preco_sugerido_centavos, 550);
    });

    it('insumo gratuito (R$ 0,00) não quebra a ficha: preço 0 e margem null', async () => {
      const agua = await insumoOk(cookieDe(ids.donaA), 'Água filtrada', { quantidade: '1', unidade: 'L' }, '0,00');
      const criada = await receitaOk({
        nome: nomeUnico('Calda de água'),
        rendimento_unidades: '2',
        markup_percentual: '100',
        itens: [{ ingrediente_id: agua, quantidade: '200', unidade: 'ml' }],
      });
      const r = await detalhe(cookieDe(ids.donaA), criada.id);
      assert.equal(r.status, 200);
      assert.equal(r.json.ficha.preco_sugerido_centavos, 0);
      assert.equal(r.json.ficha.margem_real_percentual, null);
    });
  });

  describe('criação e validação', () => {
    it('valor da hora como número JSON é 400 e nada é gravado', async () => {
      const nome = nomeUnico('Hora número');
      const r = await criarReceita(cookieDe(ids.donaA), corpoTrufa({ nome, valor_hora: 15 }));
      assert.equal(r.status, 400);
      const { rows } = await banco.pool.query('SELECT count(*)::int AS n FROM recipes WHERE nome = $1', [nome]);
      assert.equal(rows[0].n, 0);
    });

    it('embalagem por unidade como número JSON é 400', async () => {
      const r = await criarReceita(cookieDe(ids.donaA), corpoTrufa({ embalagem_por_unidade: 0.3 }));
      assert.equal(r.status, 400);
    });

    it('minutos 60, horas negativas, rendimento zero e nome ausente são 400', async () => {
      const cookies = cookieDe(ids.donaA);
      const casos = [
        corpoTrufa({ minutos: 60 }),
        corpoTrufa({ horas: -1 }),
        corpoTrufa({ rendimento_unidades: '0' }),
        corpoTrufa({ nome: undefined }),
      ];
      for (const corpo of casos) {
        const r = await criarReceita(cookies, corpo);
        assert.equal(r.status, 400, JSON.stringify(corpo));
      }
    });

    it('unidade incompatível (g num insumo em un) é 400 e nada é gravado', async () => {
      const ovo = await insumoOk(cookieDe(ids.donaA), 'Ovo caipira', { quantidade: '12', unidade: 'un' }, '15,00');
      const nome = nomeUnico('Pão incompatível');
      const r = await criarReceita(cookieDe(ids.donaA), corpoSimples(nome, ovo));
      assert.equal(r.status, 400);
      assert.equal(r.json.error, MSG_UNIDADE);
      const { rows } = await banco.pool.query('SELECT count(*)::int AS n FROM recipes WHERE nome = $1', [nome]);
      assert.equal(rows[0].n, 0);
    });

    it('unidade fora da lista (mg) e perda de 100% são 400', async () => {
      const cookies = cookieDe(ids.donaA);
      const mg = await criarReceita(cookies, corpoTrufa({
        itens: [{ ingrediente_id: ids.chocolate, quantidade: '1', unidade: 'mg' }],
      }));
      const perda = await criarReceita(cookies, corpoTrufa({
        itens: [{ ingrediente_id: ids.chocolate, quantidade: '1', unidade: 'g', perda_percentual: '100' }],
      }));
      assert.equal(mg.status, 400);
      assert.equal(perda.status, 400);
    });

    it('insumo de outra loja e insumo inexistente dão a mesma resposta 400 (não confirma que existe)', async () => {
      const cookies = cookieDe(ids.donaA);
      const deOutraLoja = await criarReceita(cookies, corpoTrufa({
        itens: [{ ingrediente_id: ids.chocolateB, quantidade: '100', unidade: 'g' }],
      }));
      const inexistente = await criarReceita(cookies, corpoTrufa({
        itens: [{ ingrediente_id: 999999, quantidade: '100', unidade: 'g' }],
      }));
      assert.equal(deOutraLoja.status, 400);
      assert.equal(deOutraLoja.json.error, MSG_INSUMO_INVALIDO);
      assert.equal(deOutraLoja.texto, inexistente.texto);
    });

    it('insumo inativo não entra numa receita nova (400)', async () => {
      const inativo = await insumoOk(cookieDe(ids.donaA), 'Essência descontinuada', { quantidade: '50', unidade: 'ml' }, '3,00');
      const desativado = await chamar(base, 'DELETE', `/api/insumos/${inativo}`, { cookies: cookieDe(ids.donaA) });
      assert.equal(desativado.status, 200);
      const r = await criarReceita(cookieDe(ids.donaA), corpoSimples(nomeUnico('Com essência'), inativo));
      assert.equal(r.status, 400);
      assert.equal(r.json.error, MSG_INSUMO_INATIVO);
    });

    it('ao editar, um insumo já usado pela receita pode continuar; um insumo inativo novo é 400', async () => {
      const cookies = cookieDe(ids.donaA);
      const corante = await insumoOk(cookies, 'Corante antigo', { quantidade: '100', unidade: 'g' }, '2,00');
      const criada = await receitaOk(corpoSimples(nomeUnico('Receita com corante'), corante));
      assert.equal((await removerReceita(cookies, criada.id)).status, 200);
      assert.equal((await chamar(base, 'DELETE', `/api/insumos/${corante}`, { cookies })).status, 200);

      const mantido = await editarReceita(cookies, criada.id, corpoSimples(criada.nome, corante));
      assert.equal(mantido.status, 200, mantido.texto);

      const novo = await insumoOk(cookies, 'Corante novo', { quantidade: '100', unidade: 'g' }, '2,00');
      await chamar(base, 'DELETE', `/api/insumos/${novo}`, { cookies });
      const novoInativo = await editarReceita(cookies, criada.id, corpoSimples(criada.nome, novo));
      assert.equal(novoInativo.status, 400);
      assert.equal(novoInativo.json.error, MSG_INSUMO_INATIVO);
    });

    it('nome repetido sem diferenciar maiúsculas é 409', async () => {
      const nome = nomeUnico('Bolo de cenoura');
      await receitaOk(corpoTrufa({ nome }));
      const r = await criarReceita(cookieDe(ids.donaA), corpoTrufa({ nome: nome.toUpperCase() }));
      assert.equal(r.status, 409);
      assert.equal(r.json.error, 'Já existe uma receita com este nome.');
    });

    it('opções: grupo inválido, nome repetido no grupo e custo em número são 400', async () => {
      const cookies = cookieDe(ids.donaA);
      const grupo = await criarReceita(cookies, corpoTrufa({ opcoes: [{ grupo: 'sabor', nome: 'Limão', custo_adicional: '1,00' }] }));
      const repetida = await criarReceita(cookies, corpoTrufa({
        opcoes: [
          { grupo: 'tamanho', nome: 'Grande', custo_adicional: '5,00' },
          { grupo: 'tamanho', nome: 'GRANDE', custo_adicional: '5,00' },
        ],
      }));
      const numero = await criarReceita(cookies, corpoTrufa({ opcoes: [{ grupo: 'massa', nome: 'Integral', custo_adicional: 2 }] }));
      assert.equal(grupo.status, 400);
      assert.equal(repetida.status, 400);
      assert.equal(numero.status, 400);
    });

    it('opções são gravadas e devolvidas com custo adicional em centavos', async () => {
      const criada = await receitaOk(corpoTrufa({
        opcoes: [
          { grupo: 'tamanho', nome: 'Grande', custo_adicional: '5,00' },
          { grupo: 'cobertura', nome: 'Chocolate', custo_adicional: '2,50' },
        ],
      }));
      const r = await detalhe(cookieDe(ids.donaA), criada.id);
      const porNome = Object.fromEntries(r.json.opcoes.map((o) => [o.nome, o.custo_adicional_centavos]));
      assert.deepEqual(porNome, { Grande: 500, Chocolate: 250 });
    });

    it('quantidade e rendimento como número JSON são aceitos (vírgula e ponto valem igual)', async () => {
      const criada = await receitaOk(corpoTrufa({ rendimento_unidades: 25, itens: [{ ingrediente_id: ids.creme, quantidade: 150, unidade: 'g' }] }));
      const r = await detalhe(cookieDe(ids.donaA), criada.id);
      assert.equal(r.json.rendimento_unidades, 25);
      assert.equal(r.json.itens[0].quantidade, 150);
    });

    it('organization_id e custo forjados no corpo são ignorados: a receita nasce na loja de quem criou, com o custo calculado', async () => {
      const r = await criarReceita(cookieDe(ids.donaA), corpoTrufa({
        organization_id: ids.orgB,
        custo_unitario_ultimo_centavos: 1,
        preco_sugerido_centavos: 1,
      }));
      assert.equal(r.status, 201);
      assert.equal(r.json.custo_unitario_ultimo_centavos, 207);
      assert.equal(r.json.ativo, true);
      const linha = await linhaReceita(r.json.id);
      assert.equal(Number(linha.organization_id), ids.orgA);
      assert.equal(Number(linha.custo_unitario_ultimo_centavos), 207);
    });
  });

  describe('leitura e lista', () => {
    it('lista paginada: total, página e fatias; limit acima de 100 é cortado em 100', async () => {
      const prefixo = nomeUnico('Pag receita');
      for (let i = 0; i < 3; i += 1) await receitaOk(corpoTrufa({ nome: `${prefixo} ${i}` }));
      const p1 = await listar(cookieDe(ids.donaA), `?q=${encodeURIComponent(prefixo)}&limit=2&page=1`);
      const p2 = await listar(cookieDe(ids.donaA), `?q=${encodeURIComponent(prefixo)}&limit=2&page=2`);
      assert.equal(p1.status, 200);
      assert.equal(p1.json.total, 3);
      assert.equal(p1.json.items.length, 2);
      assert.equal(p2.json.items.length, 1);
      const limite = await listar(cookieDe(ids.donaA), '?limit=500');
      assert.equal(limite.json.limit, 100);
    });

    it('busca trata % e _ como literais, não como curingas', async () => {
      const cookies = cookieDe(ids.donaA);
      await receitaOk(corpoTrufa({ nome: nomeUnico('Pão 100% integral') }));
      await receitaOk(corpoTrufa({ nome: nomeUnico('Pão 100 integral') }));
      const marcador = nomeUnico('Pão_base');
      await receitaOk(corpoTrufa({ nome: marcador }));
      await receitaOk(corpoTrufa({ nome: nomeUnico('Paoxbase') }));
      const porcento = await listar(cookies, `?q=${encodeURIComponent('%')}`);
      assert.ok(porcento.json.items.length >= 1);
      assert.ok(porcento.json.items.every((i) => i.nome.includes('%')), 'curinga % casou nomes sem %');
      const sublinhado = await listar(cookies, `?q=${encodeURIComponent('_')}`);
      assert.deepEqual(sublinhado.json.items.map((i) => i.nome), [marcador]);
    });

    it('ordenação fora da lista, direção inválida e busca com SQL dão 400 sem erro de banco', async () => {
      const cookies = cookieDe(ids.donaA);
      const injecao = await listar(cookies, `?ordem=${encodeURIComponent('id; DROP TABLE recipes')}`);
      const coluna = await listar(cookies, '?ordem=organization_id');
      const direcao = await listar(cookies, '?direcao=up');
      assert.equal(injecao.status, 400);
      assert.equal(coluna.status, 400);
      assert.equal(direcao.status, 400);
      const busca = await listar(cookies, `?q=${encodeURIComponent("x' OR '1'='1")}`);
      assert.equal(busca.status, 200);
      assert.equal(busca.json.total, 0);
    });

    it('id malicioso na URL responde 400 sem erro de SQL, em GET, PUT, DELETE e duplicar', async () => {
      const cookies = cookieDe(ids.donaA);
      const malicioso = '1%20OR%201%3D1';
      const get = await chamar(base, 'GET', `/api/receitas/${malicioso}`, { cookies });
      const put = await chamar(base, 'PUT', `/api/receitas/${malicioso}`, { cookies, corpo: corpoTrufa() });
      const del = await chamar(base, 'DELETE', `/api/receitas/${malicioso}`, { cookies });
      const dup = await chamar(base, 'POST', `/api/receitas/${malicioso}/duplicar`, { cookies });
      for (const r of [get, put, del, dup]) {
        assert.equal(r.status, 400);
        assert.deepEqual(r.json, { error: 'Dados inválidos' });
        assert.ok(!/syntax|sintaxe|postgres|column/i.test(r.texto), 'erro de SQL vazou');
      }
    });

    it('alerta custo_mudou: false logo após gravar, true quando o preço do insumo muda, false após regravar', async () => {
      const cookies = cookieDe(ids.donaA);
      const farinha = await insumoOk(cookies, 'Farinha alerta', { quantidade: '1', unidade: 'kg' }, '10,00');
      const nome = nomeUnico('Receita alerta');
      const criada = await receitaOk({
        nome,
        rendimento_unidades: '1',
        markup_percentual: '0',
        itens: [{ ingrediente_id: farinha, quantidade: '500', unidade: 'g' }],
      });
      assert.equal(criada.custo_unitario_ultimo_centavos, 500);

      const antes = await listar(cookies, `?q=${encodeURIComponent(nome)}`);
      assert.equal(antes.json.items[0].custo_mudou, false);

      const reajuste = await chamar(base, 'PATCH', `/api/insumos/${farinha}`, { cookies, corpo: { preco: '20,00' } });
      assert.equal(reajuste.status, 200);

      const depois = await listar(cookies, `?q=${encodeURIComponent(nome)}`);
      assert.equal(depois.json.items[0].custo_mudou, true);
      const r = await detalhe(cookies, criada.id);
      assert.equal(r.json.custo_mudou, true);
      assert.equal(r.json.ficha.custo_unitario_centavos, 1000);
      assert.equal(r.json.custo_unitario_ultimo_centavos, 500, 'a leitura não regrava o custo');

      const regravada = await editarReceita(cookies, criada.id, {
        nome,
        rendimento_unidades: '1',
        markup_percentual: '0',
        itens: [{ ingrediente_id: farinha, quantidade: '500', unidade: 'g' }],
      });
      assert.equal(regravada.status, 200);
      assert.equal(regravada.json.custo_unitario_ultimo_centavos, 1000);
      assert.equal(regravada.json.custo_mudou, false);
    });

    it('GET de receita de outra loja responde 404, igual a id inexistente', async () => {
      const dela = await receitaOk(corpoTrufa());
      const outra = await detalhe(cookieDe(ids.donoB), dela.id);
      const inexistente = await detalhe(cookieDe(ids.donoB), 999999);
      assert.equal(outra.status, 404);
      assert.equal(outra.texto, inexistente.texto);
    });
  });

  describe('alteração (PUT) e desativação (DELETE)', () => {
    it('PUT substitui itens e opções e regrava o custo unitário', async () => {
      const criada = await receitaOk(corpoTrufa({ opcoes: [{ grupo: 'massa', nome: 'Original', custo_adicional: '0' }] }));
      const r = await editarReceita(cookieDe(ids.donaA), criada.id, corpoTrufa({
        nome: criada.nome,
        itens: [{ ingrediente_id: ids.chocolate, quantidade: '200', unidade: 'g' }],
        opcoes: [{ grupo: 'tamanho', nome: 'Pequena', custo_adicional: '1,00' }],
      }));
      assert.equal(r.status, 200, r.texto);
      assert.equal(r.json.itens.length, 1);
      assert.deepEqual(r.json.opcoes.map((o) => o.nome), ['Pequena']);
      // Chocolate 200 g = 1000; MO 2250; parcial 3250; indiretos 325; total 3575; 3575 / 25 = 143.
      assert.equal(r.json.custo_unitario_ultimo_centavos, 143);
    });

    it('PUT atômico: falha ao gravar a opção não deixa itens pela metade nem muda o custo', async () => {
      const criada = await receitaOk(corpoTrufa());
      const url = await subirComFalhaNaOpcao();
      const r = await chamar(url, 'PUT', `/api/receitas/${criada.id}`, {
        cookies: cookieDe(ids.donaA),
        corpo: corpoTrufa({
          nome: criada.nome,
          itens: [{ ingrediente_id: ids.chocolate, quantidade: '100', unidade: 'g' }],
          opcoes: [{ grupo: 'tamanho', nome: 'Pequena', custo_adicional: '1,00' }],
        }),
      });
      assert.equal(r.status, 500);
      assert.deepEqual(r.json, { error: 'Erro interno' });
      assert.equal(await contarItens(criada.id), 2);
      const depois = await detalhe(cookieDe(ids.donaA), criada.id);
      assert.equal(depois.json.custo_unitario_ultimo_centavos, 207);
      assert.equal(depois.json.opcoes.length, 0);
    });

    it('PUT com o nome de outra receita da loja é 409', async () => {
      const outra = await receitaOk(corpoTrufa({ nome: nomeUnico('Nome ocupado') }));
      const minha = await receitaOk(corpoTrufa({ nome: nomeUnico('Nome livre') }));
      const r = await editarReceita(cookieDe(ids.donaA), minha.id, corpoTrufa({ nome: outra.nome.toUpperCase() }));
      assert.equal(r.status, 409);
    });

    it('DELETE desativa: some da lista padrão, volta com incluir_inativos e não é apagada', async () => {
      const nome = nomeUnico('Para desativar');
      const criada = await receitaOk(corpoTrufa({ nome }));
      const r = await removerReceita(cookieDe(ids.donaA), criada.id);
      assert.equal(r.status, 200);
      assert.equal(r.json.ativo, false);
      const padrao = await listar(cookieDe(ids.donaA), `?q=${encodeURIComponent(nome)}`);
      const todas = await listar(cookieDe(ids.donaA), `?q=${encodeURIComponent(nome)}&incluir_inativos=true`);
      assert.equal(padrao.json.total, 0);
      assert.equal(todas.json.total, 1);
      assert.equal((await linhaReceita(criada.id)).ativo, false);
    });

    it('DELETE repetido é idempotente: 200 e uma única atividade de desativação', async () => {
      const criada = await receitaOk(corpoTrufa());
      await removerReceita(cookieDe(ids.donaA), criada.id);
      const segunda = await removerReceita(cookieDe(ids.donaA), criada.id);
      assert.equal(segunda.status, 200);
      const { rows } = await banco.pool.query(
        "SELECT count(*)::int AS n FROM activity_logs WHERE acao = 'receita_desativada' AND detalhes->>'receita_id' = $1",
        [String(criada.id)]
      );
      assert.equal(rows[0].n, 1);
    });
  });

  describe('duplicar', () => {
    it('copia itens e opções com o nome "(cópia)" e o mesmo custo', async () => {
      const nome = nomeUnico('Trufa original');
      const origem = await receitaOk(corpoTrufa({
        nome,
        opcoes: [{ grupo: 'tamanho', nome: 'Grande', custo_adicional: '5,00' }],
      }));
      const r = await duplicarReceita(cookieDe(ids.donaA), origem.id);
      assert.equal(r.status, 201, r.texto);
      assert.equal(r.json.nome, `${nome} (cópia)`);
      assert.equal(r.json.itens.length, 2);
      assert.equal(r.json.opcoes[0].custo_adicional_centavos, 500);
      assert.equal(r.json.custo_unitario_ultimo_centavos, 207);
      assert.notEqual(r.json.id, origem.id);
    });

    it('segunda cópia do mesmo nome ganha o número: "(cópia 2)"', async () => {
      const nome = nomeUnico('Bolo base');
      const origem = await receitaOk(corpoTrufa({ nome }));
      await duplicarReceita(cookieDe(ids.donaA), origem.id);
      const segunda = await duplicarReceita(cookieDe(ids.donaA), origem.id);
      assert.equal(segunda.status, 201);
      assert.equal(segunda.json.nome, `${nome} (cópia 2)`);
    });

    it('duplicar receita que usa insumo desativado é 400 (é receita nova)', async () => {
      const cookies = cookieDe(ids.donaA);
      const corante = await insumoOk(cookies, 'Corante para duplicar', { quantidade: '100', unidade: 'g' }, '2,00');
      const origem = await receitaOk(corpoSimples(nomeUnico('Usa corante'), corante));
      assert.equal((await removerReceita(cookies, origem.id)).status, 200);
      assert.equal((await chamar(base, 'DELETE', `/api/insumos/${corante}`, { cookies })).status, 200);
      const r = await duplicarReceita(cookies, origem.id);
      assert.equal(r.status, 400);
      assert.equal(r.json.error, MSG_INSUMO_INATIVO);
    });
  });

  describe('limite do plano (receitas)', () => {
    /** Loja nova com um insumo e um dono; `plano` (opcional) vira assinatura ativa do plano informado. */
    async function lojaNova(slug, plano) {
      const pool = banco.pool;
      const org = await criarOrganizacao(pool, { nome: `Loja ${slug}`, slug });
      const dono = await criarUsuario(pool, { org, email: `dono@${slug}.test`, papel: 'owner', nome: `Dono ${slug}` });
      if (plano) {
        await pool.query(
          "INSERT INTO subscriptions (organization_id, plan_id, status) VALUES ($1, (SELECT id FROM plans WHERE codigo = $2), 'ativa')",
          [org, plano]
        );
      }
      const cookies = cookieDe(dono);
      const insumo = await insumoOk(cookies, 'Chocolate da loja', { quantidade: '1', unidade: 'kg' }, '30,00');
      return { org, cookies, insumo };
    }

    it('plano grátis: 6 receitas passam e a 7ª responde 402 com error, chave e limite', async () => {
      const loja = await lojaNova('limite-gratis');
      for (let i = 1; i <= 6; i += 1) {
        const r = await criarReceita(loja.cookies, corpoSimples(`Limite ${i}`, loja.insumo));
        assert.equal(r.status, 201, r.texto);
      }
      const sete = await criarReceita(loja.cookies, corpoSimples('Limite 7', loja.insumo));
      assert.equal(sete.status, 402);
      assert.deepEqual(sete.json, { error: 'Limite do seu plano atingido', chave: 'receitas', limite: 6 });
    });

    it('duplicar também respeita o limite: 402 quando a loja está no teto', async () => {
      const loja = await lojaNova('limite-duplicar');
      const primeira = await receitaOk(corpoSimples('Teto 1', loja.insumo), loja.cookies);
      for (let i = 2; i <= 6; i += 1) await receitaOk(corpoSimples(`Teto ${i}`, loja.insumo), loja.cookies);
      const r = await duplicarReceita(loja.cookies, primeira.id);
      assert.equal(r.status, 402);
    });

    it('receita desativada libera a vaga: depois de desativar uma, a criação passa de novo', async () => {
      const loja = await lojaNova('limite-vaga');
      const ids6 = [];
      for (let i = 1; i <= 6; i += 1) ids6.push((await receitaOk(corpoSimples(`Vaga ${i}`, loja.insumo), loja.cookies)).id);
      assert.equal((await criarReceita(loja.cookies, corpoSimples('Vaga 7', loja.insumo))).status, 402);
      assert.equal((await removerReceita(loja.cookies, ids6[0])).status, 200);
      const depois = await criarReceita(loja.cookies, corpoSimples('Vaga 7', loja.insumo));
      assert.equal(depois.status, 201);
    });

    it('plano com receitas ilimitadas (Essencial) libera a 7ª receita', async () => {
      const loja = await lojaNova('limite-essencial', 'essencial');
      for (let i = 1; i <= 7; i += 1) {
        const r = await criarReceita(loja.cookies, corpoSimples(`Ilimitada ${i}`, loja.insumo));
        assert.equal(r.status, 201, r.texto);
      }
    });

    it('corrida: duas criações simultâneas com 5 receitas no grátis, só uma passa', async () => {
      const loja = await lojaNova('limite-corrida');
      for (let i = 1; i <= 5; i += 1) await receitaOk(corpoSimples(`Corrida ${i}`, loja.insumo), loja.cookies);
      const [a, b] = await Promise.all([
        criarReceita(loja.cookies, corpoSimples('Corrida A', loja.insumo)),
        criarReceita(loja.cookies, corpoSimples('Corrida B', loja.insumo)),
      ]);
      assert.deepEqual([a.status, b.status].sort(), [201, 402]);
      const { rows } = await banco.pool.query(
        'SELECT count(*)::int AS n FROM recipes WHERE organization_id = $1 AND ativo',
        [loja.org]
      );
      assert.equal(rows[0].n, 6);
    });
  });

  describe('isolamento entre lojas', () => {
    it('loja B não lê, edita, desativa nem duplica receita da loja A (404), e o banco não muda', async () => {
      const nome = nomeUnico('Segredo da loja A');
      const dela = await receitaOk(corpoTrufa({ nome }));
      const cookiesB = cookieDe(ids.donoB);
      const lido = await detalhe(cookiesB, dela.id);
      const editado = await editarReceita(cookiesB, dela.id, corpoTrufa({ nome: 'Invadida' }));
      const removido = await removerReceita(cookiesB, dela.id);
      const copiado = await duplicarReceita(cookiesB, dela.id);
      assert.equal(lido.status, 404);
      assert.equal(editado.status, 404);
      assert.equal(removido.status, 404);
      assert.equal(copiado.status, 404);
      const lista = await listar(cookiesB, `?q=${encodeURIComponent(nome)}`);
      assert.equal(lista.json.total, 0);
      const linha = await linhaReceita(dela.id);
      assert.equal(linha.nome, nome);
      assert.equal(linha.ativo, true);
    });

    it('loja B não usa insumo da loja A numa receita (400 genérico)', async () => {
      const r = await criarReceita(cookieDe(ids.donoB), corpoTrufa({
        itens: [{ ingrediente_id: ids.chocolate, quantidade: '100', unidade: 'g' }],
      }));
      assert.equal(r.status, 400);
      assert.equal(r.json.error, MSG_INSUMO_INVALIDO);
    });
  });

  describe('papéis', () => {
    it('staff lê a lista e uma receita (200), mas não cria, edita, desativa nem duplica (403)', async () => {
      const criada = await receitaOk(corpoTrufa());
      const cookies = cookieDe(ids.atendenteA);
      const lista = await listar(cookies);
      const detalheStaff = await detalhe(cookies, criada.id);
      const criar = await criarReceita(cookies, corpoTrufa());
      const editar = await editarReceita(cookies, criada.id, corpoTrufa({ nome: criada.nome }));
      const remover = await removerReceita(cookies, criada.id);
      const copiar = await duplicarReceita(cookies, criada.id);
      assert.equal(lista.status, 200);
      assert.equal(detalheStaff.status, 200);
      assert.equal(criar.status, 403);
      assert.equal(editar.status, 403);
      assert.equal(remover.status, 403);
      assert.equal(copiar.status, 403);
      assert.equal((await linhaReceita(criada.id)).ativo, true);
    });

    it('gerente cria, edita, duplica e desativa (201, 200, 201, 200)', async () => {
      const cookies = cookieDe(ids.gerenteA);
      const criada = await criarReceita(cookies, corpoTrufa());
      assert.equal(criada.status, 201);
      const editada = await editarReceita(cookies, criada.json.id, corpoTrufa({ nome: criada.json.nome }));
      assert.equal(editada.status, 200);
      const copia = await duplicarReceita(cookies, criada.json.id);
      assert.equal(copia.status, 201);
      const desativada = await removerReceita(cookies, criada.json.id);
      assert.equal(desativada.status, 200);
    });

    it('sem login a lista responde 401', async () => {
      const r = await chamar(base, 'GET', '/api/receitas');
      assert.equal(r.status, 401);
    });
  });
});
