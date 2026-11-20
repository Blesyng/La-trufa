'use strict';
/**
 * Estoque por movimentações (B10). Livro-razão imutável em stock_movements.
 *
 * Princípio: o saldo NUNCA é um número que se atualiza. Saldo = soma de delta_milesimos dos
 * movimentos do item. Movimento não tem UPDATE nem DELETE (trigger no banco). Correção é um
 * novo movimento: ajuste, ou estorno (que aponta para o movimento que anula, via estorna_id).
 *
 * Concorrência: toda operação que grava movimento primeiro TRAVA a linha do insumo
 * (SELECT ... FOR UPDATE, filtrada por organização), em ordem crescente de id quando há vários.
 * Só depois calcula o saldo e grava. Assim duas baixas do mesmo último saldo não passam juntas,
 * e pedidos com itens em ordens diferentes não entram em deadlock.
 *
 * Idempotência: a baixa é uma só por origem (ex.: um pedido). Repetir não grava de novo e devolve
 * { repetido: true }. O estorno também é uma só vez por origem e por movimento.
 *
 * Funções com `cliente` (cliente de transação) NÃO abrem nem fecham transação: quem chama
 * controla BEGIN/COMMIT, e um erro de regra de negócio desfaz tudo. Funções com `pool` abrem a sua.
 *
 * Quantidades: entram como texto ou número com vírgula ou ponto decimal, e são convertidas pelo
 * conversor do motor B2 (dominio/precificacao/unidades.js) com aritmética racional. A soma usa
 * BigInt em milésimos da unidade base. Nenhum float entra no saldo.
 */
const unidades = require('../../dominio/precificacao/unidades');
const { regraDeNegocio } = require('../../utils/http');

const ITENS_SUPORTADOS = ['insumo'];
const TIPOS = ['entrada', 'producao', 'venda', 'consumo', 'perda', 'ajuste', 'estorno'];
const TIPOS_MANUAIS = ['entrada', 'perda', 'ajuste'];
const TIPOS_BAIXA = ['consumo', 'venda'];
/** Sinal de cada tipo. Ajuste pode ir para cima ou para baixo. */
const SINAL = { entrada: 1, producao: 1, estorno: 1, venda: -1, consumo: -1, perda: -1, ajuste: 0 };

const ORIGEM_TIPO_PADRAO = /^[a-z_]{1,40}$/;
const TAMANHO_MAX_MOTIVO = 200;
const TAMANHO_MAX_BUSCA = 100;
const ITENS_MAX_BAIXA = 200;
const LIMITE_PADRAO = 20;
const LIMITE_TETO = 100;
// numeric(14,3) na unidade base: até 11 dígitos inteiros.
const LIMITE_MILESIMOS = 10n ** 14n - 1n;

const MSG_DADOS = 'Dados inválidos';
const MSG_ITEM_NAO_ENCONTRADO = 'Insumo não encontrado';
const MSG_ITEM_TIPO = 'Tipo de item não suportado.';
const MSG_TIPO = 'Tipo de movimento inválido.';
const MSG_TIPO_MANUAL = 'Tipo de movimento não permitido por esta tela.';
const MSG_ESTOQUE_INSUFICIENTE = 'Estoque insuficiente para esta baixa.';
const MSG_UNIDADE_INVALIDA = 'Unidade inválida: use g, kg, ml, L ou un.';
const MSG_UNIDADE_INCOMPATIVEL = 'Unidade incompatível com o insumo: massa (g, kg), volume (ml, L) e contagem (un) não se misturam.';
const MSG_QUANTIDADE = 'Quantidade inválida: use número com até 3 casas decimais, por exemplo "1,5".';
const MSG_QUANTIDADE_POSITIVA = 'Quantidade deve ser maior que zero.';
const MSG_QUANTIDADE_CASAS = 'Quantidade com mais de 3 casas decimais na unidade base.';
const MSG_AJUSTE_MOTIVO = 'Ajuste exige motivo (de 1 a 200 caracteres).';
const MSG_SENTIDO = 'Ajuste exige o sentido: acrescimo ou reducao.';
const MSG_ORIGEM = 'Origem inválida.';
const MSG_ORIGEM_SEM_BAIXA = 'Esta origem não tem baixa de estoque.';
const MSG_ITENS = 'Informe ao menos um insumo para a baixa.';

const COLUNAS_MOVIMENTO = [
  'id', 'item_tipo', 'item_id', 'tipo', 'delta_milesimos', 'origem_tipo', 'origem_id',
  'estorna_id', 'motivo', 'criado_por', 'created_at',
].join(', ');

// ---------------------------------------------------------------------------
// Números: milésimos (BigInt) e texto
// ---------------------------------------------------------------------------

/** Texto numeric(14,3) do banco ('1500.000', '-0.500') para milésimos BigInt, com sinal. */
function milesimosDeTexto(texto) {
  const original = String(texto);
  const negativo = original.startsWith('-');
  const [inteiro, fracao = ''] = original.replace('-', '').split('.');
  const magnitude = BigInt(inteiro) * 1000n + BigInt(fracao.padEnd(3, '0').slice(0, 3));
  return negativo ? -magnitude : magnitude;
}

/** Milésimos BigInt para texto com 3 casas ('-1.500', '0.250'). */
function formatarMilesimos(milesimos) {
  const sinal = milesimos < 0n ? '-' : '';
  const magnitude = milesimos < 0n ? -milesimos : milesimos;
  return `${sinal}${magnitude / 1000n}.${String(magnitude % 1000n).padStart(3, '0')}`;
}

/** Milésimos para número da API, com até 3 casas. */
function comoNumero(milesimos) {
  return Number(formatarMilesimos(milesimos));
}

/**
 * Quantidade na unidade informada para milésimos POSITIVOS da unidade base do insumo.
 * Converte com o conversor do B2 (kg vira g, L vira ml). Unidade de outra família (massa
 * com volume ou contagem) é 400. Mais de 3 casas na base é 400: nenhum arredondamento silencioso.
 */
function milesimosDaBase(quantidade, unidade, unidadeBase) {
  if (typeof unidade !== 'string' || !unidades.UNIDADES.includes(unidade)) {
    throw regraDeNegocio(MSG_UNIDADE_INVALIDA);
  }
  if (unidades.familiaDe(unidade) !== unidades.familiaDe(unidadeBase)) {
    throw regraDeNegocio(MSG_UNIDADE_INCOMPATIVEL);
  }
  let convertida;
  try {
    convertida = unidades.quantidadeNaBase(quantidade, unidade, unidadeBase);
  } catch {
    throw regraDeNegocio(MSG_QUANTIDADE);
  }
  const escalonado = convertida.n * 1000n;
  if (escalonado % convertida.d !== 0n) throw regraDeNegocio(MSG_QUANTIDADE_CASAS);
  const milesimos = escalonado / convertida.d;
  if (milesimos <= 0n) throw regraDeNegocio(MSG_QUANTIDADE_POSITIVA);
  if (milesimos > LIMITE_MILESIMOS) throw regraDeNegocio(MSG_QUANTIDADE);
  return milesimos;
}

// ---------------------------------------------------------------------------
// Validações de entrada (lançam 400)
// ---------------------------------------------------------------------------

function idValido(valor) {
  return Number.isSafeInteger(valor) && valor > 0 ? valor : null;
}

function validarItemTipo(itemTipo) {
  if (!ITENS_SUPORTADOS.includes(itemTipo)) throw regraDeNegocio(MSG_ITEM_TIPO);
}

function validarOrigem(origemTipo, origemId) {
  if (typeof origemTipo !== 'string' || !ORIGEM_TIPO_PADRAO.test(origemTipo)) throw regraDeNegocio(MSG_ORIGEM);
  if (idValido(origemId) === null) throw regraDeNegocio(MSG_ORIGEM);
}

function motivoValido(motivo) {
  return typeof motivo === 'string' && motivo.trim().length > 0 && motivo.trim().length <= TAMANHO_MAX_MOTIVO;
}

/** Paginação com teto: page >= 1; limit padrão 20, teto 100 (acima do teto vira 100). */
function inteiroNaFaixa(valor, padrao, maximoDigitos) {
  if (valor === undefined) return padrao;
  if (typeof valor !== 'string' || !new RegExp(`^\\d{1,${maximoDigitos}}$`).test(valor)) {
    throw regraDeNegocio('Parâmetro de paginação inválido.');
  }
  const numero = Number(valor);
  if (numero < 1) throw regraDeNegocio('Parâmetro de paginação inválido.');
  return numero;
}

function validarPaginacao(query = {}) {
  const page = inteiroNaFaixa(query.page, 1, 6);
  const limit = Math.min(inteiroNaFaixa(query.limit, LIMITE_PADRAO, 4), LIMITE_TETO);
  return { page, limit };
}

/** Filtros da lista de saldos: busca por nome e alerta de estoque mínimo. */
function validarFiltrosSaldos(query = {}) {
  if (query.q !== undefined && typeof query.q !== 'string') throw regraDeNegocio('Busca inválida.');
  const q = (query.q ?? '').trim();
  if (q.length > TAMANHO_MAX_BUSCA) throw regraDeNegocio('Busca muito longa.');

  let abaixoDoMinimo = null;
  if (query.abaixo_do_minimo !== undefined) {
    if (query.abaixo_do_minimo !== 'true' && query.abaixo_do_minimo !== 'false') {
      throw regraDeNegocio('Parâmetro abaixo_do_minimo inválido.');
    }
    abaixoDoMinimo = query.abaixo_do_minimo === 'true';
  }
  return { q: q || null, abaixoDoMinimo, ...validarPaginacao(query) };
}

/** Escapa %, _ e ! para usar em ILIKE ... ESCAPE '!'. */
function escaparLike(texto) {
  return texto.replace(/[!%_]/g, (c) => `!${c}`);
}

// ---------------------------------------------------------------------------
// Transação e travas
// ---------------------------------------------------------------------------

/** Roda trabalho(cliente) numa transação: COMMIT se der certo, ROLLBACK se lançar erro. */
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

/**
 * Trava os insumos da loja, um a um, em ordem crescente de id (evita deadlock).
 * Insumo de outra loja ou inexistente: 404, igual. Devolve Map id -> linha.
 */
async function travarInsumos(cliente, organizationId, ids) {
  const ordenados = [...new Set(ids)].sort((a, b) => a - b);
  const travados = new Map();
  for (const id of ordenados) {
    const { rows } = await cliente.query(
      `SELECT id, nome, unidade_base, estoque_minimo_base
         FROM ingredients WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
      [id, organizationId]
    );
    if (!rows[0]) throw regraDeNegocio(MSG_ITEM_NAO_ENCONTRADO, 404);
    travados.set(id, rows[0]);
  }
  return travados;
}

// ---------------------------------------------------------------------------
// Leitura do saldo
// ---------------------------------------------------------------------------

/**
 * Saldo do item em MILÉSIMOS da unidade base (BigInt). É só leitura: para decidir uma baixa,
 * trave o item antes (travarInsumos), senão a conta pode ficar desatualizada.
 */
async function saldoDe(cliente, organizationId, itemTipo, itemId) {
  validarItemTipo(itemTipo);
  const { rows } = await cliente.query(
    `SELECT COALESCE(SUM(delta_milesimos), 0)::text AS saldo
       FROM stock_movements
      WHERE organization_id = $1 AND item_tipo = $2 AND item_id = $3`,
    [organizationId, itemTipo, itemId]
  );
  return BigInt(rows[0].saldo);
}

async function permiteNegativo(cliente, organizationId) {
  const { rows } = await cliente.query(
    'SELECT permite_negativo FROM stock_settings WHERE organization_id = $1',
    [organizationId]
  );
  return rows[0] ? rows[0].permite_negativo === true : false;
}

/** Recusa a gravação que deixaria o saldo negativo, salvo se a loja permitir (409). */
async function conferirSaldo(cliente, organizationId, itemId, deltaMilesimos) {
  const saldo = await saldoDe(cliente, organizationId, 'insumo', itemId);
  if (saldo + deltaMilesimos < 0n && !(await permiteNegativo(cliente, organizationId))) {
    throw regraDeNegocio(MSG_ESTOQUE_INSUFICIENTE, 409);
  }
}

function montarMovimento(linha) {
  return {
    id: Number(linha.id),
    item_tipo: linha.item_tipo,
    item_id: Number(linha.item_id),
    tipo: linha.tipo,
    delta_base: comoNumero(BigInt(linha.delta_milesimos)),
    origem_tipo: linha.origem_tipo,
    origem_id: linha.origem_id === null ? null : Number(linha.origem_id),
    estorna_id: linha.estorna_id === null ? null : Number(linha.estorna_id),
    motivo: linha.motivo,
    criado_por: linha.criado_por === null ? null : Number(linha.criado_por),
    created_at: linha.created_at,
  };
}

/** Único ponto de INSERT em stock_movements. Chamado só com o item já travado. */
async function inserirMovimento(cliente, organizationId, dados) {
  const { rows } = await cliente.query(
    `INSERT INTO stock_movements
       (organization_id, item_tipo, item_id, tipo, delta_milesimos,
        origem_tipo, origem_id, estorna_id, motivo, criado_por)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING ${COLUNAS_MOVIMENTO}`,
    [
      organizationId,
      dados.itemTipo,
      dados.itemId,
      dados.tipo,
      dados.deltaMilesimos.toString(),
      dados.origemTipo,
      dados.origemId,
      dados.estornaId,
      dados.motivo,
      dados.criadoPor,
    ]
  );
  return montarMovimento(rows[0]);
}

// ---------------------------------------------------------------------------
// Gravação (com cliente de transação)
// ---------------------------------------------------------------------------

/**
 * Grava UM movimento. `deltaMilesimos` é BigInt com sinal, na unidade base do item.
 * O sinal precisa bater com o tipo (perda sempre negativa, entrada sempre positiva).
 * Trava o item, confere o saldo quando o delta é negativo e grava.
 */
async function registrarMovimento(cliente, organizationId, dados = {}) {
  const {
    itemTipo = 'insumo',
    itemId,
    tipo,
    deltaMilesimos,
    origemTipo = null,
    origemId = null,
    estornaId = null,
    motivo = null,
    criadoPor = null,
  } = dados;

  validarItemTipo(itemTipo);
  if (idValido(itemId) === null) throw regraDeNegocio(MSG_DADOS);
  if (!TIPOS.includes(tipo)) throw regraDeNegocio(MSG_TIPO);
  if (typeof deltaMilesimos !== 'bigint' || deltaMilesimos === 0n) throw regraDeNegocio(MSG_QUANTIDADE_POSITIVA);
  if (deltaMilesimos > LIMITE_MILESIMOS || -deltaMilesimos > LIMITE_MILESIMOS) throw regraDeNegocio(MSG_QUANTIDADE);

  const sinal = SINAL[tipo];
  if (sinal !== 0 && Math.sign(Number(deltaMilesimos)) !== sinal) {
    throw regraDeNegocio('Sinal da quantidade não confere com o tipo do movimento.');
  }
  if (tipo === 'ajuste' && !motivoValido(motivo)) throw regraDeNegocio(MSG_AJUSTE_MOTIVO);

  if (origemTipo !== null || origemId !== null) validarOrigem(origemTipo, origemId);

  if (tipo === 'estorno') {
    if (idValido(estornaId) === null) throw regraDeNegocio(MSG_DADOS);
    await conferirEstornoAlvo(cliente, organizationId, itemTipo, itemId, estornaId, deltaMilesimos);
  } else if (estornaId !== null) {
    throw regraDeNegocio(MSG_DADOS);
  }

  await travarInsumos(cliente, organizationId, [itemId]);
  if (deltaMilesimos < 0n) await conferirSaldo(cliente, organizationId, itemId, deltaMilesimos);

  return inserirMovimento(cliente, organizationId, {
    itemTipo,
    itemId,
    tipo,
    deltaMilesimos,
    origemTipo,
    origemId,
    estornaId,
    motivo: motivo === null ? null : String(motivo).trim(),
    criadoPor,
  });
}

/** O movimento estornado precisa ser da mesma loja e item, e ter o delta oposto. Senão 404/400. */
async function conferirEstornoAlvo(cliente, organizationId, itemTipo, itemId, estornaId, deltaMilesimos) {
  const { rows } = await cliente.query(
    `SELECT delta_milesimos FROM stock_movements
      WHERE id = $1 AND organization_id = $2 AND item_tipo = $3 AND item_id = $4`,
    [estornaId, organizationId, itemTipo, itemId]
  );
  if (!rows[0]) throw regraDeNegocio('Movimento a estornar não encontrado.', 404);
  if (BigInt(rows[0].delta_milesimos) !== -deltaMilesimos) {
    throw regraDeNegocio('O estorno precisa anular exatamente o movimento original.');
  }
}

/** Movimentos de baixa (consumo/venda) de uma origem, da loja. Com somentePendentes: só os sem estorno. */
async function listarBaixas(cliente, organizationId, origemTipo, origemId, somentePendentes) {
  const { rows } = await cliente.query(
    `SELECT m.id, m.item_tipo, m.item_id, m.delta_milesimos
       FROM stock_movements m
      WHERE m.organization_id = $1 AND m.origem_tipo = $2 AND m.origem_id = $3
        AND m.tipo = ANY($4::text[])
        AND (NOT $5::boolean OR NOT EXISTS (
              SELECT 1 FROM stock_movements e WHERE e.estorna_id = m.id))
      ORDER BY m.id`,
    [organizationId, origemTipo, origemId, TIPOS_BAIXA, somentePendentes]
  );
  return rows;
}

/** Já existe baixa desta origem na loja? Trava de idempotência (chamar com os itens travados). */
async function origemJaBaixada(cliente, organizationId, origemTipo, origemId) {
  const { rows } = await cliente.query(
    `SELECT 1 FROM stock_movements
      WHERE organization_id = $1 AND origem_tipo = $2 AND origem_id = $3
        AND tipo = ANY($4::text[])
      LIMIT 1`,
    [organizationId, origemTipo, origemId, TIPOS_BAIXA]
  );
  return rows.length > 0;
}

/**
 * Baixa de insumos de uma origem (ex.: um pedido). `itens`: [{ insumoId, quantidade, unidade }].
 * Converte cada quantidade para a unidade base do insumo, soma por insumo e grava um movimento
 * negativo por insumo. Unidade incompatível: 400. Saldo negativo sem permissão: 409, e nada
 * é gravado. Repetir a mesma origem: { repetido: true }, sem gravar nada.
 */
async function baixarInsumos(cliente, organizationId, { origemTipo, origemId, itens, criadoPor = null, tipo = 'consumo' } = {}) {
  validarOrigem(origemTipo, origemId);
  if (!TIPOS_BAIXA.includes(tipo)) throw regraDeNegocio(MSG_TIPO);
  if (!Array.isArray(itens) || itens.length === 0 || itens.length > ITENS_MAX_BAIXA) {
    throw regraDeNegocio(MSG_ITENS);
  }

  const ids = itens.map((item) => {
    const id = item && typeof item === 'object' ? idValido(item.insumoId) : null;
    if (id === null) throw regraDeNegocio(MSG_DADOS);
    return id;
  });
  const insumos = await travarInsumos(cliente, organizationId, ids);

  if (await origemJaBaixada(cliente, organizationId, origemTipo, origemId)) {
    return { repetido: true };
  }

  const totais = new Map();
  itens.forEach((item, posicao) => {
    const insumo = insumos.get(ids[posicao]);
    const milesimos = milesimosDaBase(item.quantidade, item.unidade, insumo.unidade_base);
    totais.set(ids[posicao], (totais.get(ids[posicao]) ?? 0n) + milesimos);
  });

  const movimentos = [];
  for (const [itemId, total] of [...totais.entries()].sort((a, b) => a[0] - b[0])) {
    await conferirSaldo(cliente, organizationId, itemId, -total);
    movimentos.push(await inserirMovimento(cliente, organizationId, {
      itemTipo: 'insumo',
      itemId,
      tipo,
      deltaMilesimos: -total,
      origemTipo,
      origemId,
      estornaId: null,
      motivo: null,
      criadoPor,
    }));
  }
  return { repetido: false, movimentos };
}

/**
 * Estorno de uma origem: grava um movimento 'estorno' (positivo) para cada baixa ainda não
 * estornada. Estorno de origem que nunca baixou: 404. Repetir: { repetido: true }.
 */
async function estornarOrigem(cliente, organizationId, { origemTipo, origemId, criadoPor = null } = {}) {
  validarOrigem(origemTipo, origemId);

  const previstas = await listarBaixas(cliente, organizationId, origemTipo, origemId, false);
  if (previstas.length === 0) throw regraDeNegocio(MSG_ORIGEM_SEM_BAIXA, 404);

  const ids = previstas.map((linha) => Number(linha.item_id));
  await travarInsumos(cliente, organizationId, ids);

  // Relido depois de travar: outra transação pode ter estornado enquanto esperávamos.
  const pendentes = await listarBaixas(cliente, organizationId, origemTipo, origemId, true);
  if (pendentes.length === 0) return { repetido: true };

  const movimentos = [];
  for (const baixa of pendentes) {
    movimentos.push(await inserirMovimento(cliente, organizationId, {
      itemTipo: baixa.item_tipo,
      itemId: Number(baixa.item_id),
      tipo: 'estorno',
      deltaMilesimos: -BigInt(baixa.delta_milesimos),
      origemTipo: null,
      origemId: null,
      estornaId: Number(baixa.id),
      motivo: null,
      criadoPor,
    }));
  }
  return { repetido: false, estornados: movimentos.length, movimentos };
}

// ---------------------------------------------------------------------------
// Entrada manual (rotas) e configuração
// ---------------------------------------------------------------------------

/**
 * Movimento manual: entrada (+), perda (-) ou ajuste (sentido 'acrescimo' ou 'reducao', exige motivo).
 * A quantidade vem sempre positiva; o sinal sai do tipo e do sentido. Não aceita tipo de sistema.
 */
async function registrarManual(pool, organizationId, { itemId, tipo, quantidade, unidade, sentido, motivo, usuarioId = null }) {
  if (!TIPOS_MANUAIS.includes(tipo)) throw regraDeNegocio(MSG_TIPO_MANUAL);
  const motivoLimpo = typeof motivo === 'string' ? motivo.trim() : '';
  if (tipo === 'ajuste') {
    if (!motivoValido(motivoLimpo)) throw regraDeNegocio(MSG_AJUSTE_MOTIVO);
    if (sentido !== 'acrescimo' && sentido !== 'reducao') throw regraDeNegocio(MSG_SENTIDO);
  }
  if (idValido(itemId) === null) throw regraDeNegocio(MSG_DADOS);

  return emTransacao(pool, async (cliente) => {
    const travados = await travarInsumos(cliente, organizationId, [itemId]);
    const magnitude = milesimosDaBase(quantidade, unidade, travados.get(itemId).unidade_base);

    let delta = magnitude;
    if (tipo === 'perda' || (tipo === 'ajuste' && sentido === 'reducao')) delta = -magnitude;

    const movimento = await registrarMovimento(cliente, organizationId, {
      itemTipo: 'insumo',
      itemId,
      tipo,
      deltaMilesimos: delta,
      motivo: motivoLimpo || null,
      criadoPor: usuarioId,
    });
    await registrarAtividade(cliente, organizationId, usuarioId, 'estoque_movimento', {
      item_id: itemId,
      tipo,
      movimento_id: movimento.id,
    });
    return movimento;
  });
}

async function registrarAtividade(cliente, organizationId, usuarioId, acao, detalhes) {
  await cliente.query(
    'INSERT INTO activity_logs (organization_id, user_id, acao, detalhes) VALUES ($1, $2, $3, $4::jsonb)',
    [organizationId, usuarioId, acao, JSON.stringify(detalhes)]
  );
}

/** Liga ou desliga o saldo negativo da loja (só o owner chega aqui, pela rota). */
async function definirPermiteNegativo(pool, organizationId, valor, usuarioId = null) {
  if (typeof valor !== 'boolean') throw regraDeNegocio(MSG_DADOS);
  return emTransacao(pool, async (cliente) => {
    const { rows } = await cliente.query(
      `INSERT INTO stock_settings (organization_id, permite_negativo)
       VALUES ($1, $2)
       ON CONFLICT (organization_id) DO UPDATE SET permite_negativo = EXCLUDED.permite_negativo
       RETURNING permite_negativo`,
      [organizationId, valor]
    );
    await registrarAtividade(cliente, organizationId, usuarioId, 'estoque_configuracao', { permite_negativo: valor });
    return { permite_negativo: rows[0].permite_negativo === true };
  });
}

// ---------------------------------------------------------------------------
// Consultas paginadas
// ---------------------------------------------------------------------------

/**
 * Saldos dos insumos ativos da loja, com paginação e alerta de estoque mínimo.
 * abaixo_do_minimo = saldo ESTRITAMENTE menor que o mínimo (saldo igual ao mínimo não alerta).
 */
async function saldos(pool, organizationId, filtros = {}) {
  const { q = null, abaixoDoMinimo = null, page = 1, limit = LIMITE_PADRAO } = filtros;
  const padraoBusca = q ? `%${escaparLike(q)}%` : null;

  const base = `
    WITH saldo AS (
      SELECT item_id, SUM(delta_milesimos) AS milesimos
        FROM stock_movements
       WHERE organization_id = $1 AND item_tipo = 'insumo'
       GROUP BY item_id
    ),
    lista AS (
      SELECT i.id, i.nome, i.unidade_base, i.estoque_minimo_base,
             COALESCE(s.milesimos, 0) AS milesimos,
             COALESCE(s.milesimos, 0) < i.estoque_minimo_base * 1000 AS abaixo_do_minimo
        FROM ingredients i
        LEFT JOIN saldo s ON s.item_id = i.id
       WHERE i.organization_id = $1 AND i.ativo
         AND ($2::text IS NULL OR i.nome ILIKE $2 ESCAPE '!')
    )
    SELECT * FROM lista
     WHERE ($3::boolean IS NULL OR abaixo_do_minimo = $3)`;

  const { rows: contagem } = await pool.query(
    `SELECT count(*)::int AS total FROM (${base}) AS filtrada`,
    [organizationId, padraoBusca, abaixoDoMinimo]
  );
  const { rows } = await pool.query(
    `${base} ORDER BY lower(nome), id LIMIT $4 OFFSET $5`,
    [organizationId, padraoBusca, abaixoDoMinimo, limit, (page - 1) * limit]
  );

  return {
    items: rows.map((linha) => ({
      id: Number(linha.id),
      nome: linha.nome,
      unidade_base: linha.unidade_base,
      saldo_base: comoNumero(BigInt(linha.milesimos)),
      estoque_minimo_base: comoNumero(milesimosDeTexto(linha.estoque_minimo_base)),
      abaixo_do_minimo: linha.abaixo_do_minimo === true,
    })),
    total: contagem[0].total,
    page,
    limit,
  };
}

/** Extrato (movimentos) da loja, do mais novo para o mais antigo. Filtro opcional por item. */
async function listarMovimentos(pool, organizationId, { itemId = null, page = 1, limit = LIMITE_PADRAO } = {}) {
  const { rows: contagem } = await pool.query(
    `SELECT count(*)::int AS total FROM stock_movements
      WHERE organization_id = $1 AND ($2::bigint IS NULL OR item_id = $2)`,
    [organizationId, itemId]
  );
  const { rows } = await pool.query(
    `SELECT ${COLUNAS_MOVIMENTO} FROM stock_movements
      WHERE organization_id = $1 AND ($2::bigint IS NULL OR item_id = $2)
      ORDER BY id DESC
      LIMIT $3 OFFSET $4`,
    [organizationId, itemId, limit, (page - 1) * limit]
  );
  return { items: rows.map(montarMovimento), total: contagem[0].total, page, limit };
}

module.exports = {
  // Conversões e validação (testadas direto)
  milesimosDeTexto,
  formatarMilesimos,
  milesimosDaBase,
  validarPaginacao,
  validarFiltrosSaldos,
  escaparLike,
  // Transação e travas
  emTransacao,
  travarInsumos,
  // Saldo e gravação
  saldoDe,
  registrarMovimento,
  baixarInsumos,
  estornarOrigem,
  // Manual e configuração
  registrarManual,
  definirPermiteNegativo,
  // Consultas
  saldos,
  listarMovimentos,
  // Constantes usadas pelas rotas
  MSG_DADOS,
  TIPOS,
  TIPOS_MANUAIS,
  TIPOS_BAIXA,
  LIMITE_TETO,
};
