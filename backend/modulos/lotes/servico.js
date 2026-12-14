'use strict';
/**
 * Lote de produção: nasce junto com a produção lançada no freezer, na mesma transação. Se a loja usa
 * código por unidade, já sai com um código de fidelidade para cada uma. Ingredientes e alérgenos são copiados da receita naquele momento.
 */
const { regraDeNegocio } = require('../../utils/http');
const { gerarTexto, gerarCodigosDoLote } = require('../fidelidade/lote');
const { obterOuCriarConfig } = require('../fidelidade/servico');

const MAX_ETIQUETAS = 300;
const TAMANHO_TOKEN = 10;
const MSG_NAO_ENCONTRADO = 'Lote não encontrado.';

const COLUNAS = `l.id, l.product_id, l.sabor_nome, l.codigo_lote, l.token, l.quantidade,
  to_char(l.fabricado_em, 'YYYY-MM-DD') AS fabricado_em, to_char(l.validade_em, 'YYYY-MM-DD') AS validade_em,
  l.ingredientes, l.alergenos, l.created_at`;

function montarLote(l) {
  return {
    id: Number(l.id),
    product_id: Number(l.product_id),
    sabor_nome: l.sabor_nome,
    codigo_lote: l.codigo_lote,
    token: l.token,
    quantidade: l.quantidade,
    fabricado_em: l.fabricado_em,
    validade_em: l.validade_em,
    ingredientes: l.ingredientes,
    alergenos: l.alergenos,
    created_at: l.created_at,
  };
}

/**
 * Ingredientes da receita em ordem decrescente de peso (1 ml conta como 1 g; o que é contado por
 * unidade vai para o fim) e alérgenos sem repetição. Embalagem e utensílio ficam de fora.
 */
async function composicaoDaReceita(db, organizationId, receitaId) {
  if (receitaId === null || receitaId === undefined) return { ingredientes: [], alergenos: [] };
  const { rows } = await db.query(
    `SELECT i.nome, i.alergenos, i.unidade_base,
            sum(ri.quantidade * CASE WHEN ri.unidade IN ('kg', 'L') THEN 1000 ELSE 1 END) AS total
       FROM recipe_items ri
       JOIN ingredients i ON i.id = ri.ingredient_id AND i.organization_id = ri.organization_id
      WHERE ri.organization_id = $1 AND ri.recipe_id = $2 AND i.tipo = 'ingrediente'
      GROUP BY i.id, i.nome, i.alergenos, i.unidade_base
      ORDER BY (i.unidade_base = 'un'), total DESC, i.nome`,
    [organizationId, receitaId]
  );
  return {
    ingredientes: rows.map((r) => r.nome),
    alergenos: [...new Set(rows.flatMap((r) => r.alergenos))].sort(),
  };
}

/** Número legível: L + AAMMDD da fabricação + sequência do dia. A trava serializa a loja. */
async function proximoCodigoLote(cliente, organizationId, fabricadoEm) {
  await cliente.query('SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))', [`lotes:${organizationId}`]);
  const prefixo = `L${fabricadoEm.slice(2).replace(/-/g, '')}-`;
  const { rows } = await cliente.query(
    `SELECT COALESCE(max(substr(codigo_lote, 9)::int), 0) + 1 AS proximo
       FROM lotes_producao WHERE organization_id = $1 AND left(codigo_lote, 8) = $2`,
    [organizationId, prefixo]
  );
  return prefixo + String(rows[0].proximo).padStart(2, '0');
}

/** Cria o lote (e um código por unidade, quando a loja usa esse modo). Recebe o cliente da transação da produção. */
async function criarLote(cliente, organizationId, { movimentoId, produto, quantidade, fabricadoEm, validadeDias, usuarioId = null }) {
  if (quantidade > MAX_ETIQUETAS) {
    throw regraDeNegocio(`Cada lote com etiquetas tem no máximo ${MAX_ETIQUETAS} unidades. Divida a produção em mais lotes.`);
  }
  const { ingredientes, alergenos } = await composicaoDaReceita(cliente, organizationId, produto.receita_id);
  const codigoLote = await proximoCodigoLote(cliente, organizationId, fabricadoEm);
  const { rows } = await cliente.query(
    `INSERT INTO lotes_producao AS l
       (organization_id, movimento_id, product_id, sabor_nome, codigo_lote, token, quantidade,
        fabricado_em, validade_em, ingredientes, alergenos, criado_por)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date, $8::date + $9::int, $10::jsonb, $11, $12)
     RETURNING ${COLUNAS}`,
    [
      organizationId, movimentoId, produto.id, produto.nome, codigoLote, gerarTexto(TAMANHO_TOKEN), quantidade,
      fabricadoEm, validadeDias, JSON.stringify(ingredientes), alergenos, usuarioId,
    ]
  );
  const lote = montarLote(rows[0]);
  const { codigo_por: codigoPor } = await obterOuCriarConfig(cliente, organizationId);
  if (codigoPor === 'unidade') await gerarCodigosDoLote(cliente, organizationId, lote);
  return lote;
}

async function listarLotes(pool, organizationId) {
  const { rows } = await pool.query(
    `SELECT ${COLUNAS}, (SELECT count(*)::int FROM fidelidade_codigos c
                          WHERE c.lote_id = l.id AND c.organization_id = l.organization_id AND c.usado_em IS NOT NULL) AS cadastrados
       FROM lotes_producao l WHERE l.organization_id = $1 ORDER BY l.id DESC LIMIT 50`,
    [organizationId]
  );
  return rows.map((l) => ({ ...montarLote(l), cadastrados: l.cadastrados }));
}

/** Lote com os códigos que ainda podem ser impressos e quem já cadastrou cada um. */
async function obterLote(pool, organizationId, id) {
  const { rows } = await pool.query(
    `SELECT ${COLUNAS} FROM lotes_producao l WHERE l.organization_id = $1 AND l.id = $2`,
    [organizationId, id]
  );
  if (rows.length === 0) throw regraDeNegocio(MSG_NAO_ENCONTRADO, 404);
  const { rows: codigos } = await pool.query(
    `SELECT c.codigo, c.usado_em, c.cancelado_em, cl.nome AS cliente_nome,
            o.created_at AS vendido_em, cp.nome AS comprador_nome
       FROM fidelidade_codigos c
       LEFT JOIN fidelidade_clientes cl ON cl.id = c.usado_por_cliente_id AND cl.organization_id = c.organization_id
       LEFT JOIN orders o ON o.id = c.pedido_id AND o.organization_id = c.organization_id AND o.status <> 'cancelado'
       LEFT JOIN customers cp ON cp.id = o.customer_id AND cp.organization_id = o.organization_id
      WHERE c.organization_id = $1 AND c.lote_id = $2 ORDER BY c.id`,
    [organizationId, id]
  );
  return { ...montarLote(rows[0]), codigos };
}

/** Cria os códigos de um lote feito quando a loja usava código por venda. Nunca cria duas vezes. */
async function criarCodigos(pool, organizationId, id) {
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    const { rows } = await cliente.query(
      `SELECT ${COLUNAS} FROM lotes_producao l WHERE l.organization_id = $1 AND l.id = $2 FOR UPDATE`,
      [organizationId, id]
    );
    if (rows.length === 0) throw regraDeNegocio(MSG_NAO_ENCONTRADO, 404);
    const { codigo_por: codigoPor } = await obterOuCriarConfig(cliente, organizationId);
    if (codigoPor !== 'unidade') throw regraDeNegocio('A loja está usando código por venda. Mude em Ajustes da fidelidade.', 409);
    const { rows: ja } = await cliente.query(
      'SELECT 1 FROM fidelidade_codigos WHERE organization_id = $1 AND lote_id = $2 LIMIT 1', [organizationId, id]
    );
    if (ja.length === 0) await gerarCodigosDoLote(cliente, organizationId, montarLote(rows[0]));
    await cliente.query('COMMIT');
  } catch (erro) {
    await cliente.query('ROLLBACK').catch(() => {});
    throw erro;
  } finally {
    cliente.release();
  }
  return obterLote(pool, organizationId, id);
}

/** Copia de novo ingredientes e alérgenos da receita (quando o cadastro foi corrigido antes de imprimir). */
async function atualizarComposicao(pool, organizationId, id) {
  const { rows } = await pool.query(
    `SELECT p.receita_id FROM lotes_producao l
       JOIN products p ON p.id = l.product_id AND p.organization_id = l.organization_id
      WHERE l.organization_id = $1 AND l.id = $2`,
    [organizationId, id]
  );
  if (rows.length === 0) throw regraDeNegocio(MSG_NAO_ENCONTRADO, 404);
  const { ingredientes, alergenos } = await composicaoDaReceita(pool, organizationId, rows[0].receita_id);
  await pool.query(
    'UPDATE lotes_producao SET ingredientes = $3::jsonb, alergenos = $4 WHERE organization_id = $1 AND id = $2',
    [organizationId, id, JSON.stringify(ingredientes), alergenos]
  );
  return obterLote(pool, organizationId, id);
}

/** Página do QR: só o que está na etiqueta e os ingredientes. Nada de custo, quantidade, cliente ou código. */
async function lotePublico(pool, token) {
  if (!/^[2-9A-Z]{10}$/.test(String(token))) throw regraDeNegocio(MSG_NAO_ENCONTRADO, 404);
  const { rows } = await pool.query(
    `SELECT ${COLUNAS}, o.nome AS loja_nome, o.slug AS loja_slug
       FROM lotes_producao l JOIN organizations o ON o.id = l.organization_id AND o.ativa
      WHERE l.token = $1`,
    [token]
  );
  if (rows.length === 0) throw regraDeNegocio(MSG_NAO_ENCONTRADO, 404);
  const l = rows[0];
  return {
    loja: { nome: l.loja_nome, slug: l.loja_slug },
    sabor_nome: l.sabor_nome,
    codigo_lote: l.codigo_lote,
    fabricado_em: l.fabricado_em,
    validade_em: l.validade_em,
    ingredientes: l.ingredientes,
    alergenos: l.alergenos,
  };
}

module.exports = { MAX_ETIQUETAS, criarLote, listarLotes, obterLote, criarCodigos, atualizarComposicao, lotePublico };
