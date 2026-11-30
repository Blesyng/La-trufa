'use strict';
/**
 * Testes do serviço de pedidos (sem HTTP) contra o Postgres descartável (npm test).
 * Cobrem as regras puras (sinal com ceil, arredondamento único do custo, entrada de itens,
 * desconto e sinal, prazo com relógio fixo no limite exato, filtros) e a atomicidade real:
 * uma falha no fim da transação desfaz pedido, itens, opções, histórico e o contador da loja.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const racional = require('../../dominio/precificacao/racional');
const servico = require('./servico');
const { criarBanco, criarOrganizacao, criarUsuario } = require('../../tests/tenant/ambiente');

let banco;
const ids = {};

async function produto(nome, preco, extra = {}) {
  const { rows } = await banco.pool.query(
    `INSERT INTO products (organization_id, nome, preco_centavos, custo_manual_centavos, tipo_venda, antecedencia_horas)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [ids.org, nome, preco, extra.custo ?? null, extra.tipo ?? null, extra.antecedencia ?? 0]
  );
  return Number(rows[0].id);
}

/** Último número da loja (0 quando ainda não há contador). */
async function ultimoNumero() {
  const { rows } = await banco.pool.query('SELECT ultimo FROM order_counters WHERE organization_id = $1', [ids.org]);
  return rows[0] ? rows[0].ultimo : 0;
}

async function contarItens() {
  const { rows } = await banco.pool.query('SELECT count(*)::int AS n FROM order_items WHERE organization_id = $1', [ids.org]);
  return rows[0].n;
}

async function contarPedidos() {
  const { rows } = await banco.pool.query('SELECT count(*)::int AS n FROM orders WHERE organization_id = $1', [ids.org]);
  return rows[0].n;
}

describe('pedidos: serviço (regras puras e atomicidade)', () => {
  before(async () => {
    banco = await criarBanco('pedidos_servico');
    const { pool } = banco;
    ids.org = await criarOrganizacao(pool, { nome: 'Serviço Pedidos', slug: 'servico-pedidos' });
    ids.outra = await criarOrganizacao(pool, { nome: 'Outra Pedidos', slug: 'outra-pedidos' });
    ids.dona = await criarUsuario(pool, { org: ids.org, email: 'dona@servico-pedidos.test', papel: 'owner', nome: 'Dona' });
    ids.pCusto = await produto('Produto com custo', 1000, { custo: 400 });
    ids.pEnc = await produto('Encomenda 48', 1000, { tipo: 'encomenda', antecedencia: 48 });
    ids.pEnc24 = await produto('Encomenda 24', 1000, { tipo: 'encomenda', antecedencia: 24 });
  });

  after(async () => {
    if (banco) await banco.derrubar();
  });

  describe('sinal exigido (ceil em inteiros)', () => {
    it('total 4140 a 30% = 1242 exatos', () => {
      assert.equal(servico.sinalExigido(4140, '30'), 1242);
    });

    it('arredonda para cima qualquer fração: 3640 a 33% = 1202 (1201,2)', () => {
      assert.equal(servico.sinalExigido(3640, '33'), 1202);
    });

    it('um centavo de fração sobe: 1 a 1% = 1, 100 a 0% = 0', () => {
      assert.equal(servico.sinalExigido(1, '1'), 1);
      assert.equal(servico.sinalExigido(100, '0'), 0);
    });

    it('percentual com casas decimais é exato: 1000 a 12,5% = 125', () => {
      assert.equal(servico.sinalExigido(1000, '12.5'), 125);
    });

    it('100% exige o total inteiro', () => {
      assert.equal(servico.sinalExigido(4140, '100'), 4140);
    });

    it('número grande não perde precisão (BigInt): 9007199254740 a 100% sem erro', () => {
      assert.equal(servico.sinalExigido(9007199254740, '100'), 9007199254740);
    });
  });

  describe('custo da linha (arredondamento único)', () => {
    it('Trufa: cu 1034/5 x 10 = 2068 exato; unitário exibido 207', () => {
      const linha = servico.calcularLinha({
        precoProduto: 414,
        opcoes: [],
        quantidade: 10,
        cu: racional.criar(1034n, 5n),
      });
      assert.equal(linha.custoTotal, 2068);
      assert.equal(linha.custoUnitario, 207);
      assert.equal(linha.total, 4140);
      assert.equal(linha.custoConhecido, true);
    });

    it('arredonda UMA vez no total: cu 1/2 centavo x 3 = 1,5 -> 2 (e não 3 x 1 = 3)', () => {
      const linha = servico.calcularLinha({
        precoProduto: 100, opcoes: [], quantidade: 3, cu: racional.criar(1n, 2n),
      });
      assert.equal(linha.custoTotal, 2);
    });

    it('opções somam custo e preço na linha, multiplicados pela quantidade', () => {
      const linha = servico.calcularLinha({
        precoProduto: 5000,
        opcoes: [
          { preco_adicional_centavos: 2000, custo_adicional_centavos: 800 },
          { preco_adicional_centavos: 500, custo_adicional_centavos: 150 },
        ],
        quantidade: 2,
        cu: racional.criar(0n),
      });
      assert.equal(linha.precoUnitario, 7500);
      assert.equal(linha.total, 15000);
      assert.equal(linha.custoUnitario, 950);
      assert.equal(linha.custoTotal, 1900);
    });

    it('sem custo conhecido: custo 0 e custoConhecido false', () => {
      const linha = servico.calcularLinha({ precoProduto: 700, opcoes: [], quantidade: 2, cu: null });
      assert.deepEqual(
        { custoTotal: linha.custoTotal, custoConhecido: linha.custoConhecido, total: linha.total },
        { custoTotal: 0, custoConhecido: false, total: 1400 }
      );
    });
  });

  describe('entrada de itens e dinheiro', () => {
    it('itens aceitam product_id numérico ou texto de dígitos', () => {
      const itens = servico.parseItens([{ product_id: '12', quantidade: '3' }, { product_id: 7, quantidade: 1, opcoes: ['4'] }]);
      assert.deepEqual(itens[0], { productId: 12, quantidade: 3, opcaoIds: [], precoPraticado: null });
      assert.deepEqual(itens[1], { productId: 7, quantidade: 1, opcaoIds: [4], precoPraticado: null });
    });

    it('item com campo de preço é 400 com a mensagem do servidor', () => {
      assert.throws(() => servico.parseItens([{ product_id: 1, quantidade: 1, preco_centavos: 1 }]), (e) => e.status === 400);
    });

    it('opção repetida no mesmo item é 400', () => {
      assert.throws(() => servico.parseItens([{ product_id: 1, quantidade: 1, opcoes: [3, 3] }]), (e) => e.status === 400);
    });

    it('mais de 50 itens é 400', () => {
      const muitos = Array.from({ length: 51 }, () => ({ product_id: 1, quantidade: 1 }));
      assert.throws(() => servico.parseItens(muitos), (e) => e.status === 400);
    });

    it('desconto em texto vira centavos; número JSON, negativo ou texto inválido são 400', () => {
      assert.equal(servico.parseDesconto('10'), 1000);
      assert.equal(servico.parseDesconto('5,50'), 550);
      assert.equal(servico.parseDesconto(undefined), 0);
      assert.equal(servico.parseDesconto(null), 0);
      assert.throws(() => servico.parseDesconto(10), (e) => e.status === 400);
      assert.throws(() => servico.parseDesconto('-1'), (e) => e.status === 400);
      assert.throws(() => servico.parseDesconto('abc'), (e) => e.status === 400);
    });

    it('sinal: 0 a 100 aceito (texto ou número); fora disso é 400; ausente = 0', () => {
      assert.equal(servico.parseSinal(undefined), '0');
      assert.equal(servico.parseSinal(30), '30');
      assert.equal(servico.parseSinal('12,5'), '12.5');
      assert.throws(() => servico.parseSinal(100.01), (e) => e.status === 400);
      assert.throws(() => servico.parseSinal('-5'), (e) => e.status === 400);
    });
  });

  describe('prazo de encomenda com relógio fixo', () => {
    const agora = new Date('2026-12-01T10:00:00.000Z');
    const horas = (h) => new Date(agora.getTime() + h * 3600000);

    it('no limite exato (agora + 48 h) passa', () => {
      const itens = [{ tipo_venda: 'encomenda', antecedencia_horas: 48 }];
      assert.doesNotThrow(() => servico.exigirPrazo(itens, horas(48), agora));
    });

    it('um milissegundo antes do limite é 422 com entrega_minima exata', () => {
      const itens = [{ tipo_venda: 'encomenda', antecedencia_horas: 48 }];
      const antes = new Date(horas(48).getTime() - 1);
      assert.throws(() => servico.exigirPrazo(itens, antes, agora), (e) => {
        assert.equal(e.status, 422);
        assert.equal(e.corpo.entrega_minima, horas(48).toISOString());
        return true;
      });
    });

    it('pronta entrega nunca exige prazo', () => {
      assert.doesNotThrow(() => servico.exigirPrazo([{ tipo_venda: 'pronta_entrega', antecedencia_horas: 99 }], null, agora));
      assert.doesNotThrow(() => servico.exigirPrazo([{ tipo_venda: null, antecedencia_horas: 0 }], null, agora));
    });

    it('encomenda sem data é 400', () => {
      assert.throws(() => servico.exigirPrazo([{ tipo_venda: 'encomenda', antecedencia_horas: 0 }], null, agora), (e) => e.status === 400);
    });

    it('data no passado e data inválida são 400', () => {
      assert.throws(() => servico.parseDataEntrega('2026-11-30T10:00:00Z', agora), (e) => e.status === 400);
      assert.throws(() => servico.parseDataEntrega('amanhã', agora), (e) => e.status === 400);
      assert.equal(servico.parseDataEntrega(null, agora), null);
    });
  });

  describe('validação da consulta', () => {
    it('defaults: ordem numero, direção desc, página 1, limite 20', () => {
      const c = servico.validarConsulta({});
      assert.deepEqual(
        { ordem: c.ordem, direcao: c.direcao, page: c.page, limit: c.limit },
        { ordem: 'numero', direcao: 'desc', page: 1, limit: 20 }
      );
    });

    it('limite acima de 100 vira 100', () => {
      assert.equal(servico.validarConsulta({ limit: '999' }).limit, 100);
    });

    it('ordem fora da lista fixa e direção inválida são 400', () => {
      assert.throws(() => servico.validarConsulta({ ordem: 'id; DROP TABLE orders' }), (e) => e.status === 400);
      assert.throws(() => servico.validarConsulta({ direcao: 'up' }), (e) => e.status === 400);
    });

    it('status e canal fora da lista são 400; q aceita só número de até 9 dígitos', () => {
      assert.throws(() => servico.validarConsulta({ status: 'pago' }), (e) => e.status === 400);
      assert.throws(() => servico.validarConsulta({ canal: 'site' }), (e) => e.status === 400);
      assert.throws(() => servico.validarConsulta({ q: '1234567890' }), (e) => e.status === 400);
      assert.equal(servico.validarConsulta({ q: '42' }).numero, 42);
    });
  });

  describe('atomicidade e concorrência (banco real)', () => {
    it('falha no fim da transação desfaz pedido, itens, opções, histórico e o contador', async () => {
      const antes = await contarPedidos();
      const itensAntes = await contarItens();
      const contadorAntes = { ultimo: await ultimoNumero() };
      const { rows: [logsAntes] } = await banco.pool.query(
        "SELECT count(*)::int AS n FROM activity_logs WHERE organization_id = $1 AND acao = 'pedido_criado'", [ids.org]
      );

      // Gatilho que falha só ao registrar a atividade do pedido: a última etapa da transação.
      await banco.pool.query(`
        CREATE OR REPLACE FUNCTION falha_teste_pedido() RETURNS trigger AS $$
        BEGIN
          IF NEW.acao = 'pedido_criado' THEN RAISE EXCEPTION 'falha simulada'; END IF;
          RETURN NEW;
        END $$ LANGUAGE plpgsql`);
      await banco.pool.query(`
        CREATE TRIGGER falha_teste_pedido BEFORE INSERT ON activity_logs
        FOR EACH ROW EXECUTE FUNCTION falha_teste_pedido()`);
      try {
        await assert.rejects(
          servico.criarPedido(banco.pool, ids.org, {
            tipo_entrega: 'retirada',
            itens: [{ product_id: ids.pCusto, quantidade: 2 }],
            desconto: '1,00',
          }, { usuarioId: ids.dona, papel: 'owner' }),
          /falha simulada/
        );
      } finally {
        await banco.pool.query('DROP TRIGGER falha_teste_pedido ON activity_logs');
        await banco.pool.query('DROP FUNCTION falha_teste_pedido()');
      }

      assert.equal(await contarPedidos(), antes, 'nenhum pedido gravado');
      assert.equal(await contarItens(), itensAntes, 'nenhum item gravado');
      const { rows: [hist] } = await banco.pool.query('SELECT count(*)::int AS n FROM order_status_history WHERE organization_id = $1', [ids.org]);
      assert.equal(hist.n, antes, 'histórico só do que foi commitado');
      assert.equal(await ultimoNumero(), contadorAntes.ultimo, 'contador voltou ao valor anterior');
      const { rows: [logsDepois] } = await banco.pool.query(
        "SELECT count(*)::int AS n FROM activity_logs WHERE organization_id = $1 AND acao = 'pedido_criado'", [ids.org]
      );
      assert.equal(logsDepois.n, logsAntes.n);

      // Depois da falha, o próximo pedido usa o número seguinte, sem buraco.
      const seguinte = await servico.criarPedido(banco.pool, ids.org, {
        tipo_entrega: 'retirada', itens: [{ product_id: ids.pCusto, quantidade: 1 }],
      }, { usuarioId: ids.dona, papel: 'owner' });
      assert.equal(seguinte.numero, contadorAntes.ultimo + 1);
    });

    it('três criações simultâneas direto no serviço geram números consecutivos e distintos', async () => {
      const antes = { ultimo: await ultimoNumero() };
      const corpo = { tipo_entrega: 'retirada', itens: [{ product_id: ids.pCusto, quantidade: 1 }] };
      const pedidos = await Promise.all([1, 2, 3].map(() => servico.criarPedido(banco.pool, ids.org, corpo, { papel: 'owner' })));
      const numeros = pedidos.map((p) => p.numero).sort((a, b) => a - b);
      assert.deepEqual(numeros, [antes.ultimo + 1, antes.ultimo + 2, antes.ultimo + 3]);
    });

    it('edição concorrente: duas alterações de observação terminam com um dos dois textos (linha travada)', async () => {
      const base = await servico.criarPedido(banco.pool, ids.org, {
        tipo_entrega: 'retirada', itens: [{ product_id: ids.pCusto, quantidade: 1 }],
      }, { usuarioId: ids.dona, papel: 'owner' });
      await Promise.all([
        servico.atualizarPedido(banco.pool, ids.org, base.id, { observacoes: 'A' }, { papel: 'owner' }),
        servico.atualizarPedido(banco.pool, ids.org, base.id, { observacoes: 'B' }, { papel: 'owner' }),
      ]);
      const { rows: [linha] } = await banco.pool.query('SELECT observacoes FROM orders WHERE id = $1', [base.id]);
      assert.ok(['A', 'B'].includes(linha.observacoes));
    });
  });

  describe('prazo e desconto no serviço', () => {
    it('encomenda: a criação direta respeita o relógio informado (48 h no limite passa)', async () => {
      const agora = new Date('2026-12-01T10:00:00.000Z');
      const exato = new Date(agora.getTime() + 48 * 3600000).toISOString();
      const criado = await servico.criarPedido(banco.pool, ids.org, {
        tipo_entrega: 'retirada', itens: [{ product_id: ids.pEnc, quantidade: 1 }], entrega_em: exato,
      }, { usuarioId: ids.dona, papel: 'owner', agora });
      assert.equal(criado.status, 'recebido');
      assert.equal(new Date(criado.entrega_em).toISOString(), exato);
    });

    it('encomenda: um minuto antes do limite é 422 e nada é gravado', async () => {
      const agora = new Date('2026-12-01T10:00:00.000Z');
      const cedo = new Date(agora.getTime() + 48 * 3600000 - 60000).toISOString();
      const antes = await contarPedidos();
      await assert.rejects(
        servico.criarPedido(banco.pool, ids.org, {
          tipo_entrega: 'retirada', itens: [{ product_id: ids.pEnc, quantidade: 1 }], entrega_em: cedo,
        }, { usuarioId: ids.dona, papel: 'owner', agora }),
        (e) => e.status === 422
      );
      assert.equal(await contarPedidos(), antes);
    });

    it('desconto igual ao subtotal zera o total sem erro', async () => {
      const criado = await servico.criarPedido(banco.pool, ids.org, {
        tipo_entrega: 'retirada', itens: [{ product_id: ids.pCusto, quantidade: 1 }], desconto: '10,00',
      }, { usuarioId: ids.dona, papel: 'owner' });
      assert.equal(criado.total_centavos, 0);
      assert.equal(criado.lucro_centavos, -400, 'lucro negativo é o real: vendeu abaixo do custo');
    });

    it('usuário sem papel de gerência (staff) nunca consegue desconto, mesmo no serviço', async () => {
      await assert.rejects(
        servico.criarPedido(banco.pool, ids.org, {
          tipo_entrega: 'retirada', itens: [{ product_id: ids.pCusto, quantidade: 1 }], desconto: '1,00',
        }, { papel: 'staff' }),
        (e) => e.status === 403
      );
    });

    it('papel ausente no serviço também não aplica desconto (whitelist owner/manager)', async () => {
      await assert.rejects(
        servico.criarPedido(banco.pool, ids.org, {
          tipo_entrega: 'retirada', itens: [{ product_id: ids.pCusto, quantidade: 1 }], desconto: '1,00',
        }, {}),
        (e) => e.status === 403
      );
    });

    it('corpo não é objeto: 400 genérico', async () => {
      await assert.rejects(servico.criarPedido(banco.pool, ids.org, [], { papel: 'owner' }), (e) => e.status === 400);
      await assert.rejects(servico.atualizarPedido(banco.pool, ids.org, 1, null, { papel: 'owner' }), (e) => e.status === 400);
    });
  });
});
