'use strict';
/**
 * Ambiente compartilhado pelos testes de pagamentos, status e estoque do pedido (B8b).
 * Não termina em .test.js: o runner não executa este arquivo como suíte.
 *
 * Cada arquivo de teste sobe o PRÓPRIO banco e o próprio app (criarAmbiente) e derruba tudo no fim.
 * As contagens e saldos são lidos direto do banco, para que o teste não confie na própria resposta.
 */
const { emitirAccess } = require('../../utils/tokens');
const { criarApp } = require('../../index');
const {
  LIMITE_ALTO,
  criarBanco,
  subir,
  chamar,
  criarOrganizacao,
  criarUsuario,
} = require('../../tests/tenant/ambiente');

let contador = 0;

/** Nome único por chamada (produto e insumo têm nome único por loja). */
function nomeUnico(prefixo) {
  contador += 1;
  return `${prefixo} ${contador}`;
}

function cookieDe(id) {
  return { ladoces_access: emitirAccess({ id }) };
}

async function assinar(pool, orgId, codigo) {
  await pool.query(
    "INSERT INTO subscriptions (organization_id, plan_id, status) VALUES ($1, (SELECT id FROM plans WHERE codigo = $2), 'ativa')",
    [orgId, codigo]
  );
}

/**
 * Sobe banco, duas lojas (A e B) com owner, manager e staff na A e owner na B, e o app na porta livre.
 * Devolve o contexto com helpers de HTTP e de leitura direta do banco.
 */
async function criarAmbiente(prefixo) {
  const banco = await criarBanco(prefixo);
  const { pool } = banco;
  const orgA = await criarOrganizacao(pool, { nome: `${prefixo} A`, slug: `${prefixo}-a` });
  const orgB = await criarOrganizacao(pool, { nome: `${prefixo} B`, slug: `${prefixo}-b` });
  await assinar(pool, orgA, 'pro');
  await assinar(pool, orgB, 'pro');

  const ids = {
    orgA,
    orgB,
    dona: await criarUsuario(pool, { org: orgA, email: `dona@${prefixo}-a.test`, papel: 'owner', nome: 'Dona A' }),
    gerente: await criarUsuario(pool, { org: orgA, email: `gerente@${prefixo}-a.test`, papel: 'manager', nome: 'Gerente A' }),
    atendente: await criarUsuario(pool, { org: orgA, email: `atendente@${prefixo}-a.test`, papel: 'staff', nome: 'Atendente A' }),
    donoB: await criarUsuario(pool, { org: orgB, email: `dono@${prefixo}-b.test`, papel: 'owner', nome: 'Dono B' }),
  };

  const app = criarApp({ pool, limites: LIMITE_ALTO });
  const { base, fechar } = await subir(app);

  const cookies = {
    dona: cookieDe(ids.dona),
    gerente: cookieDe(ids.gerente),
    atendente: cookieDe(ids.atendente),
    donoB: cookieDe(ids.donoB),
  };

  const http = (metodo, caminho, cookie, corpo) => chamar(base, metodo, caminho, { cookies: cookie, corpo });

  const ctx = {
    banco,
    pool,
    ids,
    cookies,
    http,
    async fechar() {
      await fechar();
      await banco.derrubar();
    },

    // ---- Pedidos -----------------------------------------------------------
    criarPedido: (cookie, corpo) => http('POST', '/api/pedidos', cookie, corpo),
    verPedido: (cookie, id) => http('GET', `/api/pedidos/${id}`, cookie),
    listarPedidos: (cookie, query = '') => http('GET', `/api/pedidos${query}`, cookie),
    pagar: (cookie, id, corpo) => http('POST', `/api/pedidos/${id}/pagamentos`, cookie, corpo),
    mudarStatus: (cookie, id, para, motivo) => http(
      'POST', `/api/pedidos/${id}/status`, cookie, motivo === undefined ? { para } : { para, motivo }
    ),
    cancelar: (cookie, id, motivo) => http('POST', `/api/pedidos/${id}/cancelar`, cookie, motivo === undefined ? {} : { motivo }),

    /** Pedido simples (retirada, sem cliente) de um produto; falha o teste se não criar. */
    async pedidoSimples(cookie, produtoId, quantidade = 1, extra = {}) {
      const r = await ctx.criarPedido(cookie, {
        tipo_entrega: 'retirada',
        itens: [{ product_id: produtoId, quantidade }],
        ...extra,
      });
      if (r.status !== 201) throw new Error(`criar pedido falhou: ${r.status} ${r.texto}`);
      return r.json;
    },

    // ---- Insumos, receitas, produtos e estoque ----------------------------
    async insumo(cookie, nome, embalagem, preco) {
      const r = await http('POST', '/api/insumos', cookie, { nome, embalagem, preco });
      if (r.status !== 201) throw new Error(`criar insumo falhou: ${r.status} ${r.texto}`);
      return r.json.id;
    },
    async receita(cookie, corpo) {
      const r = await http('POST', '/api/receitas', cookie, corpo);
      if (r.status !== 201) throw new Error(`criar receita falhou: ${r.status} ${r.texto}`);
      return r.json.id;
    },
    async produto(cookie, corpo) {
      const r = await http('POST', '/api/produtos', cookie, corpo);
      if (r.status !== 201) throw new Error(`criar produto falhou: ${r.status} ${r.texto}`);
      return r.json.id;
    },
    async entrada(cookie, insumoId, quantidade, unidade) {
      const r = await http('POST', '/api/estoque/movimentos', cookie, {
        item_id: insumoId, tipo: 'entrada', quantidade, unidade,
      });
      if (r.status !== 201) throw new Error(`entrada de estoque falhou: ${r.status} ${r.texto}`);
      return r.json;
    },
    async produzirProduto(cookie, corpo) {
      const r = await http('POST', '/api/estoque/produtos/movimentos', cookie, corpo);
      if (r.status !== 201) throw new Error(`produção de produto falhou: ${r.status} ${r.texto}`);
      return r.json;
    },

    // ---- Leitura direta do banco (sem passar pela API) ---------------------
    /** Saldo do item em milésimos da unidade base (BigInt). */
    async saldoMil(itemId, orgId = orgA, itemTipo = 'insumo') {
      const { rows } = await pool.query(
        `SELECT COALESCE(SUM(delta_milesimos), 0)::text AS s FROM stock_movements
          WHERE organization_id = $1 AND item_tipo = $2 AND item_id = $3`,
        [orgId, itemTipo, itemId]
      );
      return BigInt(rows[0].s);
    },
    /** Saldo pronto do produto em unidades inteiras. */
    async saldoProduto(productId, orgId = orgA) {
      return Number((await ctx.saldoMil(productId, orgId, 'produto')) / 1000n);
    },
    /** Deltas (em milésimos, texto) dos movimentos de uma origem, na ordem do item. */
    async deltasDaOrigem(pedidoId, tipo = 'consumo', itemTipo = null) {
      const { rows } = await pool.query(
        `SELECT item_id, delta_milesimos::text AS delta FROM stock_movements
          WHERE origem_tipo = 'pedido' AND origem_id = $1 AND tipo = $2
            AND ($3::text IS NULL OR item_tipo = $3)
          ORDER BY item_id`,
        [pedidoId, tipo, itemTipo]
      );
      return rows.map((r) => ({ item_id: Number(r.item_id), delta: r.delta }));
    },
    async contarEstornos(pedidoId) {
      const { rows } = await pool.query(
        `SELECT count(*)::int AS n FROM stock_movements e
          WHERE e.tipo = 'estorno' AND e.estorna_id IN (
            SELECT id FROM stock_movements WHERE origem_tipo = 'pedido' AND origem_id = $1)`,
        [pedidoId]
      );
      return rows[0].n;
    },
    async contarMovimentosDaOrigem(pedidoId) {
      const { rows } = await pool.query(
        'SELECT count(*)::int AS n FROM stock_movements WHERE origem_tipo = $1 AND origem_id = $2',
        ['pedido', pedidoId]
      );
      return rows[0].n;
    },
    async statusNoBanco(pedidoId) {
      const { rows } = await pool.query('SELECT status FROM orders WHERE id = $1', [pedidoId]);
      return rows[0].status;
    },
    async pagoNoBanco(pedidoId) {
      const { rows } = await pool.query('SELECT pago_centavos::text AS pago FROM orders WHERE id = $1', [pedidoId]);
      return Number(rows[0].pago);
    },
    async pagamentosNoBanco(pedidoId) {
      const { rows } = await pool.query(
        'SELECT count(*)::int AS n FROM payments WHERE order_id = $1',
        [pedidoId]
      );
      return rows[0].n;
    },
    async historicoNoBanco(pedidoId) {
      const { rows } = await pool.query(
        'SELECT de, para, por, motivo FROM order_status_history WHERE order_id = $1 ORDER BY id',
        [pedidoId]
      );
      return rows.map((r) => ({ de: r.de, para: r.para, por: r.por === null ? null : Number(r.por), motivo: r.motivo }));
    },
    /** Força o status direto no banco (preparação de cenário; o teste confere a API depois). */
    async forcarStatus(pedidoId, status) {
      await pool.query(
        'UPDATE orders SET status = $2, cancelado_motivo = $3 WHERE id = $1',
        [pedidoId, status, status === 'cancelado' ? 'Cancelado no cenário de teste' : null]
      );
    },
    /** Registra um pagamento direto no banco (preparação de cenário). */
    async pagamentoDireto(pedidoId, tipo, valorCentavos) {
      await pool.query(
        `INSERT INTO payments (organization_id, order_id, tipo, forma, valor_centavos)
         VALUES ($1, $2, $3, 'pix', $4)`,
        [orgA, pedidoId, tipo, valorCentavos]
      );
      const { rows } = await pool.query(
        `SELECT COALESCE(SUM(CASE WHEN tipo = 'reembolso' THEN -valor_centavos ELSE valor_centavos END), 0)::bigint AS p
           FROM payments WHERE order_id = $1`,
        [pedidoId]
      );
      await pool.query('UPDATE orders SET pago_centavos = $2 WHERE id = $1', [pedidoId, Number(rows[0].p)]);
    },
  };

  return ctx;
}

module.exports = { criarAmbiente, cookieDe, nomeUnico };
