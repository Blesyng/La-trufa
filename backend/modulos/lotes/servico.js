'use strict';
/**
 * Lote de produção: nasce junto com a produção lançada no freezer, na mesma transação. Se a loja usa
 * código por unidade, já sai com um código de fidelidade para cada uma. Ingredientes e alérgenos são copiados da receita naquele momento.
 */
const { regraDeNegocio } = require('../../utils/http');
const { gerarTexto, gerarCodigosDoLote } = require('../fidelidade/lote');
const { diaValido } = require('../relatorios/calculo');
const { isDeepStrictEqual } = require('node:util');
const { VERSAO_TABELA, calcularNutricao, lactoseDoItem } = require('../../dominio/nutricao/calculo');
const { buscarReferencia, ehZeroLactose } = require('../../dominio/nutricao/catalogo');
const { obterOuCriarConfig } = require('../fidelidade/servico');

const MAX_ETIQUETAS = 300;
const MAX_REPOSICAO = 50;
const TAMANHO_TOKEN = 10;
const MSG_NAO_ENCONTRADO = 'Lote não encontrado.';

const COLUNAS = `l.id, l.product_id, l.sabor_nome, l.codigo_lote, l.token, l.quantidade,
  to_char(l.fabricado_em, 'YYYY-MM-DD') AS fabricado_em, to_char(l.validade_em, 'YYYY-MM-DD') AS validade_em,
  l.ingredientes, l.alergenos, l.nutricao, l.created_at`;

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
    nutricao: l.nutricao,
    created_at: l.created_at,
  };
}

const SEM_NUTRICAO = Object.freeze({ completo: false, faltando: [], contem_lactose: null });

/** Todo dindim da loja tem 120 ml: é a porção da tabela, qualquer que seja o rendimento da receita. */
const PORCAO_DINDIM_ML = 120;
const NOME_DINDIM = /dind[iu][mn]|geladinho|sacol[eé]|chup-?chup|gelinho/i;
const OUTRO_PRODUTO = /bolo|brownie|trufa|bombo[mn]|\bpote|pudim|sorvete|picol[eé]|brigadeiro|beijinho|torta|cookie|mousse|ovo|barra|copo|cone|palha|pav[eê]|caixa|a[cç]a[ií] na/i;
function ehDindim({ nome, categoria }) {
  if (/^dindin/i.test(categoria) || NOME_DINDIM.test(nome)) return true;
  // 'Outros' é o padrão de receita antiga, sem categoria escolhida.
  return categoria === 'Outros' && !OUTRO_PRODUTO.test(nome);
}

/** Tabela nutricional de uma unidade, pela receita atual. */
async function nutricaoDaReceita(db, organizationId, receitaId, outrosTextos = []) {
  if (receitaId === null || receitaId === undefined) return SEM_NUTRICAO;
  const { rows: receita } = await db.query(
    'SELECT nome, categoria, rendimento_unidades, peso_por_unidade_g FROM recipes WHERE organization_id = $1 AND id = $2',
    [organizationId, receitaId]
  );
  if (receita.length === 0) return SEM_NUTRICAO;
  const { rows: itens } = await db.query(
    `SELECT i.nome, i.nutricao, ri.quantidade, ri.unidade
       FROM recipe_items ri
       JOIN ingredients i ON i.id = ri.ingredient_id AND i.organization_id = ri.organization_id
      WHERE ri.organization_id = $1 AND ri.recipe_id = $2 AND i.tipo = 'ingrediente'
      ORDER BY ri.id`,
    [organizationId, receitaId]
  );
  return calcularNutricao({
    itens, rendimento: Number(receita[0].rendimento_unidades), pesoUnidadeG: Number(receita[0].peso_por_unidade_g) || null,
    porcaoMl: ehDindim(receita[0]) ? PORCAO_DINDIM_ML : null,
    vendidoZero: [receita[0].nome, receita[0].categoria, ...outrosTextos].some((t) => t && ehZeroLactose(t)),
  });
}

/**
 * A tabela completa fica congelada no lote. Enquanto falta algum valor (ou a conta é de versão anterior),
 * usa a receita atual: completar o cadastro já conserta a página das etiquetas coladas.
 */
async function comNutricao(db, organizationId, linha) {
  if (linha.nutricao?.completo && linha.nutricao.versao === VERSAO_TABELA) return linha;
  return { ...linha, nutricao: await nutricaoDaReceita(db, organizationId, linha.receita_id, textosDoSabor(linha)) };
}

const JUNTA_PRODUTO = `JOIN products p ON p.id = l.product_id AND p.organization_id = l.organization_id
  LEFT JOIN recipes r ON r.id = p.receita_id AND r.organization_id = p.organization_id`;
const COLUNAS_SABOR = 'p.receita_id, p.nome AS produto_nome, p.categoria AS produto_categoria, r.nome AS receita_nome, r.categoria AS receita_categoria';

const textosDoSabor = (l) => [l.sabor_nome, l.produto_nome, l.produto_categoria, l.receita_nome, l.receita_categoria];
/** O sabor é vendido como zero lactose: pelo nome ou pela categoria "0 Lactose". */
const vendidoComoZero = (l) => textosDoSabor(l).some((t) => t && ehZeroLactose(t));

/** Ingredientes atuais da receita, com o que cada um traz para o aviso. É por aqui que a loja corrige. */
async function ingredientesDaReceita(db, organizationId, receitaId, vendidoZero = false) {
  if (receitaId === null || receitaId === undefined) return [];
  const { rows } = await db.query(
    `SELECT DISTINCT i.id, i.nome, i.alergenos, i.nutricao
       FROM recipe_items ri JOIN ingredients i ON i.id = ri.ingredient_id AND i.organization_id = ri.organization_id
      WHERE ri.organization_id = $1 AND ri.recipe_id = $2 AND i.tipo = 'ingrediente' ORDER BY i.nome`,
    [organizationId, receitaId]
  );
  return rows.map((i) => {
    const lactose = lactoseDoItem(i, { vendidoZero });
    // Laticínio zero lactose continua com a proteína do leite: o alérgeno precisa estar marcado.
    // Conta pela lactose do item comum: no sabor zero, "Leite condensado" vale 0 de lactose mas segue laticínio.
    const laticinio = lactoseDoItem(i) > 0 || (ehZeroLactose(i.nome) && /leite|creme|iogurte|queijo|manteiga|requeij|chantil/i.test(i.nome)
      && !/coco|soja|aveia|amendoa|amêndoa|arroz|veg/i.test(i.nome));
    return {
      id: Number(i.id),
      nome: i.nome,
      alergenos: i.alergenos,
      lactose: lactose === null ? 'incerto' : lactose > 0 ? 'sim' : 'nao',
      falta_leite: laticinio && !i.alergenos.includes('leite'),
      reconhecido: Boolean(i.nutricao?.por_100 || buscarReferencia(i.nome)),
    };
  });
}

/** A receita (ou um ingrediente) foi alterada depois que o lote foi feito. */
async function receitaMudou(db, organizationId, lote, receitaId, textos = []) {
  if (receitaId === null || receitaId === undefined) return false;
  const atual = await composicaoDaReceita(db, organizationId, receitaId);
  if (!isDeepStrictEqual(atual.ingredientes, lote.ingredientes) || !isDeepStrictEqual(atual.alergenos, [...lote.alergenos].sort())) return true;
  return !isDeepStrictEqual(JSON.parse(JSON.stringify(await nutricaoDaReceita(db, organizationId, receitaId, textos))), lote.nutricao);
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
  const nutricao = await nutricaoDaReceita(cliente, organizationId, produto.receita_id, [produto.nome, produto.categoria]);
  const codigoLote = await proximoCodigoLote(cliente, organizationId, fabricadoEm);
  const { rows } = await cliente.query(
    `INSERT INTO lotes_producao AS l
       (organization_id, movimento_id, product_id, sabor_nome, codigo_lote, token, quantidade,
        fabricado_em, validade_em, ingredientes, alergenos, criado_por, nutricao)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date, $8::date + $9::int, $10::jsonb, $11, $12, $13::jsonb)
     RETURNING ${COLUNAS}`,
    [
      organizationId, movimentoId, produto.id, produto.nome, codigoLote, gerarTexto(TAMANHO_TOKEN), quantidade,
      fabricadoEm, validadeDias, JSON.stringify(ingredientes), alergenos, usuarioId, JSON.stringify(nutricao),
    ]
  );
  const lote = montarLote(rows[0]);
  const { codigo_por: codigoPor } = await obterOuCriarConfig(cliente, organizationId);
  if (codigoPor === 'unidade') await gerarCodigosDoLote(cliente, organizationId, lote);
  return lote;
}

async function listarLotes(pool, organizationId, produtoId = null) {
  const { rows } = await pool.query(
    `SELECT ${COLUNAS}, (SELECT count(*)::int FROM fidelidade_codigos c
                          WHERE c.lote_id = l.id AND c.organization_id = l.organization_id AND c.usado_em IS NOT NULL) AS cadastrados
       FROM lotes_producao l WHERE l.organization_id = $1 AND ($2::bigint IS NULL OR l.product_id = $2) ORDER BY l.id DESC LIMIT 50`,
    [organizationId, produtoId]
  );
  return rows.map((l) => ({ ...montarLote(l), cadastrados: l.cadastrados }));
}

/** Lote com os códigos que ainda podem ser impressos e quem já cadastrou cada um. */
async function obterLote(pool, organizationId, id) {
  const { rows } = await pool.query(
    `SELECT ${COLUNAS}, ${COLUNAS_SABOR} FROM lotes_producao l ${JUNTA_PRODUTO} WHERE l.organization_id = $1 AND l.id = $2`,
    [organizationId, id]
  );
  if (rows.length === 0) throw regraDeNegocio(MSG_NAO_ENCONTRADO, 404);
  const { rows: codigos } = await pool.query(
    `SELECT c.codigo, c.usado_em, c.cancelado_em, c.impresso_em, cl.nome AS cliente_nome,
            o.created_at AS vendido_em, cp.nome AS comprador_nome
       FROM fidelidade_codigos c
       LEFT JOIN fidelidade_clientes cl ON cl.id = c.usado_por_cliente_id AND cl.organization_id = c.organization_id
       LEFT JOIN orders o ON o.id = c.pedido_id AND o.organization_id = c.organization_id AND o.status <> 'cancelado'
       LEFT JOIN customers cp ON cp.id = o.customer_id AND cp.organization_id = o.organization_id
      WHERE c.organization_id = $1 AND c.lote_id = $2 AND c.cancelado_em IS NULL ORDER BY c.id`,
    [organizationId, id]
  );
  const receitaId = rows[0].receita_id;
  const lote = montarLote(await comNutricao(pool, organizationId, rows[0]));
  return {
    ...lote,
    codigos,
    receita_id: receitaId === null ? null : Number(receitaId),
    zero_lactose: vendidoComoZero(rows[0]),
    composicao: await ingredientesDaReceita(pool, organizationId, receitaId, vendidoComoZero(rows[0])),
    receita_mudou: await receitaMudou(pool, organizationId, lote, receitaId, textosDoSabor(rows[0])),
  };
}

/** Cria os códigos de um lote feito quando a loja usava código por venda. Nunca cria duas vezes. */
async function criarCodigos(pool, organizationId, id) {
  await emTransacao(pool, async (cliente) => {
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
  });
  return obterLote(pool, organizationId, id);
}

/** Copia de novo ingredientes, alérgenos e tabela nutricional da receita (quando o cadastro foi corrigido antes de imprimir). */
async function atualizarComposicao(pool, organizationId, id) {
  const { rows } = await pool.query(
    `SELECT p.receita_id, p.nome AS produto_nome, p.categoria AS produto_categoria, l.sabor_nome FROM lotes_producao l
       JOIN products p ON p.id = l.product_id AND p.organization_id = l.organization_id
      WHERE l.organization_id = $1 AND l.id = $2`,
    [organizationId, id]
  );
  if (rows.length === 0) throw regraDeNegocio(MSG_NAO_ENCONTRADO, 404);
  const { ingredientes, alergenos } = await composicaoDaReceita(pool, organizationId, rows[0].receita_id);
  const nutricao = await nutricaoDaReceita(pool, organizationId, rows[0].receita_id, textosDoSabor(rows[0]));
  await pool.query(
    'UPDATE lotes_producao SET ingredientes = $3::jsonb, alergenos = $4, nutricao = $5::jsonb WHERE organization_id = $1 AND id = $2',
    [organizationId, id, JSON.stringify(ingredientes), alergenos, JSON.stringify(nutricao)]
  );
  return obterLote(pool, organizationId, id);
}

const DIA_MS = 24 * 60 * 60 * 1000;

/** Datas e quantidade de um lote digitadas pela loja. */
function validarDadosLote(corpo) {
  const { fabricado_em: fabricadoEm, validade_em: validadeEm, quantidade } = corpo ?? {};
  for (const [dia, nome] of [[fabricadoEm, 'produção'], [validadeEm, 'validade']]) {
    if (typeof dia !== 'string' || !diaValido(dia) || dia < '2000-01-01') throw regraDeNegocio(`Data de ${nome} inválida.`);
  }
  const validadeDias = Math.round((Date.parse(validadeEm) - Date.parse(fabricadoEm)) / DIA_MS);
  if (validadeDias < 1 || validadeDias > 3650) throw regraDeNegocio('A validade precisa ser depois da produção.');
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  if (fabricadoEm > hoje) throw regraDeNegocio('A data de produção não pode ser no futuro.');
  if (!Number.isSafeInteger(quantidade) || quantidade < 1 || quantidade > MAX_ETIQUETAS) {
    throw regraDeNegocio(`Informe de 1 a ${MAX_ETIQUETAS} etiquetas.`);
  }
  return { fabricadoEm, validadeEm, validadeDias, quantidade };
}

async function emTransacao(pool, trabalho) {
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    const resultado = await trabalho(cliente);
    await cliente.query('COMMIT');
    return resultado;
  } catch (erro) {
    await cliente.query('ROLLBACK').catch(() => {});
    throw erro;
  } finally {
    cliente.release();
  }
}

// Entradas no freezer que ainda não viraram lote: produções e contagens para mais.
const FILTRO_SEM_LOTE = `sm.organization_id = $1 AND sm.item_tipo = 'produto' AND sm.delta_milesimos >= 1000
  AND (sm.tipo = 'producao' OR (sm.tipo = 'ajuste' AND sm.delta_milesimos > 0))
  AND NOT EXISTS (SELECT 1 FROM lotes_producao l WHERE l.movimento_id = sm.id)`;

/** Produções já lançadas que ficaram sem etiqueta (as 50 mais novas). */
async function listarSemEtiqueta(pool, organizationId, produtoId = null) {
  const { rows } = await pool.query(
    `SELECT sm.id, p.nome, (sm.delta_milesimos / 1000)::int AS quantidade,
            to_char(COALESCE(sm.fabricado_em, (sm.created_at AT TIME ZONE 'America/Sao_Paulo')::date), 'YYYY-MM-DD') AS fabricado_em,
            to_char(COALESCE(sm.validade_em, (sm.created_at AT TIME ZONE 'America/Sao_Paulo')::date + COALESCE(r.validade_dias, 45)), 'YYYY-MM-DD') AS validade_em
       FROM stock_movements sm
       JOIN products p ON p.id = sm.item_id AND p.organization_id = sm.organization_id AND p.ativo
       LEFT JOIN recipes r ON r.id = p.receita_id AND r.organization_id = p.organization_id
      WHERE ${FILTRO_SEM_LOTE} AND ($2::bigint IS NULL OR sm.item_id = $2)
      ORDER BY sm.id DESC LIMIT 50`,
    [organizationId, produtoId]
  );
  return rows.map((r) => ({ movimento_id: Number(r.id), sabor_nome: r.nome, quantidade: r.quantidade, fabricado_em: r.fabricado_em, validade_em: r.validade_em }));
}

/** Cria o lote (e os códigos, conforme o modo da loja) de uma produção antiga. Não mexe no saldo. */
async function criarDeProducao(pool, organizationId, corpo, usuarioId) {
  const dados = validarDadosLote(corpo);
  const movimentoId = corpo.movimento_id;
  if (!Number.isSafeInteger(movimentoId) || movimentoId < 1) throw regraDeNegocio('Produção inválida.');
  const id = await emTransacao(pool, async (cliente) => {
    // Serializa a loja antes de conferir: dois toques no botão não criam dois lotes.
    await cliente.query('SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))', [`lotes:${organizationId}`]);
    const { rows } = await cliente.query(
      `SELECT p.id, p.nome, p.categoria, p.receita_id FROM stock_movements sm
         JOIN products p ON p.id = sm.item_id AND p.organization_id = sm.organization_id
        WHERE ${FILTRO_SEM_LOTE} AND sm.id = $2`,
      [organizationId, movimentoId]
    );
    if (rows.length === 0) throw regraDeNegocio('Produção não encontrada ou já com etiquetas.', 404);
    const lote = await criarLote(cliente, organizationId, { movimentoId, produto: rows[0], usuarioId, ...dados });
    return lote.id;
  });
  return obterLote(pool, organizationId, id);
}

/**
 * Corrige datas e quantidade de etiquetas. O número do lote e o QR não mudam (podem já estar colados).
 * Menos etiquetas: cancela os últimos códigos livres. Nova validade: move o prazo dos códigos não usados.
 */
async function editarLote(pool, organizationId, id, corpo) {
  const dados = validarDadosLote(corpo);
  await emTransacao(pool, async (cliente) => {
    const { rows } = await cliente.query(
      `SELECT ${COLUNAS}, ($3::date - l.validade_em) AS dias FROM lotes_producao l
        WHERE l.organization_id = $1 AND l.id = $2 FOR UPDATE`,
      [organizationId, id, dados.validadeEm]
    );
    if (rows.length === 0) throw regraDeNegocio(MSG_NAO_ENCONTRADO, 404);
    const atual = montarLote(rows[0]);
    await cliente.query(
      `UPDATE lotes_producao SET fabricado_em = $3, validade_em = $4, quantidade = $5 WHERE organization_id = $1 AND id = $2`,
      [organizationId, id, dados.fabricadoEm, dados.validadeEm, dados.quantidade]
    );
    await cliente.query(
      `UPDATE fidelidade_codigos SET expira_em = expira_em + make_interval(days => $3)
        WHERE organization_id = $1 AND lote_id = $2 AND usado_em IS NULL AND cancelado_em IS NULL`,
      [organizationId, id, rows[0].dias]
    );
    const { rows: total } = await cliente.query(
      'SELECT count(*)::int AS n FROM fidelidade_codigos WHERE organization_id = $1 AND lote_id = $2', [organizationId, id]
    );
    const diferenca = dados.quantidade - atual.quantidade;
    if (total[0].n === 0 || diferenca === 0) return;
    if (diferenca > 0) {
      await gerarCodigosDoLote(cliente, organizationId, { ...atual, validade_em: dados.validadeEm }, diferenca);
      return;
    }
    const { rowCount } = await cliente.query(
      `UPDATE fidelidade_codigos SET cancelado_em = now() WHERE id IN (
         SELECT id FROM fidelidade_codigos
          WHERE organization_id = $1 AND lote_id = $2 AND usado_em IS NULL AND cancelado_em IS NULL AND pedido_id IS NULL
          ORDER BY (impresso_em IS NOT NULL), id DESC LIMIT $3 FOR UPDATE)`,
      [organizationId, id, -diferenca]
    );
    if (rowCount < -diferenca) throw regraDeNegocio('Há mais etiquetas já vendidas ou cadastradas do que esta quantidade.', 409);
  });
  return obterLote(pool, organizationId, id);
}

function validarCodigos(codigos) {
  if (!Array.isArray(codigos) || codigos.length < 1 || codigos.length > MAX_ETIQUETAS * 2
    || codigos.some((c) => typeof c !== 'string' || !/^[A-Z0-9]{4}$/.test(c))) {
    throw regraDeNegocio('Informe os códigos das etiquetas.');
  }
  return [...new Set(codigos)];
}

/**
 * Reserva os códigos ANTES de imprimir (impresso = true): tudo ou nada, então dois aparelhos não imprimem o
 * mesmo código. impresso = false devolve os que não saíram no papel.
 */
async function marcarImpressao(pool, organizationId, id, corpo) {
  const codigos = validarCodigos(corpo?.codigos);
  if (typeof corpo.impresso !== 'boolean') throw regraDeNegocio('Informe se as etiquetas saíram.');
  await emTransacao(pool, async (cliente) => {
    const { rowCount } = await cliente.query(
      `UPDATE fidelidade_codigos SET impresso_em = CASE WHEN $4 THEN now() END
        WHERE organization_id = $1 AND lote_id = $2 AND codigo = ANY($3::text[])
          AND usado_em IS NULL AND cancelado_em IS NULL AND (NOT $4 OR impresso_em IS NULL)
          AND ($4 OR pedido_id IS NULL)`,
      [organizationId, id, codigos, corpo.impresso]
    );
    if (corpo.impresso && rowCount !== codigos.length) {
      throw regraDeNegocio('Parte destas etiquetas já foi impressa em outro aparelho. Feche e abra o lote de novo.', 409);
    }
  });
  return obterLote(pool, organizationId, id);
}

/**
 * Etiqueta de reposição: código NOVO no mesmo lote, sem mexer no freezer nem na quantidade do lote.
 * Com o código da estragada, ele é cancelado e o novo herda a venda a que pertencia.
 */
async function reimprimir(pool, organizationId, id, corpo) {
  const antigo = corpo?.codigo ? validarCodigos([String(corpo.codigo).trim().toUpperCase()])[0] : null;
  const quantidade = antigo ? 1 : corpo?.quantidade;
  if (!Number.isSafeInteger(quantidade) || quantidade < 1 || quantidade > MAX_REPOSICAO) {
    throw regraDeNegocio(`Reimprima de 1 a ${MAX_REPOSICAO} etiquetas por vez.`);
  }
  const codigos = await emTransacao(pool, async (cliente) => {
    const { rows } = await cliente.query(
      `SELECT ${COLUNAS} FROM lotes_producao l WHERE l.organization_id = $1 AND l.id = $2 FOR UPDATE`, [organizationId, id]
    );
    if (rows.length === 0) throw regraDeNegocio(MSG_NAO_ENCONTRADO, 404);
    const { codigo_por: codigoPor } = await obterOuCriarConfig(cliente, organizationId);
    if (codigoPor !== 'unidade') throw regraDeNegocio('A loja usa código por venda: imprima a etiqueta em branco.', 409);
    let pedidoId = null;
    if (antigo) {
      const { rows: achado } = await cliente.query(
        `SELECT id, usado_em, cancelado_em, pedido_id FROM fidelidade_codigos
          WHERE organization_id = $1 AND lote_id = $2 AND codigo = $3 FOR UPDATE`, [organizationId, id, antigo]
      );
      if (achado.length === 0) throw regraDeNegocio(`O código ${antigo} não é deste lote.`, 404);
      if (achado[0].usado_em) throw regraDeNegocio(`O código ${antigo} já virou selo de um cliente. Não precisa de outra etiqueta.`, 409);
      if (achado[0].cancelado_em) throw regraDeNegocio(`O código ${antigo} já foi trocado ou cancelado.`, 409);
      pedidoId = achado[0].pedido_id;
      await cliente.query('UPDATE fidelidade_codigos SET cancelado_em = now() WHERE id = $1', [achado[0].id]);
    }
    const novos = await gerarCodigosDoLote(cliente, organizationId, montarLote(rows[0]), quantidade, pedidoId);
    await cliente.query(
      'UPDATE fidelidade_codigos SET impresso_em = now() WHERE organization_id = $1 AND codigo = ANY($2::text[])', [organizationId, novos]
    );
    return novos;
  });
  return { lote: await obterLote(pool, organizationId, id), codigos };
}

/** Página do QR: só o que está na etiqueta e os ingredientes. Nada de custo, quantidade, cliente ou código. */
async function lotePublico(pool, token) {
  if (!/^[2-9A-Z]{10}$/.test(String(token))) throw regraDeNegocio(MSG_NAO_ENCONTRADO, 404);
  const { rows } = await pool.query(
    `SELECT ${COLUNAS}, l.organization_id, ${COLUNAS_SABOR}, o.nome AS loja_nome, o.slug AS loja_slug
       FROM lotes_producao l ${JUNTA_PRODUTO} JOIN organizations o ON o.id = l.organization_id AND o.ativa
      WHERE l.token = $1`,
    [token]
  );
  if (rows.length === 0) throw regraDeNegocio(MSG_NAO_ENCONTRADO, 404);
  const l = await comNutricao(pool, rows[0].organization_id, rows[0]);
  const { completo, contem_lactose, estimado, medida, porcao_g, linhas } = l.nutricao;
  return {
    loja: { nome: l.loja_nome, slug: l.loja_slug },
    sabor_nome: l.sabor_nome,
    codigo_lote: l.codigo_lote,
    fabricado_em: l.fabricado_em,
    validade_em: l.validade_em,
    ingredientes: l.ingredientes,
    alergenos: l.alergenos,
    contem_lactose,
    // Só afirma quando o sabor é vendido assim E o cálculo confirma.
    zero_lactose: contem_lactose === false && vendidoComoZero(l),
    // O que falta no cadastro é assunto da loja: aqui só vai a tabela pronta, ou null.
    nutricao: completo ? { estimado, medida, porcao_g, linhas } : null,
  };
}

module.exports = { marcarImpressao, reimprimir, MAX_ETIQUETAS, criarLote, criarDeProducao, editarLote, listarSemEtiqueta, listarLotes, obterLote, criarCodigos, atualizarComposicao, lotePublico };
