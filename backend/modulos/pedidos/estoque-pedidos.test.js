'use strict';
/**
 * Testes da baixa de estoque pelo pedido (B8b, R-030 e R-031) contra o Postgres descartável (npm test).
 * Cobrem: o exemplo da Trufa (25 un. -> 10 un. baixa 160 g e 60 g), perda %, soma de itens com o mesmo
 * insumo, conversão de unidades, arredondamento (meio para cima, uma vez, depois da soma), saldo
 * insuficiente (409 com os nomes e nada muda), falha no meio (rollback total), produto sem receita,
 * estorno único no cancelamento, transições simultâneas, origem por pedido e isolamento entre lojas.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { criarAmbiente, nomeUnico } = require('./ambiente-b8b');

const CHAVE_BASE = 'chave-estoque-base';
let amb;
let dona;
let gerente;
let atendente;

before(async () => {
  amb = await criarAmbiente('estped');
  dona = amb.cookies.dona;
  gerente = amb.cookies.gerente;
  atendente = amb.cookies.atendente;
});

after(async () => {
  if (amb) await amb.fechar();
});

/** Insumo novo com estoque de entrada (quantidade e unidade como o cliente digita). */
async function insumo(nome, embalagem, preco, entrada) {
  const id = await amb.insumo(dona, nomeUnico(nome), embalagem, preco);
  if (entrada) await amb.entrada(dona, id, entrada.quantidade, entrada.unidade);
  return id;
}

/** Receita nova com os itens dados (ingrediente_id, quantidade, unidade, perda_percentual opcional). */
async function receita(nome, rendimento, itens) {
  return amb.receita(dona, { nome: nomeUnico(nome), rendimento_unidades: rendimento, markup_percentual: '0', itens });
}

async function produtoDeReceita(receitaId, preco = '4,14') {
  return amb.produto(dona, { nome: nomeUnico('Produto receita'), receita_id: receitaId, preco });
}

/** Cenário da Trufa de Maracujá (regras, seção 3.2): 25 un. com 400 g de chocolate e 150 g de creme. */
async function cenarioTrufa({ chocolateG = 2000, cremeG = 1000 } = {}) {
  const chocolate = await insumo('Chocolate', { quantidade: '1', unidade: 'kg' }, '50,00',
    { quantidade: String(chocolateG), unidade: 'g' });
  const creme = await insumo('Creme de leite', { quantidade: '300', unidade: 'g' }, '9,00',
    { quantidade: String(cremeG), unidade: 'g' });
  const rec = await receita('Trufa', '25', [
    { ingrediente_id: chocolate, quantidade: '400', unidade: 'g' },
    { ingrediente_id: creme, quantidade: '150', unidade: 'g' },
  ]);
  const produto = await produtoDeReceita(rec);
  return { chocolate, creme, rec, produto };
}

async function pedidoDe(cookie, produtoId, quantidade) {
  return amb.pedidoSimples(cookie, produtoId, quantidade);
}

/** Pedido novo levado a 'em_producao' pela API (espera 200). */
async function emProducao(cookie, pedidoId) {
  const r = await amb.mudarStatus(cookie, pedidoId, 'em_producao');
  assert.equal(r.status, 200, r.texto);
  return r;
}

describe('baixa de estoque: o exemplo da Trufa', () => {
  it('10 un. de uma receita para 25 un. baixa exatamente 160 g de chocolate e 60 g de creme', async () => {
    const { chocolate, creme, produto } = await cenarioTrufa();
    const p = await pedidoDe(dona, produto, 10);
    await emProducao(dona, p.id);

    const deltas = await amb.deltasDaOrigem(p.id);
    assert.deepEqual(deltas, [
      { item_id: chocolate, delta: '-160000' },
      { item_id: creme, delta: '-60000' },
    ]);
    assert.equal(await amb.saldoMil(chocolate), 1840000n, '2000 g - 160 g');
    assert.equal(await amb.saldoMil(creme), 940000n, '1000 g - 60 g');
  });

  it('a baixa acontece só ao entrar em em_producao: avançar depois não baixa de novo', async () => {
    const { chocolate, produto } = await cenarioTrufa();
    const p = await pedidoDe(dona, produto, 10);
    assert.equal(await amb.contarMovimentosDaOrigem(p.id), 0, 'recebido não baixa');
    await emProducao(dona, p.id);
    assert.equal(await amb.contarMovimentosDaOrigem(p.id), 2);
    assert.equal((await amb.mudarStatus(dona, p.id, 'pronto')).status, 200);
    await amb.pagar(dona, p.id, { tipo: 'saldo', forma: 'pix', valor: '41,40', chave_idempotencia: nomeUnico(CHAVE_BASE) });
    assert.equal((await amb.mudarStatus(dona, p.id, 'entregue')).status, 200);
    assert.equal(await amb.contarMovimentosDaOrigem(p.id), 2, 'pronto e entregue não mexem no estoque');
    assert.equal(await amb.saldoMil(chocolate), 1840000n);
  });

  it('staff também dispara a baixa ao colocar em produção', async () => {
    const { chocolate, produto } = await cenarioTrufa();
    const p = await pedidoDe(atendente, produto, 10);
    await emProducao(atendente, p.id);
    assert.equal(await amb.saldoMil(chocolate), 1840000n);
  });
});

describe('baixa de estoque: cálculo', () => {
  it('perda de 10% aumenta a quantidade: 100 g com perda 10% por unidade, 2 un. = 220 g', async () => {
    const farinha = await insumo('Farinha', { quantidade: '1', unidade: 'kg' }, '5,00', { quantidade: '1', unidade: 'kg' });
    const rec = await receita('Bolo com perda', '1', [
      { ingrediente_id: farinha, quantidade: '100', unidade: 'g', perda_percentual: '10' },
    ]);
    const p = await pedidoDe(dona, await produtoDeReceita(rec, '20,00'), 2);
    await emProducao(dona, p.id);
    assert.deepEqual(await amb.deltasDaOrigem(p.id), [{ item_id: farinha, delta: '-220000' }]);
  });

  it('dois itens do mesmo pedido com o mesmo insumo viram UM movimento com a soma (260 g)', async () => {
    const { chocolate, produto } = await cenarioTrufa();
    const ganache = await receita('Ganache', '10', [{ ingrediente_id: chocolate, quantidade: '100', unidade: 'g' }]);
    const produtoGanache = await produtoDeReceita(ganache, '6,00');
    const pedido = await amb.criarPedido(dona, {
      tipo_entrega: 'retirada',
      itens: [{ product_id: produto, quantidade: 10 }, { product_id: produtoGanache, quantidade: 10 }],
    });
    assert.equal(pedido.status, 201, pedido.texto);
    await emProducao(dona, pedido.json.id);

    const deltas = await amb.deltasDaOrigem(pedido.json.id);
    const doChocolate = deltas.filter((d) => d.item_id === chocolate);
    assert.equal(doChocolate.length, 1, 'um movimento só por insumo');
    assert.equal(doChocolate[0].delta, '-260000', '160 g da trufa + 100 g da ganache');
  });

  it('receita em kg com insumo em g: 0,5 kg vira 500 g', async () => {
    const chocolate = await insumo('Chocolate kg', { quantidade: '1', unidade: 'kg' }, '50,00', { quantidade: '1', unidade: 'kg' });
    const rec = await receita('Massa em kg', '1', [{ ingrediente_id: chocolate, quantidade: '0,5', unidade: 'kg' }]);
    const p = await pedidoDe(dona, await produtoDeReceita(rec, '30,00'), 1);
    await emProducao(dona, p.id);
    assert.deepEqual(await amb.deltasDaOrigem(p.id), [{ item_id: chocolate, delta: '-500000' }]);
  });

  it('embalagem em L, receita em ml: 250 ml por unidade, 2 un. = 500 ml', async () => {
    const leite = await insumo('Leite', { quantidade: '1', unidade: 'L' }, '4,00', { quantidade: '1', unidade: 'L' });
    const rec = await receita('Calda', '1', [{ ingrediente_id: leite, quantidade: '250', unidade: 'ml' }]);
    const p = await pedidoDe(dona, await produtoDeReceita(rec, '8,00'), 2);
    await emProducao(dona, p.id);
    assert.deepEqual(await amb.deltasDaOrigem(p.id), [{ item_id: leite, delta: '-500000' }]);
    assert.equal(await amb.saldoMil(leite), 500000n, '1 L - 500 ml');
  });

  it('arredondamento meio para cima: 0,0005 g vira 0,001 g (1 milésimo)', async () => {
    const sal = await insumo('Sal meio', { quantidade: '1', unidade: 'kg' }, '2,00', { quantidade: '1', unidade: 'kg' });
    const rec = await receita('Sal fino', '2000', [{ ingrediente_id: sal, quantidade: '1', unidade: 'g' }]);
    const p = await pedidoDe(dona, await produtoDeReceita(rec, '1,00'), 1);
    await emProducao(dona, p.id);
    assert.deepEqual(await amb.deltasDaOrigem(p.id), [{ item_id: sal, delta: '-1' }]);
  });

  it('arredonda uma vez depois de somar: duas receitas de 0,0004 g cada somam 0,0008 g e viram 0,001 g', async () => {
    const sal = await insumo('Sal soma', { quantidade: '1', unidade: 'kg' }, '2,00', { quantidade: '1', unidade: 'kg' });
    const recA = await receita('Sal A', '2500', [{ ingrediente_id: sal, quantidade: '1', unidade: 'g' }]);
    const recB = await receita('Sal B', '2500', [{ ingrediente_id: sal, quantidade: '1', unidade: 'g' }]);
    const pedido = await amb.criarPedido(dona, {
      tipo_entrega: 'retirada',
      itens: [
        { product_id: await produtoDeReceita(recA, '1,00'), quantidade: 1 },
        { product_id: await produtoDeReceita(recB, '1,00'), quantidade: 1 },
      ],
    });
    assert.equal(pedido.status, 201, pedido.texto);
    await emProducao(dona, pedido.json.id);
    assert.deepEqual(await amb.deltasDaOrigem(pedido.json.id), [{ item_id: sal, delta: '-1' }],
      'arredondar cada item separado daria zero e nenhum movimento');
  });

  it('fração que não fecha em 3 casas arredonda uma vez: 10 g / 3 = 3,333 g; 2 un. = 6,667 g', async () => {
    const acucar = await insumo('Açúcar', { quantidade: '1', unidade: 'kg' }, '3,00', { quantidade: '1', unidade: 'kg' });
    const rec = await receita('Açúcar rende três', '3', [{ ingrediente_id: acucar, quantidade: '10', unidade: 'g' }]);
    const p1 = await pedidoDe(dona, await produtoDeReceita(rec, '1,00'), 1);
    await emProducao(dona, p1.id);
    assert.deepEqual(await amb.deltasDaOrigem(p1.id), [{ item_id: acucar, delta: '-3333' }]);
    const p2 = await pedidoDe(dona, await produtoDeReceita(rec, '1,00'), 2);
    await emProducao(dona, p2.id);
    assert.deepEqual(await amb.deltasDaOrigem(p2.id), [{ item_id: acucar, delta: '-6667' }]);
  });

  it('produto sem receita (custo manual) não baixa nada', async () => {
    const manual = await amb.produto(dona, { nome: nomeUnico('Bala manual'), custo_manual: '2,00', preco: '5,00' });
    const p = await pedidoDe(dona, manual, 3);
    await emProducao(dona, p.id);
    assert.equal(await amb.contarMovimentosDaOrigem(p.id), 0);
  });

  it('embalagem é por unidade: 5 dindins com 1 saquinho por unidade baixam 5 saquinhos, não 5 ÷ rendimento', async () => {
    const r = await amb.http('POST', '/api/insumos', dona, {
      nome: nomeUnico('Saquinho'), tipo: 'embalagem', embalagem: { quantidade: '100', unidade: 'un' }, preco: '2,40',
    });
    assert.equal(r.status, 201, r.texto);
    const saquinho = r.json.id;
    await amb.entrada(dona, saquinho, '100', 'un');
    const rec = await receita('Dindin com saquinho', '20', [{ ingrediente_id: saquinho, quantidade: '1', unidade: 'un' }]);
    const p = await pedidoDe(dona, await produtoDeReceita(rec, '6,00'), 5);
    await emProducao(dona, p.id);
    assert.deepEqual(await amb.deltasDaOrigem(p.id), [{ item_id: saquinho, delta: '-5000' }]);
  });

  it('produto com receita sem ingredientes não baixa nada (só o custo das opções)', async () => {
    const vazia = await receita('Receita vazia', '10', []);
    const p = await pedidoDe(dona, await produtoDeReceita(vazia, '30,00'), 2);
    await emProducao(dona, p.id);
    assert.equal(await amb.contarMovimentosDaOrigem(p.id), 0);
  });

  it('pedido com sinal pendente não entra em produção e não baixa nada', async () => {
    const { produto } = await cenarioTrufa();
    const p = await amb.pedidoSimples(dona, produto, 10, { sinal_percentual: '30' });
    const r = await amb.mudarStatus(dona, p.id, 'em_producao');
    assert.equal(r.status, 409);
    assert.equal(r.json.error, 'Sinal pendente');
    assert.equal(await amb.contarMovimentosDaOrigem(p.id), 0);
  });
});

describe('baixa de estoque: saldo insuficiente', () => {
  it('falta de dois insumos: 409 com os nomes e NADA muda (status, estoque, histórico, pago)', async () => {
    const { chocolate, creme, produto } = await cenarioTrufa({ chocolateG: 100, cremeG: 10 });
    const p = await pedidoDe(dona, produto, 10);
    const r = await amb.mudarStatus(dona, p.id, 'em_producao');
    assert.equal(r.status, 409);
    assert.match(r.json.error, /^Estoque insuficiente para produzir: /);
    assert.match(r.json.error, /Chocolate .*faltam 60 g/);
    assert.match(r.json.error, /Creme de leite .*faltam 50 g/);

    assert.equal(await amb.statusNoBanco(p.id), 'recebido');
    assert.equal(await amb.contarMovimentosDaOrigem(p.id), 0);
    assert.equal(await amb.saldoMil(chocolate), 100000n);
    assert.equal(await amb.saldoMil(creme), 10000n);
    assert.equal((await amb.historicoNoBanco(p.id)).length, 1, 'nenhuma linha de em_producao');
  });

  it('falta só de um insumo: 409 lista só ele e o outro NÃO é baixado', async () => {
    const { chocolate, creme, produto } = await cenarioTrufa({ chocolateG: 5000, cremeG: 10 });
    const p = await pedidoDe(dona, produto, 10);
    const r = await amb.mudarStatus(dona, p.id, 'em_producao');
    assert.equal(r.status, 409);
    assert.match(r.json.error, /Creme de leite/);
    assert.doesNotMatch(r.json.error, /Chocolate/);
    assert.equal(await amb.contarMovimentosDaOrigem(p.id), 0);
    assert.equal(await amb.saldoMil(chocolate), 5000000n, 'chocolate, que tinha saldo, não foi tocado');
    assert.equal(await amb.saldoMil(creme), 10000n);
  });

  it('com permite_negativo da loja, a baixa passa e o saldo pode ficar negativo', async () => {
    await amb.pool.query('INSERT INTO stock_settings (organization_id, permite_negativo) VALUES ($1, true)', [amb.ids.orgA]);
    try {
      const { chocolate, produto } = await cenarioTrufa({ chocolateG: 100, cremeG: 1000 });
      const p = await pedidoDe(dona, produto, 10);
      await emProducao(dona, p.id);
      assert.equal(await amb.saldoMil(chocolate), -60000n);
    } finally {
      await amb.pool.query('DELETE FROM stock_settings WHERE organization_id = $1', [amb.ids.orgA]);
    }
  });
});

describe('baixa de estoque: falha no meio desfaz tudo', () => {
  it('se o segundo insumo falha ao gravar, o primeiro também é desfeito (500 genérico, status e estoque intactos)', async () => {
    const { chocolate, creme, produto } = await cenarioTrufa();
    const p = await pedidoDe(dona, produto, 10);
    await amb.pool.query(`
      CREATE FUNCTION falha_baixa_pedido() RETURNS trigger AS $$
      BEGIN
        IF NEW.item_id = ${Number(creme)} AND NEW.tipo = 'consumo' THEN
          RAISE EXCEPTION 'falha simulada na baixa';
        END IF;
        RETURN NEW;
      END $$ LANGUAGE plpgsql`);
    await amb.pool.query(`
      CREATE TRIGGER falha_baixa_pedido BEFORE INSERT ON stock_movements
      FOR EACH ROW EXECUTE FUNCTION falha_baixa_pedido()`);
    try {
      const r = await amb.mudarStatus(dona, p.id, 'em_producao');
      assert.equal(r.status, 500);
      assert.equal(r.json.error, 'Erro interno');
    } finally {
      await amb.pool.query('DROP TRIGGER falha_baixa_pedido ON stock_movements');
      await amb.pool.query('DROP FUNCTION falha_baixa_pedido()');
    }
    assert.equal(await amb.statusNoBanco(p.id), 'recebido');
    assert.equal(await amb.contarMovimentosDaOrigem(p.id), 0, 'o chocolate, gravado antes, também foi desfeito');
    assert.equal(await amb.saldoMil(chocolate), 2000000n);
    assert.equal(await amb.saldoMil(creme), 1000000n);
    assert.equal((await amb.historicoNoBanco(p.id)).length, 1);
  });
});

describe('baixa de estoque: estorno no cancelamento (R-031)', () => {
  it('cancelar depois de produzir devolve o estoque UMA vez; repetir o cancelamento não estorna de novo', async () => {
    const { chocolate, creme, produto } = await cenarioTrufa();
    const p = await pedidoDe(dona, produto, 10);
    await emProducao(dona, p.id);
    const primeiro = await amb.cancelar(gerente, p.id, 'Cliente desistiu');
    assert.equal(primeiro.status, 200, primeiro.texto);
    assert.equal(await amb.contarEstornos(p.id), 2);
    assert.equal(await amb.saldoMil(chocolate), 2000000n);
    assert.equal(await amb.saldoMil(creme), 1000000n);

    const segundo = await amb.cancelar(gerente, p.id, 'Cliente desistiu');
    assert.equal(segundo.status, 200);
    assert.equal(segundo.json.repetido, true);
    assert.equal(await amb.contarEstornos(p.id), 2, 'nenhum estorno a mais');
    assert.equal(await amb.saldoMil(chocolate), 2000000n);
  });

  it('cancelamentos simultâneos estornam uma única vez', async () => {
    const { chocolate, produto } = await cenarioTrufa();
    const p = await pedidoDe(dona, produto, 10);
    await emProducao(dona, p.id);
    const respostas = await Promise.all([
      amb.cancelar(dona, p.id, 'Cancelamento duplo'),
      amb.cancelar(gerente, p.id, 'Cancelamento duplo'),
    ]);
    assert.deepEqual(respostas.map((r) => r.status), [200, 200]);
    assert.deepEqual(respostas.map((r) => r.json.repetido).sort(), [false, true]);
    assert.equal(await amb.contarEstornos(p.id), 2);
    assert.equal(await amb.saldoMil(chocolate), 2000000n);
  });

  it('cancelar antes de produzir não toca no estoque', async () => {
    const { chocolate, produto } = await cenarioTrufa();
    const p = await pedidoDe(dona, produto, 10);
    const r = await amb.cancelar(dona, p.id, 'Cliente desistiu');
    assert.equal(r.status, 200);
    assert.equal(await amb.contarMovimentosDaOrigem(p.id), 0);
    assert.equal(await amb.saldoMil(chocolate), 2000000n);
  });

  it('cancelar depois de pronto também estorna a baixa feita em em_producao', async () => {
    const { chocolate, produto } = await cenarioTrufa();
    const p = await pedidoDe(dona, produto, 10);
    await emProducao(dona, p.id);
    assert.equal((await amb.mudarStatus(dona, p.id, 'pronto')).status, 200);
    assert.equal((await amb.cancelar(dona, p.id, 'Cliente desistiu')).status, 200);
    assert.equal(await amb.contarEstornos(p.id), 2);
    assert.equal(await amb.saldoMil(chocolate), 2000000n);
  });

  it('o estorno de um pedido não mexe na baixa de outro pedido com o mesmo insumo', async () => {
    const { chocolate, produto } = await cenarioTrufa();
    const a = await pedidoDe(dona, produto, 10);
    const b = await pedidoDe(dona, produto, 5);
    await emProducao(dona, a.id);
    await emProducao(dona, b.id);
    assert.equal(await amb.saldoMil(chocolate), (2000n - 160n - 80n) * 1000n);
    assert.equal((await amb.cancelar(dona, a.id, 'Cliente desistiu')).status, 200);
    assert.equal(await amb.contarEstornos(b.id), 0, 'o pedido B continua baixado');
    assert.equal(await amb.saldoMil(chocolate), (2000n - 80n) * 1000n, 'só os 160 g do pedido A voltaram');
  });
});

describe('baixa de estoque: transições simultâneas e isolamento', () => {
  it('duas transições simultâneas para em_producao baixam UMA vez só', async () => {
    const { chocolate, creme, produto } = await cenarioTrufa();
    const p = await pedidoDe(dona, produto, 10);
    const respostas = await Promise.all([
      amb.mudarStatus(dona, p.id, 'em_producao'),
      amb.mudarStatus(gerente, p.id, 'em_producao'),
    ]);
    assert.deepEqual(respostas.map((r) => r.status), [200, 200]);
    assert.deepEqual(respostas.map((r) => r.json.repetido).sort(), [false, true]);
    assert.equal((await amb.deltasDaOrigem(p.id)).length, 2, 'um movimento por insumo, não quatro');
    assert.equal(await amb.saldoMil(chocolate), 1840000n);
    assert.equal(await amb.saldoMil(creme), 940000n);
  });

  it('outra loja não consegue colocar em produção nem baixar pedido alheio', async () => {
    const { chocolate, produto } = await cenarioTrufa();
    const p = await pedidoDe(dona, produto, 10);
    const r = await amb.mudarStatus(amb.cookies.donoB, p.id, 'em_producao');
    assert.equal(r.status, 404);
    assert.equal(await amb.contarMovimentosDaOrigem(p.id), 0);
    assert.equal(await amb.saldoMil(chocolate), 2000000n);
    assert.equal(await amb.statusNoBanco(p.id), 'recebido');
  });

  it('o estoque da outra loja não aparece na baixa: o insumo de B nunca é baixado pelo pedido de A', async () => {
    const chocoB = await amb.insumo(amb.cookies.donoB, nomeUnico('Chocolate B'), { quantidade: '1', unidade: 'kg' }, '50,00');
    await amb.entrada(amb.cookies.donoB, chocoB, '1', 'kg');
    const { produto } = await cenarioTrufa();
    const p = await pedidoDe(dona, produto, 1);
    await emProducao(dona, p.id);
    const { rows } = await amb.pool.query(
      'SELECT count(*)::int AS n FROM stock_movements WHERE item_id = $1 AND origem_id = $2',
      [chocoB, p.id]
    );
    assert.equal(rows[0].n, 0);
    assert.equal(await amb.saldoMil(chocoB, amb.ids.orgB), 1000000n);
  });
});

describe('baixa automática e estorno de produtos prontos (dindins)', () => {
  it('produto sem saldo pronto (0) não bloqueia venda rápida/produção e não cria movimento de produto', async () => {
    const dindin = await amb.produto(dona, { nome: nomeUnico('Dindin Sem Saldo'), custo_manual: '2,00', preco: '6,00' });
    const p = await pedidoDe(dona, dindin, 4);
    await emProducao(dona, p.id);
    assert.equal((await amb.mudarStatus(dona, p.id, 'pronto')).status, 200);
    await amb.pagar(dona, p.id, { tipo: 'saldo', forma: 'pix', valor: '24,00', chave_idempotencia: nomeUnico('chave-dindin-0') });
    assert.equal((await amb.mudarStatus(dona, p.id, 'entregue')).status, 200);
    assert.equal(await amb.contarMovimentosDaOrigem(p.id), 0);
    assert.equal(await amb.saldoProduto(dindin), 0);
  });

  it('produto com saldo pronto (10 un) baixa 4 un na venda sem baixar insumos de novo e sem duplicar ao entregar', async () => {
    // Produto com receita mas ZERO insumos na despensa: venda dos prontos no freezer passa sem 409!
    const leite = await insumo('Leite Dindin Pronto', { quantidade: '1', unidade: 'L' }, '5,00', null);
    const rec = await receita('Rec Dindin Pronto', '10', [{ ingrediente_id: leite, quantidade: '1', unidade: 'L' }]);
    const dindin = await produtoDeReceita(rec, '6,00');
    await amb.produzirProduto(dona, { product_id: dindin, tipo: 'producao', quantidade: 10 });
    assert.equal(await amb.saldoProduto(dindin), 10);

    const p = await pedidoDe(dona, dindin, 4);
    await emProducao(dona, p.id);
    assert.deepEqual(await amb.deltasDaOrigem(p.id, 'venda', 'produto'), [{ item_id: dindin, delta: '-4000' }]);
    assert.deepEqual(await amb.deltasDaOrigem(p.id, 'consumo', 'insumo'), []);
    assert.equal(await amb.saldoProduto(dindin), 6);

    assert.equal((await amb.mudarStatus(dona, p.id, 'pronto')).status, 200);
    await amb.pagar(dona, p.id, { tipo: 'saldo', forma: 'pix', valor: '24,00', chave_idempotencia: nomeUnico('chave-dindin-ok') });
    assert.equal((await amb.mudarStatus(dona, p.id, 'entregue')).status, 200);
    assert.equal(await amb.saldoProduto(dindin), 6, 'pronto e entregue não baixam de novo');
    assert.equal(await amb.contarMovimentosDaOrigem(p.id), 1);
  });

  it('estoque parcial: 3 dindins prontos + pedido de 5 baixa 3 prontos e insumos só dos 2 restantes; cancelar estorna tudo uma vez', async () => {
    const choco = await insumo('Choco Parcial', { quantidade: '1', unidade: 'kg' }, '40,00', { quantidade: '1000', unidade: 'g' });
    // Receita rende 10 un com 500 g -> 50 g por unidade
    const rec = await receita('Rec Parcial', '10', [{ ingrediente_id: choco, quantidade: '500', unidade: 'g' }]);
    const dindin = await produtoDeReceita(rec, '7,00');
    await amb.produzirProduto(dona, { product_id: dindin, tipo: 'producao', quantidade: 3 });

    const p = await pedidoDe(dona, dindin, 5);
    await emProducao(dona, p.id);

    // 3 prontos (venda) + 2 produzidos * 50 g = 100 g de chocolate (consumo)
    assert.deepEqual(await amb.deltasDaOrigem(p.id, 'venda', 'produto'), [{ item_id: dindin, delta: '-3000' }]);
    assert.deepEqual(await amb.deltasDaOrigem(p.id, 'consumo', 'insumo'), [{ item_id: choco, delta: '-100000' }]);
    assert.equal(await amb.saldoProduto(dindin), 0);
    assert.equal(await amb.saldoMil(choco), 900000n);

    // Cancelar estorna produto pronto E insumo UMA única vez
    const c1 = await amb.cancelar(gerente, p.id, 'Cliente desistiu do pedido');
    assert.equal(c1.status, 200, c1.texto);
    assert.equal(await amb.contarEstornos(p.id), 2);
    assert.equal(await amb.saldoProduto(dindin), 3);
    assert.equal(await amb.saldoMil(choco), 1000000n);

    // Repetir cancelamento é idempotente
    const c2 = await amb.cancelar(gerente, p.id, 'Cliente desistiu do pedido');
    assert.equal(c2.status, 200);
    assert.equal(c2.json.repetido, true);
    assert.equal(await amb.contarEstornos(p.id), 2);
    assert.equal(await amb.saldoProduto(dindin), 3);
  });

  it('mesmo produto repetido em dois itens do pedido agrega em um único movimento e transição simultânea não duplica', async () => {
    const dindin = await amb.produto(dona, { nome: nomeUnico('Dindin Repetido'), custo_manual: '2,00', preco: '6,00' });
    await amb.produzirProduto(dona, { product_id: dindin, tipo: 'producao', quantidade: 10 });

    const r = await amb.criarPedido(dona, {
      tipo_entrega: 'retirada',
      itens: [
        { product_id: dindin, quantidade: 2 },
        { product_id: dindin, quantidade: 3 },
      ],
    });
    assert.equal(r.status, 201, r.texto);
    const respostas = await Promise.all([
      amb.mudarStatus(dona, r.json.id, 'em_producao'),
      amb.mudarStatus(gerente, r.json.id, 'em_producao'),
    ]);
    assert.deepEqual(respostas.map((x) => x.status), [200, 200]);
    assert.deepEqual(respostas.map((x) => x.json.repetido).sort(), [false, true]);
    assert.deepEqual(await amb.deltasDaOrigem(r.json.id, 'venda', 'produto'), [{ item_id: dindin, delta: '-5000' }]);
    assert.equal(await amb.saldoProduto(dindin), 5);
  });

  it('pedido que vai direto para entregue sem passar por em_producao também baixa produto pronto de forma idempotente', async () => {
    const dindin = await amb.produto(dona, { nome: nomeUnico('Dindin Direto'), custo_manual: '2,00', preco: '6,00' });
    await amb.produzirProduto(dona, { product_id: dindin, tipo: 'producao', quantidade: 4 });
    const p = await pedidoDe(dona, dindin, 2);
    await amb.forcarStatus(p.id, 'pronto');
    await amb.pagamentoDireto(p.id, 'saldo', 1200);
    const ent = await amb.mudarStatus(dona, p.id, 'entregue');
    assert.equal(ent.status, 200, ent.texto);
    assert.deepEqual(await amb.deltasDaOrigem(p.id, 'venda', 'produto'), [{ item_id: dindin, delta: '-2000' }]);
    assert.equal(await amb.saldoProduto(dindin), 2);
  });

  it('isolamento entre lojas: venda na loja A nunca altera saldo de produto pronto da loja B', async () => {
    const dindinB = await amb.produto(amb.cookies.donoB, { nome: nomeUnico('Dindin B'), custo_manual: '2,00', preco: '6,00' });
    await amb.produzirProduto(amb.cookies.donoB, { product_id: dindinB, tipo: 'producao', quantidade: 8 });
    const dindinA = await amb.produto(dona, { nome: nomeUnico('Dindin A'), custo_manual: '2,00', preco: '6,00' });
    await amb.produzirProduto(dona, { product_id: dindinA, tipo: 'producao', quantidade: 5 });

    const p = await pedidoDe(dona, dindinA, 2);
    await emProducao(dona, p.id);
    assert.equal(await amb.saldoProduto(dindinA, amb.ids.orgA), 3);
    assert.equal(await amb.saldoProduto(dindinB, amb.ids.orgB), 8);
  });
});
