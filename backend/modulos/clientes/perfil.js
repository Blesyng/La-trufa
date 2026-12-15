'use strict';
/**
 * Ficha do cliente: cadastro + compras + preferências + cartão fidelidade, numa leitura só.
 * Só conta venda concretizada (não cancelada E entregue ou totalmente paga), como nos relatórios.
 * Etiqueta de lote cadastrada no cartão vale 1 unidade, a menos que já esteja numa venda do próprio cliente.
 */
const { regraDeNegocio } = require('../../utils/http');
const { obterOuCriarConfig } = require('../fidelidade/servico');
const servico = require('./servico');

const FUSO = 'America/Sao_Paulo';
const DIAS_SUMIDO = 30;
const VENDA_VALE = `o.status <> 'cancelado' AND (o.status = 'entregue' OR o.pago_centavos >= o.total_centavos)`;

const CTE = `
  vendas AS (
    SELECT o.id, o.customer_id, o.canal, o.total_centavos, o.created_at
      FROM orders o WHERE o.organization_id = $1 AND o.customer_id IS NOT NULL AND ${VENDA_VALE}
  ),
  cartoes AS (
    SELECT DISTINCT ON (customer_id) customer_id, id, whatsapp, selos_atuais, total_selos_historico,
           total_resgates, ultima_pontuacao_em, created_at
      FROM fidelidade_clientes WHERE organization_id = $1 AND customer_id IS NOT NULL
     ORDER BY customer_id, selos_atuais DESC, id
  ),
  unidades AS (
    SELECT v.customer_id, i.nome_produto AS sabor, i.quantidade, v.created_at AS quando
      FROM vendas v JOIN order_items i ON i.order_id = v.id AND i.organization_id = $1
    UNION ALL
    SELECT f.customer_id, lt.sabor_nome, 1, c.usado_em
      FROM fidelidade_codigos c
      JOIN fidelidade_clientes f ON f.id = c.usado_por_cliente_id AND f.organization_id = c.organization_id
      JOIN lotes_producao lt ON lt.id = c.lote_id AND lt.organization_id = c.organization_id
     WHERE c.organization_id = $1 AND f.customer_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.id = c.pedido_id AND o.organization_id = $1 AND o.customer_id = f.customer_id)
  ),
  sabores AS (
    SELECT customer_id, sabor, sum(quantidade)::int AS quantidade, max(quando) AS ultima
      FROM unidades GROUP BY customer_id, sabor
  ),
  perfis AS (
    SELECT c.id, c.nome, c.telefone, c.email, c.observacoes, c.created_at,
           to_char(c.data_nascimento, 'YYYY-MM-DD') AS data_nascimento,
           k.id AS cartao_id, k.whatsapp AS cartao_whatsapp, k.selos_atuais, k.total_selos_historico, k.total_resgates,
           k.created_at AS cartao_desde,
           COALESCE(v.compras, 0)::int AS compras, COALESCE(v.gasto, 0) AS total_gasto_centavos,
           GREATEST(v.ultima, k.ultima_pontuacao_em) AS ultima_compra,
           (SELECT s.sabor FROM sabores s WHERE s.customer_id = c.id ORDER BY s.quantidade DESC, s.ultima DESC, s.sabor LIMIT 1) AS sabor_favorito
      FROM customers c
      LEFT JOIN cartoes k ON k.customer_id = c.id
      LEFT JOIN (SELECT customer_id, count(*) AS compras, sum(total_centavos) AS gasto, max(created_at) AS ultima
                   FROM vendas GROUP BY customer_id) v ON v.customer_id = c.id
     WHERE c.organization_id = $1 AND c.anonimizado_em IS NULL
  )`;

// Listas fixas: só estas chaves viram SQL.
const FILTROS = {
  todos: 'true',
  cartao: 'cartao_id IS NOT NULL',
  premio: 'selos_atuais >= $3',
  sumidos: `ultima_compra < now() - interval '${DIAS_SUMIDO} days'`,
  aniversario: `substr(data_nascimento, 6, 2) = to_char(now() AT TIME ZONE '${FUSO}', 'MM')`,
};
const ORDENS = {
  nome: 'lower(nome)',
  recentes: 'ultima_compra DESC NULLS LAST, lower(nome)',
  gasto: 'total_gasto_centavos DESC, lower(nome)',
  selos: 'selos_atuais DESC NULLS LAST, lower(nome)',
};

function montarPerfil(l) {
  return {
    id: Number(l.id),
    nome: l.nome,
    telefone: l.telefone ?? l.cartao_whatsapp,
    email: l.email,
    data_nascimento: l.data_nascimento,
    observacoes: l.observacoes,
    created_at: l.created_at,
    compras: l.compras,
    total_gasto_centavos: Number(l.total_gasto_centavos),
    ultima_compra: l.ultima_compra,
    sabor_favorito: l.sabor_favorito,
    cartao: l.cartao_id === null ? null : {
      id: Number(l.cartao_id),
      selos_atuais: l.selos_atuais,
      total_selos: l.total_selos_historico,
      total_resgates: l.total_resgates,
      desde: l.cartao_desde,
    },
  };
}

async function promocao(pool, organizationId) {
  const c = await obterOuCriarConfig(pool, organizationId);
  return { selos_necessarios: c.selos_necessarios, descricao_premio: c.descricao_premio };
}

function escolher(lista, valor, padrao, rotulo) {
  if (valor === undefined) return padrao;
  if (typeof valor !== 'string' || !Object.hasOwn(lista, valor)) throw regraDeNegocio(`${rotulo} inválido.`);
  return valor;
}

async function listarPerfis(pool, organizationId, query = {}) {
  const filtro = escolher(FILTROS, query.filtro, 'todos', 'Filtro');
  const ordem = escolher(ORDENS, query.ordem, 'nome', 'Ordenação');
  const { q, page, limit } = servico.validarConsulta({ q: query.q, page: query.page, limit: query.limit });
  const fidelidade = await promocao(pool, organizationId);
  // Telefone digitado com máscara é comparado só pelos dígitos.
  const digitos = q && /^[\d\s()+-]+$/.test(q) ? q.replace(/\D/g, '') : '';
  const { rows } = await pool.query(
    `WITH ${CTE}
     SELECT *, count(*) OVER ()::int AS total_linhas FROM perfis
      WHERE $3::int IS NOT NULL AND ${FILTROS[filtro]}
        AND ($2::text IS NULL OR nome ILIKE $2 ESCAPE '!' OR email ILIKE $2 ESCAPE '!'
             OR ($6 <> '' AND (telefone LIKE '%' || $6 || '%' OR cartao_whatsapp LIKE '%' || $6 || '%')))
      ORDER BY ${ORDENS[ordem]}, id LIMIT $4 OFFSET $5`,
    [organizationId, q ? `%${servico.escaparLike(q)}%` : null, fidelidade.selos_necessarios, limit, (page - 1) * limit, digitos]
  );
  return { items: rows.map(montarPerfil), total: rows[0]?.total_linhas ?? 0, page, limit, fidelidade };
}

const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

async function obterPerfil(pool, organizationId, id) {
  const { rows } = await pool.query(`WITH ${CTE} SELECT * FROM perfis WHERE id = $2`, [organizationId, id]);
  if (!rows[0]) throw regraDeNegocio(servico.MSG_NAO_ENCONTRADO, 404);
  const { rows: sabores } = await pool.query(
    `WITH ${CTE} SELECT sabor, quantidade, ultima FROM sabores WHERE customer_id = $2
      ORDER BY quantidade DESC, ultima DESC, sabor LIMIT 10`, [organizationId, id]);
  const { rows: habitos } = await pool.query(
    `WITH ${CTE}, v AS (SELECT canal, created_at, created_at AT TIME ZONE '${FUSO}' AS hora FROM vendas WHERE customer_id = $2)
     SELECT (SELECT canal FROM v GROUP BY canal ORDER BY count(*) DESC, max(created_at) DESC LIMIT 1) AS canal,
            (SELECT extract(dow FROM hora)::int FROM v GROUP BY 1 ORDER BY count(*) DESC, max(created_at) DESC LIMIT 1) AS dia,
            (SELECT CASE WHEN extract(hour FROM hora) < 12 THEN 'manhã' WHEN extract(hour FROM hora) < 18 THEN 'tarde' ELSE 'noite' END
               FROM v GROUP BY 1 ORDER BY count(*) DESC, max(created_at) DESC LIMIT 1) AS periodo,
            (SELECT CASE WHEN count(DISTINCT hora::date) > 1
                    THEN round((max(hora::date) - min(hora::date))::numeric / (count(DISTINCT hora::date) - 1))::int END FROM v) AS intervalo_dias`,
    [organizationId, id]);
  const { rows: compras } = await pool.query(
    `SELECT o.id, o.numero, o.created_at, o.canal, o.status, o.total_centavos, o.pago_centavos, o.observacoes,
            COALESCE((SELECT json_agg(json_build_object('nome', i.nome_produto, 'quantidade', i.quantidade) ORDER BY i.id)
               FROM order_items i WHERE i.order_id = o.id AND i.organization_id = $1), '[]') AS itens,
            ARRAY(SELECT DISTINCT lt.codigo_lote FROM fidelidade_codigos c
                    JOIN lotes_producao lt ON lt.id = c.lote_id AND lt.organization_id = c.organization_id
                   WHERE c.organization_id = $1 AND c.pedido_id = o.id ORDER BY 1) AS lotes
       FROM orders o WHERE o.organization_id = $1 AND o.customer_id = $2
      ORDER BY o.created_at DESC, o.id DESC LIMIT 30`,
    [organizationId, id]);
  const perfil = montarPerfil(rows[0]);
  const h = habitos[0];
  // Com uma compra só não dá para falar em costume.
  const temHabito = perfil.compras > 1;
  return {
    ...perfil,
    enderecos: await servico.listarEnderecos(pool, organizationId, id),
    fidelidade: await promocao(pool, organizationId),
    ticket_medio_centavos: perfil.compras ? Math.round(perfil.total_gasto_centavos / perfil.compras) : null,
    preferencias: {
      sabores,
      canal: h.canal,
      dia_semana: temHabito ? DIAS[h.dia] : null,
      periodo: temHabito ? h.periodo : null,
      intervalo_dias: h.intervalo_dias,
    },
    compras_recentes: compras.map((c) => ({
      ...c, id: Number(c.id), numero: Number(c.numero), total_centavos: Number(c.total_centavos), pago_centavos: Number(c.pago_centavos),
    })),
  };
}

module.exports = { listarPerfis, obterPerfil };
