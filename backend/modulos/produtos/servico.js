'use strict';
/**
 * Regra de negócio de produtos acabados (B6). Sem Express: recebe pool ou cliente de transação,
 * organizationId e dados já lidos da requisição.
 *
 * Custo: vem da receita (motor B2, com os preços ATUAIS dos insumos) ou do custo manual. O custo
 * é calculado a cada leitura e a trava usa o valor EXATO (racional), não o arredondado.
 * Preço: informado em REAIS como texto ('15,00') pelo lojista, nunca vindo de venda.
 *
 * Trava de margem mínima: não grava preço/margem/custo que deixe o produto abaixo da margem mínima,
 * e não publica (nem mantém publicado) produto nessa situação. Preço zero nunca é publicável.
 * Sugestão de preço: só leitura e aplicação explícita pelo lojista. Nunca automática.
 */
const motor = require('../../dominio/precificacao');
const racional = require('../../dominio/precificacao/racional');
const { regraDeNegocio } = require('../../utils/http');
const { idDoParametro } = require('../../middlewares/tenant');
const { planoEfetivo } = require('../planos/servico');
const { temRecurso } = require('../../utils/planFeatures');
const { escaparLike } = require('../insumos/servico');
const { precoParaCentavos } = require('../../utils/quantidade');
const custo = require('../../servicos/custo');
const { percentualValido, custoMudou } = require('../receitas/servico');

const CANAIS = Object.freeze(['loja', 'pdv', 'ifood', '99food']);
const FLAGS = Object.freeze(['publicado_loja', 'publicado_pdv', 'publicado_delivery']);
// Recurso do plano exigido para publicar em cada canal. Delivery ainda não tem recurso próprio.
const RECURSO_DA_FLAG = Object.freeze({ publicado_loja: 'loja_online', publicado_pdv: 'pdv' });
const TIPOS_VENDA = Object.freeze(['pronta_entrega', 'encomenda']);
const FILTROS_ATIVO = Object.freeze(['true', 'false', 'todos']);
const FILTROS_PUBLICADO = Object.freeze(['loja', 'pdv', 'delivery']);
// Ordenação só por esta lista fixa: a chave da entrada nunca chega ao SQL.
const ORDENACOES = Object.freeze({
  nome: 'lower(p.nome)',
  preco: 'p.preco_centavos',
  criado: 'p.created_at',
  atualizado: 'p.updated_at',
});

const LIMITE_PADRAO = 20;
const LIMITE_TETO = 100;
const TAMANHO_MAX_BUSCA = 100;
const MAX_NOME = 120;
const MAX_DESCRICAO = 1000;
const MAX_CODIGO_EXTERNO = 100;
const MAX_ANTECEDENCIA_HORAS = 8760;
const MAX_ESTOQUE_MINIMO = 100000;
const MAX_FOTO = 400000;
const PADRAO_FOTO = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const MARGEM_MAXIMA_CADASTRO = 99.99;
// Sugestão que passa do dobro do preço atual é recusada: costuma ser erro de cadastro de insumo.
const FATOR_SUGESTAO_ALTA = 2;

const CODIGO_UNIQUE = '23505';
const RESTRICAO_NOME = 'products_organization_nome_uq';
const RESTRICOES_CANAL = Object.freeze([
  'product_channel_links_canal_codigo_uq',
  'product_channel_links_produto_canal_uq',
]);

const MSG_DADOS = 'Dados inválidos';
const MSG_NAO_ENCONTRADO = 'Produto não encontrado';
const MSG_NOME_EM_USO = 'Já existe um produto com este nome.';
// Mesma mensagem para receita de outra loja e receita inexistente: não confirma que existe em outra loja.
const MSG_RECEITA_INVALIDA = 'Receita inválida para este produto.';
const MSG_RECEITA_DESATIVADA = 'Receita desativada não pode ser vinculada a um produto.';
const MSG_CUSTO_DUPLO = 'Informe a receita ou o custo manual, não os dois.';
const MSG_TRAVA = 'Preço abaixo da margem mínima';
const MSG_PRECO_ZERO = 'Preço zero não pode ser publicado.';
const MSG_SEM_CUSTO = 'Produto sem custo conhecido: informe a receita ou o custo manual. '
  + 'Sem custo, só pode ser publicado com margem mínima de 0%.';
const MSG_RECURSO = 'Recurso não disponível no seu plano';
const MSG_CANAL_EM_USO = 'Não foi possível vincular: código ou canal já em uso.';
const MSG_CANAL_INVALIDO = 'Canal inválido: use loja, pdv, ifood ou 99food.';
const MSG_CALCULO = 'Não foi possível calcular o custo da receita: confira os insumos.';
const MSG_SEM_RECEITA_SUGESTAO = 'Produto sem receita: não há sugestão automática de preço.';
const MSG_DESATIVADO = 'Produto desativado não recebe sugestão de preço.';
const MSG_DESATIVADO_PUBLICAR = 'Produto desativado não pode ser publicado: reative-o antes.';
const MSG_SUGESTAO_OBSOLETA = 'Sugestão desatualizada: o preço sugerido mudou. Atualize a tela e tente de novo.';
const MSG_SUGESTAO_IGUAL = 'O preço já está igual à sugestão.';
const MSG_SUGESTAO_ALTA = 'Sugestão alta demais: passa do dobro do preço atual. '
  + 'Confira o custo dos insumos e ajuste o preço manualmente.';

// Colunas do produto devolvidas à API (organization_id nunca sai daqui).
const COLUNAS = `p.id, p.nome, p.descricao, p.receita_id, p.custo_manual_centavos, p.preco_centavos,
  p.margem_minima_percentual, p.tipo_venda, p.antecedencia_horas, p.publicado_loja, p.publicado_pdv,
  p.publicado_delivery, p.preco_99food_centavos, p.foto, p.estoque_minimo, p.ativo, p.created_at, p.updated_at`;
const SQL_SALDO_MILESIMOS = `COALESCE((
  SELECT SUM(sm.delta_milesimos)
    FROM stock_movements sm
   WHERE sm.organization_id = p.organization_id
     AND sm.item_tipo = 'produto'
     AND sm.item_id = p.id
), 0)::text AS saldo_milesimos`;
const COLUNAS_COM_SALDO = `${COLUNAS}, ${SQL_SALDO_MILESIMOS}`;

// ---------------------------------------------------------------------------
// Validação e conversões puras
// ---------------------------------------------------------------------------

function objetoSimples(valor) {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return null;
  return valor;
}

function nomeValido(valor, maximo = MAX_NOME) {
  if (typeof valor !== 'string') return null;
  const nome = valor.trim();
  return nome.length >= 1 && nome.length <= maximo ? nome : null;
}

/** Dinheiro em reais como TEXTO, convertido para centavos. Número JSON é recusado (400). */
function dinheiroEmReais(valor, nome) {
  const centavos = typeof valor === 'string' ? precoParaCentavos(valor) : null;
  if (centavos === null) {
    throw regraDeNegocio(`${nome} inválido: informe em reais como texto, por exemplo "15,00".`);
  }
  return centavos;
}

/** Inteiro entre `minimo` e `maximo`, aceito como número JSON ou texto de dígitos. */
function inteiroEntre(valor, minimo, maximo) {
  let n = NaN;
  if (typeof valor === 'number') n = valor;
  else if (typeof valor === 'string' && /^\d{1,4}$/.test(valor.trim())) n = Number(valor.trim());
  return Number.isSafeInteger(n) && n >= minimo && n <= maximo ? n : null;
}

function booleanoValido(valor, nome) {
  if (typeof valor !== 'boolean') throw regraDeNegocio(`${nome} precisa ser verdadeiro ou falso.`);
  return valor;
}

function receitaIdValido(valor) {
  if (valor === null) return null;
  const id = idDoParametro(valor);
  if (id === null) throw regraDeNegocio(MSG_RECEITA_INVALIDA);
  return id;
}

function descricaoValida(valor) {
  if (valor === null) return null;
  if (typeof valor !== 'string') throw regraDeNegocio('Descrição inválida: use texto de até 1000 caracteres.');
  const texto = valor.trim();
  if (texto.length > MAX_DESCRICAO) throw regraDeNegocio('Descrição inválida: use texto de até 1000 caracteres.');
  return texto === '' ? null : texto;
}

function margemValida(valor) {
  const texto = percentualValido(valor, { maximo: MARGEM_MAXIMA_CADASTRO, casas: 2 });
  if (texto === null) throw regraDeNegocio('Margem mínima inválida: informe um percentual de 0 a 99,99.');
  return texto;
}

function antecedenciaValida(valor) {
  const horas = inteiroEntre(valor, 0, MAX_ANTECEDENCIA_HORAS);
  if (horas === null) throw regraDeNegocio('Antecedência inválida: informe horas de 0 a 8760.');
  return horas;
}

function estoqueMinimoValido(valor) {
  let n = NaN;
  if (typeof valor === 'number') n = valor;
  else if (typeof valor === 'string' && /^\d{1,6}$/.test(valor.trim())) n = Number(valor.trim());
  if (!Number.isSafeInteger(n) || n < 0 || n > MAX_ESTOQUE_MINIMO) {
    throw regraDeNegocio('Estoque mínimo inválido: informe um número inteiro de 0 a 100000.');
  }
  return n;
}

function tipoVendaValido(valor) {
  if (valor === null) return null;
  if (typeof valor !== 'string' || !TIPOS_VENDA.includes(valor)) {
    throw regraDeNegocio('Tipo de venda inválido: use pronta_entrega ou encomenda.');
  }
  return valor;
}

/**
 * Campos do corpo, já convertidos para as colunas da tabela. Na criação, os omitidos recebem o
 * padrão. Na edição, só os enviados entram (chave ausente = não mexe). Campo desconhecido é ignorado.
 */
function validarCampos(corpo, { criacao }) {
  const obj = objetoSimples(corpo);
  if (!obj) throw regraDeNegocio(MSG_DADOS);
  const campos = {};

  if (criacao || obj.nome !== undefined) {
    const nome = nomeValido(obj.nome);
    if (nome === null) throw regraDeNegocio('Nome inválido: use de 1 a 120 caracteres.');
    campos.nome = nome;
  }
  if (obj.descricao !== undefined) campos.descricao = descricaoValida(obj.descricao);
  else if (criacao) campos.descricao = null;
  if (obj.receita_id !== undefined) campos.receita_id = receitaIdValido(obj.receita_id);
  else if (criacao) campos.receita_id = null;
  if (obj.custo_manual !== undefined) {
    campos.custo_manual_centavos = obj.custo_manual === null
      ? null
      : dinheiroEmReais(obj.custo_manual, 'Custo manual');
  } else if (criacao) campos.custo_manual_centavos = null;
  if (obj.preco !== undefined) campos.preco_centavos = dinheiroEmReais(obj.preco, 'Preço');
  else if (criacao) campos.preco_centavos = 0;
  // Preço praticado na 99Food. null (ou ausente na criação) = usar o preço do WhatsApp.
  if (obj.preco_99food !== undefined) {
    campos.preco_99food_centavos = obj.preco_99food === null ? null : dinheiroEmReais(obj.preco_99food, 'Preço na 99Food');
  } else if (criacao) campos.preco_99food_centavos = null;
  if (obj.foto !== undefined) campos.foto = fotoValida(obj.foto);
  else if (criacao) campos.foto = null;
  if (obj.margem_minima_percentual !== undefined) {
    campos.margem_minima_percentual = margemValida(obj.margem_minima_percentual);
  } else if (criacao) campos.margem_minima_percentual = '0';
  if (obj.tipo_venda !== undefined) campos.tipo_venda = tipoVendaValido(obj.tipo_venda);
  else if (criacao) campos.tipo_venda = null;
  if (obj.antecedencia_horas !== undefined) campos.antecedencia_horas = antecedenciaValida(obj.antecedencia_horas);
  else if (criacao) campos.antecedencia_horas = 0;
  if (obj.estoque_minimo !== undefined) campos.estoque_minimo = estoqueMinimoValido(obj.estoque_minimo);
  else if (criacao) campos.estoque_minimo = 0;
  for (const flag of FLAGS) {
    if (obj[flag] !== undefined) campos[flag] = booleanoValido(obj[flag], flag);
    else if (criacao) campos[flag] = false;
  }
  if (!criacao && obj.ativo !== undefined) campos.ativo = booleanoValido(obj.ativo, 'ativo');

  return campos;
}

/** Foto opcional: data URL de imagem reduzida no celular (até ~300 KB). null remove a foto. */
function fotoValida(valor) {
  if (valor === null) return null;
  if (typeof valor !== 'string' || valor.length > MAX_FOTO || !PADRAO_FOTO.test(valor)) {
    throw regraDeNegocio('Foto inválida: envie uma imagem JPG, PNG ou WebP de até 300 KB.');
  }
  return valor;
}

function validarOrigemDoCusto(receitaId, custoManualCentavos) {
  if (receitaId !== null && custoManualCentavos !== null) throw regraDeNegocio(MSG_CUSTO_DUPLO);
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

  let ativo = 'true';
  if (query.ativo !== undefined) {
    if (!FILTROS_ATIVO.includes(query.ativo)) throw regraDeNegocio('Filtro ativo inválido.');
    ativo = query.ativo;
  }

  let publicado = null;
  if (query.publicado !== undefined) {
    if (!FILTROS_PUBLICADO.includes(query.publicado)) throw regraDeNegocio('Filtro publicado inválido.');
    publicado = query.publicado;
  }

  return { q: q || null, page, limit, ordem, direcao, ativo, publicado };
}

/** Faixa de preço com opções de bolo: uma opção por grupo (tamanho, massa, recheio, cobertura). */
function faixaComOpcoes(precoCentavos, opcoes) {
  const porGrupo = new Map();
  for (const opcao of opcoes) {
    const valor = Number(opcao.preco_adicional_centavos);
    const atual = porGrupo.get(opcao.grupo);
    if (!atual) porGrupo.set(opcao.grupo, { minimo: valor, maximo: valor });
    else {
      atual.minimo = Math.min(atual.minimo, valor);
      atual.maximo = Math.max(atual.maximo, valor);
    }
  }
  let minimo = precoCentavos;
  let maximo = precoCentavos;
  for (const faixa of porGrupo.values()) {
    minimo += faixa.minimo;
    maximo += faixa.maximo;
  }
  return { minimo_centavos: minimo, maximo_centavos: maximo, regra: 'uma opção por grupo' };
}

// ---------------------------------------------------------------------------
// Erros de regra com corpo próprio
// ---------------------------------------------------------------------------

/** Trava de margem: 422 com o menor preço que a margem mínima aceita. */
function erroTrava(precoMinimoCentavos) {
  const erro = regraDeNegocio(MSG_TRAVA, 422);
  erro.corpo = { error: MSG_TRAVA, preco_minimo_centavos: precoMinimoCentavos };
  return erro;
}

/** Plano sem o recurso: 402 { error, recurso }, como no módulo de planos. */
function erroRecurso(recurso) {
  const erro = regraDeNegocio(MSG_RECURSO, 402);
  erro.corpo = { error: MSG_RECURSO, recurso };
  return erro;
}

function erroSugestao(mensagem, status, sugeridoCentavos) {
  const erro = regraDeNegocio(mensagem, status);
  erro.corpo = { error: mensagem, preco_sugerido_centavos: sugeridoCentavos };
  return erro;
}

/**
 * Avaliação de um produto (estado com números: receita_id, custo_manual_centavos, preco_centavos,
 * margem_minima_percentual) contra o custo atual. Não grava nada.
 *  - origem: 'receita' | 'manual' | null (custo desconhecido)
 *  - custoCentavos: custo para exibir (arredondado); a trava usa o exato (cu)
 *  - margem: margem real em percentual, null se preço zero ou custo desconhecido
 *  - abaixo: true/false, ou null se o custo é desconhecido
 *  - sugerido: preço do markup da receita (só receita), mesmo arredondamento do módulo receitas
 *  - custoMudou: custo atual difere do custo gravado na última gravação da receita
 */
function avaliarProduto(estado, ctx) {
  const receita = estado.receita_id === null ? null : (ctx.receitas.get(estado.receita_id) ?? null);
  let cu = null;
  let calculo = null;
  let origem = null;
  if (receita) {
    calculo = custo.calcularCustoReceita(receita, ctx.itens.get(estado.receita_id) ?? [], {
      mensagemErro: MSG_CALCULO,
      config: ctx.config ?? null,
    });
    cu = calculo.cuExato;
    origem = 'receita';
  } else if (estado.receita_id === null && estado.custo_manual_centavos !== null) {
    cu = racional.inteiroCentavos(estado.custo_manual_centavos, 'Custo manual');
    origem = 'manual';
  }

  const avaliacao = {
    origem,
    receitaNome: receita ? receita.nome : null,
    categoria: receita ? receita.categoria : null,
    cu,
    custoCentavos: null,
    margem: null,
    precoMinimo: null,
    abaixo: null,
    sugerido: null,
    custoMudou: false,
    ficha: null,
  };
  if (!cu) return avaliacao;

  const preco = estado.preco_centavos;
  const trava = motor.verificarMargemMinima(preco, cu, estado.margem_minima_percentual);
  avaliacao.custoCentavos = motor.arredondarPreco(cu);
  avaliacao.margem = preco > 0 ? motor.margemReal(preco, cu) : null;
  avaliacao.precoMinimo = trava.precoMinimo;
  avaliacao.abaixo = !trava.ok;
  if (receita) {
    avaliacao.sugerido = calculo.ficha.precoSugerido.centavos;
    avaliacao.custoMudou = custoMudou(receita.custo_unitario_ultimo_centavos, avaliacao.custoCentavos);
  }
  avaliacao.ficha = montarFicha(estado, cu, calculo, receita, ctx.config ?? null);
  return avaliacao;
}

/** Configuração padrão para quem ainda não abriu "Custos e taxas": só a margem desejada (30%). */
const CONFIG_PADRAO = Object.freeze({ margemDesejadaBp: 3000 });

/**
 * Ficha do produto: custo por unidade aberto em partes e os dois canais lado a lado.
 * Tudo por UNIDADE vendida, em centavos. As partes são arredondadas uma a uma e a última
 * (indireto) fecha a soma, para a tela somar exatamente o custo por unidade exibido.
 * Produto com custo manual não tem partes (só o custo total). Erro de configuração
 * (taxas somando 100% ou mais) vira `erro_canais` em vez de derrubar a listagem.
 */
function montarFicha(estado, cu, calculo, receita, config) {
  const ficha = {
    config_configurada: config !== null,
    rendimento: null,
    partes: null,
    canais: null,
    erro_canais: null,
  };
  if (calculo && receita) {
    const { receita: r, mo, producao } = calculo.partes;
    const rend = racional.positivo(String(receita.rendimento_unidades), 'Rendimento');
    const porUnidade = (valor) => racional.arredondarParaPasso(racional.divide(valor, rend), 1);
    const ingredientes = porUnidade(racional.subtrai(producao.insumos, r.embalagem));
    const embalagem = porUnidade(r.embalagem);
    const maoDeObra = porUnidade(mo);
    const total = racional.arredondarParaPasso(cu, 1);
    ficha.rendimento = Number(receita.rendimento_unidades);
    ficha.partes = {
      ingredientes_centavos: ingredientes,
      embalagem_centavos: embalagem,
      mao_de_obra_centavos: maoDeObra,
      indireto_centavos: total - ingredientes - embalagem - maoDeObra,
      custo_unitario_centavos: total,
    };
  }
  try {
    const preco99 = estado.preco_99food_centavos ?? null;
    const r = motor.precificarCanais({
      custoUnitario: cu,
      config: config ?? CONFIG_PADRAO,
      precoWhatsapp: estado.preco_centavos,
      preco99: preco99 === null ? estado.preco_centavos : preco99,
    });
    ficha.canais = {
      whatsapp: canalParaApi(r.whatsapp),
      food99: canalParaApi(r.food99),
    };
  } catch (erro) {
    if (!(erro instanceof RangeError || erro instanceof TypeError)) throw erro;
    ficha.erro_canais = 'Confira "Custos e taxas": as taxas somam 100% ou mais.';
  }
  return ficha;
}

function canalParaApi(canal) {
  return {
    preco_centavos: canal.precoCentavos,
    preco_sugerido_centavos: canal.precoSugeridoCentavos,
    lucro_centavos: canal.lucroCentavos,
    margem_percentual: canal.margemPercentual,
    aviso: canal.aviso,
  };
}

async function avaliarEstado(q, organizationId, estado) {
  const ctx = await custo.carregarContexto(q, organizationId, [estado.receita_id]);
  return avaliarProduto(estado, ctx);
}

/** Regra de publicação: preço zero nunca; sem custo só com margem 0; abaixo da margem nunca. */
function exigirPublicavel(estado, avaliacao) {
  if (estado.preco_centavos === 0) throw regraDeNegocio(MSG_PRECO_ZERO, 422);
  if (!avaliacao.cu) {
    if (Number(estado.margem_minima_percentual) > 0) throw regraDeNegocio(MSG_SEM_CUSTO, 422);
    return;
  }
  if (avaliacao.abaixo) throw erroTrava(avaliacao.precoMinimo);
}

/** Publicar em canal exige o recurso do plano. Só os canais pedidos com true são conferidos. */
async function exigirRecursos(q, organizationId, flagsPedidas) {
  const recursos = flagsPedidas.map((flag) => RECURSO_DA_FLAG[flag]).filter(Boolean);
  if (recursos.length === 0) return;
  const plano = await planoEfetivo(q, organizationId);
  for (const recurso of recursos) {
    if (!temRecurso(plano, recurso)) throw erroRecurso(recurso);
  }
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

function traduzirErroUnico(erro) {
  if (erro && erro.code === CODIGO_UNIQUE) {
    if (erro.constraint === RESTRICAO_NOME) return regraDeNegocio(MSG_NOME_EM_USO, 409);
    if (RESTRICOES_CANAL.includes(erro.constraint)) return regraDeNegocio(MSG_CANAL_EM_USO, 409);
  }
  return erro;
}

async function registrarAtividade(cliente, { organizationId, usuarioId, acao, detalhes }) {
  await cliente.query(
    'INSERT INTO activity_logs (organization_id, user_id, acao, detalhes) VALUES ($1, $2, $3, $4::jsonb)',
    [organizationId, usuarioId, acao, JSON.stringify(detalhes)]
  );
}

/** Linha do banco no formato do estado (números onde couber; margem como texto decimal). */
function normalizarLinha(linha) {
  return {
    id: Number(linha.id),
    nome: linha.nome,
    descricao: linha.descricao,
    receita_id: linha.receita_id === null ? null : Number(linha.receita_id),
    custo_manual_centavos: linha.custo_manual_centavos === null ? null : Number(linha.custo_manual_centavos),
    preco_centavos: Number(linha.preco_centavos),
    margem_minima_percentual: String(linha.margem_minima_percentual),
    tipo_venda: linha.tipo_venda,
    antecedencia_horas: Number(linha.antecedencia_horas),
    publicado_loja: linha.publicado_loja,
    publicado_pdv: linha.publicado_pdv,
    publicado_delivery: linha.publicado_delivery,
    preco_99food_centavos: linha.preco_99food_centavos === null ? null : Number(linha.preco_99food_centavos),
    foto: linha.foto ?? null,
    estoque_minimo: Number(linha.estoque_minimo ?? 0),
    saldo_unidades: linha.saldo_milesimos !== undefined ? Number(BigInt(linha.saldo_milesimos) / 1000n) : 0,
    ativo: linha.ativo,
    created_at: linha.created_at,
    updated_at: linha.updated_at,
  };
}

/** Trava o produto da loja (FOR UPDATE). Outra loja ou inexistente: 404. */
async function travarProduto(cliente, organizationId, id) {
  const { rows } = await cliente.query(
    `SELECT ${COLUNAS} FROM products p WHERE p.id = $1 AND p.organization_id = $2 FOR UPDATE`,
    [id, organizationId]
  );
  if (!rows[0]) throw regraDeNegocio(MSG_NAO_ENCONTRADO, 404);
  return normalizarLinha(rows[0]);
}

/** Receita informada precisa ser desta loja e estar ativa. Outra loja = mesma mensagem de inexistente. */
async function validarReceitaDaLoja(cliente, organizationId, receitaId) {
  if (receitaId === null) return;
  const { rows } = await cliente.query(
    'SELECT ativo FROM recipes WHERE id = $1 AND organization_id = $2',
    [receitaId, organizationId]
  );
  if (!rows[0]) throw regraDeNegocio(MSG_RECEITA_INVALIDA);
  if (!rows[0].ativo) throw regraDeNegocio(MSG_RECEITA_DESATIVADA);
}

// ---------------------------------------------------------------------------
// Montagem das respostas (campos explícitos)
// ---------------------------------------------------------------------------

function resumo(linha, avaliacao) {
  return {
    id: linha.id,
    nome: linha.nome,
    descricao: linha.descricao,
    receita_id: linha.receita_id,
    receita_nome: avaliacao.receitaNome,
    custo_origem: avaliacao.origem,
    custo_manual_centavos: linha.custo_manual_centavos,
    preco_centavos: linha.preco_centavos,
    // Contrato com Vendas: preço na 99Food (null = usar preco_centavos) e o valor que vale de fato.
    preco_99food_centavos: linha.preco_99food_centavos,
    preco_99food_efetivo_centavos: linha.preco_99food_centavos ?? linha.preco_centavos,
    foto: linha.foto,
    estoque_minimo: linha.estoque_minimo ?? 0,
    saldo_unidades: linha.saldo_unidades ?? 0,
    categoria: avaliacao.categoria ?? null,
    lucro_whatsapp_centavos: avaliacao.ficha?.canais?.whatsapp.lucro_centavos ?? null,
    lucro_99food_centavos: avaliacao.ficha?.canais?.food99.lucro_centavos ?? null,
    margem_minima_percentual: Number(linha.margem_minima_percentual),
    tipo_venda: linha.tipo_venda,
    antecedencia_horas: linha.antecedencia_horas,
    publicado_loja: linha.publicado_loja,
    publicado_pdv: linha.publicado_pdv,
    publicado_delivery: linha.publicado_delivery,
    ativo: linha.ativo,
    created_at: linha.created_at,
    updated_at: linha.updated_at,
    custo_unitario_centavos: avaliacao.custoCentavos,
    margem_real_percentual: avaliacao.margem,
    preco_minimo_centavos: avaliacao.precoMinimo,
    abaixo_da_margem: avaliacao.abaixo,
    preco_sugerido_centavos: avaliacao.sugerido,
  };
}

async function montarDetalhe(q, organizationId, linha) {
  const ctx = await custo.carregarContexto(q, organizationId, [linha.receita_id]);
  const avaliacao = avaliarProduto(linha, ctx);
  const { rows: canais } = await q.query(
    `SELECT canal, codigo_externo FROM product_channel_links
      WHERE organization_id = $1 AND product_id = $2
      ORDER BY canal ASC`,
    [organizationId, linha.id]
  );
  let precoComOpcoes = null;
  if (linha.receita_id !== null) {
    const { rows: opcoes } = await q.query(
      `SELECT grupo, preco_adicional_centavos FROM recipe_options
        WHERE organization_id = $1 AND recipe_id = $2`,
      [organizationId, linha.receita_id]
    );
    precoComOpcoes = faixaComOpcoes(linha.preco_centavos, opcoes);
  }
  return {
    ...resumo(linha, avaliacao),
    canais: canais.map((c) => ({ canal: c.canal, codigo_externo: c.codigo_externo })),
    preco_com_opcoes: precoComOpcoes,
    ficha: avaliacao.ficha,
  };
}

async function buscarNaTransacao(cliente, organizationId, id) {
  const { rows } = await cliente.query(
    `SELECT ${COLUNAS_COM_SALDO} FROM products p WHERE p.id = $1 AND p.organization_id = $2`,
    [id, organizationId]
  );
  if (!rows[0]) return null;
  return montarDetalhe(cliente, organizationId, normalizarLinha(rows[0]));
}

// ---------------------------------------------------------------------------
// Casos de uso
// ---------------------------------------------------------------------------

/** Lista paginada. Cada item traz custo, margem real, preço mínimo e a flag abaixo_da_margem. */
async function listarProdutos(pool, organizationId, consulta) {
  const { q, page, limit, ordem, direcao, ativo, publicado } = consulta;
  const padraoBusca = q ? `%${escaparLike(q)}%` : null;
  const filtro = `p.organization_id = $1
    AND ($2::text = 'todos' OR (p.ativo = ($2::text = 'true')))
    AND ($3::text IS NULL OR p.nome ILIKE $3 ESCAPE '!')
    AND ($4::text IS NULL OR (
      ($4::text = 'loja' AND p.publicado_loja)
      OR ($4::text = 'pdv' AND p.publicado_pdv)
      OR ($4::text = 'delivery' AND p.publicado_delivery)))`;
  const parametros = [organizationId, ativo, padraoBusca, publicado];

  const { rows: contagem } = await pool.query(
    `SELECT count(*)::int AS total FROM products p WHERE ${filtro}`,
    parametros
  );
  // ORDENACOES[ordem] vem de lista fixa (validarConsulta), nunca da entrada crua.
  const ordenacao = `${ORDENACOES[ordem]} ${direcao === 'desc' ? 'DESC' : 'ASC'}, p.id ASC`;
  const { rows } = await pool.query(
    `SELECT ${COLUNAS_COM_SALDO} FROM products p WHERE ${filtro}
     ORDER BY ${ordenacao}
     LIMIT $5 OFFSET $6`,
    [...parametros, limit, (page - 1) * limit]
  );

  const linhas = rows.map(normalizarLinha);
  const ctx = await custo.carregarContexto(pool, organizationId, linhas.map((l) => l.receita_id));
  return {
    items: linhas.map((linha) => resumo(linha, avaliarProduto(linha, ctx))),
    total: contagem[0].total,
    page,
    limit,
  };
}

/**
 * Simulação (sem gravar): ficha de custo e canais para uma receita e dois preços. A tela chama
 * enquanto a Camila digita o preço, antes de salvar. Mesma conta da ficha do produto salvo.
 * Corpo: { receita_id, preco, preco_99food } (reais como texto; preco_99food null = igual ao WhatsApp).
 */
async function simularFicha(pool, organizationId, corpo) {
  const obj = objetoSimples(corpo);
  if (!obj) throw regraDeNegocio(MSG_DADOS);
  const receitaId = receitaIdValido(obj.receita_id);
  if (receitaId === null) throw regraDeNegocio(MSG_RECEITA_INVALIDA);
  const preco = dinheiroEmReais(obj.preco === undefined ? '0,00' : obj.preco, 'Preço');
  const preco99 = obj.preco_99food === undefined || obj.preco_99food === null
    ? null
    : dinheiroEmReais(obj.preco_99food, 'Preço na 99Food');
  const estado = {
    receita_id: receitaId,
    custo_manual_centavos: null,
    preco_centavos: preco,
    preco_99food_centavos: preco99,
    margem_minima_percentual: '0',
  };
  const avaliacao = await avaliarEstado(pool, organizationId, estado);
  if (!avaliacao.ficha) throw regraDeNegocio(MSG_RECEITA_INVALIDA);
  return avaliacao.ficha;
}

/** Um produto da loja com custo, canais e faixa de preço com opções, ou null. */
async function buscarProduto(pool, organizationId, id) {
  const { rows } = await pool.query(
    `SELECT ${COLUNAS_COM_SALDO} FROM products p WHERE p.id = $1 AND p.organization_id = $2`,
    [id, organizationId]
  );
  if (!rows[0]) return null;
  return montarDetalhe(pool, organizationId, normalizarLinha(rows[0]));
}

/** Cria o produto. Trava e recursos conferidos antes de gravar, na mesma transação. */
async function criarProduto(pool, organizationId, corpo, usuarioId) {
  const dados = validarCampos(corpo, { criacao: true });
  validarOrigemDoCusto(dados.receita_id, dados.custo_manual_centavos);
  return emTransacao(pool, async (cliente) => {
    await exigirRecursos(cliente, organizationId, FLAGS.filter((f) => dados[f] === true));
    await validarReceitaDaLoja(cliente, organizationId, dados.receita_id);

    const estado = { ...dados, ativo: true };
    const avaliacao = await avaliarEstado(cliente, organizationId, estado);
    if (avaliacao.abaixo) throw erroTrava(avaliacao.precoMinimo);
    if (FLAGS.some((f) => estado[f])) exigirPublicavel(estado, avaliacao);

    let id;
    try {
      const { rows } = await cliente.query(
        `INSERT INTO products
           (organization_id, nome, descricao, receita_id, custo_manual_centavos, preco_centavos,
            margem_minima_percentual, tipo_venda, antecedencia_horas,
            publicado_loja, publicado_pdv, publicado_delivery, preco_99food_centavos, foto,
            estoque_minimo, ativo)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, true)
         RETURNING id`,
        [
          organizationId, estado.nome, estado.descricao ?? null, estado.receita_id ?? null,
          estado.custo_manual_centavos ?? null, estado.preco_centavos, estado.margem_minima_percentual,
          estado.tipo_venda, estado.antecedencia_horas, estado.publicado_loja, estado.publicado_pdv,
          estado.publicado_delivery, estado.preco_99food_centavos ?? null, estado.foto ?? null,
          estado.estoque_minimo ?? 0,
        ]
      );
      id = Number(rows[0].id);
    } catch (erro) {
      throw traduzirErroUnico(erro);
    }
    await registrarAtividade(cliente, {
      organizationId,
      usuarioId,
      acao: 'produto_criado',
      detalhes: { produto_id: id },
    });
    return buscarNaTransacao(cliente, organizationId, id);
  });
}

/**
 * Edita campos enviados. Preço, margem, custo ou receita mudando = trava. Produto que continua
 * publicado (ou passa a ser publicado) = regra de publicação. Trava de linha no produto.
 */
async function atualizarProduto(pool, organizationId, id, corpo, usuarioId) {
  const campos = validarCampos(corpo, { criacao: false });
  if (Object.keys(campos).length === 0) throw regraDeNegocio(MSG_DADOS);

  return emTransacao(pool, async (cliente) => {
    const atual = await travarProduto(cliente, organizationId, id);
    const estado = { ...atual, ...campos };
    if (estado.ativo === false) {
      if (FLAGS.some((f) => campos[f] === true)) throw regraDeNegocio(MSG_DESATIVADO_PUBLICAR, 409);
      for (const flag of FLAGS) estado[flag] = false;
    }
    validarOrigemDoCusto(estado.receita_id, estado.custo_manual_centavos);

    const flagsPedidas = FLAGS.filter((f) => campos[f] === true && estado.ativo);
    await exigirRecursos(cliente, organizationId, flagsPedidas);
    if (campos.receita_id) await validarReceitaDaLoja(cliente, organizationId, campos.receita_id);

    const avaliacao = await avaliarEstado(cliente, organizationId, estado);
    const mexeNoCusto = ['preco_centavos', 'margem_minima_percentual', 'receita_id', 'custo_manual_centavos']
      .some((c) => Object.hasOwn(campos, c));
    if (mexeNoCusto && avaliacao.abaixo) throw erroTrava(avaliacao.precoMinimo);
    if (FLAGS.some((f) => estado[f])) exigirPublicavel(estado, avaliacao);

    try {
      await cliente.query(
        `UPDATE products
            SET nome = $1, descricao = $2, receita_id = $3, custo_manual_centavos = $4,
                preco_centavos = $5, margem_minima_percentual = $6, tipo_venda = $7,
                antecedencia_horas = $8, publicado_loja = $9, publicado_pdv = $10,
                publicado_delivery = $11, ativo = $12, preco_99food_centavos = $15, foto = $16,
                estoque_minimo = $17, updated_at = now()
          WHERE id = $13 AND organization_id = $14`,
        [
          estado.nome, estado.descricao, estado.receita_id, estado.custo_manual_centavos,
          estado.preco_centavos, estado.margem_minima_percentual, estado.tipo_venda,
          estado.antecedencia_horas, estado.publicado_loja, estado.publicado_pdv,
          estado.publicado_delivery, estado.ativo, id, organizationId,
          estado.preco_99food_centavos, estado.foto, estado.estoque_minimo,
        ]
      );
    } catch (erro) {
      throw traduzirErroUnico(erro);
    }
    await registrarAtividade(cliente, {
      organizationId,
      usuarioId,
      acao: 'produto_atualizado',
      detalhes: { produto_id: id, campos: Object.keys(campos) },
    });
    return buscarNaTransacao(cliente, organizationId, id);
  });
}

/** DELETE: desativa e despublica em todos os canais. Não apaga. Idempotente. */
async function desativarProduto(pool, organizationId, id, usuarioId) {
  return emTransacao(pool, async (cliente) => {
    const atual = await travarProduto(cliente, organizationId, id);
    if (atual.ativo) {
      await cliente.query(
        `UPDATE products
            SET ativo = false, publicado_loja = false, publicado_pdv = false,
                publicado_delivery = false, updated_at = now()
          WHERE id = $1 AND organization_id = $2`,
        [id, organizationId]
      );
      await registrarAtividade(cliente, {
        organizationId,
        usuarioId,
        acao: 'produto_desativado',
        detalhes: { produto_id: id },
      });
    }
    return { id, ativo: false };
  });
}

/** Sugestões: produtos com receita cujo custo mudou e cujo preço ficou abaixo do sugerido ou da margem. */
async function listarSugestoes(pool, organizationId) {
  const { rows } = await pool.query(
    `SELECT ${COLUNAS} FROM products p
      WHERE p.organization_id = $1 AND p.ativo AND p.receita_id IS NOT NULL
      ORDER BY p.id ASC`,
    [organizationId]
  );
  const linhas = rows.map(normalizarLinha);
  const ctx = await custo.carregarContexto(pool, organizationId, linhas.map((l) => l.receita_id));

  const items = [];
  for (const linha of linhas) {
    const avaliacao = avaliarProduto(linha, ctx);
    if (!avaliacao.custoMudou || avaliacao.sugerido === null) continue;
    const abaixoDoSugerido = linha.preco_centavos < avaliacao.sugerido;
    if (!abaixoDoSugerido && !avaliacao.abaixo) continue;
    items.push({
      produto_id: linha.id,
      nome: linha.nome,
      preco_atual_centavos: linha.preco_centavos,
      preco_sugerido_centavos: avaliacao.sugerido,
      preco_minimo_centavos: avaliacao.precoMinimo,
      custo_unitario_centavos: avaliacao.custoCentavos,
      motivo: avaliacao.abaixo ? 'abaixo_da_margem_minima' : 'abaixo_do_preco_sugerido',
    });
  }
  return { items, total: items.length };
}

/** Corpo opcional de aplicar-sugestao: só serve para conferir o valor exato que o lojista viu. */
function validarAplicarSugestao(corpo) {
  const obj = corpo === undefined || corpo === null ? {} : objetoSimples(corpo);
  if (!obj) throw regraDeNegocio(MSG_DADOS);
  if (obj.preco_sugerido_centavos === undefined) return null;
  if (!Number.isSafeInteger(obj.preco_sugerido_centavos) || obj.preco_sugerido_centavos < 0) {
    throw regraDeNegocio('preco_sugerido_centavos inválido: envie centavos inteiros ou nada.');
  }
  return obj.preco_sugerido_centavos;
}

/**
 * Aplica a sugestão calculada AGORA pelo servidor. Se o cliente mandar um valor, precisa ser
 * exatamente igual (senão 409: sugestão obsoleta). O preço nunca vem do cliente por esta via.
 */
async function aplicarSugestao(pool, organizationId, id, corpo, usuarioId) {
  const enviado = validarAplicarSugestao(corpo);
  return emTransacao(pool, async (cliente) => {
    const atual = await travarProduto(cliente, organizationId, id);
    if (!atual.ativo) throw regraDeNegocio(MSG_DESATIVADO, 409);
    if (atual.receita_id === null) throw regraDeNegocio(MSG_SEM_RECEITA_SUGESTAO, 409);

    const ctx = await custo.carregarContexto(cliente, organizationId, [atual.receita_id]);
    const avaliacao = avaliarProduto(atual, ctx);
    if (avaliacao.sugerido === null) throw regraDeNegocio(MSG_SEM_RECEITA_SUGESTAO, 409);
    const sugerido = avaliacao.sugerido;

    if (enviado !== null && enviado !== sugerido) {
      throw erroSugestao(MSG_SUGESTAO_OBSOLETA, 409, sugerido);
    }
    if (sugerido === atual.preco_centavos) throw regraDeNegocio(MSG_SUGESTAO_IGUAL, 409);
    if (atual.preco_centavos > 0 && sugerido > FATOR_SUGESTAO_ALTA * atual.preco_centavos) {
      throw erroSugestao(MSG_SUGESTAO_ALTA, 409, sugerido);
    }

    const novo = { ...atual, preco_centavos: sugerido };
    const avaliacaoNova = avaliarProduto(novo, ctx);
    if (avaliacaoNova.abaixo) throw erroTrava(avaliacaoNova.precoMinimo);
    if (FLAGS.some((f) => atual[f])) exigirPublicavel(novo, avaliacaoNova);

    await cliente.query(
      'UPDATE products SET preco_centavos = $1, updated_at = now() WHERE id = $2 AND organization_id = $3',
      [sugerido, id, organizationId]
    );
    await registrarAtividade(cliente, {
      organizationId,
      usuarioId,
      acao: 'produto_sugestao_aplicada',
      detalhes: { produto_id: id, preco_anterior_centavos: atual.preco_centavos, preco_centavos: sugerido },
    });
    return buscarNaTransacao(cliente, organizationId, id);
  });
}

function validarCanal(valor) {
  if (typeof valor !== 'string' || !CANAIS.includes(valor)) throw regraDeNegocio(MSG_CANAL_INVALIDO);
  return valor;
}

/** Vincula o código externo do produto num canal. Um código por canal, um canal por produto. */
async function vincularCanal(pool, organizationId, id, corpo, usuarioId) {
  const obj = objetoSimples(corpo);
  if (!obj) throw regraDeNegocio(MSG_DADOS);
  const canal = validarCanal(obj.canal);
  const codigo = nomeValido(obj.codigo_externo, MAX_CODIGO_EXTERNO);
  if (codigo === null) throw regraDeNegocio('Código externo inválido: use de 1 a 100 caracteres.');

  return emTransacao(pool, async (cliente) => {
    await travarProduto(cliente, organizationId, id);
    try {
      await cliente.query(
        `INSERT INTO product_channel_links (organization_id, product_id, canal, codigo_externo)
         VALUES ($1, $2, $3, $4)`,
        [organizationId, id, canal, codigo]
      );
    } catch (erro) {
      throw traduzirErroUnico(erro);
    }
    await registrarAtividade(cliente, {
      organizationId,
      usuarioId,
      acao: 'produto_canal_vinculado',
      detalhes: { produto_id: id, canal },
    });
    return { produto_id: id, canal, codigo_externo: codigo };
  });
}

/** Remove o vínculo do produto num canal. Idempotente: canal sem vínculo responde removido = false. */
async function desvincularCanal(pool, organizationId, id, corpo, usuarioId) {
  const obj = objetoSimples(corpo);
  if (!obj) throw regraDeNegocio(MSG_DADOS);
  const canal = validarCanal(obj.canal);

  return emTransacao(pool, async (cliente) => {
    await travarProduto(cliente, organizationId, id);
    const { rowCount } = await cliente.query(
      'DELETE FROM product_channel_links WHERE organization_id = $1 AND product_id = $2 AND canal = $3',
      [organizationId, id, canal]
    );
    if (rowCount > 0) {
      await registrarAtividade(cliente, {
        organizationId,
        usuarioId,
        acao: 'produto_canal_removido',
        detalhes: { produto_id: id, canal },
      });
    }
    return { produto_id: id, canal, removido: rowCount > 0 };
  });
}

module.exports = {
  // Puras (testadas direto)
  validarCampos,
  validarConsulta,
  validarAplicarSugestao,
  faixaComOpcoes,
  avaliarProduto,
  exigirPublicavel,
  erroTrava,
  // Casos de uso
  listarProdutos,
  simularFicha,
  buscarProduto,
  criarProduto,
  atualizarProduto,
  desativarProduto,
  listarSugestoes,
  aplicarSugestao,
  vincularCanal,
  desvincularCanal,
  // Mensagens e constantes usadas pelas rotas e pelos testes
  CANAIS,
  FLAGS,
  MSG_DADOS,
  MSG_NAO_ENCONTRADO,
  MSG_TRAVA,
  MSG_PRECO_ZERO,
  MSG_SEM_CUSTO,
  MSG_RECURSO,
  MSG_CANAL_EM_USO,
  MSG_RECEITA_INVALIDA,
};
