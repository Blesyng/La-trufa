'use strict';
/**
 * Regra de negócio de receitas e fichas técnicas (B3). Sem Express: recebe pool ou cliente de
 * transação, organizationId e dados já lidos da requisição.
 *
 * O servidor calcula tudo. Custo, preço e margem saem do motor B2 (dominio/precificacao) com os
 * preços ATUAIS dos insumos. Nenhum número de custo, preço ou margem vem do cliente.
 *
 * Entrada: quantidades aceitam vírgula ou ponto decimal (mesma regra do módulo insumos). Dinheiro
 * chega em reais como TEXTO ('15,00') e vira centavos por utils/money.js; número JSON em dinheiro
 * é recusado (400).
 */
const custo = require('../../servicos/custo');
const { regraDeNegocio } = require('../../utils/http');
const { idDoParametro } = require('../../middlewares/tenant');
const { verificarLimite } = require('../planos/servico');
const { escaparLike } = require('../insumos/servico');
const { quantidadeParaMilesimos, precoParaCentavos, formatarMilesimos } = require('../../utils/quantidade');

const UNIDADES = Object.freeze(['g', 'kg', 'ml', 'L', 'un']);
// Unidade da entrada -> unidade base do insumo (massa com massa, volume com volume, contagem com contagem).
const BASE_DA_UNIDADE = Object.freeze({ g: 'g', kg: 'g', ml: 'ml', L: 'ml', un: 'un' });
const GRUPOS = Object.freeze(['tamanho', 'massa', 'recheio', 'cobertura']);
// Categorias do cardápio da confeitaria (texto gravado em recipes.categoria; 'Outros' é o padrão antigo).
const CATEGORIAS = Object.freeze([
  'Dindins — Tradicionais',
  'Dindins — Esquimós',
  'Dindins — Especiais',
  'Dindins — 0 Lactose',
  'Trufas e bombons',
  'Bolos e bolos de pote',
  'Sorvetes e outros',
  'Outros',
]);
const MAX_VALIDADE_DIAS = 3650;
// Ordenação só por esta lista fixa: a chave da entrada nunca chega ao SQL.
const ORDENACOES = Object.freeze({
  nome: 'lower(nome)',
  custo: 'custo_unitario_ultimo_centavos',
  atualizado: 'updated_at',
  criado: 'created_at',
});
const LIMITE_PADRAO = 20;
const LIMITE_TETO = 100;
const TAMANHO_MAX_BUSCA = 100;
const MAX_ITENS = 100;
const MAX_OPCOES = 50;
const MAX_NOME = 120;
const MAX_NOME_OPCAO = 80;
const MAX_HORAS = 999;
const MAX_MINUTOS_TOTAIS = MAX_HORAS * 60 + 59;
// Teto dos numeric(12,3) e numeric(14,3), em milésimos (9 e 11 dígitos inteiros).
const MAX_MILESIMOS_12_3 = 10n ** 12n - 1n;
const MAX_MILESIMOS_14_3 = 10n ** 14n - 1n;
const CODIGO_UNIQUE = '23505';
const RESTRICAO_NOME = 'recipes_organization_nome_uq';
const RESTRICAO_OPCAO = 'recipe_options_recipe_grupo_nome_uq';

const MSG_DADOS = 'Dados inválidos';
const MSG_NAO_ENCONTRADA = 'Receita não encontrada';
const MSG_NOME_EM_USO = 'Já existe uma receita com este nome.';
// Mesma mensagem para insumo de outra loja e insumo inexistente: não confirma que existe em outra loja.
const MSG_INSUMO_INVALIDO = 'Insumo inválido na receita.';
const MSG_INSUMO_INATIVO = 'Insumo desativado não pode entrar numa receita nova.';
const MSG_UNIDADE = 'Unidade incompatível com o insumo: massa (g, kg), volume (ml, L) e contagem (un) não se misturam.';
const MSG_OPCAO_REPETIDA = 'Já existe uma opção com este nome neste grupo.';
const MSG_CALCULO = 'Não foi possível calcular a ficha: confira quantidades, unidades e valores.';
const MSG_LIMITE = 'Limite do seu plano atingido';

// Colunas da receita devolvidas à API. organization_id nunca sai daqui.
const COLUNAS_RECEITA = `id, nome, rendimento_unidades, peso_por_unidade_g, horas, minutos,
  valor_hora_centavos, indiretos_percentual, markup_percentual, embalagem_por_unidade_centavos,
  custo_unitario_ultimo_centavos, categoria, validade_dias, ativo, created_at, updated_at`;

const SQL_OPCOES = `
  SELECT id, recipe_id, grupo, nome, custo_adicional_centavos, preco_adicional_centavos
    FROM recipe_options
   WHERE organization_id = $1 AND recipe_id = ANY($2::bigint[])
   ORDER BY recipe_id, id`;

// ---------------------------------------------------------------------------
// Conversões e validações puras
// ---------------------------------------------------------------------------

function objetoSimples(valor) {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return null;
  return valor;
}

/** Quantidade positiva dentro do limite do numeric, em milésimos, ou null. */
function quantidadeValida(valor, maximo) {
  const milesimos = quantidadeParaMilesimos(valor);
  return milesimos !== null && milesimos > 0n && milesimos <= maximo ? milesimos : null;
}

/** Percentual com até `casas` decimais (vírgula ou ponto), entre 0 e `maximo`, como texto com ponto. */
function percentualValido(valor, { maximo, casas }) {
  let texto;
  if (typeof valor === 'number' && Number.isFinite(valor)) texto = String(valor);
  else if (typeof valor === 'string') texto = valor.trim();
  else return null;
  if (!new RegExp(`^\\d{1,6}(?:[.,]\\d{1,${casas}})?$`).test(texto)) return null;
  const normal = texto.replace(',', '.');
  return Number(normal) <= maximo ? normal : null;
}

/** Inteiro entre `minimo` e `maximo`, aceito como número JSON ou texto de dígitos. */
function inteiroEntre(valor, minimo, maximo) {
  let n = NaN;
  if (typeof valor === 'number') n = valor;
  else if (typeof valor === 'string' && /^\d{1,4}$/.test(valor.trim())) n = Number(valor.trim());
  return Number.isSafeInteger(n) && n >= minimo && n <= maximo ? n : null;
}

/** Dinheiro em reais como TEXTO, convertido para centavos. Número JSON é recusado. */
function dinheiroEmReais(valor, nome, padrao = 0) {
  if (valor === undefined) return padrao;
  const centavos = typeof valor === 'string' ? precoParaCentavos(valor) : null;
  if (centavos === null) {
    throw regraDeNegocio(`${nome} inválido: informe em reais como texto, por exemplo "15,00".`);
  }
  return centavos;
}

function nomeValido(valor, maximo) {
  if (typeof valor !== 'string') return null;
  const nome = valor.trim();
  return nome.length >= 1 && nome.length <= maximo ? nome : null;
}

/** Itens da entrada: só id, quantidade, unidade e perda. Custo e preço nunca vêm daqui. */
function validarItensEntrada(lista) {
  if (lista === undefined) return [];
  if (!Array.isArray(lista) || lista.length > MAX_ITENS) {
    throw regraDeNegocio('Itens inválidos: envie uma lista de insumos.');
  }
  return lista.map((bruto) => {
    const item = objetoSimples(bruto);
    if (!item) throw regraDeNegocio('Item inválido na receita.');
    const ingredienteId = idDoParametro(item.ingrediente_id);
    if (ingredienteId === null) throw regraDeNegocio(MSG_INSUMO_INVALIDO);
    const quantidade = quantidadeValida(item.quantidade, MAX_MILESIMOS_14_3);
    if (quantidade === null) throw regraDeNegocio('Quantidade inválida: informe um número maior que zero.');
    if (typeof item.unidade !== 'string' || !UNIDADES.includes(item.unidade)) {
      throw regraDeNegocio('Unidade inválida: use g, kg, ml, L ou un.');
    }
    const perda = item.perda_percentual === undefined
      ? '0'
      : percentualValido(item.perda_percentual, { maximo: 99.99, casas: 2 });
    if (perda === null) throw regraDeNegocio('Perda inválida: informe um percentual de 0 a 99,99.');
    return {
      ingrediente_id: ingredienteId,
      quantidade: formatarMilesimos(quantidade),
      unidade: item.unidade,
      perda_percentual: perda,
    };
  });
}

/**
 * Opções (tamanho, massa, recheio, cobertura) com custo e preço adicional próprios. Repetida no
 * mesmo grupo é 400. Número JSON em dinheiro é 400; ausente vale 0.
 */
function validarOpcoesEntrada(lista) {
  if (lista === undefined) return [];
  if (!Array.isArray(lista) || lista.length > MAX_OPCOES) {
    throw regraDeNegocio('Opções inválidas: envie uma lista.');
  }
  const vistas = new Set();
  return lista.map((bruto) => {
    const opcao = objetoSimples(bruto);
    if (!opcao || !GRUPOS.includes(opcao.grupo)) throw regraDeNegocio('Grupo de opção inválido.');
    const nome = nomeValido(opcao.nome, MAX_NOME_OPCAO);
    if (nome === null) throw regraDeNegocio('Nome da opção inválido: use de 1 a 80 caracteres.');
    const chave = `${opcao.grupo}|${nome.toLowerCase()}`;
    if (vistas.has(chave)) throw regraDeNegocio(MSG_OPCAO_REPETIDA);
    vistas.add(chave);
    return {
      grupo: opcao.grupo,
      nome,
      custo_adicional_centavos: dinheiroEmReais(opcao.custo_adicional, 'Custo adicional'),
      // Preço que o pedido soma (R-048). A ficha da receita NÃO soma opções.
      preco_adicional_centavos: dinheiroEmReais(opcao.preco_adicional, 'Preço adicional'),
    };
  });
}

/**
 * Corpo de POST e PUT (e de duplicar, já com os dados da origem). Campos desconhecidos são
 * ignorados. Devolve os dados prontos para o cálculo e a gravação, com números e textos
 * decimais, nunca com custo ou preço.
 */
function validarReceitaEntrada(corpo) {
  const obj = objetoSimples(corpo);
  if (!obj) throw regraDeNegocio(MSG_DADOS);

  const nome = nomeValido(obj.nome, MAX_NOME);
  if (nome === null) throw regraDeNegocio('Nome inválido: use de 1 a 120 caracteres.');

  const rendimento = quantidadeValida(obj.rendimento_unidades, MAX_MILESIMOS_12_3);
  if (rendimento === null) {
    throw regraDeNegocio('Rendimento inválido: informe quantas unidades a receita rende (maior que zero).');
  }

  let peso = null;
  if (obj.peso_por_unidade_g !== undefined && obj.peso_por_unidade_g !== null) {
    const milesimos = quantidadeValida(obj.peso_por_unidade_g, MAX_MILESIMOS_12_3);
    if (milesimos === null) throw regraDeNegocio('Peso por unidade inválido: informe gramas maiores que zero.');
    peso = formatarMilesimos(milesimos);
  }

  // "Tempo de trabalho" da tela vem em minutos totais (tempo_minutos); horas e minutos continuam aceitos.
  let horas = obj.horas === undefined ? 0 : inteiroEntre(obj.horas, 0, MAX_HORAS);
  let minutos = obj.minutos === undefined ? 0 : inteiroEntre(obj.minutos, 0, 59);
  if (obj.tempo_minutos !== undefined) {
    const total = typeof obj.tempo_minutos === 'number' && Number.isSafeInteger(obj.tempo_minutos)
      ? obj.tempo_minutos
      : NaN;
    if (!(total >= 0 && total <= MAX_MINUTOS_TOTAIS)) {
      throw regraDeNegocio('Tempo de trabalho inválido: informe os minutos (de 0 a 59.939).');
    }
    horas = Math.floor(total / 60);
    minutos = total % 60;
  }
  if (horas === null || minutos === null) {
    throw regraDeNegocio('Tempo de preparo inválido: horas de 0 a 999 e minutos de 0 a 59.');
  }

  const indiretos = obj.indiretos_percentual === undefined
    ? '0'
    : percentualValido(obj.indiretos_percentual, { maximo: 1000, casas: 2 });
  if (indiretos === null) throw regraDeNegocio('Indiretos inválidos: informe um percentual de 0 a 1000.');

  // Markup é opcional: com "Custos e taxas" configurado, quem manda é a margem desejada.
  const markup = obj.markup_percentual === undefined
    ? '0'
    : percentualValido(obj.markup_percentual, { maximo: 99999.99, casas: 2 });
  if (markup === null) throw regraDeNegocio('Markup inválido: informe um percentual maior ou igual a zero.');

  const categoria = obj.categoria === undefined ? 'Outros' : obj.categoria;
  if (typeof categoria !== 'string' || !CATEGORIAS.includes(categoria)) {
    throw regraDeNegocio('Categoria inválida: escolha uma da lista.');
  }
  let validadeDias = null;
  if (obj.validade_dias !== undefined && obj.validade_dias !== null && obj.validade_dias !== '') {
    validadeDias = inteiroEntre(obj.validade_dias, 1, MAX_VALIDADE_DIAS);
    if (validadeDias === null) throw regraDeNegocio('Validade inválida: informe os dias de 1 a 3650.');
  }

  return {
    nome,
    rendimento_unidades: formatarMilesimos(rendimento),
    peso_por_unidade_g: peso,
    horas,
    minutos,
    valor_hora_centavos: dinheiroEmReais(obj.valor_hora, 'Valor da hora'),
    indiretos_percentual: indiretos,
    markup_percentual: markup,
    categoria,
    validade_dias: validadeDias,
    embalagem_por_unidade_centavos: dinheiroEmReais(obj.embalagem_por_unidade, 'Embalagem por unidade'),
    itens: validarItensEntrada(obj.itens),
    opcoes: validarOpcoesEntrada(obj.opcoes),
  };
}

function paginacao(valor, padrao, digitos, minimo) {
  if (valor === undefined) return padrao;
  if (typeof valor !== 'string' || !new RegExp(`^\\d{1,${digitos}}$`).test(valor)) {
    throw regraDeNegocio('Parâmetro de paginação inválido.');
  }
  const numero = Number(valor);
  if (numero < minimo) throw regraDeNegocio('Parâmetro de paginação inválido.');
  return numero;
}

/** Parâmetros da listagem já validados. */
function validarConsulta(query = {}) {
  if (query.q !== undefined && typeof query.q !== 'string') throw regraDeNegocio('Busca inválida.');
  const q = (query.q ?? '').trim();
  if (q.length > TAMANHO_MAX_BUSCA) throw regraDeNegocio('Busca muito longa.');

  const page = paginacao(query.page, 1, 6, 1);
  const limit = Math.min(paginacao(query.limit, LIMITE_PADRAO, 4, 1), LIMITE_TETO);

  let ordem = 'nome';
  if (query.ordem !== undefined) {
    if (typeof query.ordem !== 'string' || !Object.hasOwn(ORDENACOES, query.ordem)) {
      throw regraDeNegocio('Ordenação inválida.');
    }
    ordem = query.ordem;
  }

  let direcao = 'asc';
  if (query.direcao !== undefined) {
    if (query.direcao !== 'asc' && query.direcao !== 'desc') throw regraDeNegocio('Direção inválida.');
    direcao = query.direcao;
  }

  let incluirInativos = false;
  if (query.incluir_inativos !== undefined) {
    if (query.incluir_inativos !== 'true' && query.incluir_inativos !== 'false') {
      throw regraDeNegocio('Parâmetro incluir_inativos inválido.');
    }
    incluirInativos = query.incluir_inativos === 'true';
  }

  return { q: q || null, page, limit, ordem, direcao, incluirInativos };
}

/** Nome da cópia: '<nome> (cópia)', depois '<nome> (cópia 2)', etc. Corta o nome base para caber em 120. */
function candidatoCopia(nome, n) {
  const sufixo = n === 1 ? ' (cópia)' : ` (cópia ${n})`;
  return `${nome.slice(0, MAX_NOME - sufixo.length).trimEnd()}${sufixo}`;
}

/** Custo mudou quando o recalculo com os preços atuais difere do custo gravado na última gravação. */
function custoMudou(custoSalvoCentavos, custoAtualCentavos) {
  if (custoSalvoCentavos === null || custoSalvoCentavos === undefined) return true;
  return Number(custoSalvoCentavos) !== custoAtualCentavos;
}

// ---------------------------------------------------------------------------
// Cálculo (motor B2)
// ---------------------------------------------------------------------------

/**
 * Formato da ficha que a API devolve (snake_case, centavos inteiros). O cálculo é do serviço de
 * custo (servicos/custo) e do motor B2; aqui só se escolhe o que a resposta mostra.
 */
function fichaParaApi(ficha) {
  return {
    insumos: ficha.insumos.map((item) => ({
      nome: item.nome,
      custo_centavos: item.custo.centavos,
    })),
    // Embalagens da despensa (saquinho, palito...): custo no lote e custo por unidade produzida.
    embalagens: ficha.embalagens.map((item) => ({
      nome: item.nome,
      custo_centavos: item.custo.centavos,
      custo_por_unidade_centavos: item.custoPorUnidade.centavos,
    })),
    embalagem_centavos: ficha.embalagem.centavos,
    total_insumos_centavos: ficha.totalInsumos.centavos,
    mao_de_obra_centavos: ficha.maoDeObra.centavos,
    indiretos_centavos: ficha.indiretos.centavos,
    custo_total_centavos: ficha.custoTotal.centavos,
    custo_unitario_centavos: ficha.custoUnitario.centavos,
    preco_sugerido_centavos: ficha.precoSugerido.centavos,
    margem_real_percentual: ficha.margemRealPercentual,
    // Preço sugerido (arredondado) menos o custo unitário exato, em centavos. Vem do motor.
    lucro_por_unidade_centavos: ficha.lucroPorUnidade.centavos,
  };
}

/**
 * Ficha da receita para a API. `receita` usa os nomes das colunas; `linhas` são os itens com os
 * dados do insumo (saída de servicos/custo). Preço zero dá margem null (não é erro).
 */
function calcularFicha(receita, linhas, config = null) {
  return fichaParaApi(custo.calcularCustoReceita(receita, linhas, { mensagemErro: MSG_CALCULO, config }).ficha);
}

// ---------------------------------------------------------------------------
// Acesso ao banco
// ---------------------------------------------------------------------------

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

/** Violação de unicidade vira erro de regra (409 nome, 400 opção); o resto segue como erro interno. */
function traduzirErroUnico(erro) {
  if (erro && erro.code === CODIGO_UNIQUE) {
    if (erro.constraint === RESTRICAO_NOME) return regraDeNegocio(MSG_NOME_EM_USO, 409);
    if (erro.constraint === RESTRICAO_OPCAO) return regraDeNegocio(MSG_OPCAO_REPETIDA);
  }
  return erro;
}

async function registrarAtividade(cliente, { organizationId, usuarioId, acao, detalhes }) {
  await cliente.query(
    'INSERT INTO activity_logs (organization_id, user_id, acao, detalhes) VALUES ($1, $2, $3, $4::jsonb)',
    [organizationId, usuarioId, acao, JSON.stringify(detalhes)]
  );
}

/** Trava a receita da loja (FOR UPDATE). Outra loja ou inexistente: 404. */
async function travarReceita(cliente, organizationId, id) {
  const { rows } = await cliente.query(
    `SELECT ${COLUNAS_RECEITA} FROM recipes WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
    [id, organizationId]
  );
  if (!rows[0]) throw regraDeNegocio(MSG_NAO_ENCONTRADA, 404);
  return rows[0];
}

/**
 * Trava compartilhada dos insumos citados. Assim um insumo não é desativado enquanto a receita
 * está sendo gravada (a desativação trava o insumo antes de checar se está em uso).
 */
async function carregarInsumos(cliente, organizationId, ids) {
  const mapa = new Map();
  if (ids.length === 0) return mapa;
  const { rows } = await cliente.query(
    `SELECT id, nome, unidade_base, preco_embalagem_centavos, tamanho_embalagem_base, tipo, alergenos, ativo
       FROM ingredients
      WHERE organization_id = $1 AND id = ANY($2::bigint[])
      FOR SHARE`,
    [organizationId, ids]
  );
  for (const linha of rows) {
    mapa.set(Number(linha.id), {
      nome: linha.nome,
      unidade_base: linha.unidade_base,
      preco_embalagem_centavos: Number(linha.preco_embalagem_centavos),
      tamanho_embalagem_base: String(linha.tamanho_embalagem_base),
      tipo: linha.tipo,
      alergenos: linha.alergenos,
      ativo: linha.ativo,
    });
  }
  return mapa;
}

/**
 * Confere cada item contra o insumo da loja: existe, está ativo (ou já era item desta receita) e
 * tem família de unidade compatível. Devolve as linhas no formato que calcularFicha lê.
 */
function montarLinhas(itens, insumos, idsAtuais) {
  return itens.map((item) => {
    const insumo = insumos.get(item.ingrediente_id);
    if (!insumo) throw regraDeNegocio(MSG_INSUMO_INVALIDO);
    if (!insumo.ativo && !idsAtuais.has(item.ingrediente_id)) throw regraDeNegocio(MSG_INSUMO_INATIVO);
    if (BASE_DA_UNIDADE[item.unidade] !== insumo.unidade_base) throw regraDeNegocio(MSG_UNIDADE);
    return {
      nome: insumo.nome,
      preco_embalagem_centavos: insumo.preco_embalagem_centavos,
      tamanho_embalagem_base: insumo.tamanho_embalagem_base,
      unidade_base: insumo.unidade_base,
      tipo: insumo.tipo,
      alergenos: insumo.alergenos,
      quantidade: item.quantidade,
      unidade: item.unidade,
      perda_percentual: item.perda_percentual,
    };
  });
}

/** Limite de criação: trava por loja (serializa POST e duplicar da mesma loja). */
async function travarCriacao(cliente, organizationId) {
  await cliente.query('SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))', [`receitas:${organizationId}`]);
}

/** Conta receitas ATIVAS e aplica o limite do plano. Chamar depois de travarCriacao. */
async function conferirLimiteCriacao(cliente, organizationId) {
  const { rows } = await cliente.query(
    'SELECT count(*)::int AS total FROM recipes WHERE organization_id = $1 AND ativo',
    [organizationId]
  );
  const resultado = await verificarLimite(cliente, organizationId, 'receitas', rows[0].total);
  if (!resultado.permitido) {
    const erro = regraDeNegocio(MSG_LIMITE, 402);
    erro.corpo = { error: MSG_LIMITE, chave: resultado.chave, limite: resultado.limite };
    throw erro;
  }
}

async function nomeDaCopia(cliente, organizationId, nome) {
  for (let n = 1; n <= 1000; n += 1) {
    const candidato = candidatoCopia(nome, n);
    const { rows } = await cliente.query(
      'SELECT 1 FROM recipes WHERE organization_id = $1 AND lower(nome) = lower($2) LIMIT 1',
      [organizationId, candidato]
    );
    if (rows.length === 0) return candidato;
  }
  throw new RangeError('Não foi possível gerar nome para a cópia.');
}

/** Itens e opções de um conjunto de receitas, agrupados por recipe_id. */
async function carregarFilhos(cliente, organizationId, ids) {
  const opcoes = new Map();
  if (ids.length === 0) return { itens: new Map(), opcoes };
  // Itens com os dados do insumo vêm do serviço de custo (mesma consulta que o cálculo usa).
  const itens = await custo.carregarItens(cliente, organizationId, ids);
  const { rows: linhasOpcoes } = await cliente.query(SQL_OPCOES, [organizationId, ids]);
  for (const linha of linhasOpcoes) {
    const chave = Number(linha.recipe_id);
    if (!opcoes.has(chave)) opcoes.set(chave, []);
    opcoes.get(chave).push(linha);
  }
  return { itens, opcoes };
}

async function inserirCabecalho(cliente, organizationId, dados, custoCentavos) {
  try {
    const { rows } = await cliente.query(
      `INSERT INTO recipes
         (organization_id, nome, rendimento_unidades, peso_por_unidade_g, horas, minutos,
          valor_hora_centavos, indiretos_percentual, markup_percentual,
          embalagem_por_unidade_centavos, custo_unitario_ultimo_centavos, categoria, validade_dias)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       RETURNING id`,
      [
        organizationId, dados.nome, dados.rendimento_unidades, dados.peso_por_unidade_g,
        dados.horas, dados.minutos, dados.valor_hora_centavos, dados.indiretos_percentual,
        dados.markup_percentual, dados.embalagem_por_unidade_centavos, custoCentavos,
        dados.categoria, dados.validade_dias,
      ]
    );
    return Number(rows[0].id);
  } catch (erro) {
    throw traduzirErroUnico(erro);
  }
}

async function atualizarCabecalho(cliente, organizationId, id, dados, custoCentavos) {
  try {
    const { rows } = await cliente.query(
      `UPDATE recipes
          SET nome = $1, rendimento_unidades = $2, peso_por_unidade_g = $3, horas = $4, minutos = $5,
              valor_hora_centavos = $6, indiretos_percentual = $7, markup_percentual = $8,
              embalagem_por_unidade_centavos = $9, custo_unitario_ultimo_centavos = $10,
              categoria = $13, validade_dias = $14, updated_at = now()
        WHERE id = $11 AND organization_id = $12
        RETURNING id`,
      [
        dados.nome, dados.rendimento_unidades, dados.peso_por_unidade_g, dados.horas, dados.minutos,
        dados.valor_hora_centavos, dados.indiretos_percentual, dados.markup_percentual,
        dados.embalagem_por_unidade_centavos, custoCentavos, id, organizationId,
        dados.categoria, dados.validade_dias,
      ]
    );
    if (!rows[0]) throw regraDeNegocio(MSG_NAO_ENCONTRADA, 404);
  } catch (erro) {
    throw traduzirErroUnico(erro);
  }
}

async function gravarFilhos(cliente, organizationId, receitaId, dados) {
  for (const item of dados.itens) {
    await cliente.query(
      `INSERT INTO recipe_items
         (organization_id, recipe_id, ingredient_id, quantidade, unidade, perda_percentual)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [organizationId, receitaId, item.ingrediente_id, item.quantidade, item.unidade, item.perda_percentual]
    );
  }
  for (const opcao of dados.opcoes) {
    try {
      await cliente.query(
        `INSERT INTO recipe_options
           (organization_id, recipe_id, grupo, nome, custo_adicional_centavos, preco_adicional_centavos)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          organizationId, receitaId, opcao.grupo, opcao.nome,
          opcao.custo_adicional_centavos, opcao.preco_adicional_centavos,
        ]
      );
    } catch (erro) {
      throw traduzirErroUnico(erro);
    }
  }
}

/** Grava uma receita nova (POST e duplicar): valida insumos, calcula a ficha e grava na mesma transação. */
async function gravarNova(cliente, organizationId, dados, { usuarioId, acao, detalhes = {} }) {
  const ids = [...new Set(dados.itens.map((item) => item.ingrediente_id))];
  const insumos = await carregarInsumos(cliente, organizationId, ids);
  const linhas = montarLinhas(dados.itens, insumos, new Set());
  const ficha = calcularFicha(dados, linhas, await custo.carregarConfig(cliente, organizationId));
  const id = await inserirCabecalho(cliente, organizationId, dados, ficha.custo_unitario_centavos);
  await gravarFilhos(cliente, organizationId, id, dados);
  await registrarAtividade(cliente, {
    organizationId,
    usuarioId,
    acao,
    detalhes: { receita_id: id, ...detalhes },
  });
  return carregarDetalhe(cliente, organizationId, id);
}

// ---------------------------------------------------------------------------
// Montagem das respostas (campos explícitos; bigint e numeric viram número)
// ---------------------------------------------------------------------------

function publicarReceita(linha, ficha) {
  return {
    id: Number(linha.id),
    nome: linha.nome,
    rendimento_unidades: Number(linha.rendimento_unidades),
    peso_por_unidade_g: linha.peso_por_unidade_g === null ? null : Number(linha.peso_por_unidade_g),
    horas: Number(linha.horas),
    minutos: Number(linha.minutos),
    valor_hora_centavos: Number(linha.valor_hora_centavos),
    indiretos_percentual: Number(linha.indiretos_percentual),
    markup_percentual: Number(linha.markup_percentual),
    embalagem_por_unidade_centavos: Number(linha.embalagem_por_unidade_centavos),
    categoria: linha.categoria,
    validade_dias: linha.validade_dias === null ? null : Number(linha.validade_dias),
    custo_unitario_ultimo_centavos: linha.custo_unitario_ultimo_centavos === null
      ? null
      : Number(linha.custo_unitario_ultimo_centavos),
    custo_mudou: custoMudou(linha.custo_unitario_ultimo_centavos, ficha.custo_unitario_centavos),
    ativo: linha.ativo,
    created_at: linha.created_at,
    updated_at: linha.updated_at,
  };
}

function montarDetalhe(linha, itens, opcoes, config = null) {
  const ficha = calcularFicha(linha, itens, config);
  const alergenos = [...new Set(itens.flatMap((i) => i.alergenos ?? []))].sort();
  return {
    ...publicarReceita(linha, ficha),
    itens: itens.map((i) => ({
      id: Number(i.id),
      ingrediente_id: Number(i.ingredient_id),
      nome: i.nome,
      quantidade: Number(i.quantidade),
      unidade: i.unidade,
      perda_percentual: Number(i.perda_percentual),
      insumo_ativo: i.insumo_ativo,
      tipo: i.tipo ?? 'ingrediente',
    })),
    // Alérgenos da receita: união dos alérgenos de todos os ingredientes usados.
    alergenos,
    opcoes: opcoes.map((o) => ({
      id: Number(o.id),
      grupo: o.grupo,
      nome: o.nome,
      custo_adicional_centavos: Number(o.custo_adicional_centavos),
      preco_adicional_centavos: Number(o.preco_adicional_centavos),
    })),
    ficha,
  };
}

async function carregarDetalhe(cliente, organizationId, id) {
  const { rows } = await cliente.query(
    `SELECT ${COLUNAS_RECEITA} FROM recipes WHERE id = $1 AND organization_id = $2`,
    [id, organizationId]
  );
  if (!rows[0]) return null;
  const { itens, opcoes } = await carregarFilhos(cliente, organizationId, [id]);
  return montarDetalhe(rows[0], itens.get(id) ?? [], opcoes.get(id) ?? [], await custo.carregarConfig(cliente, organizationId));
}

// ---------------------------------------------------------------------------
// Casos de uso
// ---------------------------------------------------------------------------

/** Lista paginada. Cada item traz custo_mudou (alerta de margem defasada). */
async function listarReceitas(pool, organizationId, consulta) {
  const { q, page, limit, ordem, direcao, incluirInativos } = consulta;
  const padraoBusca = q ? `%${escaparLike(q)}%` : null;
  const filtro = `organization_id = $1
                  AND ($2::boolean OR ativo)
                  AND ($3::text IS NULL OR nome ILIKE $3 ESCAPE '!')`;
  const parametros = [organizationId, incluirInativos, padraoBusca];

  const { rows: contagem } = await pool.query(
    `SELECT count(*)::int AS total FROM recipes WHERE ${filtro}`,
    parametros
  );
  // ORDENACOES[ordem] vem de lista fixa (validarConsulta), nunca da entrada crua.
  const ordenacao = `${ORDENACOES[ordem]} ${direcao === 'desc' ? 'DESC' : 'ASC'} NULLS LAST, id ASC`;
  const { rows } = await pool.query(
    `SELECT ${COLUNAS_RECEITA} FROM recipes WHERE ${filtro}
     ORDER BY ${ordenacao}
     LIMIT $4 OFFSET $5`,
    [...parametros, limit, (page - 1) * limit]
  );

  const { itens } = await carregarFilhos(pool, organizationId, rows.map((r) => Number(r.id)));
  const config = await custo.carregarConfig(pool, organizationId);
  return {
    items: rows.map((r) => publicarReceita(r, calcularFicha(r, itens.get(Number(r.id)) ?? [], config))),
    total: contagem[0].total,
    page,
    limit,
  };
}

/** Uma receita da loja com itens, opções e ficha, ou null (outra loja também devolve null). */
async function buscarReceita(pool, organizationId, id) {
  const { rows } = await pool.query(
    `SELECT ${COLUNAS_RECEITA} FROM recipes WHERE id = $1 AND organization_id = $2`,
    [id, organizationId]
  );
  if (!rows[0]) return null;
  const { itens, opcoes } = await carregarFilhos(pool, organizationId, [id]);
  return montarDetalhe(rows[0], itens.get(id) ?? [], opcoes.get(id) ?? [], await custo.carregarConfig(pool, organizationId));
}

/** Cria a receita. Limite do plano (receitas ativas) conferido sob trava da loja. */
async function criarReceita(pool, organizationId, corpo, usuarioId) {
  const dados = validarReceitaEntrada(corpo);
  return emTransacao(pool, async (cliente) => {
    await travarCriacao(cliente, organizationId);
    await conferirLimiteCriacao(cliente, organizationId);
    return gravarNova(cliente, organizationId, dados, { usuarioId, acao: 'receita_criada' });
  });
}

/**
 * Substitui a receita inteira (cabeçalho, itens e opções) numa transação só. Se qualquer passo
 * falhar, nada muda.
 */
async function atualizarReceita(pool, organizationId, id, corpo, usuarioId) {
  const dados = validarReceitaEntrada(corpo);
  return emTransacao(pool, async (cliente) => {
    await travarReceita(cliente, organizationId, id);
    const { rows: atuais } = await cliente.query(
      'SELECT ingredient_id FROM recipe_items WHERE organization_id = $1 AND recipe_id = $2',
      [organizationId, id]
    );
    const idsAtuais = new Set(atuais.map((r) => Number(r.ingredient_id)));
    const ids = [...new Set(dados.itens.map((item) => item.ingrediente_id))];
    const insumos = await carregarInsumos(cliente, organizationId, ids);
    const linhas = montarLinhas(dados.itens, insumos, idsAtuais);
    const ficha = calcularFicha(dados, linhas, await custo.carregarConfig(cliente, organizationId));

    await atualizarCabecalho(cliente, organizationId, id, dados, ficha.custo_unitario_centavos);
    await cliente.query(
      'DELETE FROM recipe_options WHERE organization_id = $1 AND recipe_id = $2',
      [organizationId, id]
    );
    await cliente.query(
      'DELETE FROM recipe_items WHERE organization_id = $1 AND recipe_id = $2',
      [organizationId, id]
    );
    await gravarFilhos(cliente, organizationId, id, dados);
    await registrarAtividade(cliente, {
      organizationId,
      usuarioId,
      acao: 'receita_atualizada',
      detalhes: { receita_id: id },
    });
    return carregarDetalhe(cliente, organizationId, id);
  });
}

/** DELETE: não apaga. Desativa (ativo = false). Idempotente. */
async function desativarReceita(pool, organizationId, id, usuarioId) {
  return emTransacao(pool, async (cliente) => {
    const atual = await travarReceita(cliente, organizationId, id);
    if (atual.ativo) {
      await cliente.query(
        'UPDATE recipes SET ativo = false, updated_at = now() WHERE id = $1 AND organization_id = $2',
        [id, organizationId]
      );
      await registrarAtividade(cliente, {
        organizationId,
        usuarioId,
        acao: 'receita_desativada',
        detalhes: { receita_id: id },
      });
    }
    return { id, ativo: false };
  });
}

/**
 * Copia a receita com itens e opções. O nome vira '<nome> (cópia)' (ou com número, se já existir).
 * Limite do plano conferido como na criação. Insumo inativo impede a cópia (é receita nova).
 */
async function duplicarReceita(pool, organizationId, id, usuarioId) {
  return emTransacao(pool, async (cliente) => {
    await travarCriacao(cliente, organizationId);
    const origem = await travarReceita(cliente, organizationId, id);
    await conferirLimiteCriacao(cliente, organizationId);
    const { itens, opcoes } = await carregarFilhos(cliente, organizationId, [id]);
    const dados = {
      nome: await nomeDaCopia(cliente, organizationId, origem.nome),
      rendimento_unidades: String(origem.rendimento_unidades),
      peso_por_unidade_g: origem.peso_por_unidade_g === null ? null : String(origem.peso_por_unidade_g),
      horas: Number(origem.horas),
      minutos: Number(origem.minutos),
      valor_hora_centavos: Number(origem.valor_hora_centavos),
      indiretos_percentual: String(origem.indiretos_percentual),
      markup_percentual: String(origem.markup_percentual),
      categoria: origem.categoria,
      validade_dias: origem.validade_dias === null ? null : Number(origem.validade_dias),
      embalagem_por_unidade_centavos: Number(origem.embalagem_por_unidade_centavos),
      itens: (itens.get(id) ?? []).map((i) => ({
        ingrediente_id: Number(i.ingredient_id),
        quantidade: String(i.quantidade),
        unidade: i.unidade,
        perda_percentual: String(i.perda_percentual),
      })),
      opcoes: (opcoes.get(id) ?? []).map((o) => ({
        grupo: o.grupo,
        nome: o.nome,
        custo_adicional_centavos: Number(o.custo_adicional_centavos),
        preco_adicional_centavos: Number(o.preco_adicional_centavos),
      })),
    };
    return gravarNova(cliente, organizationId, dados, {
      usuarioId,
      acao: 'receita_duplicada',
      detalhes: { origem_id: id },
    });
  });
}

/**
 * Prévia da ficha (POST /api/receitas/calcular). Valida o MESMO corpo do POST, confere os insumos
 * da loja (mesma regra de montarLinhas) e calcula pelo mesmo caminho do GET /:id (calcularFicha).
 * Não grava nada: não toca recipes, recipe_items, recipe_options nem activity_logs, e não conta no
 * limite do plano. Receita não tem margem mínima, então margem_abaixo_do_minimo vai sempre null.
 */
async function calcularPrevia(pool, organizationId, corpo) {
  const dados = validarReceitaEntrada(corpo);
  const ids = [...new Set(dados.itens.map((item) => item.ingrediente_id))];
  const insumos = await carregarInsumos(pool, organizationId, ids);
  const linhas = montarLinhas(dados.itens, insumos, new Set());
  const ficha = calcularFicha(dados, linhas, await custo.carregarConfig(pool, organizationId));
  const alergenos = [...new Set(linhas.flatMap((l) => l.alergenos ?? []))].sort();
  return { ficha, alergenos, margem_abaixo_do_minimo: null };
}

module.exports = {
  // Puras (testadas direto)
  validarReceitaEntrada,
  validarConsulta,
  candidatoCopia,
  custoMudou,
  calcularFicha,
  percentualValido,
  CATEGORIAS,
  // Casos de uso
  listarReceitas,
  buscarReceita,
  criarReceita,
  atualizarReceita,
  desativarReceita,
  duplicarReceita,
  calcularPrevia,
  // Mensagens e constantes usadas pelas rotas e pelos testes
  MSG_DADOS,
  MSG_NAO_ENCONTRADA,
  MSG_LIMITE,
};
