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
const racional = require('../../dominio/precificacao/racional');
const custo = require('../../servicos/custo');
const { regraDeNegocio } = require('../../utils/http');
const { milesimosDeTexto, formatarMilesimos } = require('../../utils/quantidade');
const { diaValido } = require('../relatorios/calculo');
const { criarLote } = require('../lotes/servico');

const ITENS_SUPORTADOS = ['insumo', 'produto'];
const TIPOS = ['entrada', 'producao', 'venda', 'consumo', 'perda', 'ajuste', 'estorno'];
const TIPOS_MANUAIS = ['entrada', 'perda', 'ajuste'];
const TIPOS_MANUAIS_PRODUTO = ['producao', 'perda', 'ajuste'];
const TIPOS_BAIXA = ['consumo', 'venda'];
/** Sinal de cada tipo. Ajuste pode ir para cima ou para baixo. */
const SINAL = { entrada: 1, producao: 1, estorno: 1, venda: -1, consumo: -1, perda: -1, ajuste: 0 };

const ORIGEM_TIPO_PADRAO = /^[a-z_]{1,40}$/;
const TAMANHO_MAX_MOTIVO = 200;
const TAMANHO_MAX_BUSCA = 100;
const ITENS_MAX_BAIXA = 200;
const LIMITE_PADRAO = 20;
const LIMITE_TETO = 100;
const MAX_VALOR_FINANCEIRO = 100000000000;
const MAX_QUANTIDADE_PRODUTO = 100000;
const MAX_VALIDADE_DIAS = 3650;
const VALIDADE_PADRAO_DIAS = 45;
const MAX_ESTOQUE_MINIMO_PRODUTO = 100000;
// numeric(14,3) na unidade base: até 11 dígitos inteiros.
const LIMITE_MILESIMOS = 10n ** 14n - 1n;

const MSG_DADOS = 'Dados inválidos';
const MSG_ITEM_NAO_ENCONTRADO = 'Insumo não encontrado';
const MSG_PRODUTO_NAO_ENCONTRADO = 'Produto não encontrado';
const MSG_ITEM_TIPO = 'Tipo de item não suportado.';
const MSG_TIPO = 'Tipo de movimento inválido.';
const MSG_TIPO_MANUAL = 'Tipo de movimento não permitido por esta tela.';
const MSG_ESTOQUE_INSUFICIENTE = 'Estoque insuficiente para esta baixa.';
const MSG_UNIDADE_INVALIDA = 'Unidade inválida: use g, kg, ml, L ou un.';
const MSG_UNIDADE_INCOMPATIVEL = 'Unidade incompatível com o insumo: massa (g, kg), volume (ml, L) e contagem (un) não se misturam.';
const MSG_QUANTIDADE = 'Quantidade inválida: use número com até 3 casas decimais, por exemplo "1,5".';
const MSG_QUANTIDADE_POSITIVA = 'Quantidade deve ser maior que zero.';
const MSG_QUANTIDADE_CASAS = 'Quantidade com mais de 3 casas decimais na unidade base.';
const MSG_QUANTIDADE_PRODUTO = 'Quantidade inválida: informe um número inteiro de 1 a 100000.';
const MSG_MINIMO_PRODUTO = 'Estoque mínimo inválido: informe um número inteiro de 0 a 100000.';
const MSG_AJUSTE_MOTIVO = 'Ajuste exige motivo (de 1 a 200 caracteres).';
const MSG_MOTIVO_TAMANHO = 'Motivo inválido: use texto de até 200 caracteres.';
const MSG_SENTIDO = 'Ajuste exige o sentido: acrescimo ou reducao.';
const MSG_ORIGEM = 'Origem inválida.';
const MSG_ORIGEM_SEM_BAIXA = 'Esta origem não tem baixa de estoque.';
const MSG_ITENS = 'Informe ao menos um insumo para a baixa.';
const MSG_VALOR_FINANCEIRO_OBRIGATORIO = 'Informe o valor da compra para lançar no financeiro.';
const MSG_VALOR_FINANCEIRO_INVALIDO = 'Valor inválido: informe centavos inteiros maiores que zero.';
const MSG_DATA_COMPRA_INVALIDA = 'Data de compra inválida: use AAAA-MM-DD.';

const COLUNAS_MOVIMENTO = [
  'id', 'item_tipo', 'item_id', 'tipo', 'delta_milesimos', 'origem_tipo', 'origem_id',
  'estorna_id', 'motivo', 'criado_por', 'created_at',
].join(', ');

// ---------------------------------------------------------------------------
// Números: milésimos (BigInt) e texto
// ---------------------------------------------------------------------------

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
      `SELECT id, nome, tipo, unidade_base, tamanho_embalagem_base, preco_embalagem_centavos, estoque_minimo_base
         FROM ingredients WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
      [id, organizationId]
    );
    if (!rows[0]) throw regraDeNegocio(MSG_ITEM_NAO_ENCONTRADO, 404);
    travados.set(id, rows[0]);
  }
  return travados;
}

/**
 * Trava os produtos da loja, um a um, em ordem crescente de id (evita deadlock).
 * Produto de outra loja ou inexistente: 404, igual. Devolve Map id -> linha.
 */
async function travarProdutos(cliente, organizationId, ids) {
  const ordenados = [...new Set(ids)].sort((a, b) => a - b);
  const travados = new Map();
  for (const id of ordenados) {
    const { rows } = await cliente.query(
      `SELECT id, nome, receita_id, estoque_minimo, ativo
         FROM products WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
      [id, organizationId]
    );
    if (!rows[0]) throw regraDeNegocio(MSG_PRODUTO_NAO_ENCONTRADO, 404);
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
async function conferirSaldo(cliente, organizationId, itemId, deltaMilesimos, itemTipo = 'insumo') {
  const saldo = await saldoDe(cliente, organizationId, itemTipo, itemId);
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
        origem_tipo, origem_id, estorna_id, motivo, criado_por, fabricado_em, validade_em, minutos_producao)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::date, $11::date + $12::int, $13)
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
      dados.fabricadoEm ?? null,
      dados.validadeDias ?? null,
      dados.minutosProducao ?? null,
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

  if (itemTipo === 'produto') {
    await travarProdutos(cliente, organizationId, [itemId]);
  } else {
    await travarInsumos(cliente, organizationId, [itemId]);
  }
  if (deltaMilesimos < 0n) await conferirSaldo(cliente, organizationId, itemId, deltaMilesimos, itemTipo);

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

/** Já existe baixa desta origem e tipo de item na loja? Trava de idempotência (chamar com os itens travados). */
async function origemJaBaixada(cliente, organizationId, origemTipo, origemId, itemTipo = 'insumo') {
  const { rows } = await cliente.query(
    `SELECT 1 FROM stock_movements
      WHERE organization_id = $1 AND origem_tipo = $2 AND origem_id = $3
        AND tipo = ANY($4::text[]) AND item_tipo = $5
      LIMIT 1`,
    [organizationId, origemTipo, origemId, TIPOS_BAIXA, itemTipo]
  );
  return rows.length > 0;
}

/** Meio para cima, a 3 casas, de uma fração positiva. Devolve milésimos BigInt (um único arredondamento). */
function arredondarMilesimos(fracao) {
  return (2n * fracao.n * 1000n + fracao.d) / (2n * fracao.d);
}

/**
 * Calcula o consumo proporcional de insumos para `itensProducao`: [{ receitaId, quantidade }].
 * Ingredientes dividem pelo rendimento; embalagens (`tipo = 'embalagem'`) valem por unidade produzida.
 * Soma em frações exatas antes de arredondar uma única vez a 3 casas por (insumo, unidade).
 */
async function consumoDeReceita(q, organizationId, itensProducao) {
  const validos = itensProducao.filter(
    (it) => it && it.receitaId !== null && it.receitaId !== undefined && it.quantidade > 0
  );
  if (validos.length === 0) return [];

  const ctx = await custo.carregarContexto(q, organizationId, validos.map((it) => Number(it.receitaId)));
  const acumulado = new Map();
  for (const linha of validos) {
    const receitaId = Number(linha.receitaId);
    const receita = ctx.receitas.get(receitaId);
    if (!receita) continue;
    const rendimento = racional.decimal(String(receita.rendimento_unidades), 'Rendimento');
    for (const ri of ctx.itens.get(receitaId) ?? []) {
      const usada = racional.decimal(String(ri.quantidade), 'Quantidade da receita');
      const perda = racional.decimal(String(ri.perda_percentual), 'Perda');
      const fator = racional.soma(racional.criar(1n), racional.divide(perda, racional.criar(100n)));
      const bruta = racional.produto(usada, fator, racional.criar(BigInt(linha.quantidade)));
      // Embalagem é por unidade produzida (1 saquinho por dindin): não se divide pelo rendimento.
      const necessaria = ri.tipo === 'embalagem' ? bruta : racional.divide(bruta, rendimento);
      const chave = `${ri.ingredient_id}|${ri.unidade}`;
      const atual = acumulado.get(chave) ?? {
        insumoId: Number(ri.ingredient_id),
        unidade: ri.unidade,
        total: racional.criar(0n),
      };
      atual.total = racional.soma(atual.total, necessaria);
      acumulado.set(chave, atual);
    }
  }

  const grupos = [];
  for (const g of acumulado.values()) {
    const milesimos = arredondarMilesimos(g.total);
    if (milesimos === 0n) continue;
    grupos.push({ insumoId: g.insumoId, unidade: g.unidade, quantidade: formatarMilesimos(milesimos) });
  }
  return grupos;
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

  if (await origemJaBaixada(cliente, organizationId, origemTipo, origemId, 'insumo')) {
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
 * Baixa automática de produtos prontos (ex.: dindins no freezer) para uma origem (ex.: pedido).
 * Para cada produto com saldo pronto > 0, baixa `Math.min(saldoPronto, quantidade)` com tipo 'venda'.
 * Nunca bloqueia quando saldo <= 0. Idempotente por (origem_tipo, origem_id, item_tipo = 'produto').
 */
async function baixarProdutosProntos(cliente, organizationId, { origemTipo, origemId, itens, criadoPor = null } = {}) {
  validarOrigem(origemTipo, origemId);
  if (!Array.isArray(itens) || itens.length === 0) {
    return { repetido: false, baixados: new Map(), movimentos: [] };
  }

  const pedidasPorProduto = new Map();
  for (const item of itens) {
    const productId = item && typeof item === 'object' ? idValido(item.productId) : null;
    if (productId === null) throw regraDeNegocio(MSG_DADOS);
    if (!Number.isSafeInteger(item.quantidade) || item.quantidade <= 0) throw regraDeNegocio(MSG_DADOS);
    pedidasPorProduto.set(productId, (pedidasPorProduto.get(productId) ?? 0) + item.quantidade);
  }

  const idsOrdenados = [...pedidasPorProduto.keys()].sort((a, b) => a - b);
  await travarProdutos(cliente, organizationId, idsOrdenados);

  if (await origemJaBaixada(cliente, organizationId, origemTipo, origemId, 'produto')) {
    return { repetido: true, baixados: new Map(), movimentos: [] };
  }

  const baixados = new Map();
  const movimentos = [];
  for (const productId of idsOrdenados) {
    const qtdPedida = pedidasPorProduto.get(productId);
    const saldoMilesimos = await saldoDe(cliente, organizationId, 'produto', productId);
    const saldoPronto = Number(saldoMilesimos / 1000n);
    if (saldoPronto <= 0) {
      baixados.set(productId, 0);
      continue;
    }
    const qtdBaixar = Math.min(saldoPronto, qtdPedida);
    baixados.set(productId, qtdBaixar);
    movimentos.push(await inserirMovimento(cliente, organizationId, {
      itemTipo: 'produto',
      itemId: productId,
      tipo: 'venda',
      deltaMilesimos: -BigInt(qtdBaixar) * 1000n,
      origemTipo,
      origemId,
      estornaId: null,
      motivo: null,
      criadoPor,
    }));
  }
  return { repetido: false, baixados, movimentos };
}

/**
 * Estorno de uma origem: grava um movimento 'estorno' (positivo) para cada baixa ainda não
 * estornada (insumos e/ou produtos prontos). Estorno de origem que nunca baixou: 404. Repetir: { repetido: true }.
 */
async function estornarOrigem(cliente, organizationId, { origemTipo, origemId, criadoPor = null } = {}) {
  validarOrigem(origemTipo, origemId);

  const previstas = await listarBaixas(cliente, organizationId, origemTipo, origemId, false);
  if (previstas.length === 0) throw regraDeNegocio(MSG_ORIGEM_SEM_BAIXA, 404);

  // Ordem global de travas: produtos antes de insumos (evita deadlock com produção e baixa de pedidos).
  const produtoIds = previstas.filter((l) => l.item_tipo === 'produto').map((l) => Number(l.item_id));
  const insumoIds = previstas.filter((l) => l.item_tipo === 'insumo').map((l) => Number(l.item_id));
  if (produtoIds.length > 0) await travarProdutos(cliente, organizationId, produtoIds);
  if (insumoIds.length > 0) await travarInsumos(cliente, organizationId, insumoIds);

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
// Entrada manual (rotas), lançamento financeiro opcional e produtos prontos
// ---------------------------------------------------------------------------

function categoriaFinanceiraDoInsumo(tipoInsumo) {
  if (tipoInsumo === 'utensilio') return 'Utensílios';
  if (tipoInsumo === 'embalagem') return 'Embalagem';
  return 'Insumos';
}

function calcularValorCompraCentavos(insumo, magnitudeMilesimos, valorInformado) {
  if (valorInformado !== undefined && valorInformado !== null) {
    if (!Number.isSafeInteger(valorInformado) || valorInformado <= 0 || valorInformado > MAX_VALOR_FINANCEIRO) {
      throw regraDeNegocio(MSG_VALOR_FINANCEIRO_INVALIDO);
    }
    return valorInformado;
  }
  const tamanhoMilesimos = milesimosDeTexto(insumo.tamanho_embalagem_base);
  const precoEmbalagem = BigInt(insumo.preco_embalagem_centavos);
  if (tamanhoMilesimos <= 0n || precoEmbalagem <= 0n) {
    throw regraDeNegocio(MSG_VALOR_FINANCEIRO_OBRIGATORIO);
  }
  // Arredondamento meio para cima em BigInt (sem float).
  const valorBig = (2n * precoEmbalagem * magnitudeMilesimos + tamanhoMilesimos) / (2n * tamanhoMilesimos);
  if (valorBig <= 0n) throw regraDeNegocio(MSG_VALOR_FINANCEIRO_OBRIGATORIO);
  if (valorBig > BigInt(MAX_VALOR_FINANCEIRO)) throw regraDeNegocio(MSG_VALOR_FINANCEIRO_INVALIDO);
  return Number(valorBig);
}

/**
 * Movimento manual: entrada (+), perda (-) ou ajuste (sentido 'acrescimo' ou 'reducao', exige motivo).
 * A quantidade vem sempre positiva; o sinal sai do tipo e do sentido. Não aceita tipo de sistema.
 * Quando tipo === 'entrada' e registrar_financeiro === true, grava o gasto em gastos_extras na mesma transação.
 */
async function registrarManual(pool, organizationId, {
  itemId,
  tipo,
  quantidade,
  unidade,
  sentido,
  motivo,
  usuarioId = null,
  registrar_financeiro,
  registrarFinanceiro,
  valor_centavos,
  valorCentavos,
  data_compra,
  dataCompra,
}) {
  if (!TIPOS_MANUAIS.includes(tipo)) throw regraDeNegocio(MSG_TIPO_MANUAL);
  if (motivo !== undefined && motivo !== null && typeof motivo !== 'string') throw regraDeNegocio(MSG_MOTIVO_TAMANHO);
  const motivoLimpo = typeof motivo === 'string' ? motivo.trim() : '';
  if (motivoLimpo.length > TAMANHO_MAX_MOTIVO) throw regraDeNegocio(MSG_MOTIVO_TAMANHO);
  if (tipo === 'ajuste') {
    if (!motivoValido(motivoLimpo)) throw regraDeNegocio(MSG_AJUSTE_MOTIVO);
    if (sentido !== 'acrescimo' && sentido !== 'reducao') throw regraDeNegocio(MSG_SENTIDO);
  }
  if (idValido(itemId) === null) throw regraDeNegocio(MSG_DADOS);

  const flagFinanceiro = registrar_financeiro !== undefined ? registrar_financeiro : registrarFinanceiro;
  if (flagFinanceiro !== undefined && typeof flagFinanceiro !== 'boolean') {
    throw regraDeNegocio('Campo registrar_financeiro inválido.');
  }
  const lancarNoFinanceiro = tipo === 'entrada' && flagFinanceiro === true;
  const valorInformado = valor_centavos !== undefined ? valor_centavos : valorCentavos;
  const dataInformada = data_compra !== undefined ? data_compra : dataCompra;

  let dataCompraParam = null;
  if (lancarNoFinanceiro) {
    if (dataInformada !== undefined && dataInformada !== null) {
      if (typeof dataInformada !== 'string' || !diaValido(dataInformada)) {
        throw regraDeNegocio(MSG_DATA_COMPRA_INVALIDA);
      }
      dataCompraParam = dataInformada;
    }
    if (valorInformado !== undefined && valorInformado !== null) {
      if (!Number.isSafeInteger(valorInformado) || valorInformado <= 0 || valorInformado > MAX_VALOR_FINANCEIRO) {
        throw regraDeNegocio(MSG_VALOR_FINANCEIRO_INVALIDO);
      }
    }
  }

  return emTransacao(pool, async (cliente) => {
    const travados = await travarInsumos(cliente, organizationId, [itemId]);
    const insumo = travados.get(itemId);
    const magnitude = milesimosDaBase(quantidade, unidade, insumo.unidade_base);

    let valorFinal = null;
    if (lancarNoFinanceiro) {
      valorFinal = calcularValorCompraCentavos(insumo, magnitude, valorInformado);
    }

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

    let gastoRegistrado = null;
    if (lancarNoFinanceiro) {
      const categoria = categoriaFinanceiraDoInsumo(insumo.tipo);
      const descricao = `Reposição: ${insumo.nome}`.slice(0, 120).trim();
      const { rows } = await cliente.query(
        `INSERT INTO gastos_extras
           (organization_id, data, descricao, categoria, valor_centavos, criado_por, origem_tipo, origem_id)
         VALUES (
           $1,
           COALESCE($2::date, (now() AT TIME ZONE 'America/Sao_Paulo')::date),
           $3, $4, $5, $6, 'estoque_movimento', $7
         )
         RETURNING id, data::text AS data, descricao, categoria, valor_centavos, origem_tipo, origem_id`,
        [organizationId, dataCompraParam, descricao, categoria, valorFinal, usuarioId, movimento.id]
      );
      const g = rows[0];
      gastoRegistrado = {
        id: Number(g.id),
        data: g.data,
        descricao: g.descricao,
        categoria: g.categoria,
        valor_centavos: Number(g.valor_centavos),
        origem_tipo: g.origem_tipo,
        origem_id: Number(g.origem_id),
      };
    }

    const detalhesAtividade = {
      item_id: itemId,
      tipo,
      movimento_id: movimento.id,
    };
    if (gastoRegistrado) detalhesAtividade.gasto_id = gastoRegistrado.id;
    await registrarAtividade(cliente, organizationId, usuarioId, 'estoque_movimento', detalhesAtividade);

    return gastoRegistrado ? { ...movimento, gasto_registrado: gastoRegistrado } : movimento;
  });
}

/**
 * Movimento manual de produto pronto (ex.: dindin): 'producao' (+), 'perda' (-) ou 'ajuste' (sentido + motivo).
 * Produção aceita fabricadoEm ('AAAA-MM-DD') + validadeDias (os dois juntos).
 * gerarEtiquetas (só produção com validade) cria o lote (com um código por unidade, se a loja usa esse modo).
 * Se tipo === 'producao' e baixar_insumos === true e o produto tem receita, deduz os insumos na mesma transação.
 */
async function registrarMovimentoProduto(pool, organizationId, {
  productId,
  product_id,
  tipo,
  quantidade,
  sentido,
  motivo,
  baixarInsumos: baixarInsumosFlag,
  baixar_insumos,
  fabricadoEm = null,
  validadeDias = null,
  gerarEtiquetas = false,
  minutosProducao = null,
  usuarioId = null,
} = {}) {
  const prodId = productId !== undefined ? productId : product_id;
  if (idValido(prodId) === null) throw regraDeNegocio(MSG_DADOS);
  if (!TIPOS_MANUAIS_PRODUTO.includes(tipo)) throw regraDeNegocio(MSG_TIPO_MANUAL);
  if (!Number.isSafeInteger(quantidade) || quantidade <= 0 || quantidade > MAX_QUANTIDADE_PRODUTO) {
    throw regraDeNegocio(MSG_QUANTIDADE_PRODUTO);
  }
  if (motivo !== undefined && motivo !== null && typeof motivo !== 'string') throw regraDeNegocio(MSG_MOTIVO_TAMANHO);
  const motivoLimpo = typeof motivo === 'string' ? motivo.trim() : '';
  if (motivoLimpo.length > TAMANHO_MAX_MOTIVO) throw regraDeNegocio(MSG_MOTIVO_TAMANHO);
  if (tipo === 'ajuste') {
    if (!motivoValido(motivoLimpo)) throw regraDeNegocio(MSG_AJUSTE_MOTIVO);
    if (sentido !== 'acrescimo' && sentido !== 'reducao') throw regraDeNegocio(MSG_SENTIDO);
  }
  const flagBaixar = baixar_insumos !== undefined ? baixar_insumos : baixarInsumosFlag;
  if (flagBaixar !== undefined && typeof flagBaixar !== 'boolean') {
    throw regraDeNegocio('Campo baixar_insumos inválido.');
  }
  const temValidade = fabricadoEm !== null || validadeDias !== null;
  if (temValidade) {
    if (tipo !== 'producao') throw regraDeNegocio('Data de produção e validade só valem para produção.');
    if (typeof fabricadoEm !== 'string' || !diaValido(fabricadoEm) || fabricadoEm < '2000-01-01') {
      throw regraDeNegocio('Data de produção inválida.');
    }
    if (!Number.isSafeInteger(validadeDias) || validadeDias < 1 || validadeDias > MAX_VALIDADE_DIAS) {
      throw regraDeNegocio('Validade inválida: informe os dias de 1 a 3650.');
    }
    const { rows } = await pool.query("SELECT $1::date > (now() AT TIME ZONE 'America/Sao_Paulo')::date AS futura", [fabricadoEm]);
    if (rows[0].futura) throw regraDeNegocio('A data de produção não pode ser no futuro.');
  }
  if (minutosProducao !== null && (tipo !== 'producao' || !Number.isSafeInteger(minutosProducao) || minutosProducao < 1 || minutosProducao > 6000)) {
    throw regraDeNegocio('Tempo de produção inválido: informe de 1 minuto a 100 horas, só em produção.');
  }
  if (typeof gerarEtiquetas !== 'boolean') throw regraDeNegocio('Campo gerar_etiquetas inválido.');
  if (gerarEtiquetas && !temValidade) {
    throw regraDeNegocio('Para gerar etiquetas, informe a data de produção e a validade.');
  }
  const deveBaixarInsumos = tipo === 'producao' && flagBaixar === true;

  return emTransacao(pool, async (cliente) => {
    const travados = await travarProdutos(cliente, organizationId, [prodId]);
    const produto = travados.get(prodId);

    const magnitude = BigInt(quantidade) * 1000n;
    let delta = magnitude;
    if (tipo === 'perda' || (tipo === 'ajuste' && sentido === 'reducao')) delta = -magnitude;

    if (delta < 0n) await conferirSaldo(cliente, organizationId, prodId, delta, 'produto');

    const movimento = await inserirMovimento(cliente, organizationId, {
      itemTipo: 'produto',
      itemId: prodId,
      tipo,
      deltaMilesimos: delta,
      origemTipo: null,
      origemId: null,
      estornaId: null,
      motivo: motivoLimpo || null,
      criadoPor: usuarioId,
      fabricadoEm,
      validadeDias,
      minutosProducao,
    });

    if (deveBaixarInsumos && produto.receita_id !== null) {
      const grupos = await consumoDeReceita(cliente, organizationId, [
        { receitaId: Number(produto.receita_id), quantidade },
      ]);
      if (grupos.length > 0) {
        await baixarInsumos(cliente, organizationId, {
          origemTipo: 'producao_produto',
          origemId: movimento.id,
          itens: grupos,
          criadoPor: usuarioId,
          tipo: 'consumo',
        });
      }
    }

    const saldoMilesimos = await saldoDe(cliente, organizationId, 'produto', prodId);
    const saldoUnidades = Number(saldoMilesimos / 1000n);

    await registrarAtividade(cliente, organizationId, usuarioId, 'estoque_produto_movimento', {
      product_id: prodId,
      tipo,
      quantidade,
      movimento_id: movimento.id,
      baixar_insumos: deveBaixarInsumos,
    });

    const lote = gerarEtiquetas
      ? await criarLote(cliente, organizationId, {
        movimentoId: movimento.id, produto: { ...produto, id: prodId }, quantidade, fabricadoEm, validadeDias, usuarioId,
      })
      : null;

    return { movimento, saldo_unidades: saldoUnidades, ...(lote ? { lote } : {}) };
  });
}

/** Atualiza o estoque mínimo de um produto da loja (inteiro de 0 a 100000). Outra loja ou inexistente: 404. */
async function atualizarMinimoProduto(pool, organizationId, productId, estoqueMinimo, usuarioId = null) {
  if (idValido(productId) === null) throw regraDeNegocio(MSG_DADOS);
  if (!Number.isSafeInteger(estoqueMinimo) || estoqueMinimo < 0 || estoqueMinimo > MAX_ESTOQUE_MINIMO_PRODUTO) {
    throw regraDeNegocio(MSG_MINIMO_PRODUTO);
  }
  return emTransacao(pool, async (cliente) => {
    const { rows } = await cliente.query(
      `UPDATE products
          SET estoque_minimo = $3, updated_at = now()
        WHERE organization_id = $1 AND id = $2
        RETURNING id, estoque_minimo`,
      [organizationId, productId, estoqueMinimo]
    );
    if (!rows[0]) throw regraDeNegocio(MSG_PRODUTO_NAO_ENCONTRADO, 404);
    await registrarAtividade(cliente, organizationId, usuarioId, 'estoque_produto_minimo', {
      product_id: productId,
      estoque_minimo: estoqueMinimo,
    });
    return {
      id: Number(rows[0].id),
      estoque_minimo: Number(rows[0].estoque_minimo),
    };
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

/**
 * Reparte o saldo do freezer entre as produções com validade, supondo que sai primeiro o que vence
 * primeiro. `producoes` vem da validade mais distante para a mais próxima; o que sobra do saldo
 * (produção antiga ou ajuste, sem data) não aparece. Devolve o que vence primeiro no começo.
 */
function lotesNoFreezer(saldoUnidades, producoes) {
  let resta = saldoUnidades;
  const lotes = [];
  for (const p of producoes) {
    if (resta <= 0) break;
    const quantidade = Math.min(resta, p.quantidade);
    resta -= quantidade;
    const anterior = lotes[0];
    if (anterior && anterior.validade_em === p.validade_em && anterior.fabricado_em === p.fabricado_em) anterior.quantidade += quantidade;
    else lotes.unshift({ quantidade, fabricado_em: p.fabricado_em, validade_em: p.validade_em });
  }
  return lotes;
}

/** Lista todos os produtos ativos da loja com saldo pronto em unidades inteiras e alerta de estoque baixo. */
async function listarProdutosProntos(pool, organizationId) {
  const { rows } = await pool.query(
    `WITH saldo AS (
       SELECT item_id, SUM(delta_milesimos) AS milesimos
         FROM stock_movements
        WHERE organization_id = $1 AND item_tipo = 'produto'
        GROUP BY item_id
     )
     SELECT p.id, p.nome,
            CASE WHEN p.categoria IS NOT NULL AND p.categoria <> 'Outros'
                 THEN p.categoria
                 ELSE COALESCE(r.categoria, p.categoria)
            END AS categoria,
            p.preco_centavos, p.preco_99food_centavos, p.foto, p.receita_id, p.estoque_minimo, r.validade_dias,
            (r.horas * 60 + r.minutos) / NULLIF(r.rendimento_unidades, 0) AS minutos_unidade,
            COALESCE(s.milesimos, 0)::text AS milesimos
       FROM products p
       LEFT JOIN recipes r ON r.id = p.receita_id AND r.organization_id = p.organization_id
       LEFT JOIN saldo s ON s.item_id = p.id
      WHERE p.organization_id = $1 AND p.ativo = true
      ORDER BY lower(p.nome), p.id`,
    [organizationId]
  );
  const { rows: comValidade } = await pool.query(
    // O movimento é imutável: a data corrigida depois fica no lote e vale mais.
    `SELECT m.item_id, (m.delta_milesimos / 1000)::int AS quantidade,
            to_char(m.fab, 'YYYY-MM-DD') AS fabricado_em, to_char(m.val, 'YYYY-MM-DD') AS validade_em
       FROM (SELECT sm.id, sm.item_id, sm.delta_milesimos,
                    COALESCE(l.fabricado_em, sm.fabricado_em) AS fab, COALESCE(l.validade_em, sm.validade_em) AS val
               FROM stock_movements sm
               LEFT JOIN lotes_producao l ON l.movimento_id = sm.id AND l.organization_id = sm.organization_id
              WHERE sm.organization_id = $1 AND sm.item_tipo = 'produto' AND sm.delta_milesimos > 0
                AND sm.tipo IN ('producao', 'ajuste')) m
      WHERE m.val IS NOT NULL
      ORDER BY m.val DESC, m.fab DESC, m.id DESC`,
    [organizationId]
  );
  const producoes = new Map();
  for (const l of comValidade) {
    const id = Number(l.item_id);
    if (!producoes.has(id)) producoes.set(id, []);
    producoes.get(id).push(l);
  }
  const items = rows.map((linha) => {
    const estoqueMinimo = Number(linha.estoque_minimo);
    const saldoUnidades = Number(BigInt(linha.milesimos) / 1000n);
    return {
      minutos_unidade: linha.minutos_unidade === null ? null : Number(linha.minutos_unidade),
      id: Number(linha.id),
      nome: linha.nome,
      categoria: linha.categoria,
      preco_centavos: Number(linha.preco_centavos),
      preco_99food_centavos: linha.preco_99food_centavos === null ? null : Number(linha.preco_99food_centavos),
      foto: linha.foto ?? null,
      recipe_id: linha.receita_id === null ? null : Number(linha.receita_id),
      estoque_minimo: estoqueMinimo,
      saldo_unidades: saldoUnidades,
      estoque_baixo: estoqueMinimo > 0 && saldoUnidades <= estoqueMinimo,
      validade_dias: linha.validade_dias == null ? VALIDADE_PADRAO_DIAS : Number(linha.validade_dias),
      lotes: lotesNoFreezer(saldoUnidades, producoes.get(Number(linha.id)) ?? []),
    };
  });
  return { items, total: items.length };
}

/** Extrato (movimentos) da loja, do mais novo para o mais antigo. Filtros opcionais por item e tipo de item. */
async function listarMovimentos(pool, organizationId, { itemId = null, itemTipo = null, page = 1, limit = LIMITE_PADRAO } = {}) {
  if (itemTipo !== null) validarItemTipo(itemTipo);
  const { rows: contagem } = await pool.query(
    `SELECT count(*)::int AS total FROM stock_movements
      WHERE organization_id = $1
        AND ($2::bigint IS NULL OR item_id = $2)
        AND ($3::text IS NULL OR item_tipo = $3)`,
    [organizationId, itemId, itemTipo]
  );
  const { rows } = await pool.query(
    `SELECT ${COLUNAS_MOVIMENTO} FROM stock_movements
      WHERE organization_id = $1
        AND ($2::bigint IS NULL OR item_id = $2)
        AND ($3::text IS NULL OR item_tipo = $3)
      ORDER BY id DESC
      LIMIT $4 OFFSET $5`,
    [organizationId, itemId, itemTipo, limit, (page - 1) * limit]
  );
  return { items: rows.map(montarMovimento), total: contagem[0].total, page, limit };
}

module.exports = {
  // Conversões e validação (testadas direto)
  milesimosDeTexto,
  formatarMilesimos,
  milesimosDaBase,
  arredondarMilesimos,
  validarPaginacao,
  validarFiltrosSaldos,
  escaparLike,
  // Transação e travas
  emTransacao,
  travarInsumos,
  travarProdutos,
  // Saldo e gravação
  saldoDe,
  consumoDeReceita,
  registrarMovimento,
  baixarInsumos,
  baixarProdutosProntos,
  estornarOrigem,
  // Manual, produtos prontos e configuração
  registrarManual,
  registrarMovimentoProduto,
  atualizarMinimoProduto,
  permiteNegativo,
  definirPermiteNegativo,
  // Consultas
  saldos,
  listarProdutosProntos,
  listarMovimentos,
  // Constantes usadas pelas rotas
  MSG_DADOS,
  TIPOS,
  TIPOS_MANUAIS,
  TIPOS_MANUAIS_PRODUTO,
  TIPOS_BAIXA,
  LIMITE_TETO,
};
