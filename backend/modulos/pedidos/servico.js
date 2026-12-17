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
 *
 * B8b (pagamentos, estados e estoque): toda escrita trava o pedido com SELECT ... FOR UPDATE, na
 * mesma transação. O pago líquido é SEMPRE somado a partir da tabela payments (nunca por incremento).
 * A baixa de insumos acontece na mesma transação da entrada em 'em_producao' (R-030); o estorno
 * acontece uma vez no cancelamento (R-031, origem = id do pedido).
 */
const motor = require('../../dominio/precificacao');
const racional = require('../../dominio/precificacao/racional');
const custo = require('../../servicos/custo');
const { regraDeNegocio } = require('../../utils/http');
const { idDoParametro } = require('../../middlewares/tenant');
const { precoParaCentavos, formatarMilesimos } = require('../../utils/quantidade');
const { percentualValido } = require('../receitas/servico');
const estoque = require('../estoque/servico');

const CANAIS = Object.freeze(['balcao', 'loja', 'whatsapp', 'ifood', '99food', 'manual']);
const STATUS = Object.freeze(['recebido', 'sinal_pago', 'em_producao', 'pronto', 'entregue', 'cancelado']);
const TIPOS_ENTREGA = Object.freeze(['retirada', 'entrega']);

const CAMPOS_PEDIDO = Object.freeze([
  'customer_id', 'customer_address_id', 'canal', 'tipo_entrega', 'entrega_em',
  'observacoes', 'desconto', 'sinal_percentual', 'itens', 'codigo_externo', 'cupom_99',
]);
// preco_praticado: preço por unidade realmente cobrado (texto em reais), ex.: o preço da 99Food.
const CAMPOS_ITEM = Object.freeze(['product_id', 'quantidade', 'opcoes', 'preco_praticado']);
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
const MAX_PRECO_PRATICADO = 1000000; // R$ 10 mil por unidade
const MSG_PRECO_PRATICADO = 'Preço praticado inválido: informe em reais como texto (ex.: "6,50"), só em vendas de balcão, WhatsApp, 99Food, iFood ou manual.';
const MSG_CODIGO_EXTERNO = 'Número do pedido externo inválido: use texto de até 60 caracteres.';
const MAX_CODIGO_EXTERNO = 60;
const MSG_CUPOM_99 = 'Cupom da 99 inválido: informe em reais como texto, sem passar do total, só em vendas da 99Food.';
const MSG_OBSERVACOES = 'Observações inválidas: use texto de até 1000 caracteres.';
const MSG_PERMISSAO = 'Permissão insuficiente';
const MSG_SEM_CAMPOS = 'Nada para alterar.';
const MSG_EDICAO_BLOQUEADA = 'Pedido não pode mais ser alterado: só enquanto estiver recebido.';
const MSG_CALCULO = 'Não foi possível calcular o custo da receita: confira os insumos.';

// B8b: pagamentos, estados, cancelamento e estoque.
const TIPOS_PAGAMENTO = Object.freeze(['sinal', 'saldo', 'reembolso']);
const FORMAS_PAGAMENTO = Object.freeze(['pix', 'dinheiro', 'cartao', 'transferencia', 'outro']);
const CAMPOS_PAGAMENTO = Object.freeze(['tipo', 'forma', 'valor', 'chave_idempotencia']);
const CAMPOS_STATUS = Object.freeze(['para', 'motivo']);
const CAMPOS_CANCELAR = Object.freeze(['motivo']);
const CHAVE_MIN = 8;
const CHAVE_MAX = 80;
const MOTIVO_CANCELAMENTO_MIN = 3;
const MOTIVO_MAX = 300;
const ORIGEM_PEDIDO = 'pedido';
// Campos que só owner e manager veem (R-085). Staff recebe a resposta sem essas chaves.
const CAMPOS_CUSTO_PEDIDO = Object.freeze(['custo_total_centavos', 'lucro_centavos', 'custo_conhecido']);
const CAMPOS_CUSTO_ITEM = Object.freeze(['custo_unitario_centavos', 'custo_total_centavos', 'custo_conhecido']);
const CAMPOS_CUSTO_OPCAO = Object.freeze(['custo_adicional_centavos']);
const MSG_VENDA_SEM_VALOR = 'O total da venda precisa ser maior que zero.';
// Transições permitidas. Cancelar não está aqui: tem rota própria. Final = sem saída.
const TRANSICOES = Object.freeze({
  recebido: Object.freeze(['sinal_pago', 'em_producao']),
  sinal_pago: Object.freeze(['em_producao']),
  em_producao: Object.freeze(['pronto']),
  pronto: Object.freeze(['entregue']),
  entregue: Object.freeze([]),
  cancelado: Object.freeze([]),
});
const ESTADOS_FINAIS = Object.freeze(['entregue', 'cancelado']);
const ROTULOS = Object.freeze({
  recebido: 'recebido',
  sinal_pago: 'sinal pago',
  em_producao: 'em produção',
  pronto: 'pronto',
  entregue: 'entregue',
  cancelado: 'cancelado',
});
const MSG_TIPO_PAGAMENTO = 'Tipo de pagamento inválido: use sinal, saldo ou reembolso.';
const MSG_FORMA_PAGAMENTO = 'Forma de pagamento inválida: use pix, dinheiro, cartao, transferencia ou outro.';
const MSG_VALOR = 'Valor inválido: informe em reais, como texto e maior que zero (ex.: "12,50").';
const MSG_CHAVE = 'Chave de idempotência obrigatória: texto de 8 a 80 caracteres.';
const MSG_CHAVE_CONFLITO = 'Chave de idempotência já usada com outros dados.';
const MSG_PAGAMENTO_CANCELADO = 'Pedido cancelado só aceita reembolso.';
const MSG_EXCESSO_SALDO = 'Valor maior que o saldo';
const MSG_EXCESSO_PAGO = 'Valor maior que o pago';
const MSG_STATUS = 'Status inválido.';
const MSG_MOTIVO_STATUS = 'Motivo inválido: use texto de até 300 caracteres.';
const MSG_MOTIVO_CANCELAMENTO = 'Motivo do cancelamento: texto de 3 a 300 caracteres.';
const MSG_USE_CANCELAMENTO = 'Para cancelar o pedido, use a opção de cancelamento.';
const MSG_PEDIDO_FINAL = 'Pedido finalizado não pode mudar de status.';
const MSG_SINAL_PENDENTE = 'Sinal pendente';
const MSG_PAGAMENTO_PENDENTE = 'Pagamento pendente';
const MSG_ESTOQUE_FALTA = 'Estoque insuficiente para produzir:';
const MSG_TRANSICAO = (de, para) => `Não é possível mudar de "${ROTULOS[de]}" para "${ROTULOS[para]}".`;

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

/** Nº do pedido no app de origem (ex.: 99Food). Ausente/vazio = null. */
function parseCodigoExterno(valor) {
  if (valor === undefined || valor === null) return null;
  if (typeof valor !== 'string') throw regraDeNegocio(MSG_CODIGO_EXTERNO);
  const texto = valor.trim();
  if (texto.length > MAX_CODIGO_EXTERNO) throw regraDeNegocio(MSG_CODIGO_EXTERNO);
  return texto === '' ? null : texto;
}

/** Cupom que a loja bancou neste pedido da 99 (reais, texto). Ausente = null (não informado); '0,00' = sem cupom. */
function parseCupom99(valor, canal) {
  if (valor === undefined || valor === null) return null;
  const centavos = typeof valor === 'string' ? precoParaCentavos(valor) : null;
  if (centavos === null || canal !== '99food') throw regraDeNegocio(MSG_CUPOM_99);
  return centavos;
}

/** Taxas em vigor agora, no formato de relatorios/calculo.js. Sem configuração: null (o relatório estima). */
function fotoDasTaxas(config) {
  if (!config) return null;
  return {
    taxaPagamentoBp: config.taxaPagamentoBp, entregaPropriaCentavos: config.entregaPropriaCentavos,
    valorHoraCentavos: config.valorHoraCentavos, comissao99Bp: config.comissao99Bp,
    pagamento99Bp: config.taxaPagamentoOnline99Bp, fixa99Centavos: config.taxaFixa99Centavos, cupom99Bp: config.cupom99Bp,
  };
}

/** Preço por unidade cobrado de fato (reais, texto). Ausente/null = usa o preço do produto. */
function parsePrecoPraticado(valor) {
  if (valor === undefined || valor === null) return null;
  const centavos = typeof valor === 'string' ? precoParaCentavos(valor) : null;
  if (centavos === null || !Number.isSafeInteger(centavos) || centavos < 1 || centavos > MAX_PRECO_PRATICADO) {
    throw regraDeNegocio(MSG_PRECO_PRATICADO);
  }
  return centavos;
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
      precoPraticado: parsePrecoPraticado(item.preco_praticado),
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

/** Preço praticado (preço diferente do cadastro) é só de owner e manager, como o desconto. */
function exigirPapelPrecoPraticado(obj, papel) {
  if (!Array.isArray(obj.itens)) return;
  const usa = obj.itens.some((i) => i && typeof i === 'object' && i.preco_praticado !== undefined && i.preco_praticado !== null);
  if (usa && papel !== 'owner' && papel !== 'manager') throw regraDeNegocio(MSG_PERMISSAO, 403);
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
async function validarCliente(q, organizationId, { clienteId, enderecoId, tipoEntrega }, { exigeEndereco = true } = {}) {
  if (exigeEndereco && tipoEntrega === 'entrega' && (clienteId === null || enderecoId === null)) {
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
    `SELECT id, nome, preco_centavos, preco_99food_centavos, receita_id, custo_manual_centavos, tipo_venda, antecedencia_horas, ativo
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

/** Preço de cadastro do produto no canal: a 99Food usa o preço próprio quando existe; o resto, o preço da tabela. */
function precoDoCanal(produto, canal) {
  const preco99 = Number(produto.preco_99food_centavos ?? 0);
  return canal === '99food' && preco99 > 0 ? preco99 : Number(produto.preco_centavos);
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

/**
 * Custo exato de cada produto (receita via servicos/custo, ou custo manual). null = desconhecido.
 * `partes(id, quantidade)` separa embalagem, mão de obra, indireto e minutos (zero sem receita).
 */
async function custoDosProdutos(q, organizationId, produtos) {
  const receitaIds = [...produtos.values()].map((p) => p.receita_id).filter((id) => id !== null);
  const ctx = await custo.carregarContexto(q, organizationId, receitaIds);
  const cus = new Map();
  const calculos = new Map();
  for (const [id, produto] of produtos) {
    if (produto.receita_id !== null) {
      const receita = ctx.receitas.get(Number(produto.receita_id));
      if (!receita) {
        cus.set(id, null);
      } else {
        const calculo = custo.calcularCustoReceita(receita, ctx.itens.get(Number(produto.receita_id)) ?? [], {
          mensagemErro: MSG_CALCULO,
          config: ctx.config,
        });
        cus.set(id, calculo.cuExato);
        calculos.set(id, { calculo, receita });
      }
    } else if (produto.custo_manual_centavos !== null) {
      cus.set(id, racional.inteiroCentavos(Number(produto.custo_manual_centavos), 'Custo manual'));
    } else {
      cus.set(id, null);
    }
  }
  const partes = (id, quantidade) => {
    const c = calculos.get(id);
    return c
      ? custo.partesDoCusto(c.calculo, c.receita, quantidade)
      : { embalagemCentavos: 0, maoObraCentavos: 0, indiretoCentavos: 0, minutos: 0 };
  };
  return { cus, partes, taxas: fotoDasTaxas(ctx.config) };
}

/** Centavos inteiros como texto em reais ('1350' vira '13.50'), o formato que o pagamento aceita. */
function formatarCentavos(centavos) {
  return `${Math.trunc(centavos / 100)}.${String(centavos % 100).padStart(2, '0')}`;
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
  o.cancelado_motivo, o.codigo_externo, o.criado_por, o.created_at, o.updated_at,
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
       FROM order_status_history WHERE organization_id = $1 AND order_id = $2 ORDER BY id`,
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
    codigo_externo: pedido.codigo_externo,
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
 * Cria o pedido dentro da transação de quem chama (criarPedido ou registrarVendaRapida): valida,
 * calcula tudo no servidor, reserva o número da loja, grava pedido, itens, opções e a primeira linha do histórico. Qualquer falha desfaz tudo.
 * `agora` existe para os testes de prazo; em produção é o relógio do servidor.
 */
async function criarPedidoNaTransacao(cliente, organizationId, corpo, { usuarioId = null, papel, agora = new Date(), exigeEndereco = true } = {}) {
  const obj = objetoSimples(corpo);
  if (!obj) throw regraDeNegocio(MSG_DADOS);
  recusarCamposDesconhecidos(obj, CAMPOS_PEDIDO);
  exigirPapelDesconto(obj, papel);
  exigirPapelPrecoPraticado(obj, papel);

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
    codigoExterno: parseCodigoExterno(obj.codigo_externo),
  };
  const cupom99 = parseCupom99(obj.cupom_99, entrada.canal);
  // A loja pública nunca define preço: o preço praticado é de venda lançada pela dona.
  if (entrada.canal === 'loja' && entrada.itens.some((i) => i.precoPraticado !== null)) {
    throw regraDeNegocio(MSG_PRECO_PRATICADO);
  }

  await validarCliente(cliente, organizationId, entrada, { exigeEndereco });

  const produtos = await carregarProdutos(cliente, organizationId, entrada.itens.map((i) => i.productId));
  const mapaOpcoes = await carregarOpcoes(cliente, organizationId, entrada.itens);
  const { cus, partes, taxas } = await custoDosProdutos(cliente, organizationId, produtos);

  const linhas = entrada.itens.map((item) => {
    const produto = produtos.get(item.productId);
    const opcoes = opcoesDoItem(item, produto, mapaOpcoes);
    const valores = calcularLinha({
      precoProduto: item.precoPraticado ?? precoDoCanal(produto, entrada.canal),
      opcoes,
      quantidade: item.quantidade,
      cu: cus.get(item.productId),
    });
    const precoTabela = precoDoCanal(produto, entrada.canal) + opcoes.reduce((s, o) => s + o.preco_adicional_centavos, 0);
    return { item, produto, opcoes, precoTabela, partes: partes(item.productId, item.quantidade), ...valores };
  });

  const subtotal = linhas.reduce((s, l) => s + l.total, 0);
  const custoTotal = linhas.reduce((s, l) => s + l.custoTotal, 0);
  exigirDescontoAteSubtotal(entrada.desconto, subtotal);
  const total = subtotal - entrada.desconto;
  if (cupom99 !== null && cupom99 > total) throw regraDeNegocio(MSG_CUPOM_99);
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
        sinal_percentual, sinal_exigido_centavos, pago_centavos, custo_total_centavos, criado_por,
        codigo_externo, taxas_venda, cupom_99_centavos)
     VALUES ($1, $2, $3, $4, $5, 'recebido', $6, $7, $8, $9, $10, $11, $12, $13, 0, $14, $15, $16, $17::jsonb, $18)
     RETURNING id`,
    [
      organizationId, numero, entrada.clienteId, entrada.enderecoId, entrada.canal, entrada.tipoEntrega,
      entrada.entregaEm, entrada.observacoes, subtotal, entrada.desconto, total, entrada.sinal,
      exigido, custoTotal, usuarioId, entrada.codigoExterno, taxas === null ? null : JSON.stringify(taxas), cupom99,
    ]
  );
  const pedidoId = Number(rows[0].id);

  for (const l of linhas) {
    const { rows: itemRows } = await cliente.query(
      `INSERT INTO order_items
         (organization_id, order_id, product_id, nome_produto, quantidade, preco_unitario_centavos,
          custo_unitario_centavos, custo_total_centavos, total_centavos, custo_conhecido,
          tipo_venda, antecedencia_horas, preco_tabela_centavos, embalagem_centavos, mao_obra_centavos,
          indireto_centavos, minutos_trabalho)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
       RETURNING id`,
      [
        organizationId, pedidoId, l.item.productId, l.produto.nome, l.item.quantidade, l.precoUnitario,
        l.custoUnitario, l.custoTotal, l.total, l.custoConhecido,
        l.produto.tipo_venda, Number(l.produto.antecedencia_horas), l.precoTabela, l.partes.embalagemCentavos,
        l.partes.maoObraCentavos, l.partes.indiretoCentavos, l.partes.minutos,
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
    detalhes: {
      pedido_id: pedidoId, numero, total_centavos: total,
      ...(linhas.some((l) => l.item.precoPraticado !== null) ? {
        precos_praticados: linhas.filter((l) => l.item.precoPraticado !== null).map((l) => ({
          product_id: l.item.productId,
          preco_cadastro_centavos: precoDoCanal(l.produto, entrada.canal),
          preco_praticado_centavos: l.item.precoPraticado,
          diferenca_centavos: l.item.precoPraticado - precoDoCanal(l.produto, entrada.canal),
        })),
      } : {}),
    },
  });
  return montarVisivel(cliente, organizationId, pedidoId, papel);
}

/** Cria o pedido na própria transação (rota POST /api/pedidos). */
async function criarPedido(pool, organizationId, corpo, opcoes = {}) {
  return emTransacao(pool, (cliente) => criarPedidoNaTransacao(cliente, organizationId, corpo, opcoes));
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
  // status aceita um valor ou vários separados por vírgula (ex.: entregue,cancelado).
  const statusLista = (valor) => {
    if (valor === undefined) return null;
    if (typeof valor !== 'string') throw regraDeNegocio('Filtro de status inválido.');
    const partes = [...new Set(valor.split(','))];
    if (!partes.every((s) => STATUS.includes(s))) throw regraDeNegocio('Filtro de status inválido.');
    return partes;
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
    status: statusLista(query.status),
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
    AND ($2::text[] IS NULL OR o.status = ANY($2::text[]))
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
            o.total_centavos, o.desconto_centavos, o.pago_centavos, o.sinal_exigido_centavos, o.codigo_externo, o.created_at,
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
      sinal_exigido_centavos: Number(l.sinal_exigido_centavos),
      codigo_externo: l.codigo_externo,
      saldo_centavos: Number(l.total_centavos) - Number(l.pago_centavos),
      created_at: l.created_at,
    })),
    total: contagem[0].total,
    page: consulta.page,
    limit: consulta.limit,
  };
}

async function buscarPedido(pool, organizationId, id, { papel } = {}) {
  const pedido = await montarPedido(pool, organizationId, id);
  return pedido && aplicarVisibilidade(pedido, ehGestao(papel));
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
    return montarVisivel(cliente, organizationId, id, papel);
  });
}

// ---------------------------------------------------------------------------
// B8b: visibilidade de custo (R-085)
// ---------------------------------------------------------------------------

/** Custo e lucro só para owner e manager. Staff e papel desconhecido não recebem nenhum campo de custo. */
function ehGestao(papel) {
  return papel === 'owner' || papel === 'manager';
}

/**
 * Remove os campos de custo (pedido e itens/opções) quando quem pede não é gestão. Remove a CHAVE,
 * não põe null: o campo não existe na resposta de staff.
 */
function aplicarVisibilidade(pedido, verCusto) {
  if (verCusto) return pedido;
  return {
    ...semCampos(pedido, CAMPOS_CUSTO_PEDIDO),
    itens: pedido.itens.map((item) => ({
      ...semCampos(item, CAMPOS_CUSTO_ITEM),
      opcoes: item.opcoes.map((opcao) => semCampos(opcao, CAMPOS_CUSTO_OPCAO)),
    })),
  };
}

function semCampos(objeto, campos) {
  const copia = { ...objeto };
  for (const campo of campos) delete copia[campo];
  return copia;
}

/** Pedido já na forma de resposta para o papel de quem pediu. */
async function montarVisivel(q, organizationId, id, papel) {
  return aplicarVisibilidade(await montarPedido(q, organizationId, id), ehGestao(papel));
}

// ---------------------------------------------------------------------------
// B8b: trava, pago líquido e gravação comum
// ---------------------------------------------------------------------------

/** Pedido da loja travado até o fim da transação (FOR UPDATE). Outra loja ou inexistente: 404. */
async function travarPedido(q, organizationId, id) {
  const { rows } = await q.query(
    `SELECT id, status, total_centavos, sinal_exigido_centavos
       FROM orders WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
    [id, organizationId]
  );
  if (!rows[0]) throw regraDeNegocio(MSG_NAO_ENCONTRADO, 404);
  return {
    id: Number(rows[0].id),
    status: rows[0].status,
    total: Number(rows[0].total_centavos),
    sinal_exigido: Number(rows[0].sinal_exigido_centavos),
  };
}

/** Pago líquido = soma de sinal e saldo, menos a soma de reembolsos. Sempre somado do banco. */
async function somaPagamentos(q, organizationId, pedidoId) {
  const { rows } = await q.query(
    `SELECT COALESCE(SUM(CASE WHEN tipo = 'reembolso' THEN -valor_centavos ELSE valor_centavos END), 0)::text AS pago
       FROM payments WHERE organization_id = $1 AND order_id = $2`,
    [organizationId, pedidoId]
  );
  return Number(rows[0].pago);
}

async function gravarPago(q, organizationId, pedidoId, pago) {
  await q.query(
    'UPDATE orders SET pago_centavos = $3, updated_at = now() WHERE id = $1 AND organization_id = $2',
    [pedidoId, organizationId, pago]
  );
}

/** Uma única escrita de mudança de status: pedido, histórico e log. Chamar com o pedido travado. */
async function registrarTransicao(q, { organizationId, pedidoId, de, para, usuarioId, motivo, acao = 'pedido_status' }) {
  await q.query('UPDATE orders SET status = $3, updated_at = now() WHERE id = $1 AND organization_id = $2', [
    pedidoId, organizationId, para,
  ]);
  await q.query(
    `INSERT INTO order_status_history (organization_id, order_id, de, para, por, motivo)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [organizationId, pedidoId, de, para, usuarioId, motivo]
  );
  await registrarAtividade(q, {
    organizationId,
    usuarioId,
    acao,
    detalhes: { pedido_id: pedidoId, de, para },
  });
}

/** Texto opcional: ausente ou vazio = null. Passa do limite = 400. */
function parseTextoOpcional(valor) {
  if (valor === undefined || valor === null) return null;
  if (typeof valor !== 'string' || valor.trim().length > MOTIVO_MAX) throw regraDeNegocio(MSG_MOTIVO_STATUS);
  const texto = valor.trim();
  return texto === '' ? null : texto;
}

/** Campo fora da lista é 400 (nunca gravado). Usado em pagamento, status e cancelamento. */
function recusarCamposNaoListados(obj, permitidos) {
  for (const chave of Object.keys(obj)) {
    if (!permitidos.includes(chave)) throw regraDeNegocio(MSG_CAMPO_NAO_PERMITIDO);
  }
}

// ---------------------------------------------------------------------------
// B8b: pagamentos
// ---------------------------------------------------------------------------

/**
 * Corpo do pagamento: tipo, forma, valor (texto em reais) e chave de idempotência. Número JSON no
 * valor é 400 (precoParaCentavos só aceita texto). Valor precisa ser maior que zero.
 */
function parsePagamento(corpo) {
  const obj = objetoSimples(corpo);
  if (!obj) throw regraDeNegocio(MSG_DADOS);
  recusarCamposNaoListados(obj, CAMPOS_PAGAMENTO);
  if (!TIPOS_PAGAMENTO.includes(obj.tipo)) throw regraDeNegocio(MSG_TIPO_PAGAMENTO);
  if (!FORMAS_PAGAMENTO.includes(obj.forma)) throw regraDeNegocio(MSG_FORMA_PAGAMENTO);
  if (typeof obj.valor !== 'string') throw regraDeNegocio(MSG_VALOR);
  const valor = precoParaCentavos(obj.valor);
  if (valor === null || valor <= 0) throw regraDeNegocio(MSG_VALOR);
  const chave = obj.chave_idempotencia;
  if (typeof chave !== 'string' || chave.length < CHAVE_MIN || chave.length > CHAVE_MAX) {
    throw regraDeNegocio(MSG_CHAVE);
  }
  return { tipo: obj.tipo, forma: obj.forma, valor, chave };
}

function formatarPagamento(linha) {
  return {
    id: Number(linha.id),
    tipo: linha.tipo,
    forma: linha.forma,
    valor_centavos: Number(linha.valor_centavos),
    created_at: linha.created_at,
  };
}

/**
 * Registra um pagamento (sinal, saldo ou reembolso) numa única transação com o pedido travado.
 * Idempotência: a mesma chave com os mesmos dados devolve { repetido: true } sem gravar; com dados
 * diferentes, 409. Ao atingir o sinal exigido, um pedido 'recebido' passa sozinho para 'sinal_pago'.
 */
async function registrarPagamentoNaTransacao(cliente, organizationId, pedidoId, corpo, { usuarioId = null, papel } = {}) {
  const entrada = parsePagamento(corpo);
  if (entrada.tipo === 'reembolso' && !ehGestao(papel)) throw regraDeNegocio(MSG_PERMISSAO, 403);

  const pedido = await travarPedido(cliente, organizationId, pedidoId);

  const { rows: mesmaChave } = await cliente.query(
    `SELECT id, order_id, tipo, forma, valor_centavos, created_at
       FROM payments WHERE organization_id = $1 AND chave_idempotencia = $2`,
    [organizationId, entrada.chave]
  );
  if (mesmaChave[0]) {
    const existente = mesmaChave[0];
    const mesmosDados = Number(existente.order_id) === pedidoId
      && existente.tipo === entrada.tipo
      && existente.forma === entrada.forma
      && Number(existente.valor_centavos) === entrada.valor;
    if (!mesmosDados) throw regraDeNegocio(MSG_CHAVE_CONFLITO, 409);
    return { repetido: true, pagamento: formatarPagamento(existente) };
  }

  if (pedido.status === 'cancelado' && entrada.tipo !== 'reembolso') {
    throw regraDeNegocio(MSG_PAGAMENTO_CANCELADO, 409);
  }
  const pagoAntes = await somaPagamentos(cliente, organizationId, pedidoId);
  const ehReembolso = entrada.tipo === 'reembolso';
  if (ehReembolso && entrada.valor > pagoAntes) throw regraDeNegocio(MSG_EXCESSO_PAGO, 409);
  if (!ehReembolso && pagoAntes + entrada.valor > pedido.total) throw regraDeNegocio(MSG_EXCESSO_SALDO, 409);

  let linha;
  try {
    const { rows } = await cliente.query(
      `INSERT INTO payments
         (organization_id, order_id, tipo, forma, valor_centavos, chave_idempotencia, registrado_por)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, tipo, forma, valor_centavos, created_at`,
      [organizationId, pedidoId, entrada.tipo, entrada.forma, entrada.valor, entrada.chave, usuarioId]
    );
    linha = rows[0];
  } catch (erro) {
    // Dois pedidos diferentes com a mesma chave na mesma loja: a trava única decide.
    if (erro.code === '23505') throw regraDeNegocio(MSG_CHAVE_CONFLITO, 409);
    throw erro;
  }

  const pagoDepois = pagoAntes + (ehReembolso ? -entrada.valor : entrada.valor);
  await gravarPago(cliente, organizationId, pedidoId, pagoDepois);
  await registrarAtividade(cliente, {
    organizationId,
    usuarioId,
    acao: 'pagamento_registrado',
    detalhes: { pedido_id: pedidoId, tipo: entrada.tipo, forma: entrada.forma, valor_centavos: entrada.valor },
  });

  if (pedido.status === 'recebido' && pedido.sinal_exigido > 0 && pagoDepois >= pedido.sinal_exigido) {
    await registrarTransicao(cliente, {
      organizationId,
      pedidoId,
      de: 'recebido',
      para: 'sinal_pago',
      usuarioId,
      motivo: 'Sinal atingido pelo pagamento',
    });
  }

  return {
    repetido: false,
    pagamento: formatarPagamento(linha),
    pedido: await montarVisivel(cliente, organizationId, pedidoId, papel),
  };
}

/** Registra o pagamento na própria transação (rota POST /:id/pagamentos). */
async function registrarPagamento(pool, organizationId, pedidoId, corpo, opcoes = {}) {
  return emTransacao(pool, (cliente) => registrarPagamentoNaTransacao(cliente, organizationId, pedidoId, corpo, opcoes));
}

// ---------------------------------------------------------------------------
// B8b: baixa de estoque (R-030 e R-031) e baixa automática de produtos prontos
// ---------------------------------------------------------------------------

const { arredondarMilesimos } = estoque;

/** Falta em milésimos como texto para a mensagem ('60', '0,5'). */
function formatarFalta(milesimos) {
  return Number(formatarMilesimos(milesimos)).toLocaleString('pt-BR', { maximumFractionDigits: 3 });
}

/** Itens do pedido vinculados a produtos da loja (com receita_id opcional). */
async function itensDeProdutoDoPedido(q, organizationId, pedidoId) {
  const { rows } = await q.query(
    `SELECT oi.product_id, oi.quantidade, p.receita_id
       FROM order_items oi
       JOIN products p ON p.id = oi.product_id AND p.organization_id = oi.organization_id
      WHERE oi.organization_id = $1 AND oi.order_id = $2 AND oi.product_id IS NOT NULL
      ORDER BY oi.id`,
    [organizationId, pedidoId]
  );
  return rows.map((r) => ({
    productId: Number(r.product_id),
    quantidade: Number(r.quantidade),
    receitaId: r.receita_id === null ? null : Number(r.receita_id),
  }));
}

/**
 * Baixa automática do estoque de produtos prontos (item_tipo = 'produto', tipo = 'venda').
 * Nunca bloqueia quando o produto tem saldo 0; idempotente por pedido.
 */
async function baixarProdutosProntosDoPedido(cliente, organizationId, pedidoId, usuarioId, linhasProdutos) {
  const linhas = linhasProdutos ?? await itensDeProdutoDoPedido(cliente, organizationId, pedidoId);
  if (linhas.length === 0) return new Map();
  const resultado = await estoque.baixarProdutosProntos(cliente, organizationId, {
    origemTipo: ORIGEM_PEDIDO,
    origemId: pedidoId,
    itens: linhas.map((l) => ({ productId: l.productId, quantidade: l.quantidade })),
    criadoPor: usuarioId,
  });
  return resultado.baixados;
}

/** O pedido já passou por 'em_producao' no histórico? Evita nova baixa no 'entregue'. */
async function jaEntrouEmProducao(q, organizationId, pedidoId) {
  const { rows } = await q.query(
    `SELECT 1 FROM order_status_history
      WHERE organization_id = $1 AND order_id = $2 AND para = 'em_producao'
      LIMIT 1`,
    [organizationId, pedidoId]
  );
  return rows.length > 0;
}

/** Há baixa desta origem ainda sem estorno? (Pedido que nunca produziu não tem baixa.) */
async function temBaixaDoPedido(q, organizationId, pedidoId) {
  const { rows } = await q.query(
    `SELECT 1 FROM stock_movements
      WHERE organization_id = $1 AND origem_tipo = $2 AND origem_id = $3 AND tipo IN ('consumo', 'venda')
      LIMIT 1`,
    [organizationId, ORIGEM_PEDIDO, pedidoId]
  );
  return rows.length > 0;
}

/**
 * Baixa o estoque do pedido na transação do status 'em_producao':
 * 1) Para cada produto com saldo pronto em stock_movements (item_tipo = 'produto') > 0, baixa
 *    Math.min(saldoPronto, quantidade) como 'venda' (sem bloquear se saldo === 0).
 * 2) Para o restante que ainda precisa ser produzido (quantidade - baixadoPronto) de produtos com
 *    receita, baixa os insumos proporcionalmente. Se faltar insumo, 409 listando pelo nome
 *    (desfazendo toda a transação). Produto sem receita não baixa insumos.
 */
async function darBaixaDeEstoque(cliente, organizationId, pedidoId, usuarioId) {
  const linhasProdutos = await itensDeProdutoDoPedido(cliente, organizationId, pedidoId);
  if (linhasProdutos.length === 0) return;

  const baixadosPorProduto = await baixarProdutosProntosDoPedido(
    cliente, organizationId, pedidoId, usuarioId, linhasProdutos
  );

  const porProduto = new Map();
  for (const l of linhasProdutos) {
    if (l.receitaId === null) continue;
    const atual = porProduto.get(l.productId) ?? { receitaId: l.receitaId, quantidade: 0 };
    atual.quantidade += l.quantidade;
    porProduto.set(l.productId, atual);
  }

  const itensParaProduzir = [];
  for (const [productId, info] of porProduto) {
    const baixadoPronto = baixadosPorProduto.get(productId) ?? 0;
    const restante = info.quantidade - baixadoPronto;
    if (restante > 0) {
      itensParaProduzir.push({ receitaId: info.receitaId, quantidade: restante });
    }
  }

  const grupos = await estoque.consumoDeReceita(cliente, organizationId, itensParaProduzir);
  if (grupos.length === 0) return;

  const travados = await estoque.travarInsumos(cliente, organizationId, grupos.map((g) => g.insumoId));
  const itens = grupos.map((g) => {
    const insumo = travados.get(g.insumoId);
    return {
      insumoId: g.insumoId,
      unidade: g.unidade,
      quantidade: g.quantidade,
      base: estoque.milesimosDaBase(g.quantidade, g.unidade, insumo.unidade_base),
    };
  });

  const necessarioPorInsumo = new Map();
  for (const it of itens) {
    necessarioPorInsumo.set(it.insumoId, (necessarioPorInsumo.get(it.insumoId) ?? 0n) + it.base);
  }
  const faltas = [];
  for (const [insumoId, necessario] of necessarioPorInsumo) {
    const saldo = await estoque.saldoDe(cliente, organizationId, 'insumo', insumoId);
    if (saldo < necessario) {
      const insumo = travados.get(insumoId);
      faltas.push(`${insumo.nome} (faltam ${formatarFalta(necessario - saldo)} ${insumo.unidade_base})`);
    }
  }
  if (faltas.length > 0) {
    const { rows } = await cliente.query(
      'SELECT permite_negativo FROM stock_settings WHERE organization_id = $1',
      [organizationId]
    );
    if (!(rows[0] && rows[0].permite_negativo === true)) {
      throw regraDeNegocio(`${MSG_ESTOQUE_FALTA} ${faltas.join(', ')}.`, 409);
    }
  }

  await estoque.baixarInsumos(cliente, organizationId, {
    origemTipo: ORIGEM_PEDIDO,
    origemId: pedidoId,
    itens: itens.map((it) => ({ insumoId: it.insumoId, quantidade: it.quantidade, unidade: it.unidade })),
    criadoPor: usuarioId,
  });
}

// ---------------------------------------------------------------------------
// B8b: máquina de estados
// ---------------------------------------------------------------------------

/**
 * Muda o status. Ordem das checagens: mesmo status = repetido (200, sem efeito); cancelar por esta
 * rota = 409; estado final = 409; transição fora da tabela = 409; regras de pagamento = 409.
 * Entrar em 'em_producao' baixa o estoque na mesma transação.
 */
async function mudarStatusNaTransacao(cliente, organizationId, pedidoId, corpo, { usuarioId = null, papel } = {}) {
  const obj = objetoSimples(corpo);
  if (!obj) throw regraDeNegocio(MSG_DADOS);
  recusarCamposNaoListados(obj, CAMPOS_STATUS);
  const para = obj.para;
  if (typeof para !== 'string' || !STATUS.includes(para)) throw regraDeNegocio(MSG_STATUS);
  const motivo = parseTextoOpcional(obj.motivo);

  const pedido = await travarPedido(cliente, organizationId, pedidoId);
  const de = pedido.status;

  if (de === para) return { repetido: true, pedido: await montarVisivel(cliente, organizationId, pedidoId, papel) };
  if (para === 'cancelado') throw regraDeNegocio(MSG_USE_CANCELAMENTO, 409);
  if (ESTADOS_FINAIS.includes(de)) throw regraDeNegocio(MSG_PEDIDO_FINAL, 409);
  if (!TRANSICOES[de].includes(para)) throw regraDeNegocio(MSG_TRANSICAO(de, para), 409);

  const pago = await somaPagamentos(cliente, organizationId, pedidoId);
  if (para === 'sinal_pago' || para === 'em_producao') {
    if (pago < pedido.sinal_exigido) throw regraDeNegocio(MSG_SINAL_PENDENTE, 409);
  }
  if (para === 'entregue' && pago < pedido.total) throw regraDeNegocio(MSG_PAGAMENTO_PENDENTE, 409);
  if (para === 'em_producao') {
    await darBaixaDeEstoque(cliente, organizationId, pedidoId, usuarioId);
  } else if (para === 'entregue' && !(await jaEntrouEmProducao(cliente, organizationId, pedidoId))) {
    await baixarProdutosProntosDoPedido(cliente, organizationId, pedidoId, usuarioId);
  }

  await gravarPago(cliente, organizationId, pedidoId, pago);
  await registrarTransicao(cliente, { organizationId, pedidoId, de, para, usuarioId, motivo });
  return { repetido: false, pedido: await montarVisivel(cliente, organizationId, pedidoId, papel) };
}

/** Muda o status na própria transação (rota POST /:id/status). */
async function mudarStatusPedido(pool, organizationId, pedidoId, corpo, opcoes = {}) {
  return emTransacao(pool, (cliente) => mudarStatusNaTransacao(cliente, organizationId, pedidoId, corpo, opcoes));
}

// ---------------------------------------------------------------------------
// Venda rápida: criar, pagar e entregar de uma vez
// ---------------------------------------------------------------------------

/**
 * Venda rápida numa ÚNICA transação: cria o pedido, registra o pagamento do total e leva até 'entregue'
 * (a baixa de estoque acontece em 'em_producao'). Se qualquer passo falhar (ex.: falta insumo), NADA fica
 * gravado: não sobra pedido pago sem baixa.
 * Corpo: os campos do pedido + forma (pagamento) + chave_idempotencia. Repetir a mesma chave devolve a
 * venda já registrada, sem criar outra. Entrega não exige endereço: a venda já aconteceu.
 */
async function registrarVendaRapida(pool, organizationId, corpo, { usuarioId = null, papel } = {}) {
  const obj = objetoSimples(corpo);
  if (!obj) throw regraDeNegocio(MSG_DADOS);
  const { forma, chave_idempotencia: chave, ...dadosPedido } = obj;
  if (!FORMAS_PAGAMENTO.includes(forma)) throw regraDeNegocio(MSG_FORMA_PAGAMENTO);
  if (typeof chave !== 'string' || chave.length < CHAVE_MIN || chave.length > CHAVE_MAX) throw regraDeNegocio(MSG_CHAVE);

  return emTransacao(pool, async (cliente) => {
    // Duas chamadas com a mesma chave ao mesmo tempo: a segunda espera a primeira terminar e cai no "repetido".
    await cliente.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`venda-rapida:${organizationId}:${chave}`]);
    const { rows } = await cliente.query(
      'SELECT order_id FROM payments WHERE organization_id = $1 AND chave_idempotencia = $2',
      [organizationId, chave]
    );
    if (rows[0]) {
      return { repetido: true, pedido: await montarVisivel(cliente, organizationId, Number(rows[0].order_id), papel) };
    }

    const opcoes = { usuarioId, papel };
    const criado = await criarPedidoNaTransacao(cliente, organizationId, dadosPedido, { ...opcoes, exigeEndereco: false });
    if (criado.total_centavos <= 0) throw regraDeNegocio(MSG_VENDA_SEM_VALOR);
    await registrarPagamentoNaTransacao(cliente, organizationId, criado.id, {
      tipo: 'saldo', forma, valor: formatarCentavos(criado.total_centavos), chave_idempotencia: chave,
    }, opcoes);
    let resultado;
    for (const para of ['em_producao', 'pronto', 'entregue']) {
      resultado = await mudarStatusNaTransacao(cliente, organizationId, criado.id, { para }, opcoes);
    }
    return { repetido: false, pedido: resultado.pedido };
  });
}

/**
 * Cancela o pedido (owner e manager), inclusive já entregue (venda registrada errada). Não reembolsa: devolve o pago líquido como
 * reembolso_pendente_centavos. Se o pedido chegou a produzir, estorna a baixa UMA vez.
 */
async function cancelarPedido(pool, organizationId, pedidoId, corpo, { usuarioId = null, papel } = {}) {
  if (!ehGestao(papel)) throw regraDeNegocio(MSG_PERMISSAO, 403);
  const obj = objetoSimples(corpo);
  if (!obj) throw regraDeNegocio(MSG_DADOS);
  recusarCamposNaoListados(obj, CAMPOS_CANCELAR);
  const motivo = typeof obj.motivo === 'string' ? obj.motivo.trim() : '';
  if (motivo.length < MOTIVO_CANCELAMENTO_MIN || motivo.length > MOTIVO_MAX) {
    throw regraDeNegocio(MSG_MOTIVO_CANCELAMENTO);
  }

  return emTransacao(pool, async (cliente) => {
    const pedido = await travarPedido(cliente, organizationId, pedidoId);
    const pago = await somaPagamentos(cliente, organizationId, pedidoId);

    if (pedido.status === 'cancelado') {
      return {
        repetido: true,
        reembolso_pendente_centavos: pago,
        pedido: await montarVisivel(cliente, organizationId, pedidoId, papel),
      };
    }

    if (await temBaixaDoPedido(cliente, organizationId, pedidoId)) {
      await estoque.estornarOrigem(cliente, organizationId, {
        origemTipo: ORIGEM_PEDIDO,
        origemId: pedidoId,
        criadoPor: usuarioId,
      });
    }

    await gravarPago(cliente, organizationId, pedidoId, pago);
    // Selo de venda cancelada não vale: código de venda ainda não usado é cancelado; etiqueta de lote volta
    // com o produto e pode ser vendida de novo, então só desvincula. Código já usado fica (decisão pendente).
    await cliente.query(
      `UPDATE fidelidade_codigos SET cancelado_em = now()
        WHERE organization_id = $1 AND pedido_id = $2 AND lote_id IS NULL AND usado_em IS NULL AND cancelado_em IS NULL`,
      [organizationId, pedidoId]
    );
    await cliente.query(
      `UPDATE fidelidade_codigos SET pedido_id = NULL
        WHERE organization_id = $1 AND pedido_id = $2 AND lote_id IS NOT NULL AND usado_em IS NULL`,
      [organizationId, pedidoId]
    );
    await cliente.query(
      'UPDATE orders SET cancelado_motivo = $3 WHERE id = $1 AND organization_id = $2',
      [pedidoId, organizationId, motivo]
    );
    await registrarTransicao(cliente, {
      organizationId,
      pedidoId,
      de: pedido.status,
      para: 'cancelado',
      usuarioId,
      motivo,
      acao: 'pedido_cancelado',
    });
    return {
      repetido: false,
      reembolso_pendente_centavos: pago,
      pedido: await montarVisivel(cliente, organizationId, pedidoId, papel),
    };
  });
}

module.exports = {
  CANAIS,
  STATUS,
  TRANSICOES,
  MSG_DADOS,
  MSG_NAO_ENCONTRADO,
  registrarPagamento,
  registrarVendaRapida,
  mudarStatusPedido,
  cancelarPedido,
  // Puras (testadas direto)
  arredondarMilesimos,
  aplicarVisibilidade,
  parsePagamento,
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
