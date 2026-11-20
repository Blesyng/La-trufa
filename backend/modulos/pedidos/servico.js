'use strict';
/**
 * Pedidos (B8a): criação, leitura e edição limitada. Sem Express: recebe o pool, o organizationId
 * (sempre vindo de escopo(req)) e os dados já lidos do corpo.
 *
 * O SERVIDOR calcula tudo. Preço do item = products.preco_centavos + preço das opções; custo =
 * custo exato da receita (servicos/custo, o ÚNICO cálculo de custo) + custo das opções, multiplicado
 * pela quantidade e arredondado UMA vez por item. Cliente nunca envia preço, custo, total ou subtotal:
 * esses campos são recusados com 400.
 *
 * Snapshot: nome, preço, custo e opções são gravados no pedido. Mudar produto, insumo ou receita
 * depois não altera o pedido. Itens são imutáveis (R-084); a edição só mexe em entrega, observações,
 * desconto e sinal, e só enquanto o pedido está 'recebido'.
 *
 * LGPD (R-083): o pedido guarda só customer_id e customer_address_id. O nome do cliente é lido na
 * hora da consulta. Nenhum dado pessoal vai para log nem para activity_logs.
 *
 * Dinheiro em centavos inteiros. Sinal calculado com BigInt e arredondado para cima (ceil).
 */
const motor = require('../../dominio/precificacao');
const racional = require('../../dominio/precificacao/racional');
const custo = require('../../servicos/custo');
const { regraDeNegocio } = require('../../utils/http');
const { idDoParametro } = require('../../middlewares/tenant');
const { precoParaCentavos } = require('../../utils/quantidade');
const { percentualValido } = require('../receitas/servico');

const CANAIS = Object.freeze(['balcao', 'loja', 'whatsapp', 'ifood', '99food', 'manual']);
const STATUS = Object.freeze(['recebido', 'sinal_pago', 'em_producao', 'pronto', 'entregue', 'cancelado']);
const TIPOS_ENTREGA = Object.freeze(['retirada', 'entrega']);

const CAMPOS_PEDIDO = Object.freeze([
  'customer_id', 'customer_address_id', 'canal', 'tipo_entrega', 'entrega_em',
  'observacoes', 'desconto', 'sinal_percentual', 'itens',
]);
const CAMPOS_ITEM = Object.freeze(['product_id', 'quantidade', 'opcoes']);
const CAMPOS_EDICAO = Object.freeze(['entrega_em', 'observacoes', 'desconto', 'sinal_percentual']);
// Campos de preço, custo, total e status: recusados com mensagem própria (nunca gravados).
const CAMPOS_DO_SERVIDOR = Object.freeze([
  'preco', 'preco_centavos', 'preco_unitario', 'preco_unitario_centavos', 'custo', 'custo_centavos',
  'custo_unitario', 'custo_unitario_centavos', 'custo_total', 'custo_total_centavos', 'total',
  'total_centavos', 'subtotal', 'subtotal_centavos', 'status', 'pago', 'pago_centavos',
  'sinal_exigido', 'sinal_exigido_centavos',
]);

const MAX_ITENS = 50;
const MAX_OPCOES_POR_ITEM = 4;
const MAX_OBSERVACOES = 1000;
const MAX_QUANTIDADE = 999;
const SINAL_MAXIMO = 100;
const MS_POR_HORA = 3600000;
const LIMITE_PADRAO = 20;
const LIMITE_TETO = 100;
const NOME_CLIENTE_REMOVIDO = 'Cliente removido';

// Ordenação só por esta lista fixa: a chave da entrada nunca chega ao SQL.
const ORDENACOES = Object.freeze({
  numero: 'o.numero',
  entrega: 'o.entrega_em',
  criado: 'o.created_at',
});

const MSG_DADOS = 'Dados inválidos';
const MSG_NAO_ENCONTRADO = 'Pedido não encontrado';
const MSG_CAMPO_NAO_PERMITIDO = 'Campo não permitido neste pedido.';
const MSG_CAMPO_DO_SERVIDOR = 'Preço, custo e total são calculados pelo servidor e não podem ser enviados.';
const MSG_ITENS = 'Itens inválidos: informe de 1 a 50 itens, cada um com produto e quantidade de 1 a 999.';
const MSG_PRODUTO = 'Produto inválido para o pedido.';
const MSG_OPCAO = 'Opção inválida para este produto.';
const MSG_OPCAO_GRUPO = 'Só uma opção por grupo em cada item.';
const MSG_CANAL = 'Canal inválido: use balcao, loja, whatsapp, ifood, 99food ou manual.';
const MSG_TIPO_ENTREGA = 'Tipo de entrega inválido: use retirada ou entrega.';
const MSG_CLIENTE = 'Cliente inválido para o pedido.';
const MSG_ENDERECO = 'Endereço inválido para este cliente.';
const MSG_ENTREGA_SEM_CLIENTE = 'Entrega exige cliente com endereço.';
const MSG_ENDERECO_NA_RETIRADA = 'Endereço só vale para entrega.';
const MSG_DATA = 'Data de entrega inválida.';
const MSG_DATA_PASSADO = 'A data de entrega não pode estar no passado.';
const MSG_ENCOMENDA_SEM_DATA = 'Encomenda exige data e hora de entrega.';
const MSG_ANTECEDENCIA = 'Prazo insuficiente para esta encomenda.';
const MSG_DESCONTO = 'Desconto inválido: informe em reais como texto, sem passar do subtotal.';
const MSG_SINAL = 'Sinal inválido: informe um percentual de 0 a 100.';
const MSG_OBSERVACOES = 'Observações inválidas: use texto de até 1000 caracteres.';
const MSG_PERMISSAO = 'Permissão insuficiente';
const MSG_SEM_CAMPOS = 'Nada para alterar.';
const MSG_EDICAO_BLOQUEADA = 'Pedido não pode mais ser alterado: só enquanto estiver recebido.';
const MSG_CALCULO = 'Não foi possível calcular o custo da receita: confira os insumos.';

// ---------------------------------------------------------------------------
// Validação e conversões puras
// ---------------------------------------------------------------------------

function objetoSimples(valor) {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return null;
  return valor;
}

/** Recusa campo fora da lista. Campo de preço/custo/total/status tem mensagem própria. */
function recusarCamposDesconhecidos(obj, permitidos) {
  for (const chave of Object.keys(obj)) {
    if (permitidos.includes(chave)) continue;
    throw regraDeNegocio(CAMPOS_DO_SERVIDOR.includes(chave) ? MSG_CAMPO_DO_SERVIDOR : MSG_CAMPO_NAO_PERMITIDO);
  }
}

function idOpcional(valor, mensagem) {
  if (valor === undefined || valor === null) return null;
  const id = idDoParametro(valor);
  if (id === null) throw regraDeNegocio(mensagem);
  return id;
}

function parseCanal(valor) {
  if (valor === undefined) return 'manual';
  if (typeof valor !== 'string' || !CANAIS.includes(valor)) throw regraDeNegocio(MSG_CANAL);
  return valor;
}

function parseTipoEntrega(valor) {
  if (typeof valor !== 'string' || !TIPOS_ENTREGA.includes(valor)) throw regraDeNegocio(MSG_TIPO_ENTREGA);
  return valor;
}

/** Data de entrega: null/ausente = sem data. Texto ISO. Passado = 400. */
function parseDataEntrega(valor, agora) {
  if (valor === undefined || valor === null) return null;
  if (typeof valor !== 'string') throw regraDeNegocio(MSG_DATA);
  const ms = Date.parse(valor);
  if (!Number.isFinite(ms)) throw regraDeNegocio(MSG_DATA);
  if (ms < agora.getTime()) throw regraDeNegocio(MSG_DATA_PASSADO);
  return new Date(ms);
}

function parseObservacoes(valor) {
  if (valor === undefined || valor === null) return null;
  if (typeof valor !== 'string') throw regraDeNegocio(MSG_OBSERVACOES);
  const texto = valor.trim();
  if (texto.length > MAX_OBSERVACOES) throw regraDeNegocio(MSG_OBSERVACOES);
  return texto === '' ? null : texto;
}

/** Desconto em REAIS como texto ('5,00'). Número JSON é recusado. Ausente ou null = 0. */
function parseDesconto(valor) {
  if (valor === undefined || valor === null) return 0;
  const centavos = typeof valor === 'string' ? precoParaCentavos(valor) : null;
  if (centavos === null) throw regraDeNegocio(MSG_DESCONTO);
  return centavos;
}

/** Percentual do sinal (0 a 100) como texto decimal. Ausente ou null = '0'. */
function parseSinal(valor) {
  if (valor === undefined || valor === null) return '0';
  const texto = percentualValido(valor, { maximo: SINAL_MAXIMO, casas: 2 });
  if (texto === null) throw regraDeNegocio(MSG_SINAL);
  return texto;
}

/**
 * Sinal exigido = ceil(total x percentual / 100), em inteiros (BigInt). Ex.: total 4140 e 30% = 1242.
 * O percentual entra como fração exata; o teto é feito só com inteiros.
 */
function sinalExigido(totalCentavos, sinalPercentual) {
  const percentual = racional.decimal(String(sinalPercentual));
  const numerador = BigInt(totalCentavos) * percentual.n;
  const denominador = percentual.d * 100n;
  return Number((numerador + denominador - 1n) / denominador);
}

function parseQuantidade(valor) {
  let n = NaN;
  if (typeof valor === 'number') n = valor;
  else if (typeof valor === 'string' && /^\d{1,3}$/.test(valor.trim())) n = Number(valor.trim());
  if (!Number.isSafeInteger(n) || n < 1 || n > MAX_QUANTIDADE) throw regraDeNegocio(MSG_ITENS);
  return n;
}

function parseOpcoes(valor) {
  if (valor === undefined || valor === null) return [];
  if (!Array.isArray(valor) || valor.length > MAX_OPCOES_POR_ITEM) throw regraDeNegocio(MSG_OPCAO);
  const ids = valor.map((v) => idDoParametro(v));
  if (ids.some((id) => id === null) || new Set(ids).size !== ids.length) throw regraDeNegocio(MSG_OPCAO);
  return ids;
}

/** Itens do pedido: lista de { productId, quantidade, opcaoIds }. Preço e custo nunca são lidos daqui. */
function parseItens(lista) {
  if (!Array.isArray(lista) || lista.length < 1 || lista.length > MAX_ITENS) throw regraDeNegocio(MSG_ITENS);
  return lista.map((bruto) => {
    const item = objetoSimples(bruto);
    if (!item) throw regraDeNegocio(MSG_ITENS);
    recusarCamposDesconhecidos(item, CAMPOS_ITEM);
    const productId = idDoParametro(item.product_id);
    if (productId === null) throw regraDeNegocio(MSG_ITENS);
    return {
      productId,
      quantidade: parseQuantidade(item.quantidade),
      opcaoIds: parseOpcoes(item.opcoes),
    };
  });
}

/** Regra de prazo: se houver encomenda, entrega exigida e no mínimo agora + maior antecedência. */
function exigirPrazo(itens, entregaEm, agora) {
  if (!itens.some((i) => i.tipo_venda === 'encomenda')) return;
  if (entregaEm === null) throw regraDeNegocio(MSG_ENCOMENDA_SEM_DATA);
  const maiorHoras = Math.max(0, ...itens.map((i) => Number(i.antecedencia_horas)));
  const minimo = new Date(agora.getTime() + maiorHoras * MS_POR_HORA);
  if (entregaEm.getTime() < minimo.getTime()) {
    const erro = regraDeNegocio(MSG_ANTECEDENCIA, 422);
    erro.corpo = { error: MSG_ANTECEDENCIA, entrega_minima: minimo.toISOString() };
    throw erro;
  }
}

/** Desconto é só de owner e manager. Qualquer outro papel (inclusive desconhecido) recebe 403. */
function exigirPapelDesconto(obj, papel) {
  if (obj.desconto === undefined) return;
  if (papel !== 'owner' && papel !== 'manager') throw regraDeNegocio(MSG_PERMISSAO, 403);
}

/** Desconto não pode passar do subtotal. */
function exigirDescontoAteSubtotal(desconto, subtotal) {
  if (desconto > subtotal) throw regraDeNegocio(MSG_DESCONTO);
}

// ---------------------------------------------------------------------------
// Cálculo da linha (pura, recebe o custo exato já resolvido)
// ---------------------------------------------------------------------------

/**
 * Valores de uma linha do pedido. `cu` é o custo unitário EXATO do produto (racional), ou null
 * quando o produto não tem custo conhecido (então o custo da linha é 0, marcado como desconhecido).
 */
function calcularLinha({ precoProduto, opcoes, quantidade, cu }) {
  const precoUnitario = precoProduto + opcoes.reduce((s, o) => s + o.preco_adicional_centavos, 0);
  const total = precoUnitario * quantidade;
  if (cu === null) {
    return { precoUnitario, total, custoUnitario: 0, custoTotal: 0, custoConhecido: false };
  }
  let cuItem = cu;
  for (const o of opcoes) {
    cuItem = racional.soma(cuItem, racional.inteiroCentavos(o.custo_adicional_centavos, 'Custo da opção'));
  }
  const custoTotal = racional.multiplica(cuItem, racional.criar(BigInt(quantidade)));
  return {
    precoUnitario,
    total,
    custoUnitario: motor.arredondarPreco(cuItem),
    custoTotal: motor.arredondarPreco(custoTotal),
    custoConhecido: true,
  };
}

// ---------------------------------------------------------------------------
// Erros com corpo próprio e transação
// ---------------------------------------------------------------------------

function erroComCorpo(mensagem, status, corpo) {
  const erro = regraDeNegocio(mensagem, status);
  erro.corpo = corpo;
  return erro;
}

/** Roda trabalho(cliente) numa transação: COMMIT se ok, ROLLBACK se lançar erro. */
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

async function registrarAtividade(cliente, { organizationId, usuarioId, acao, detalhes }) {
  await cliente.query(
    'INSERT INTO activity_logs (organization_id, user_id, acao, detalhes) VALUES ($1, $2, $3, $4::jsonb)',
    [organizationId, usuarioId, acao, JSON.stringify(detalhes)]
  );
}

// ---------------------------------------------------------------------------
// Validações que consultam o banco (sempre filtradas pela loja)
// ---------------------------------------------------------------------------

/** Cliente e endereço: mesma loja, cliente não anonimizado, endereço do próprio cliente. */
async function validarCliente(q, organizationId, { clienteId, enderecoId, tipoEntrega }) {
  if (tipoEntrega === 'entrega' && (clienteId === null || enderecoId === null)) {
    throw regraDeNegocio(MSG_ENTREGA_SEM_CLIENTE);
  }
  if (tipoEntrega === 'retirada' && enderecoId !== null) throw regraDeNegocio(MSG_ENDERECO_NA_RETIRADA);
  if (enderecoId !== null && clienteId === null) throw regraDeNegocio(MSG_ENDERECO);
  if (clienteId === null) return;

  const { rows } = await q.query(
    'SELECT id, anonimizado_em FROM customers WHERE id = $1 AND organization_id = $2',
    [clienteId, organizationId]
  );
  // Outra loja, inexistente e anonimizado recebem a mesma resposta.
  if (!rows[0] || rows[0].anonimizado_em !== null) throw regraDeNegocio(MSG_CLIENTE);

  if (enderecoId !== null) {
    const { rows: enderecos } = await q.query(
      'SELECT id FROM customer_addresses WHERE id = $1 AND customer_id = $2 AND organization_id = $3',
      [enderecoId, clienteId, organizationId]
    );
    if (!enderecos[0]) throw regraDeNegocio(MSG_ENDERECO);
  }
}

/** Produtos pedidos: precisam existir, ser desta loja e estar ativos. Mesma mensagem para todos os casos. */
async function carregarProdutos(q, organizationId, ids) {
  const { rows } = await q.query(
    `SELECT id, nome, preco_centavos, receita_id, custo_manual_centavos, tipo_venda, antecedencia_horas, ativo
       FROM products
      WHERE organization_id = $1 AND id = ANY($2::bigint[])`,
    [organizationId, [...new Set(ids)]]
  );
  const mapa = new Map(rows.map((linha) => [Number(linha.id), linha]));
  for (const id of ids) {
    const produto = mapa.get(id);
    if (!produto || !produto.ativo) throw regraDeNegocio(MSG_PRODUTO);
  }
  return mapa;
}

/** Opções pedidas: precisam ser desta loja e pertencer à receita do produto do item. */
async function carregarOpcoes(q, organizationId, pedidas) {
  const todas = [...new Set(pedidas.flatMap((p) => p.opcaoIds))];
  const mapa = new Map();
  if (todas.length > 0) {
    const { rows } = await q.query(
      `SELECT id, recipe_id, grupo, nome, preco_adicional_centavos, custo_adicional_centavos
         FROM recipe_options
        WHERE organization_id = $1 AND id = ANY($2::bigint[])`,
      [organizationId, todas]
    );
    for (const linha of rows) {
      mapa.set(Number(linha.id), {
        recipe_id: Number(linha.recipe_id),
        grupo: linha.grupo,
        nome: linha.nome,
        preco_adicional_centavos: Number(linha.preco_adicional_centavos),
        custo_adicional_centavos: Number(linha.custo_adicional_centavos),
      });
    }
  }
  return mapa;
}

/** Opções de um item, na ordem pedida, com as regras de receita e de grupo. */
function opcoesDoItem(item, produto, mapaOpcoes) {
  const escolhidas = item.opcaoIds.map((id) => {
    const opcao = mapaOpcoes.get(id);
    if (!opcao || produto.receita_id === null || opcao.recipe_id !== Number(produto.receita_id)) {
      throw regraDeNegocio(MSG_OPCAO);
    }
    return opcao;
  });
  const grupos = new Set(escolhidas.map((o) => o.grupo));
  if (grupos.size !== escolhidas.length) throw regraDeNegocio(MSG_OPCAO_GRUPO);
  return escolhidas;
}

/** Custo exato de cada produto (receita via servicos/custo, ou custo manual). null = desconhecido. */
async function custoDosProdutos(q, organizationId, produtos) {
  const receitaIds = [...produtos.values()].map((p) => p.receita_id).filter((id) => id !== null);
  const ctx = await custo.carregarContexto(q, organizationId, receitaIds);
  const cus = new Map();
  for (const [id, produto] of produtos) {
    if (produto.receita_id !== null) {
      const receita = ctx.receitas.get(Number(produto.receita_id));
      if (!receita) {
        cus.set(id, null);
      } else {
        const calculo = custo.calcularCustoReceita(receita, ctx.itens.get(Number(produto.receita_id)) ?? [], {
          mensagemErro: MSG_CALCULO,
        });
        cus.set(id, calculo.cuExato);
      }
    } else if (produto.custo_manual_centavos !== null) {
      cus.set(id, racional.inteiroCentavos(Number(produto.custo_manual_centavos), 'Custo manual'));
    } else {
      cus.set(id, null);
    }
  }
  return cus;
}

/** Próximo número da loja. O UPSERT trava a linha do contador até o fim da transação. */
async function proximoNumero(cliente, organizationId) {
  const { rows } = await cliente.query(
    `INSERT INTO order_counters (organization_id, ultimo) VALUES ($1, 1)
     ON CONFLICT (organization_id) DO UPDATE SET ultimo = order_counters.ultimo + 1
     RETURNING ultimo`,
    [organizationId]
  );
  return Number(rows[0].ultimo);
}

// ---------------------------------------------------------------------------
// Montagem da resposta (campos explícitos, sem SELECT * para o cliente)
// ---------------------------------------------------------------------------

function clienteDaLinha(linha) {
  if (linha.customer_id === null || linha.customer_id === undefined) return null;
  return {
    id: Number(linha.customer_id),
    nome: linha.cliente_anonimizado_em ? NOME_CLIENTE_REMOVIDO : linha.cliente_nome,
  };
}

const COLUNAS_PEDIDO_SQL = `o.id, o.numero, o.canal, o.status, o.tipo_entrega, o.entrega_em, o.observacoes,
  o.customer_id, o.customer_address_id, o.subtotal_centavos, o.desconto_centavos, o.total_centavos,
  o.sinal_percentual, o.sinal_exigido_centavos, o.pago_centavos, o.custo_total_centavos,
  o.cancelado_motivo, o.criado_por, o.created_at, o.updated_at,
  c.nome AS cliente_nome, c.anonimizado_em AS cliente_anonimizado_em`;

const JOIN_CLIENTE_SQL = `LEFT JOIN customers c ON c.id = o.customer_id AND c.organization_id = o.organization_id`;

/** Pedido completo: itens, opções, pagamentos (vazio nesta etapa) e histórico. Null se não for da loja. */
async function montarPedido(q, organizationId, id) {
  const { rows } = await q.query(
    `SELECT ${COLUNAS_PEDIDO_SQL} FROM orders o ${JOIN_CLIENTE_SQL}
      WHERE o.id = $1 AND o.organization_id = $2`,
    [id, organizationId]
  );
  if (!rows[0]) return null;
  const pedido = rows[0];

  const { rows: itens } = await q.query(
    `SELECT id, product_id, nome_produto, quantidade, preco_unitario_centavos, custo_unitario_centavos,
            custo_total_centavos, total_centavos, custo_conhecido
       FROM order_items WHERE organization_id = $1 AND order_id = $2 ORDER BY id`,
    [organizationId, id]
  );
  const idsItens = itens.map((i) => i.id);
  const { rows: opcoes } = idsItens.length === 0 ? { rows: [] } : await q.query(
    `SELECT order_item_id, grupo, nome, preco_adicional_centavos, custo_adicional_centavos
       FROM order_item_options WHERE organization_id = $1 AND order_item_id = ANY($2::bigint[]) ORDER BY id`,
    [organizationId, idsItens]
  );
  const { rows: pagamentos } = await q.query(
    `SELECT id, tipo, forma, valor_centavos, created_at
       FROM payments WHERE organization_id = $1 AND order_id = $2 ORDER BY id`,
    [organizationId, id]
  );
  const { rows: historico } = await q.query(
    `SELECT de, para, por, motivo, created_at
       FROM order_status_history WHERE organization_id = $1 AND order_id = $2 ORDER BY created_at, id`,
    [organizationId, id]
  );

  const total = Number(pedido.total_centavos);
  const pago = Number(pedido.pago_centavos);
  const custoTotal = Number(pedido.custo_total_centavos);
  const itensSaida = itens.map((i) => ({
    id: Number(i.id),
    product_id: i.product_id === null ? null : Number(i.product_id),
    nome_produto: i.nome_produto,
    quantidade: Number(i.quantidade),
    preco_unitario_centavos: Number(i.preco_unitario_centavos),
    custo_unitario_centavos: Number(i.custo_unitario_centavos),
    custo_total_centavos: Number(i.custo_total_centavos),
    total_centavos: Number(i.total_centavos),
    custo_conhecido: i.custo_conhecido,
    opcoes: opcoes
      .filter((o) => Number(o.order_item_id) === Number(i.id))
      .map((o) => ({
        grupo: o.grupo,
        nome: o.nome,
        preco_adicional_centavos: Number(o.preco_adicional_centavos),
        custo_adicional_centavos: Number(o.custo_adicional_centavos),
      })),
  }));

  return {
    id: Number(pedido.id),
    numero: Number(pedido.numero),
    canal: pedido.canal,
    status: pedido.status,
    tipo_entrega: pedido.tipo_entrega,
    entrega_em: pedido.entrega_em,
    observacoes: pedido.observacoes,
    cliente: clienteDaLinha(pedido),
    customer_address_id: pedido.customer_address_id === null ? null : Number(pedido.customer_address_id),
    subtotal_centavos: Number(pedido.subtotal_centavos),
    desconto_centavos: Number(pedido.desconto_centavos),
    total_centavos: total,
    sinal_percentual: Number(pedido.sinal_percentual),
    sinal_exigido_centavos: Number(pedido.sinal_exigido_centavos),
    pago_centavos: pago,
    saldo_centavos: total - pago,
    custo_total_centavos: custoTotal,
    lucro_centavos: total - custoTotal,
    custo_conhecido: itensSaida.every((i) => i.custo_conhecido),
    cancelado_motivo: pedido.cancelado_motivo,
    created_at: pedido.created_at,
    updated_at: pedido.updated_at,
    itens: itensSaida,
    pagamentos: pagamentos.map((p) => ({
      id: Number(p.id),
      tipo: p.tipo,
      forma: p.forma,
      valor_centavos: Number(p.valor_centavos),
      created_at: p.created_at,
    })),
    historico: historico.map((h) => ({
      de: h.de,
      para: h.para,
      por: h.por === null ? null : Number(h.por),
      motivo: h.motivo,
      created_at: h.created_at,
    })),
  };
}

// ---------------------------------------------------------------------------
// Casos de uso
// ---------------------------------------------------------------------------

/**
 * Cria o pedido numa ÚNICA transação: valida, calcula tudo no servidor, reserva o número da loja,
 * grava pedido, itens, opções e a primeira linha do histórico. Qualquer falha desfaz tudo.
 * `agora` existe para os testes de prazo; em produção é o relógio do servidor.
 */
async function criarPedido(pool, organizationId, corpo, { usuarioId = null, papel, agora = new Date() } = {}) {
  const obj = objetoSimples(corpo);
  if (!obj) throw regraDeNegocio(MSG_DADOS);
  recusarCamposDesconhecidos(obj, CAMPOS_PEDIDO);
  exigirPapelDesconto(obj, papel);

  const entrada = {
    clienteId: idOpcional(obj.customer_id, MSG_CLIENTE),
    enderecoId: idOpcional(obj.customer_address_id, MSG_ENDERECO),
    canal: parseCanal(obj.canal),
    tipoEntrega: parseTipoEntrega(obj.tipo_entrega),
    entregaEm: parseDataEntrega(obj.entrega_em, agora),
    observacoes: parseObservacoes(obj.observacoes),
    desconto: parseDesconto(obj.desconto),
    sinal: parseSinal(obj.sinal_percentual),
    itens: parseItens(obj.itens),
  };

  return emTransacao(pool, async (cliente) => {
    await validarCliente(cliente, organizationId, entrada);

    const produtos = await carregarProdutos(cliente, organizationId, entrada.itens.map((i) => i.productId));
    const mapaOpcoes = await carregarOpcoes(cliente, organizationId, entrada.itens);
    const cus = await custoDosProdutos(cliente, organizationId, produtos);

    const linhas = entrada.itens.map((item) => {
      const produto = produtos.get(item.productId);
      const opcoes = opcoesDoItem(item, produto, mapaOpcoes);
      const valores = calcularLinha({
        precoProduto: Number(produto.preco_centavos),
        opcoes,
        quantidade: item.quantidade,
        cu: cus.get(item.productId),
      });
      return { item, produto, opcoes, ...valores };
    });

    const subtotal = linhas.reduce((s, l) => s + l.total, 0);
    const custoTotal = linhas.reduce((s, l) => s + l.custoTotal, 0);
    exigirDescontoAteSubtotal(entrada.desconto, subtotal);
    const total = subtotal - entrada.desconto;
    const exigido = sinalExigido(total, entrada.sinal);
    exigirPrazo(linhas.map((l) => ({
      tipo_venda: l.produto.tipo_venda,
      antecedencia_horas: l.produto.antecedencia_horas,
    })), entrada.entregaEm, agora);

    const numero = await proximoNumero(cliente, organizationId);
    const { rows } = await cliente.query(
      `INSERT INTO orders
         (organization_id, numero, customer_id, customer_address_id, canal, status, tipo_entrega,
          entrega_em, observacoes, subtotal_centavos, desconto_centavos, total_centavos,
          sinal_percentual, sinal_exigido_centavos, pago_centavos, custo_total_centavos, criado_por)
       VALUES ($1, $2, $3, $4, $5, 'recebido', $6, $7, $8, $9, $10, $11, $12, $13, 0, $14, $15)
       RETURNING id`,
      [
        organizationId, numero, entrada.clienteId, entrada.enderecoId, entrada.canal, entrada.tipoEntrega,
        entrada.entregaEm, entrada.observacoes, subtotal, entrada.desconto, total, entrada.sinal,
        exigido, custoTotal, usuarioId,
      ]
    );
    const pedidoId = Number(rows[0].id);

    for (const l of linhas) {
      const { rows: itemRows } = await cliente.query(
        `INSERT INTO order_items
           (organization_id, order_id, product_id, nome_produto, quantidade, preco_unitario_centavos,
            custo_unitario_centavos, custo_total_centavos, total_centavos, custo_conhecido,
            tipo_venda, antecedencia_horas)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         RETURNING id`,
        [
          organizationId, pedidoId, l.item.productId, l.produto.nome, l.item.quantidade, l.precoUnitario,
          l.custoUnitario, l.custoTotal, l.total, l.custoConhecido,
          l.produto.tipo_venda, Number(l.produto.antecedencia_horas),
        ]
      );
      const itemId = Number(itemRows[0].id);
      for (const o of l.opcoes) {
        await cliente.query(
          `INSERT INTO order_item_options
             (organization_id, order_item_id, grupo, nome, preco_adicional_centavos, custo_adicional_centavos)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [organizationId, itemId, o.grupo, o.nome, o.preco_adicional_centavos, o.custo_adicional_centavos]
        );
      }
    }

    await cliente.query(
      `INSERT INTO order_status_history (organization_id, order_id, de, para, por, motivo)
       VALUES ($1, $2, NULL, 'recebido', $3, NULL)`,
      [organizationId, pedidoId, usuarioId]
    );
    await registrarAtividade(cliente, {
      organizationId,
      usuarioId,
      acao: 'pedido_criado',
      detalhes: { pedido_id: pedidoId, numero, total_centavos: total },
    });
    return montarPedido(cliente, organizationId, pedidoId);
  });
}

/** Lista paginada de pedidos da loja, com cliente lido na hora. */
function validarConsulta(query = {}) {
  const pagina = (valor, padrao, digitos, minimo) => {
    if (valor === undefined) return padrao;
    if (typeof valor !== 'string' || !new RegExp(`^\\d{1,${digitos}}$`).test(valor)) {
      throw regraDeNegocio('Parâmetro de paginação inválido.');
    }
    const n = Number(valor);
    if (n < minimo) throw regraDeNegocio('Parâmetro de paginação inválido.');
    return n;
  };
  const filtroLista = (valor, lista, mensagem) => {
    if (valor === undefined) return null;
    if (typeof valor !== 'string' || !lista.includes(valor)) throw regraDeNegocio(mensagem);
    return valor;
  };
  const data = (valor, mensagem) => {
    if (valor === undefined) return null;
    const ms = typeof valor === 'string' ? Date.parse(valor) : NaN;
    if (!Number.isFinite(ms)) throw regraDeNegocio(mensagem);
    return new Date(ms).toISOString();
  };

  let numero = null;
  if (query.q !== undefined) {
    if (typeof query.q !== 'string' || !/^\d{1,9}$/.test(query.q.trim())) throw regraDeNegocio('Busca inválida: informe o número do pedido.');
    numero = Number(query.q.trim());
  }
  let clienteId = null;
  if (query.customer_id !== undefined) {
    clienteId = idDoParametro(query.customer_id);
    if (clienteId === null) throw regraDeNegocio('Cliente inválido.');
  }
  const ordem = query.ordem === undefined ? 'numero' : query.ordem;
  if (typeof ordem !== 'string' || !Object.hasOwn(ORDENACOES, ordem)) throw regraDeNegocio('Ordenação inválida.');
  const direcao = query.direcao === undefined ? 'desc' : query.direcao;
  if (direcao !== 'asc' && direcao !== 'desc') throw regraDeNegocio('Direção inválida.');

  return {
    status: filtroLista(query.status, STATUS, 'Filtro de status inválido.'),
    canal: filtroLista(query.canal, CANAIS, 'Filtro de canal inválido.'),
    clienteId,
    entregaDe: data(query.entrega_de, 'Data inicial inválida.'),
    entregaAte: data(query.entrega_ate, 'Data final inválida.'),
    numero,
    page: pagina(query.page, 1, 6, 1),
    limit: Math.min(pagina(query.limit, LIMITE_PADRAO, 4, 1), LIMITE_TETO),
    ordem,
    direcao,
  };
}

async function listarPedidos(pool, organizationId, consulta) {
  const filtro = `o.organization_id = $1
    AND ($2::text IS NULL OR o.status = $2)
    AND ($3::text IS NULL OR o.canal = $3)
    AND ($4::bigint IS NULL OR o.customer_id = $4)
    AND ($5::timestamptz IS NULL OR o.entrega_em >= $5)
    AND ($6::timestamptz IS NULL OR o.entrega_em <= $6)
    AND ($7::integer IS NULL OR o.numero = $7)`;
  const parametros = [
    organizationId, consulta.status, consulta.canal, consulta.clienteId,
    consulta.entregaDe, consulta.entregaAte, consulta.numero,
  ];
  const { rows: contagem } = await pool.query(
    `SELECT count(*)::int AS total FROM orders o WHERE ${filtro}`,
    parametros
  );
  // ORDENACOES[ordem] vem de lista fixa; a direção é só asc/desc.
  const ordenacao = `${ORDENACOES[consulta.ordem]} ${consulta.direcao === 'asc' ? 'ASC' : 'DESC'} NULLS LAST, o.id DESC`;
  const { rows } = await pool.query(
    `SELECT o.id, o.numero, o.canal, o.status, o.tipo_entrega, o.entrega_em, o.customer_id,
            o.total_centavos, o.desconto_centavos, o.pago_centavos, o.created_at,
            c.nome AS cliente_nome, c.anonimizado_em AS cliente_anonimizado_em
       FROM orders o ${JOIN_CLIENTE_SQL}
      WHERE ${filtro}
      ORDER BY ${ordenacao}
      LIMIT $8 OFFSET $9`,
    [...parametros, consulta.limit, (consulta.page - 1) * consulta.limit]
  );
  return {
    items: rows.map((l) => ({
      id: Number(l.id),
      numero: Number(l.numero),
      canal: l.canal,
      status: l.status,
      tipo_entrega: l.tipo_entrega,
      entrega_em: l.entrega_em,
      cliente: clienteDaLinha(l),
      total_centavos: Number(l.total_centavos),
      desconto_centavos: Number(l.desconto_centavos),
      pago_centavos: Number(l.pago_centavos),
      saldo_centavos: Number(l.total_centavos) - Number(l.pago_centavos),
      created_at: l.created_at,
    })),
    total: contagem[0].total,
    page: consulta.page,
    limit: consulta.limit,
  };
}

async function buscarPedido(pool, organizationId, id) {
  return montarPedido(pool, organizationId, id);
}

/**
 * Edição limitada: entrega, observações, desconto e sinal. Só enquanto 'recebido' (senão 409).
 * Itens, preço, status e cliente não entram aqui: campo fora da lista é 400.
 * Trava a linha do pedido (FOR UPDATE) para que duas edições não se atropelem.
 */
async function atualizarPedido(pool, organizationId, id, corpo, { usuarioId = null, papel, agora = new Date() } = {}) {
  const obj = objetoSimples(corpo);
  if (!obj) throw regraDeNegocio(MSG_DADOS);
  recusarCamposDesconhecidos(obj, CAMPOS_EDICAO);
  const campos = CAMPOS_EDICAO.filter((c) => obj[c] !== undefined);
  if (campos.length === 0) throw regraDeNegocio(MSG_SEM_CAMPOS);
  exigirPapelDesconto(obj, papel);

  const mudanca = {
    temEntrega: obj.entrega_em !== undefined,
    entregaEm: obj.entrega_em !== undefined ? parseDataEntrega(obj.entrega_em, agora) : undefined,
    temObservacoes: obj.observacoes !== undefined,
    observacoes: obj.observacoes !== undefined ? parseObservacoes(obj.observacoes) : undefined,
    temDesconto: obj.desconto !== undefined,
    desconto: obj.desconto !== undefined ? parseDesconto(obj.desconto) : undefined,
    temSinal: obj.sinal_percentual !== undefined,
    sinal: obj.sinal_percentual !== undefined ? parseSinal(obj.sinal_percentual) : undefined,
  };

  return emTransacao(pool, async (cliente) => {
    const { rows } = await cliente.query(
      `SELECT id, status, subtotal_centavos, desconto_centavos, entrega_em, observacoes, sinal_percentual
         FROM orders WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
      [id, organizationId]
    );
    if (!rows[0]) throw regraDeNegocio(MSG_NAO_ENCONTRADO, 404);
    const atual = rows[0];
    if (atual.status !== 'recebido') throw regraDeNegocio(MSG_EDICAO_BLOQUEADA, 409);

    const { rows: itens } = await cliente.query(
      'SELECT tipo_venda, antecedencia_horas FROM order_items WHERE organization_id = $1 AND order_id = $2',
      [organizationId, id]
    );
    const subtotal = Number(atual.subtotal_centavos);
    const desconto = mudanca.temDesconto ? mudanca.desconto : Number(atual.desconto_centavos);
    exigirDescontoAteSubtotal(desconto, subtotal);
    const total = subtotal - desconto;
    const sinal = mudanca.temSinal ? mudanca.sinal : String(atual.sinal_percentual);
    const exigido = sinalExigido(total, sinal);

    const entregaEm = mudanca.temEntrega ? mudanca.entregaEm : atual.entrega_em;
    if (mudanca.temEntrega) exigirPrazo(itens, entregaEm, agora);

    await cliente.query(
      `UPDATE orders
          SET entrega_em = $3, observacoes = $4, desconto_centavos = $5, total_centavos = $6,
              sinal_percentual = $7, sinal_exigido_centavos = $8, updated_at = now()
        WHERE id = $1 AND organization_id = $2`,
      [
        id, organizationId, entregaEm,
        mudanca.temObservacoes ? mudanca.observacoes : atual.observacoes,
        desconto, total, sinal, exigido,
      ]
    );
    await registrarAtividade(cliente, {
      organizationId,
      usuarioId,
      acao: 'pedido_alterado',
      detalhes: { pedido_id: id, campos },
    });
    return montarPedido(cliente, organizationId, id);
  });
}

module.exports = {
  CANAIS,
  STATUS,
  MSG_DADOS,
  MSG_NAO_ENCONTRADO,
  // Puras (testadas direto)
  sinalExigido,
  calcularLinha,
  parseItens,
  parseDesconto,
  parseSinal,
  parseDataEntrega,
  exigirPrazo,
  validarConsulta,
  // Casos de uso
  criarPedido,
  listarPedidos,
  buscarPedido,
  atualizarPedido,
};
