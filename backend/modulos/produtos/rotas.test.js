'use strict';
/**
 * Testes HTTP de /api/produtos contra o Postgres descartável (npm test).
 * Cobrem a trava de margem nos dois lados do limite (criar, editar, publicar), preço zero, produto
 * sem custo, custo que muda com o insumo, sugestão aplicada só com o valor exato, recurso do plano
 * (402), desativação, canais (409), listagem (paginação, busca com % e _), isolamento entre lojas e papéis.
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

const MSG_TRAVA = 'Preço abaixo da margem mínima';
const MSG_PRECO_ZERO = 'Preço zero não pode ser publicado.';
const MSG_RECEITA_INVALIDA = 'Receita inválida para este produto.';
const MSG_CANAL_EM_USO = 'Não foi possível vincular: código ou canal já em uso.';
const MSG_NOME_EM_USO = 'Já existe um produto com este nome.';

const ids = {};
let banco;
let base;
let fechar;
let contador = 0;

function cookieDe(id) {
  return { ladoces_access: emitirAccess({ id }) };
}

/** Nome único por teste, para não colidir com outro produto ou receita da mesma loja. */
function unico(prefixo) {
  contador += 1;
  return `${prefixo} ${contador}`;
}

const api = {
  listar: (cookies, query = '') => chamar(base, 'GET', `/api/produtos${query}`, { cookies }),
  detalhe: (cookies, id) => chamar(base, 'GET', `/api/produtos/${id}`, { cookies }),
  criar: (cookies, corpo) => chamar(base, 'POST', '/api/produtos', { cookies, corpo }),
  editar: (cookies, id, corpo) => chamar(base, 'PATCH', `/api/produtos/${id}`, { cookies, corpo }),
  apagar: (cookies, id) => chamar(base, 'DELETE', `/api/produtos/${id}`, { cookies }),
  sugestoes: (cookies) => chamar(base, 'GET', '/api/produtos/sugestoes', { cookies }),
  aplicar: (cookies, id, corpo) => chamar(base, 'POST', `/api/produtos/${id}/aplicar-sugestao`, { cookies, corpo }),
  vincular: (cookies, id, corpo) => chamar(base, 'POST', `/api/produtos/${id}/canais`, { cookies, corpo }),
  desvincular: (cookies, id, corpo) => chamar(base, 'DELETE', `/api/produtos/${id}/canais`, { cookies, corpo }),
};

async function produtoOk(corpo, cookies = cookieDe(ids.donaA)) {
  const r = await api.criar(cookies, corpo);
  assert.equal(r.status, 201, r.texto);
  return r.json;
}

/** Produto de custo manual R$ 10,00 com margem mínima 50% e preço R$ 20,00 (no limite exato). */
function corpoManual(extra = {}) {
  return {
    nome: unico('Bolo manual'),
    custo_manual: '10,00',
    preco: '20,00',
    margem_minima_percentual: '50',
    ...extra,
  };
}

async function assinar(orgId, codigo) {
  await banco.pool.query(
    "INSERT INTO subscriptions (organization_id, plan_id, status) VALUES ($1, (SELECT id FROM plans WHERE codigo = $2), 'ativa')",
    [orgId, codigo]
  );
}

async function insumoOk(cookies, nome, embalagem, preco) {
  const r = await chamar(base, 'POST', '/api/insumos', { cookies, corpo: { nome, embalagem, preco } });
  assert.equal(r.status, 201, r.texto);
  return r.json.id;
}

function corpoReceita(extra = {}) {
  return {
    nome: unico('Receita'),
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

async function receitaOk(cookies, corpo) {
  const r = await chamar(base, 'POST', '/api/receitas', { cookies, corpo });
  assert.equal(r.status, 201, r.texto);
  return r.json;
}

async function contarProdutos(nome) {
  const { rows } = await banco.pool.query('SELECT count(*)::int AS n FROM products WHERE nome = $1', [nome]);
  return rows[0].n;
}

describe('produtos: /api/produtos', () => {
  before(async () => {
    banco = await criarBanco('produtos');
    const { pool } = banco;

    ids.orgA = await criarOrganizacao(pool, { nome: 'Doces A', slug: 'doces-a' });
    ids.orgB = await criarOrganizacao(pool, { nome: 'Doces B', slug: 'doces-b' });
    ids.orgC = await criarOrganizacao(pool, { nome: 'Doces C', slug: 'doces-c' });
    // A e B: plano Pro (loja online e PDV). C: Essencial (sem loja online nem PDV), para o 402.
    await assinar(ids.orgA, 'pro');
    await assinar(ids.orgB, 'pro');
    await assinar(ids.orgC, 'essencial');

    ids.donaA = await criarUsuario(pool, { org: ids.orgA, email: 'dona@doces-a.test', papel: 'owner', nome: 'Dona A' });
    ids.gerenteA = await criarUsuario(pool, { org: ids.orgA, email: 'gerente@doces-a.test', papel: 'manager', nome: 'Gerente A' });
    ids.atendenteA = await criarUsuario(pool, { org: ids.orgA, email: 'atendente@doces-a.test', papel: 'staff', nome: 'Atendente A' });
    ids.donoB = await criarUsuario(pool, { org: ids.orgB, email: 'dono@doces-b.test', papel: 'owner', nome: 'Dono B' });
    ids.donaC = await criarUsuario(pool, { org: ids.orgC, email: 'dona@doces-c.test', papel: 'owner', nome: 'Dona C' });

    const app = criarApp({ pool, limites: LIMITE_ALTO });
    ({ base, fechar } = await subir(app));

    ids.chocolate = await insumoOk(cookieDe(ids.donaA), 'Chocolate meio amargo', { quantidade: '1', unidade: 'kg' }, '50,00');
    ids.creme = await insumoOk(cookieDe(ids.donaA), 'Creme de leite', { quantidade: '300', unidade: 'g' }, '9,00');
    ids.cobertura = await insumoOk(cookieDe(ids.donaA), 'Cobertura de teste', { quantidade: '1', unidade: 'kg' }, '50,00');
    ids.chocolateB = await insumoOk(cookieDe(ids.donoB), 'Chocolate da loja B', { quantidade: '1', unidade: 'kg' }, '40,00');

    // Trufa: custo unitário exato 206,8 (exibido 207); markup 100% -> preço sugerido 414.
    ids.receitaTrufa = (await receitaOk(cookieDe(ids.donaA), corpoReceita({ nome: 'Trufa de Maracujá' }))).id;
    ids.receitaB = (await receitaOk(cookieDe(ids.donoB), corpoReceita({
      nome: 'Receita da loja B',
      itens: [{ ingrediente_id: ids.chocolateB, quantidade: '400', unidade: 'g' }],
    }))).id;
  });

  after(async () => {
    if (fechar) await fechar();
    if (banco) await banco.derrubar();
  });

  describe('criação e trava de margem mínima', () => {
    it('cria produto com custo manual e preço em texto; devolve custo, margem e flag', async () => {
      const criado = await produtoOk(corpoManual({ nome: 'Bolo manual base' }));
      assert.equal(criado.preco_centavos, 2000);
      assert.equal(criado.custo_unitario_centavos, 1000);
      assert.equal(criado.custo_origem, 'manual');
      assert.equal(criado.margem_real_percentual, 50);
      assert.equal(criado.abaixo_da_margem, false);
      assert.equal(criado.preco_minimo_centavos, 2000);
      assert.equal(criado.ativo, true);
      assert.equal(criado.publicado_loja, false);
    });

    it('preço como número JSON é 400 e nada é gravado', async () => {
      const nome = unico('Preço número');
      const r = await api.criar(cookieDe(ids.donaA), corpoManual({ nome, preco: 20 }));
      assert.equal(r.status, 400);
      assert.equal(await contarProdutos(nome), 0);
    });

    it('custo manual como número JSON é 400', async () => {
      const r = await api.criar(cookieDe(ids.donaA), corpoManual({ custo_manual: 10 }));
      assert.equal(r.status, 400);
    });

    it('trava: 1 centavo abaixo do limite (19,99) é 422 com preço mínimo 2000, e nada é gravado', async () => {
      const nome = unico('Abaixo do limite');
      const r = await api.criar(cookieDe(ids.donaA), corpoManual({ nome, preco: '19,99' }));
      assert.equal(r.status, 422);
      assert.deepEqual(r.json, { error: MSG_TRAVA, preco_minimo_centavos: 2000 });
      assert.equal(await contarProdutos(nome), 0);
    });

    it('trava: preço exatamente no limite (20,00) passa', async () => {
      const criado = await produtoOk(corpoManual({ preco: '20,00' }));
      assert.equal(criado.abaixo_da_margem, false);
    });

    it('trava com receita: 4,13 falha (mínimo 414, custo exato 206,8), 4,14 passa', async () => {
      const falha = await api.criar(cookieDe(ids.donaA), {
        nome: unico('Trufa abaixo'), receita_id: ids.receitaTrufa, preco: '4,13', margem_minima_percentual: '50',
      });
      assert.equal(falha.status, 422);
      assert.equal(falha.json.preco_minimo_centavos, 414);
      const passa = await produtoOk({
        nome: unico('Trufa no limite'), receita_id: ids.receitaTrufa, preco: '4,14', margem_minima_percentual: '50',
      });
      assert.equal(passa.custo_unitario_centavos, 207);
      assert.equal(passa.custo_origem, 'receita');
      assert.equal(passa.receita_nome, 'Trufa de Maracujá');
      assert.equal(passa.margem_real_percentual, 50.05);
    });

    it('edição de preço: 19,99 é 422 e 20,00 é 200 (produto de custo manual R$ 10,00)', async () => {
      const produto = await produtoOk(corpoManual());
      const falha = await api.editar(cookieDe(ids.donaA), produto.id, { preco: '19,99' });
      assert.equal(falha.status, 422);
      assert.equal(falha.json.preco_minimo_centavos, 2000);
      const passa = await api.editar(cookieDe(ids.donaA), produto.id, { preco: '20,00' });
      assert.equal(passa.status, 200, passa.texto);
      assert.equal(passa.json.preco_centavos, 2000);
    });

    it('edição de margem: 60% com preço 20,00 é 422 (mínimo 2500); com preço 25,00 passa no limite', async () => {
      const produto = await produtoOk(corpoManual());
      const falha = await api.editar(cookieDe(ids.donaA), produto.id, { margem_minima_percentual: '60' });
      assert.equal(falha.status, 422);
      assert.equal(falha.json.preco_minimo_centavos, 2500);
      const passa = await api.editar(cookieDe(ids.donaA), produto.id, { preco: '25,00', margem_minima_percentual: '60' });
      assert.equal(passa.status, 200, passa.texto);
      assert.equal(passa.json.abaixo_da_margem, false);
    });

    it('edição: PATCH vazio ou sem campos conhecidos é 400; preço numérico é 400', async () => {
      const produto = await produtoOk(corpoManual());
      assert.equal((await api.editar(cookieDe(ids.donaA), produto.id, {})).status, 400);
      assert.equal((await api.editar(cookieDe(ids.donaA), produto.id, { cor: 'azul' })).status, 400);
      assert.equal((await api.editar(cookieDe(ids.donaA), produto.id, { preco: 25 })).status, 400);
    });

    it('nome repetido sem diferenciar maiúsculas é 409', async () => {
      const nome = unico('Nome Único');
      await produtoOk(corpoManual({ nome }));
      const r = await api.criar(cookieDe(ids.donaA), corpoManual({ nome: nome.toUpperCase() }));
      assert.equal(r.status, 409);
      assert.equal(r.json.error, MSG_NOME_EM_USO);
    });

    it('receita com custo manual ao mesmo tempo é 400', async () => {
      const r = await api.criar(cookieDe(ids.donaA), corpoManual({ receita_id: ids.receitaTrufa }));
      assert.equal(r.status, 400);
    });

    it('descrição com mais de 1000 caracteres é 400', async () => {
      const r = await api.criar(cookieDe(ids.donaA), corpoManual({ descricao: 'x'.repeat(1001) }));
      assert.equal(r.status, 400);
    });

    it('aceita estoque_minimo na criação e edição, e expõe saldo_unidades na listagem e no detalhe', async () => {
      const criado = await produtoOk(corpoManual({ nome: unico('Dindin Estoque'), estoque_minimo: 8 }));
      assert.equal(criado.estoque_minimo, 8);
      assert.equal(criado.saldo_unidades, 0);

      const mov = await chamar(base, 'POST', '/api/estoque/produtos/movimentos', {
        cookies: cookieDe(ids.donaA),
        corpo: { product_id: criado.id, tipo: 'producao', quantidade: 12 },
      });
      assert.equal(mov.status, 201, mov.texto);

      const editado = await api.editar(cookieDe(ids.donaA), criado.id, { estoque_minimo: 15 });
      assert.equal(editado.status, 200, editado.texto);
      assert.equal(editado.json.estoque_minimo, 15);
      assert.equal(editado.json.saldo_unidades, 12);

      const detalhe = await api.detalhe(cookieDe(ids.donaA), criado.id);
      assert.equal(detalhe.status, 200);
      assert.equal(detalhe.json.estoque_minimo, 15);
      assert.equal(detalhe.json.saldo_unidades, 12);

      const lista = await api.listar(cookieDe(ids.donaA), `?q=${encodeURIComponent(criado.nome)}`);
      assert.equal(lista.status, 200);
      assert.equal(lista.json.items[0].estoque_minimo, 15);
      assert.equal(lista.json.items[0].saldo_unidades, 12);

      const invalido = await api.editar(cookieDe(ids.donaA), criado.id, { estoque_minimo: -5 });
      assert.equal(invalido.status, 400);
    });
  });

  describe('publicação', () => {
    it('preço zero: criar é permitido, publicar é 422', async () => {
      const produto = await produtoOk({ nome: unico('Preço zero'), preco: '0', margem_minima_percentual: '0' });
      const r = await api.editar(cookieDe(ids.donaA), produto.id, { publicado_delivery: true });
      assert.equal(r.status, 422);
      assert.equal(r.json.error, MSG_PRECO_ZERO);
    });

    it('sem custo conhecido e margem mínima 10%: publicar é 422 com o motivo', async () => {
      const produto = await produtoOk({ nome: unico('Sem custo margem'), preco: '5,00', margem_minima_percentual: '10' });
      const r = await api.editar(cookieDe(ids.donaA), produto.id, { publicado_delivery: true });
      assert.equal(r.status, 422);
      assert.match(r.json.error, /Produto sem custo conhecido/);
      assert.match(r.json.error, /margem mínima de 0%/);
    });

    it('sem custo conhecido e margem mínima 0: publicar passa', async () => {
      const produto = await produtoOk({ nome: unico('Sem custo livre'), preco: '5,00' });
      const r = await api.editar(cookieDe(ids.donaA), produto.id, { publicado_delivery: true });
      assert.equal(r.status, 200, r.texto);
      assert.equal(r.json.publicado_delivery, true);
    });

    it('publicar na criação com preço abaixo da margem é 422 (a trava vale também na criação)', async () => {
      const nome = unico('Publicado abaixo');
      const r = await api.criar(cookieDe(ids.donaA), corpoManual({ nome, preco: '19,99', publicado_delivery: true }));
      assert.equal(r.status, 422);
      assert.equal(await contarProdutos(nome), 0);
    });

    it('produto publicado com preço no limite continua publicado após edição de nome', async () => {
      const produto = await produtoOk(corpoManual({ publicado_delivery: true }));
      const r = await api.editar(cookieDe(ids.donaA), produto.id, { nome: unico('Renomeado') });
      assert.equal(r.status, 200, r.texto);
      assert.equal(r.json.publicado_delivery, true);
    });
  });

  describe('recurso do plano para publicar', () => {
    it('plano sem loja online: publicado_loja na criação é 402 com recurso loja_online', async () => {
      const nome = unico('Loja sem plano');
      const r = await api.criar(cookieDe(ids.donaC), corpoManual({ nome, publicado_loja: true }));
      assert.equal(r.status, 402);
      assert.deepEqual(r.json, { error: 'Recurso não disponível no seu plano', recurso: 'loja_online' });
      assert.equal(await contarProdutos(nome), 0);
    });

    it('plano sem PDV: publicado_pdv em edição é 402 com recurso pdv', async () => {
      const produto = await produtoOk(corpoManual(), cookieDe(ids.donaC));
      const r = await api.editar(cookieDe(ids.donaC), produto.id, { publicado_pdv: true });
      assert.equal(r.status, 402);
      assert.equal(r.json.recurso, 'pdv');
    });

    it('criar produto não exige recurso; publicado_delivery não tem recurso próprio (200/201)', async () => {
      const produto = await produtoOk(corpoManual({ publicado_delivery: true }), cookieDe(ids.donaC));
      assert.equal(produto.publicado_delivery, true);
    });

    it('plano Pro: publicado_loja e publicado_pdv passam (201)', async () => {
      const produto = await produtoOk(corpoManual({ publicado_loja: true, publicado_pdv: true }));
      assert.equal(produto.publicado_loja, true);
      assert.equal(produto.publicado_pdv, true);
    });
  });

  describe('receita e custo', () => {
    it('receita de outra loja é 400 genérico, igual à receita inexistente', async () => {
      const outra = await api.criar(cookieDe(ids.donaA), { nome: unico('Da loja B'), receita_id: ids.receitaB, preco: '5,00' });
      const inexistente = await api.criar(cookieDe(ids.donaA), { nome: unico('Inexistente'), receita_id: 999999, preco: '5,00' });
      assert.equal(outra.status, 400);
      assert.equal(outra.json.error, MSG_RECEITA_INVALIDA);
      assert.deepEqual(outra.json, inexistente.json);
    });

    it('receita desativada não pode ser vinculada: 400', async () => {
      const receita = await receitaOk(cookieDe(ids.donaA), corpoReceita());
      const apagada = await chamar(base, 'DELETE', `/api/receitas/${receita.id}`, { cookies: cookieDe(ids.donaA) });
      assert.equal(apagada.status, 200);
      const r = await api.criar(cookieDe(ids.donaA), { nome: unico('Receita apagada'), receita_id: receita.id, preco: '5,00' });
      assert.equal(r.status, 400);
    });

    it('detalhe com receita mostra custo exato arredondado, preço mínimo e origem', async () => {
      const produto = await produtoOk({ nome: unico('Detalhe receita'), receita_id: ids.receitaTrufa, preco: '4,14', margem_minima_percentual: '50' });
      const r = await api.detalhe(cookieDe(ids.donaA), produto.id);
      assert.equal(r.status, 200);
      assert.equal(r.json.custo_origem, 'receita');
      assert.equal(r.json.custo_unitario_centavos, 207);
      assert.equal(r.json.preco_sugerido_centavos, 414);
      assert.equal(r.json.preco_minimo_centavos, 414);
    });

    it('tirar o custo manual para trocar pela receita: PATCH com receita e custo manual juntos é 400', async () => {
      const produto = await produtoOk(corpoManual());
      const r = await api.editar(cookieDe(ids.donaA), produto.id, { receita_id: ids.receitaTrufa });
      assert.equal(r.status, 400);
    });
  });

  describe('desativação', () => {
    it('DELETE desativa e despublica todos os canais; o produto continua no banco', async () => {
      const produto = await produtoOk(corpoManual({ publicado_loja: true, publicado_pdv: true, publicado_delivery: true }));
      const r = await api.apagar(cookieDe(ids.donaA), produto.id);
      assert.equal(r.status, 200);
      assert.deepEqual(r.json, { id: produto.id, ativo: false });
      const depois = await api.detalhe(cookieDe(ids.donaA), produto.id);
      assert.equal(depois.json.ativo, false);
      assert.equal(depois.json.publicado_loja, false);
      assert.equal(depois.json.publicado_pdv, false);
      assert.equal(depois.json.publicado_delivery, false);
    });

    it('produto desativado sai da listagem padrão, mas aparece com ativo=todos', async () => {
      const nome = unico('Sumir');
      const produto = await produtoOk(corpoManual({ nome }));
      await api.apagar(cookieDe(ids.donaA), produto.id);
      const padrao = await api.listar(cookieDe(ids.donaA), `?q=${encodeURIComponent(nome)}`);
      assert.equal(padrao.json.total, 0);
      const todos = await api.listar(cookieDe(ids.donaA), `?q=${encodeURIComponent(nome)}&ativo=todos`);
      assert.equal(todos.json.total, 1);
    });

    it('DELETE é idempotente: repetir responde 200', async () => {
      const produto = await produtoOk(corpoManual());
      await api.apagar(cookieDe(ids.donaA), produto.id);
      const r = await api.apagar(cookieDe(ids.donaA), produto.id);
      assert.equal(r.status, 200);
    });

    it('produto desativado não pode ser publicado de novo sem reativar: 409', async () => {
      const produto = await produtoOk(corpoManual());
      await api.apagar(cookieDe(ids.donaA), produto.id);
      const r = await api.editar(cookieDe(ids.donaA), produto.id, { publicado_loja: true });
      assert.equal(r.status, 409);
    });
  });

  describe('canais de venda', () => {
    it('vincula código externo por canal e mostra no detalhe', async () => {
      const produto = await produtoOk(corpoManual());
      const codigo = unico('L');
      const r = await api.vincular(cookieDe(ids.donaA), produto.id, { canal: 'loja', codigo_externo: codigo });
      assert.equal(r.status, 201, r.texto);
      const detalhe = await api.detalhe(cookieDe(ids.donaA), produto.id);
      assert.deepEqual(detalhe.json.canais, [{ canal: 'loja', codigo_externo: codigo }]);
    });

    it('mesmo canal duas vezes no mesmo produto é 409 com mensagem genérica', async () => {
      const produto = await produtoOk(corpoManual());
      await api.vincular(cookieDe(ids.donaA), produto.id, { canal: 'pdv', codigo_externo: unico('P') });
      const r = await api.vincular(cookieDe(ids.donaA), produto.id, { canal: 'pdv', codigo_externo: unico('Q') });
      assert.equal(r.status, 409);
      assert.equal(r.json.error, MSG_CANAL_EM_USO);
    });

    it('mesmo código no mesmo canal em outro produto da loja é 409', async () => {
      const codigo = unico('IFOOD');
      const primeiro = await produtoOk(corpoManual());
      const segundo = await produtoOk(corpoManual());
      assert.equal((await api.vincular(cookieDe(ids.donaA), primeiro.id, { canal: 'ifood', codigo_externo: codigo })).status, 201);
      const r = await api.vincular(cookieDe(ids.donaA), segundo.id, { canal: 'ifood', codigo_externo: codigo });
      assert.equal(r.status, 409);
      assert.equal(r.json.error, MSG_CANAL_EM_USO);
    });

    it('mesmo código em outro canal do mesmo produto é permitido (201)', async () => {
      const produto = await produtoOk(corpoManual());
      const codigo = unico('X');
      assert.equal((await api.vincular(cookieDe(ids.donaA), produto.id, { canal: 'loja', codigo_externo: codigo })).status, 201);
      assert.equal((await api.vincular(cookieDe(ids.donaA), produto.id, { canal: '99food', codigo_externo: codigo })).status, 201);
    });

    it('canal fora da lista é 400', async () => {
      const produto = await produtoOk(corpoManual());
      const r = await api.vincular(cookieDe(ids.donaA), produto.id, { canal: 'rappi', codigo_externo: 'R1' });
      assert.equal(r.status, 400);
    });

    it('desvincular remove o canal; repetir responde removido = false', async () => {
      const produto = await produtoOk(corpoManual());
      await api.vincular(cookieDe(ids.donaA), produto.id, { canal: 'loja', codigo_externo: unico('D') });
      const primeiro = await api.desvincular(cookieDe(ids.donaA), produto.id, { canal: 'loja' });
      assert.equal(primeiro.status, 200);
      assert.equal(primeiro.json.removido, true);
      const segundo = await api.desvincular(cookieDe(ids.donaA), produto.id, { canal: 'loja' });
      assert.equal(segundo.json.removido, false);
    });
  });

  describe('sugestão de preço (nunca automática)', () => {
    // Cobertura começa a R$ 50,00 (custo 206,8); a receita S tem a cobertura e o creme.
    let produtoSugestao;
    let produtoAlta;
    let produtoSemReceita;

    before(async () => {
      ids.cobertura2 = await insumoOk(cookieDe(ids.donaA), 'Cobertura da sugestão', { quantidade: '1', unidade: 'kg' }, '50,00');
      const receitaS = await receitaOk(cookieDe(ids.donaA), corpoReceita({
        nome: unico('Receita sugestão'),
        itens: [
          { ingrediente_id: ids.cobertura2, quantidade: '400', unidade: 'g' },
          { ingrediente_id: ids.creme, quantidade: '150', unidade: 'g' },
        ],
      }));
      // Produto publicado no loja a 414 (mínimo exato para o custo 206,8 com margem de 50%).
      produtoSugestao = await produtoOk({
        nome: unico('Produto sugerido'),
        receita_id: receitaS.id,
        preco: '4,14',
        margem_minima_percentual: '50',
        publicado_loja: true,
      });
      // Receita com markup de 300%: sugerido 827 para custo 206,8. Preço inicial 207 (no limite do custo).
      const receitaH = await receitaOk(cookieDe(ids.donaA), corpoReceita({
        nome: unico('Receita markup alto'),
        markup_percentual: '300',
      }));
      produtoAlta = await produtoOk({ nome: unico('Preço baixo'), receita_id: receitaH.id, preco: '2,07' });
      produtoSemReceita = await produtoOk({ nome: unico('Sem receita'), preco: '5,00' });
      // O insumo sobe para R$ 60,00: a cobertura passa a custar 2400 por 400 g.
      const subida = await chamar(base, 'PATCH', `/api/insumos/${ids.cobertura2}`, {
        cookies: cookieDe(ids.donaA), corpo: { preco: '60,00' },
      });
      assert.equal(subida.status, 200, subida.texto);
    });

    it('custo que mudou aparece em GET /sugestoes com preço sugerido e custo novos', async () => {
      const r = await api.sugestoes(cookieDe(ids.donaA));
      assert.equal(r.status, 200);
      const item = r.json.items.find((i) => i.produto_id === produtoSugestao.id);
      assert.ok(item, 'produto deveria estar nas sugestões');
      // Custo: 2400 + 450 + 2250 + 510 = 5610; /25 = 224,4 (exibido 224). Sugerido: 224,4 x 2 = 448,8 -> 449.
      assert.equal(item.preco_atual_centavos, 414);
      assert.equal(item.preco_sugerido_centavos, 449);
      assert.equal(item.custo_unitario_centavos, 224);
      assert.equal(item.preco_minimo_centavos, 449);
      assert.equal(item.motivo, 'abaixo_da_margem_minima');
    });

    it('listar sugestões não altera o preço do produto', async () => {
      await api.sugestoes(cookieDe(ids.donaA));
      const r = await api.detalhe(cookieDe(ids.donaA), produtoSugestao.id);
      assert.equal(r.json.preco_centavos, 414);
    });

    it('produto publicado abaixo da margem não aceita edição de nome: 422 com o preço mínimo', async () => {
      const r = await api.editar(cookieDe(ids.donaA), produtoSugestao.id, { nome: unico('Tentativa') });
      assert.equal(r.status, 422);
      assert.equal(r.json.preco_minimo_centavos, 449);
    });

    it('aplicar com valor diferente do calculado é 409 e informa o valor atual', async () => {
      const r = await api.aplicar(cookieDe(ids.donaA), produtoSugestao.id, { preco_sugerido_centavos: 448 });
      assert.equal(r.status, 409);
      assert.equal(r.json.preco_sugerido_centavos, 449);
      const depois = await api.detalhe(cookieDe(ids.donaA), produtoSugestao.id);
      assert.equal(depois.json.preco_centavos, 414);
    });

    it('aplicar com o valor enviado como número errado de tipo (texto) é 400', async () => {
      const r = await api.aplicar(cookieDe(ids.donaA), produtoSugestao.id, { preco_sugerido_centavos: '449' });
      assert.equal(r.status, 400);
    });

    it('aplicar com o valor exato calculado pelo servidor (449) passa e mantém publicado (200)', async () => {
      const r = await api.aplicar(cookieDe(ids.donaA), produtoSugestao.id, { preco_sugerido_centavos: 449 });
      assert.equal(r.status, 200, r.texto);
      assert.equal(r.json.preco_centavos, 449);
      assert.equal(r.json.publicado_loja, true);
    });

    it('depois de aplicar, o produto sai das sugestões e aplicar de novo é 409 (já igual)', async () => {
      const lista = await api.sugestoes(cookieDe(ids.donaA));
      assert.equal(lista.json.items.some((i) => i.produto_id === produtoSugestao.id), false);
      const r = await api.aplicar(cookieDe(ids.donaA), produtoSugestao.id, {});
      assert.equal(r.status, 409);
    });

    it('sugestão mais que o dobro do preço atual é 409 (alta demais)', async () => {
      const r = await api.aplicar(cookieDe(ids.donaA), produtoAlta.id, {});
      assert.equal(r.status, 409);
      assert.equal(r.json.preco_sugerido_centavos, 827);
    });

    it('produto sem receita não tem sugestão: 409', async () => {
      const r = await api.aplicar(cookieDe(ids.donaA), produtoSemReceita.id, {});
      assert.equal(r.status, 409);
    });

    it('custo que não mudou não gera sugestão (produto de receita H, custo igual ao gravado)', async () => {
      const lista = await api.sugestoes(cookieDe(ids.donaA));
      assert.equal(lista.json.items.some((i) => i.produto_id === produtoAlta.id), false);
    });
  });

  describe('listagem', () => {
    it('paginação: página e limite; limite acima de 100 vira 100', async () => {
      const tag = unico('Paginacao');
      for (let i = 0; i < 3; i += 1) await produtoOk(corpoManual({ nome: `${tag} ${i}` }));
      const p1 = await api.listar(cookieDe(ids.donaA), `?q=${encodeURIComponent(tag)}&limit=2&page=1`);
      const p2 = await api.listar(cookieDe(ids.donaA), `?q=${encodeURIComponent(tag)}&limit=2&page=2`);
      assert.equal(p1.json.items.length, 2);
      assert.equal(p1.json.total, 3);
      assert.equal(p2.json.items.length, 1);
      const grande = await api.listar(cookieDe(ids.donaA), '?limit=500');
      assert.equal(grande.json.limit, 100);
    });

    it('busca trata % e _ como texto literal', async () => {
      const tag = unico('Busca');
      await produtoOk(corpoManual({ nome: `${tag} 100% puro` }));
      await produtoOk(corpoManual({ nome: `${tag} 100 puro` }));
      await produtoOk(corpoManual({ nome: `${tag} sob_medida` }));
      await produtoOk(corpoManual({ nome: `${tag} sobXmedida` }));
      const porcento = await api.listar(cookieDe(ids.donaA), `?q=${encodeURIComponent(`${tag} 100%`)}`);
      assert.equal(porcento.json.total, 1);
      assert.match(porcento.json.items[0].nome, /100% puro/);
      const sublinhado = await api.listar(cookieDe(ids.donaA), `?q=${encodeURIComponent(`${tag} sob_`)}`);
      assert.equal(sublinhado.json.total, 1);
      assert.match(sublinhado.json.items[0].nome, /sob_medida/);
    });

    it('ordenação só pela lista fixa: ordem fora dela é 400; preço decrescente funciona', async () => {
      assert.equal((await api.listar(cookieDe(ids.donaA), '?ordem=nome;drop')).status, 400);
      const r = await api.listar(cookieDe(ids.donaA), '?ordem=preco&direcao=desc&limit=100');
      assert.equal(r.status, 200);
      const precos = r.json.items.map((i) => i.preco_centavos);
      assert.deepEqual(precos, [...precos].sort((a, b) => b - a));
    });

    it('filtro publicado=loja traz só produtos publicados na loja', async () => {
      await produtoOk(corpoManual({ publicado_loja: true }));
      const r = await api.listar(cookieDe(ids.donaA), '?publicado=loja&limit=100');
      assert.equal(r.status, 200);
      assert.ok(r.json.items.length > 0);
      assert.ok(r.json.items.every((i) => i.publicado_loja === true));
    });

    it('filtro publicado inválido é 400', async () => {
      assert.equal((await api.listar(cookieDe(ids.donaA), '?publicado=ifood')).status, 400);
    });

    it('cada item traz custo, margem real, preço mínimo e abaixo_da_margem', async () => {
      const r = await api.listar(cookieDe(ids.donaA), `?q=${encodeURIComponent('Bolo manual')}&limit=5`);
      const item = r.json.items.find((i) => i.custo_origem === 'manual');
      assert.ok(item);
      assert.ok('custo_unitario_centavos' in item);
      assert.ok('margem_real_percentual' in item);
      assert.ok('preco_minimo_centavos' in item);
      assert.equal(typeof item.abaixo_da_margem, 'boolean');
    });

    it('preço com opções de bolo: faixa mínima e máxima somando uma opção por grupo', async () => {
      const receita = await receitaOk(cookieDe(ids.donaA), corpoReceita({
        nome: unico('Bolo com opções'),
        opcoes: [
          { grupo: 'tamanho', nome: 'Pequeno', custo_adicional: '0' },
          { grupo: 'tamanho', nome: 'Grande', custo_adicional: '2,00' },
          { grupo: 'cobertura', nome: 'Ganache', custo_adicional: '0' },
          { grupo: 'cobertura', nome: 'Caramelo', custo_adicional: '0' },
        ],
      }));
      // Preço adicional é lido, nunca gravado por este módulo (edição é do módulo receitas).
      await banco.pool.query(
        `UPDATE recipe_options SET preco_adicional_centavos = CASE nome
           WHEN 'Pequeno' THEN 0 WHEN 'Grande' THEN 1000 WHEN 'Ganache' THEN 300 WHEN 'Caramelo' THEN 500 END
         WHERE recipe_id = $1`,
        [receita.id]
      );
      const produto = await produtoOk({ nome: unico('Produto com opções'), receita_id: receita.id, preco: '4,14', margem_minima_percentual: '0' });
      const r = await api.detalhe(cookieDe(ids.donaA), produto.id);
      assert.deepEqual(r.json.preco_com_opcoes, {
        minimo_centavos: 414 + 0 + 300,
        maximo_centavos: 414 + 1000 + 500,
        regra: 'uma opção por grupo',
      });
    });
  });

  describe('isolamento entre lojas', () => {
    let produtoA;

    before(async () => {
      produtoA = await produtoOk(corpoManual({ nome: unico('Isolamento A') }));
      await api.vincular(cookieDe(ids.donaA), produtoA.id, { canal: 'loja', codigo_externo: unico('ISO') });
    });

    it('a listagem da loja B não mostra produto da loja A', async () => {
      const r = await api.listar(cookieDe(ids.donoB), `?q=${encodeURIComponent('Isolamento A')}&ativo=todos`);
      assert.equal(r.status, 200);
      assert.equal(r.json.total, 0);
    });

    it('loja B: detalhe, edição, desativação, canais e sugestão do produto da loja A respondem 404', async () => {
      const b = cookieDe(ids.donoB);
      assert.equal((await api.detalhe(b, produtoA.id)).status, 404);
      assert.equal((await api.editar(b, produtoA.id, { preco: '30,00' })).status, 404);
      assert.equal((await api.apagar(b, produtoA.id)).status, 404);
      assert.equal((await api.vincular(b, produtoA.id, { canal: 'pdv', codigo_externo: 'X' })).status, 404);
      assert.equal((await api.desvincular(b, produtoA.id, { canal: 'loja' })).status, 404);
      assert.equal((await api.aplicar(b, produtoA.id, {})).status, 404);
    });

    it('a edição da loja B não mudou o produto da loja A', async () => {
      const r = await api.detalhe(cookieDe(ids.donaA), produtoA.id);
      assert.equal(r.json.preco_centavos, 2000);
      assert.equal(r.json.ativo, true);
    });

    it('loja B não pode usar receita da loja A (400 genérico)', async () => {
      const r = await api.criar(cookieDe(ids.donoB), { nome: unico('Receita alheia'), receita_id: ids.receitaTrufa, preco: '5,00' });
      assert.equal(r.status, 400);
      assert.equal(r.json.error, MSG_RECEITA_INVALIDA);
    });

    it('loja B não vê as sugestões da loja A', async () => {
      const r = await api.sugestoes(cookieDe(ids.donoB));
      assert.equal(r.status, 200);
      assert.equal(r.json.items.length, 0);
    });
  });

  describe('papéis', () => {
    it('staff lê (lista, detalhe e sugestões) mas não escreve: 403', async () => {
      const produto = await produtoOk(corpoManual());
      const cookies = cookieDe(ids.atendenteA);
      assert.equal((await api.listar(cookies)).status, 200);
      assert.equal((await api.detalhe(cookies, produto.id)).status, 200);
      assert.equal((await api.sugestoes(cookies)).status, 200);
      assert.equal((await api.criar(cookies, corpoManual())).status, 403);
      assert.equal((await api.editar(cookies, produto.id, { preco: '30,00' })).status, 403);
      assert.equal((await api.apagar(cookies, produto.id)).status, 403);
      assert.equal((await api.vincular(cookies, produto.id, { canal: 'loja', codigo_externo: 'S1' })).status, 403);
      assert.equal((await api.desvincular(cookies, produto.id, { canal: 'loja' })).status, 403);
      assert.equal((await api.aplicar(cookies, produto.id, {})).status, 403);
    });

    it('gerente (manager) pode escrever', async () => {
      const cookies = cookieDe(ids.gerenteA);
      const criado = await api.criar(cookies, corpoManual());
      assert.equal(criado.status, 201, criado.texto);
      const editado = await api.editar(cookies, criado.json.id, { preco: '25,00' });
      assert.equal(editado.status, 200, editado.texto);
    });

    it('sem login: 401 em todas as rotas', async () => {
      assert.equal((await api.listar(undefined)).status, 401);
      assert.equal((await api.criar(undefined, corpoManual())).status, 401);
    });

    it('id inválido na URL é 400', async () => {
      assert.equal((await chamar(base, 'GET', '/api/produtos/abc', { cookies: cookieDe(ids.donaA) })).status, 400);
    });
  });
});
