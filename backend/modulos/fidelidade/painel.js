'use strict';
/** Leituras do painel: leads, histórico, insights e link de acesso. Sempre filtra organization_id. */
const { ErroFidelidade, hashToken, novoToken, idPositivo } = require('./comum');
const { obterOuCriarConfig } = require('./servico');

const DIAS_SUMIDO = 30;

const SQL_LEADS = `
  SELECT cl.id, cl.nome, cl.whatsapp, cl.selos_atuais, cl.total_selos_historico, cl.total_resgates,
         cl.created_at, GREATEST(v.ultima, cl.ultima_pontuacao_em) AS ultima_compra,
         COALESCE(v.total, 0)::bigint AS total_gasto_centavos, fav.sabor AS sabor_favorito
    FROM fidelidade_clientes cl
    LEFT JOIN LATERAL (
      -- Mesma regra dos relatórios: só conta venda concretizada (não cancelada E entregue ou totalmente
      -- paga). Encomenda com só o sinal pago ainda não é "gasto" do cliente.
      SELECT max(o.created_at) AS ultima, sum(o.total_centavos) AS total
        FROM orders o
       WHERE o.organization_id = cl.organization_id AND o.customer_id = cl.customer_id AND o.status <> 'cancelado'
         AND (o.status = 'entregue' OR o.pago_centavos >= o.total_centavos)
    ) v ON true
    LEFT JOIN LATERAL (
      SELECT i.nome_produto AS sabor
        FROM order_items i JOIN orders o ON o.id = i.order_id AND o.organization_id = i.organization_id
       WHERE o.organization_id = cl.organization_id AND o.customer_id = cl.customer_id AND o.status <> 'cancelado'
       GROUP BY i.nome_produto ORDER BY sum(i.quantidade) DESC, i.nome_produto LIMIT 1
    ) fav ON true
   WHERE cl.organization_id = $1`;

async function listarLeads(pool, organizationId) {
  const { rows } = await pool.query(
    `${SQL_LEADS} ORDER BY cl.selos_atuais DESC, GREATEST(v.ultima, cl.ultima_pontuacao_em) DESC NULLS LAST, cl.created_at DESC`,
    [organizationId]
  );
  return rows;
}

async function obterLead(pool, organizationId, clienteId) {
  const id = idPositivo(clienteId, 'Cliente inválido.');
  const { rows } = await pool.query(`${SQL_LEADS} AND cl.id = $2`, [organizationId, id]);
  if (rows.length === 0) throw new ErroFidelidade('Cliente não encontrado.', 404);
  const { rows: historico } = await pool.query(
    `SELECT m.id, m.created_at AS data, m.tipo, m.quantidade, m.motivo, c.codigo, o.canal, o.total_centavos,
            (SELECT string_agg(i.quantidade || 'x ' || i.nome_produto, ', ' ORDER BY i.id)
               FROM order_items i WHERE i.order_id = c.pedido_id AND i.organization_id = m.organization_id) AS sabores
       FROM fidelidade_movimentos m
       LEFT JOIN fidelidade_codigos c ON c.id = m.codigo_id
       LEFT JOIN orders o ON o.id = c.pedido_id AND o.organization_id = m.organization_id
      WHERE m.organization_id = $1 AND m.cliente_id = $2
      ORDER BY m.created_at DESC, m.id DESC LIMIT 100`,
    [organizationId, id]
  );
  return { ...rows[0], historico };
}

/** Gera um link novo de acesso (troca de aparelho). O token antigo deixa de valer. */
async function gerarLinkAcesso(pool, organizationId, clienteId) {
  const id = idPositivo(clienteId, 'Cliente inválido.');
  const config = await obterOuCriarConfig(pool, organizationId);
  const token = novoToken();
  const { rows } = await pool.query(
    `UPDATE fidelidade_clientes SET token_hash = $3 WHERE id = $1 AND organization_id = $2 RETURNING id`,
    [id, organizationId, hashToken(token)]
  );
  if (rows.length === 0) throw new ErroFidelidade('Cliente não encontrado.', 404);
  const base = config.url_publica.replace(/\/+$/, '');
  return { url: `${base}${base.includes('?') ? '&' : '?'}acesso=${encodeURIComponent(token)}` };
}

function textoSumido(nome, selos, faltam) {
  const primeiro = String(nome).trim().split(/\s+/)[0];
  return `Oi, ${primeiro}! Saudade de você por aqui \u{1F36B} Você já tem ${selos} selos no Cartão Fidelidade La Truffa — faltam só ${faltam} para ganhar seu dindin grátis!`;
}

async function insights(pool, organizationId) {
  const config = await obterOuCriarConfig(pool, organizationId);
  const baseSabores = `
    FROM order_items i
    JOIN orders o ON o.id = i.order_id AND o.organization_id = i.organization_id
   WHERE o.organization_id = $1 AND o.status <> 'cancelado'
     AND (o.status = 'entregue' OR o.pago_centavos >= o.total_centavos)
     AND EXISTS (SELECT 1 FROM fidelidade_codigos c
                  WHERE c.pedido_id = o.id AND c.organization_id = o.organization_id AND c.cancelado_em IS NULL)`;
  const { rows: geral } = await pool.query(
    `SELECT i.nome_produto AS sabor, sum(i.quantidade)::int AS quantidade ${baseSabores}
      GROUP BY i.nome_produto ORDER BY quantidade DESC, sabor LIMIT 10`,
    [organizationId]
  );
  const { rows: porCanal } = await pool.query(
    `SELECT o.canal, i.nome_produto AS sabor, sum(i.quantidade)::int AS quantidade ${baseSabores}
      GROUP BY o.canal, i.nome_produto ORDER BY o.canal, quantidade DESC, sabor`,
    [organizationId]
  );
  const canais = {};
  for (const r of porCanal) {
    (canais[r.canal] ||= []);
    if (canais[r.canal].length < 5) canais[r.canal].push({ sabor: r.sabor, quantidade: r.quantidade });
  }

  const { rows: perto } = await pool.query(
    `SELECT id, nome, whatsapp, selos_atuais FROM fidelidade_clientes
      WHERE organization_id = $1 AND selos_atuais < $2 AND selos_atuais >= $2 - 2 AND selos_atuais > 0
      ORDER BY selos_atuais DESC, nome`,
    [organizationId, config.selos_necessarios]
  );
  const { rows: sumidos } = await pool.query(
    `SELECT id, nome, whatsapp, selos_atuais, COALESCE(ultima_pontuacao_em, created_at) AS ultima_atividade
       FROM fidelidade_clientes
      WHERE organization_id = $1 AND COALESCE(ultima_pontuacao_em, created_at) < now() - make_interval(days => $2)
      ORDER BY ultima_atividade ASC LIMIT 100`,
    [organizationId, DIAS_SUMIDO]
  );
  return {
    selos_necessarios: config.selos_necessarios,
    sabores_geral: geral,
    sabores_por_canal: canais,
    perto_do_premio: perto.map((c) => ({ ...c, faltam: config.selos_necessarios - c.selos_atuais })),
    sumidos: sumidos.map((c) => {
      const faltam = Math.max(0, config.selos_necessarios - c.selos_atuais);
      return { ...c, faltam, texto_whatsapp: textoSumido(c.nome, c.selos_atuais, faltam) };
    }),
  };
}

module.exports = { listarLeads, obterLead, gerarLinkAcesso, insights };
