'use strict';
/**
 * Ferramentas de ESCRITA da Trufinha (whitelist). Cada uma tem três passos:
 *  - propor(ctx, args): valida com os validadores dos módulos, lê o estado atual e devolve
 *    { resumo, detalhes, antes, entrada, modulos }. NÃO altera nada.
 *  - executar(tx, ctx, entrada): roda na transação da confirmação (tx = adaptador de pool sobre a
 *    MESMA conexão) e devolve { antes, efeito }.
 *  - desfazer(tx, ctx, acao): volta ao estado anterior, ou recusa (409) se algo mudou/depende.
 * Fora da lista: cancelar pedido, pagamentos, fidelidade, apagar de forma definitiva, usuários,
 * plano e segurança. Dinheiro sempre em centavos inteiros.
 */
const { regraDeNegocio } = require('../../utils/http');
const { idDoParametro } = require('../../middlewares/tenant');
const insumos = require('../insumos/servico');
const receitas = require('../receitas/servico');
const CATEGORIAS_RECEITA = receitas.CATEGORIAS;
const produtos = require('../produtos/servico');
const clientes = require('../clientes/servico');
const pedidos = require('../pedidos/servico');
const { validarGasto } = require('../financeiro/rotas');
const {
  centavosParaReais, dinheiro, fotoDaLinha, restaurarLinha, mesmoInstante, apagarCriado,
  MSG_MUDOU_DEPOIS,
} = require('./util');

const S = { type: 'string' };
const N = { type: 'integer' };
const B = { type: 'boolean' };
const NUM = { type: 'number' };
const obj = (properties, required = []) => ({ type: 'object', properties, ...(required.length ? { required } : {}) });

const det = (rotulo, antes, depois) => ({ rotulo, antes: antes === undefined || antes === null ? null : String(antes), depois: depois === undefined || depois === null ? null : String(depois) });
const sim = (v) => (v ? 'sim' : 'não');
const tem = (v) => v !== undefined && v !== null;

function exigirId(v, nome = 'id') {
  const id = idDoParametro(v);
  if (id === null) throw regraDeNegocio(`Informe o ${nome} (número inteiro).`);
  return id;
}
function exigirTexto(v, nome) {
  if (typeof v !== 'string' || !v.trim()) throw regraDeNegocio(`Informe ${nome}.`);
  return v.trim();
}
function exigirAlgo(corpo, msg = 'Nada para alterar: informe ao menos um campo novo.') {
  if (Object.keys(corpo).length === 0) throw regraDeNegocio(msg);
}

async function tempo(q, tabela, org, id) {
  const f = await fotoDaLinha(q, tabela, org, id);
  return f ? f.updated_at : null;
}

/** Linha travada, existente e ainda igual ao que a ação deixou (senão 409). */
async function exigirInalterado(q, tabela, org, id, efeito) {
  const atual = await fotoDaLinha(q, tabela, org, id, { travar: true });
  if (!atual) throw regraDeNegocio('Não dá para desfazer: esse cadastro não existe mais.', 409);
  if (!mesmoInstante(atual.updated_at, efeito.updated_at)) throw regraDeNegocio(MSG_MUDOU_DEPOIS, 409);
  return atual;
}

async function nomeLivre(pool, tabela, org, nome, exceto = null) {
  const { rows } = await pool.query(
    `SELECT id FROM ${tabela} WHERE organization_id = $1 AND lower(nome) = lower($2) AND ($3::bigint IS NULL OR id <> $3)`,
    [org, nome, exceto]
  );
  if (rows.length) throw regraDeNegocio(`Já existe um cadastro chamado "${nome}".`, 409);
}

async function carregarFoto(pool, tabela, org, id, msg) {
  const f = await fotoDaLinha(pool, tabela, org, id);
  if (!f) throw regraDeNegocio(msg, 404);
  return f;
}

// ---------------------------------------------------------------------------
// Insumos
// ---------------------------------------------------------------------------
const PARAMS_INSUMO = {
  nome: S,
  tipo: { type: 'string', enum: ['ingrediente', 'embalagem', 'utensilio'] },
  quantidade_embalagem: NUM,
  unidade_embalagem: { type: 'string', enum: ['g', 'kg', 'ml', 'L', 'un'] },
  preco_centavos: N,
  alergenos: { type: 'array', items: S },
};

function corpoInsumo(a, criacao) {
  const c = {};
  if (tem(a.nome)) c.nome = a.nome;
  if (tem(a.tipo)) c.tipo = a.tipo;
  if (tem(a.quantidade_embalagem) || tem(a.unidade_embalagem)) {
    if (!tem(a.quantidade_embalagem) || !tem(a.unidade_embalagem)) throw regraDeNegocio('Informe quantidade_embalagem e unidade_embalagem juntas.');
    c.embalagem = { quantidade: String(a.quantidade_embalagem), unidade: a.unidade_embalagem };
  }
  if (tem(a.preco_centavos)) c.preco = centavosParaReais(a.preco_centavos, 'Preço');
  if (tem(a.alergenos)) c.alergenos = a.alergenos;
  if (!criacao && tem(a.ativo)) c.ativo = a.ativo;
  return c;
}

const criarInsumo = {
  modulos: ['insumos'],
  descricao: 'PROPÕE criar um insumo (ingrediente, embalagem ou utensílio) na despensa. Preço em centavos da embalagem inteira. Só executa após confirmação.',
  parametros: obj(PARAMS_INSUMO, ['nome', 'quantidade_embalagem', 'unidade_embalagem', 'preco_centavos']),
  async propor({ pool, organizationId }, a) {
    const corpo = corpoInsumo(a, true);
    insumos.validarCorpo(corpo, { criacao: true });
    await nomeLivre(pool, 'ingredients', organizationId, corpo.nome);
    return {
      resumo: `Criar insumo ${corpo.nome} (${a.quantidade_embalagem} ${a.unidade_embalagem} por ${dinheiro(a.preco_centavos)})`,
      detalhes: [det('Nome', null, corpo.nome), det('Tipo', null, corpo.tipo || 'ingrediente'),
        det('Embalagem', null, `${a.quantidade_embalagem} ${a.unidade_embalagem}`), det('Preço da embalagem', null, dinheiro(a.preco_centavos)),
        ...(a.alergenos?.length ? [det('Alérgenos', null, a.alergenos.join(', '))] : [])],
      antes: null,
      entrada: { corpo },
    };
  },
  async executar(tx, { organizationId, userId }, entrada) {
    const r = await insumos.criarInsumo(tx, organizationId, entrada.corpo, userId);
    return { antes: null, efeito: { id: Number(r.id), updated_at: await tempo(tx, 'ingredients', organizationId, Number(r.id)) } };
  },
  async desfazer(tx, { organizationId }, acao) {
    const id = acao.efeito.id;
    await exigirInalterado(tx, 'ingredients', organizationId, id, acao.efeito);
    await tx.query('DELETE FROM ingredient_price_history WHERE organization_id = $1 AND ingredient_id = $2', [organizationId, id]);
    await apagarCriado(tx, 'DELETE FROM ingredients WHERE organization_id = $1 AND id = $2', [organizationId, id]);
  },
};

const alterarInsumo = {
  modulos: ['insumos', 'receitas'],
  descricao: 'PROPÕE alterar um insumo existente (nome, preço, embalagem, alérgenos, ativo). Informe só o que muda. Só executa após confirmação.',
  parametros: obj({ id: N, ...PARAMS_INSUMO, ativo: B }, ['id']),
  async propor({ pool, organizationId }, a) {
    const id = exigirId(a.id);
    const antes = await carregarFoto(pool, 'ingredients', organizationId, id, 'Insumo não encontrado.');
    const corpo = corpoInsumo(a, false);
    exigirAlgo(corpo);
    insumos.validarCorpo(corpo, { criacao: false });
    if (corpo.nome) await nomeLivre(pool, 'ingredients', organizationId, corpo.nome, id);
    const detalhes = [];
    if (corpo.nome) detalhes.push(det('Nome', antes.nome, corpo.nome));
    if (corpo.tipo) detalhes.push(det('Tipo', antes.tipo, corpo.tipo));
    if (corpo.embalagem) detalhes.push(det('Embalagem', `${Number(antes.tamanho_embalagem_base)} ${antes.unidade_base}`, `${a.quantidade_embalagem} ${a.unidade_embalagem}`));
    if (tem(a.preco_centavos)) detalhes.push(det('Preço da embalagem', dinheiro(antes.preco_embalagem_centavos), dinheiro(a.preco_centavos)));
    if (corpo.alergenos) detalhes.push(det('Alérgenos', (antes.alergenos || []).join(', ') || 'nenhum', corpo.alergenos.join(', ') || 'nenhum'));
    if (tem(corpo.ativo)) detalhes.push(det('Ativo', sim(antes.ativo), sim(corpo.ativo)));
    return { resumo: `Alterar insumo ${antes.nome}`, detalhes, antes, entrada: { id, corpo } };
  },
  async executar(tx, { organizationId, userId }, entrada) {
    const antes = await fotoDaLinha(tx, 'ingredients', organizationId, entrada.id, { travar: true });
    if (!antes) throw regraDeNegocio('Insumo não encontrado.', 404);
    await insumos.atualizarInsumo(tx, organizationId, entrada.id, entrada.corpo, userId);
    return { antes, efeito: { id: entrada.id, updated_at: await tempo(tx, 'ingredients', organizationId, entrada.id) } };
  },
  async desfazer(tx, { organizationId, userId }, acao) {
    const id = acao.efeito.id;
    const atual = await exigirInalterado(tx, 'ingredients', organizationId, id, acao.efeito);
    await restaurarLinha(tx, 'ingredients', organizationId, id, acao.antes);
    if (String(atual.preco_embalagem_centavos) !== String(acao.antes.preco_embalagem_centavos)
      || Number(atual.tamanho_embalagem_base) !== Number(acao.antes.tamanho_embalagem_base)) {
      await tx.query(
        `INSERT INTO ingredient_price_history (organization_id, ingredient_id, preco_embalagem_centavos, tamanho_embalagem_base, alterado_por)
         VALUES ($1, $2, $3, $4, $5)`,
        [organizationId, id, acao.antes.preco_embalagem_centavos, acao.antes.tamanho_embalagem_base, userId]
      );
    }
  },
};

// ---------------------------------------------------------------------------
// Receitas
// ---------------------------------------------------------------------------
const PARAMS_RECEITA = {
  nome: S,
  rendimento_unidades: NUM,
  categoria: { type: 'string', enum: [...CATEGORIAS_RECEITA], description: 'Use exatamente um destes valores.' },
  tempo_minutos: N,
  valor_hora_centavos: N,
  embalagem_por_unidade_centavos: N,
  indiretos_percentual: NUM,
  markup_percentual: NUM,
  peso_por_unidade_g: NUM,
  validade_dias: N,
  itens: {
    type: 'array',
    description: 'Lista COMPLETA de ingredientes (substitui a anterior).',
    items: obj({ ingrediente_id: N, quantidade: NUM, unidade: { type: 'string', enum: ['g', 'kg', 'ml', 'L', 'un'] }, perda_percentual: NUM }, ['ingrediente_id', 'quantidade', 'unidade']),
  },
};

async function carregarReceitaFotos(q, org, id, travar = false) {
  const receita = await fotoDaLinha(q, 'recipes', org, id, { travar });
  if (!receita) return null;
  const itens = (await q.query('SELECT to_jsonb(t) AS f FROM recipe_items t WHERE organization_id = $1 AND recipe_id = $2 ORDER BY id', [org, id])).rows.map((r) => r.f);
  const opcoes = (await q.query('SELECT to_jsonb(t) AS f FROM recipe_options t WHERE organization_id = $1 AND recipe_id = $2 ORDER BY id', [org, id])).rows.map((r) => r.f);
  return { receita, itens, opcoes };
}

/** Corpo completo (formato do serviço) a partir das fotos do banco, com as mudanças por cima. */
function corpoReceitaDe(base, a) {
  const r = base ? base.receita : {};
  const corpo = base ? {
    nome: r.nome,
    rendimento_unidades: String(r.rendimento_unidades),
    peso_por_unidade_g: r.peso_por_unidade_g === null ? null : String(r.peso_por_unidade_g),
    tempo_minutos: Number(r.horas) * 60 + Number(r.minutos),
    valor_hora: centavosParaReais(Number(r.valor_hora_centavos)),
    indiretos_percentual: String(r.indiretos_percentual),
    markup_percentual: String(r.markup_percentual),
    categoria: r.categoria,
    validade_dias: r.validade_dias,
    embalagem_por_unidade: centavosParaReais(Number(r.embalagem_por_unidade_centavos)),
    itens: base.itens.map((i) => ({ ingrediente_id: Number(i.ingredient_id), quantidade: String(i.quantidade), unidade: i.unidade, perda_percentual: String(i.perda_percentual) })),
    opcoes: base.opcoes.map((o) => ({ grupo: o.grupo, nome: o.nome, custo_adicional: centavosParaReais(Number(o.custo_adicional_centavos)), preco_adicional: centavosParaReais(Number(o.preco_adicional_centavos)) })),
  } : { opcoes: [] };
  if (tem(a.nome)) corpo.nome = a.nome;
  if (tem(a.rendimento_unidades)) corpo.rendimento_unidades = String(a.rendimento_unidades);
  if (tem(a.categoria)) corpo.categoria = a.categoria;
  if (tem(a.tempo_minutos)) corpo.tempo_minutos = a.tempo_minutos;
  if (tem(a.valor_hora_centavos)) corpo.valor_hora = centavosParaReais(a.valor_hora_centavos, 'Valor da hora');
  if (tem(a.embalagem_por_unidade_centavos)) corpo.embalagem_por_unidade = centavosParaReais(a.embalagem_por_unidade_centavos, 'Embalagem por unidade');
  if (tem(a.indiretos_percentual)) corpo.indiretos_percentual = String(a.indiretos_percentual);
  if (tem(a.markup_percentual)) corpo.markup_percentual = String(a.markup_percentual);
  if (tem(a.peso_por_unidade_g)) corpo.peso_por_unidade_g = String(a.peso_por_unidade_g);
  if (tem(a.validade_dias)) corpo.validade_dias = a.validade_dias;
  if (tem(a.itens)) {
    if (!Array.isArray(a.itens)) throw regraDeNegocio('Itens inválidos: envie uma lista de ingredientes.');
    corpo.itens = a.itens.map((i) => ({
      ingrediente_id: i && i.ingrediente_id,
      quantidade: i && tem(i.quantidade) ? String(i.quantidade) : undefined,
      unidade: i && i.unidade,
      perda_percentual: i && tem(i.perda_percentual) ? String(i.perda_percentual) : undefined,
    }));
  }
  return corpo;
}

async function nomesDeInsumos(pool, org, itens) {
  const ids = [...new Set(itens.map((i) => i.ingrediente_id))];
  const { rows } = await pool.query('SELECT id, nome, ativo FROM ingredients WHERE organization_id = $1 AND id = ANY($2::bigint[])', [org, ids]);
  const mapa = new Map(rows.map((r) => [Number(r.id), r]));
  for (const id of ids) {
    if (!mapa.has(id)) throw regraDeNegocio(`O insumo ${id} não existe nesta loja. Consulte listar_insumos.`);
  }
  return mapa;
}

const qtd = (q) => Number(q).toLocaleString('pt-BR', { maximumFractionDigits: 3 });
const textoItens = (itens, nomes) => itens.map((i) => `${qtd(i.quantidade)} ${i.unidade} ${nomes.get(Number(i.ingrediente_id))?.nome ?? i.ingrediente_id}`).join('; ') || 'nenhum';

const criarReceita = {
  modulos: ['receitas'],
  descricao: 'PROPÕE criar uma receita com ingredientes (use ids de listar_insumos). Valores em centavos; tempo em minutos. Só executa após confirmação.',
  parametros: obj(PARAMS_RECEITA, ['nome', 'rendimento_unidades', 'itens']),
  async propor({ pool, organizationId }, a) {
    const corpo = corpoReceitaDe(null, a);
    const dados = receitas.validarReceitaEntrada(corpo);
    await nomeLivre(pool, 'recipes', organizationId, dados.nome);
    const nomes = await nomesDeInsumos(pool, organizationId, dados.itens);
    return {
      resumo: `Criar receita ${dados.nome} com ${dados.itens.length} ingrediente${dados.itens.length === 1 ? '' : 's'}`,
      detalhes: [det('Nome', null, dados.nome), det('Rendimento', null, `${Number(dados.rendimento_unidades)} unidades`), det('Categoria', null, dados.categoria),
        det('Ingredientes', null, textoItens(dados.itens, nomes))],
      antes: null,
      entrada: { corpo },
    };
  },
  async executar(tx, { organizationId, userId }, entrada) {
    const r = await receitas.criarReceita(tx, organizationId, entrada.corpo, userId);
    return { antes: null, efeito: { id: Number(r.id), updated_at: await tempo(tx, 'recipes', organizationId, Number(r.id)) } };
  },
  async desfazer(tx, { organizationId }, acao) {
    const id = acao.efeito.id;
    await exigirInalterado(tx, 'recipes', organizationId, id, acao.efeito);
    await tx.query('DELETE FROM recipe_options WHERE organization_id = $1 AND recipe_id = $2', [organizationId, id]);
    await tx.query('DELETE FROM recipe_items WHERE organization_id = $1 AND recipe_id = $2', [organizationId, id]);
    await apagarCriado(tx, 'DELETE FROM recipes WHERE organization_id = $1 AND id = $2', [organizationId, id]);
  },
};

const alterarReceita = {
  modulos: ['receitas', 'produtos'],
  descricao: 'PROPÕE alterar uma receita (nome, rendimento, categoria, tempo, valores, ingredientes). Informe só o que muda; se enviar itens, envie a lista completa. Só executa após confirmação.',
  parametros: obj({ id: N, ...PARAMS_RECEITA }, ['id']),
  async propor({ pool, organizationId }, a) {
    const id = exigirId(a.id);
    const base = await carregarReceitaFotos(pool, organizationId, id);
    if (!base) throw regraDeNegocio('Receita não encontrada.', 404);
    const campos = Object.keys(a).filter((k) => k !== 'id' && tem(a[k]));
    exigirAlgo(campos);
    const corpo = corpoReceitaDe(base, a);
    const dados = receitas.validarReceitaEntrada(corpo);
    if (tem(a.nome)) await nomeLivre(pool, 'recipes', organizationId, dados.nome, id);
    const r = base.receita;
    const detalhes = [];
    if (tem(a.nome)) detalhes.push(det('Nome', r.nome, dados.nome));
    if (tem(a.rendimento_unidades)) detalhes.push(det('Rendimento', `${Number(r.rendimento_unidades)} unidades`, `${Number(dados.rendimento_unidades)} unidades`));
    if (tem(a.categoria)) detalhes.push(det('Categoria', r.categoria, dados.categoria));
    if (tem(a.tempo_minutos)) detalhes.push(det('Tempo de preparo', `${Number(r.horas) * 60 + Number(r.minutos)} min`, `${a.tempo_minutos} min`));
    if (tem(a.valor_hora_centavos)) detalhes.push(det('Valor da hora', dinheiro(r.valor_hora_centavos), dinheiro(a.valor_hora_centavos)));
    if (tem(a.embalagem_por_unidade_centavos)) detalhes.push(det('Embalagem por unidade', dinheiro(r.embalagem_por_unidade_centavos), dinheiro(a.embalagem_por_unidade_centavos)));
    if (tem(a.indiretos_percentual)) detalhes.push(det('Indiretos', `${Number(r.indiretos_percentual)}%`, `${a.indiretos_percentual}%`));
    if (tem(a.markup_percentual)) detalhes.push(det('Markup', `${Number(r.markup_percentual)}%`, `${a.markup_percentual}%`));
    if (tem(a.peso_por_unidade_g)) detalhes.push(det('Peso por unidade', r.peso_por_unidade_g === null ? null : `${Number(r.peso_por_unidade_g)} g`, `${a.peso_por_unidade_g} g`));
    if (tem(a.validade_dias)) detalhes.push(det('Validade', r.validade_dias === null ? null : `${r.validade_dias} dias`, `${a.validade_dias} dias`));
    if (tem(a.itens)) {
      const nomes = await nomesDeInsumos(pool, organizationId, [...dados.itens, ...base.itens.map((i) => ({ ingrediente_id: Number(i.ingredient_id) }))]);
      const antigos = base.itens.map((i) => ({ ingrediente_id: Number(i.ingredient_id), quantidade: Number(i.quantidade), unidade: i.unidade }));
      detalhes.push(det('Ingredientes', textoItens(antigos, nomes), textoItens(dados.itens.map((i) => ({ ...i, quantidade: Number(i.quantidade) })), nomes)));
    }
    return { resumo: `Alterar receita ${r.nome}`, detalhes, antes: base, entrada: { id, corpo } };
  },
  async executar(tx, { organizationId, userId }, entrada) {
    const antes = await carregarReceitaFotos(tx, organizationId, entrada.id, true);
    if (!antes) throw regraDeNegocio('Receita não encontrada.', 404);
    await receitas.atualizarReceita(tx, organizationId, entrada.id, entrada.corpo, userId);
    return { antes, efeito: { id: entrada.id, updated_at: await tempo(tx, 'recipes', organizationId, entrada.id) } };
  },
  async desfazer(tx, { organizationId }, acao) {
    const id = acao.efeito.id;
    await exigirInalterado(tx, 'recipes', organizationId, id, acao.efeito);
    await restaurarLinha(tx, 'recipes', organizationId, id, acao.antes.receita);
    await tx.query('DELETE FROM recipe_options WHERE organization_id = $1 AND recipe_id = $2', [organizationId, id]);
    await tx.query('DELETE FROM recipe_items WHERE organization_id = $1 AND recipe_id = $2', [organizationId, id]);
    if (acao.antes.itens.length) {
      await tx.query('INSERT INTO recipe_items SELECT * FROM jsonb_populate_recordset(NULL::recipe_items, $1::jsonb)', [JSON.stringify(acao.antes.itens)]);
    }
    if (acao.antes.opcoes.length) {
      await tx.query('INSERT INTO recipe_options SELECT * FROM jsonb_populate_recordset(NULL::recipe_options, $1::jsonb)', [JSON.stringify(acao.antes.opcoes)]);
    }
  },
};

// ---------------------------------------------------------------------------
// Sabores / produtos
// ---------------------------------------------------------------------------
const PARAMS_PRODUTO = {
  nome: S,
  preco_centavos: N,
  receita_id: N,
  descricao: S,
  tipo_venda: { type: 'string', enum: ['pronta_entrega', 'encomenda'] },
  antecedencia_horas: N,
  publicado_loja: B,
  publicado_pdv: B,
  publicado_delivery: B,
};

function corpoProduto(a, criacao) {
  const c = {};
  for (const k of ['nome', 'descricao', 'receita_id', 'tipo_venda', 'antecedencia_horas', 'publicado_loja', 'publicado_pdv', 'publicado_delivery']) {
    if (tem(a[k])) c[k] = a[k];
  }
  if (tem(a.preco_centavos)) c.preco = centavosParaReais(a.preco_centavos, 'Preço');
  if (!criacao && tem(a.ativo)) c.ativo = a.ativo;
  return c;
}

const ROTULOS_PRODUTO = { nome: 'Nome', descricao: 'Descrição', receita_id: 'Receita (id)', tipo_venda: 'Tipo de venda', antecedencia_horas: 'Antecedência (h)', publicado_loja: 'Na loja', publicado_pdv: 'No balcão', publicado_delivery: 'No delivery', ativo: 'Ativo' };

const criarProduto = {
  modulos: ['produtos'],
  descricao: 'PROPÕE criar um sabor/produto vendável com preço em centavos (opcional: receita_id para custo automático). Só executa após confirmação.',
  parametros: obj(PARAMS_PRODUTO, ['nome', 'preco_centavos']),
  async propor({ pool, organizationId }, a) {
    const corpo = corpoProduto(a, true);
    produtos.validarCampos(corpo, { criacao: true });
    await nomeLivre(pool, 'products', organizationId, corpo.nome);
    if (corpo.receita_id) await carregarFoto(pool, 'recipes', organizationId, corpo.receita_id, 'Receita não encontrada.');
    return {
      resumo: `Criar sabor ${corpo.nome} por ${dinheiro(a.preco_centavos)}`,
      detalhes: [det('Nome', null, corpo.nome), det('Preço', null, dinheiro(a.preco_centavos)), ...(corpo.receita_id ? [det('Receita (id)', null, corpo.receita_id)] : [])],
      antes: null,
      entrada: { corpo },
    };
  },
  async executar(tx, { organizationId, userId }, entrada) {
    const r = await produtos.criarProduto(tx, organizationId, entrada.corpo, userId);
    return { antes: null, efeito: { id: Number(r.id), updated_at: await tempo(tx, 'products', organizationId, Number(r.id)) } };
  },
  async desfazer(tx, { organizationId }, acao) {
    const id = acao.efeito.id;
    await exigirInalterado(tx, 'products', organizationId, id, acao.efeito);
    await tx.query('DELETE FROM product_channel_links WHERE organization_id = $1 AND product_id = $2', [organizationId, id]);
    await apagarCriado(tx, 'DELETE FROM products WHERE organization_id = $1 AND id = $2', [organizationId, id]);
  },
};

const alterarProduto = {
  modulos: ['produtos'],
  descricao: 'PROPÕE alterar um sabor/produto (nome, preço em centavos, ativo, canais publicados). Informe só o que muda. Só executa após confirmação.',
  parametros: obj({ id: N, ...PARAMS_PRODUTO, ativo: B }, ['id']),
  async propor({ pool, organizationId }, a) {
    const id = exigirId(a.id);
    const antes = await carregarFoto(pool, 'products', organizationId, id, 'Produto não encontrado.');
    const corpo = corpoProduto(a, false);
    exigirAlgo(corpo);
    produtos.validarCampos(corpo, { criacao: false });
    if (corpo.nome) await nomeLivre(pool, 'products', organizationId, corpo.nome, id);
    if (corpo.receita_id) await carregarFoto(pool, 'recipes', organizationId, corpo.receita_id, 'Receita não encontrada.');
    const detalhes = [];
    for (const [k, rotulo] of Object.entries(ROTULOS_PRODUTO)) {
      if (!tem(corpo[k])) continue;
      const fmt = (v) => (typeof v === 'boolean' ? sim(v) : v);
      detalhes.push(det(rotulo, fmt(antes[k]), fmt(corpo[k])));
    }
    if (corpo.preco) detalhes.push(det('Preço', dinheiro(antes.preco_centavos), dinheiro(a.preco_centavos)));
    return { resumo: `Alterar sabor ${antes.nome}`, detalhes, antes, entrada: { id, corpo } };
  },
  async executar(tx, { organizationId, userId }, entrada) {
    const antes = await fotoDaLinha(tx, 'products', organizationId, entrada.id, { travar: true });
    if (!antes) throw regraDeNegocio('Produto não encontrado.', 404);
    await produtos.atualizarProduto(tx, organizationId, entrada.id, entrada.corpo, userId);
    return { antes, efeito: { id: entrada.id, updated_at: await tempo(tx, 'products', organizationId, entrada.id) } };
  },
  async desfazer(tx, { organizationId }, acao) {
    const id = acao.efeito.id;
    await exigirInalterado(tx, 'products', organizationId, id, acao.efeito);
    await restaurarLinha(tx, 'products', organizationId, id, acao.antes);
  },
};

// ---------------------------------------------------------------------------
// Clientes
// ---------------------------------------------------------------------------
const PARAMS_CLIENTE = { nome: S, telefone: S, email: S, data_nascimento: S, observacoes: S, aceita_marketing: B };

function corpoCliente(a) {
  const c = {};
  for (const k of Object.keys(PARAMS_CLIENTE)) if (tem(a[k])) c[k] = a[k];
  return c;
}

const criarCliente = {
  modulos: ['clientes'],
  descricao: 'PROPÕE cadastrar uma cliente (nome, telefone com DDD, e-mail, nascimento AAAA-MM-DD, observações). Só executa após confirmação.',
  parametros: obj(PARAMS_CLIENTE, ['nome']),
  async propor(_ctx, a) {
    const corpo = corpoCliente(a);
    const dados = clientes.validarDadosCliente(corpo, { criacao: true });
    return {
      resumo: `Cadastrar cliente ${dados.nome}`,
      detalhes: [det('Nome', null, dados.nome), ...(dados.telefone ? [det('Telefone', null, dados.telefone)] : []), ...(dados.email ? [det('E-mail', null, dados.email)] : [])],
      antes: null,
      entrada: { corpo },
    };
  },
  async executar(tx, { organizationId, userId }, entrada) {
    const r = await clientes.criarCliente(tx, organizationId, entrada.corpo, userId);
    return { antes: null, efeito: { id: Number(r.id), updated_at: await tempo(tx, 'customers', organizationId, Number(r.id)) } };
  },
  async desfazer(tx, { organizationId }, acao) {
    const id = acao.efeito.id;
    await exigirInalterado(tx, 'customers', organizationId, id, acao.efeito);
    await apagarCriado(tx, 'DELETE FROM customers WHERE organization_id = $1 AND id = $2', [organizationId, id]);
  },
};

const alterarCliente = {
  modulos: ['clientes'],
  descricao: 'PROPÕE alterar dados de uma cliente (nome, telefone, e-mail, nascimento, observações, aceita marketing). Só executa após confirmação.',
  parametros: obj({ id: N, ...PARAMS_CLIENTE }, ['id']),
  async propor({ pool, organizationId }, a) {
    const id = exigirId(a.id);
    const antes = await carregarFoto(pool, 'customers', organizationId, id, 'Cliente não encontrada.');
    if (antes.anonimizado_em) throw regraDeNegocio('Esta cliente foi anonimizada e não pode ser alterada.', 409);
    const corpo = corpoCliente(a);
    exigirAlgo(corpo);
    const dados = clientes.validarDadosCliente(corpo, { criacao: false });
    const rotulos = { nome: 'Nome', telefone: 'Telefone', email: 'E-mail', data_nascimento: 'Nascimento', observacoes: 'Observações', aceita_marketing: 'Aceita marketing' };
    const detalhes = Object.keys(dados).map((k) => det(rotulos[k], typeof antes[k] === 'boolean' ? sim(antes[k]) : antes[k], typeof dados[k] === 'boolean' ? sim(dados[k]) : dados[k]));
    return { resumo: `Alterar cliente ${antes.nome}`, detalhes, antes, entrada: { id, corpo } };
  },
  async executar(tx, { organizationId, userId }, entrada) {
    const antes = await fotoDaLinha(tx, 'customers', organizationId, entrada.id, { travar: true });
    if (!antes) throw regraDeNegocio('Cliente não encontrada.', 404);
    await clientes.atualizarCliente(tx, organizationId, entrada.id, entrada.corpo, userId);
    return { antes, efeito: { id: entrada.id, updated_at: await tempo(tx, 'customers', organizationId, entrada.id) } };
  },
  async desfazer(tx, { organizationId }, acao) {
    const id = acao.efeito.id;
    await exigirInalterado(tx, 'customers', organizationId, id, acao.efeito);
    await restaurarLinha(tx, 'customers', organizationId, id, acao.antes);
  },
};

// ---------------------------------------------------------------------------
// Gastos
// ---------------------------------------------------------------------------
const PARAMS_GASTO = { data: S, descricao: S, categoria: S, valor_centavos: N };

const criarGasto = {
  modulos: ['financeiro'],
  descricao: 'PROPÕE registrar um gasto (data AAAA-MM-DD, descrição, categoria, valor em centavos). Só executa após confirmação.',
  parametros: obj(PARAMS_GASTO, ['data', 'descricao', 'valor_centavos']),
  async propor(_ctx, a) {
    const corpo = {};
    for (const k of Object.keys(PARAMS_GASTO)) if (tem(a[k])) corpo[k] = a[k];
    const d = validarGasto(corpo, false);
    return {
      resumo: `Registrar gasto ${d.descricao} de ${dinheiro(d.valor_centavos)}`,
      detalhes: [det('Data', null, d.data), det('Descrição', null, d.descricao), det('Categoria', null, d.categoria || 'outros'), det('Valor', null, dinheiro(d.valor_centavos))],
      antes: null,
      entrada: { corpo },
    };
  },
  async executar(tx, { organizationId, userId }, entrada) {
    const d = validarGasto(entrada.corpo, false);
    const { rows } = await tx.query(
      `INSERT INTO gastos_extras (organization_id, data, descricao, categoria, valor_centavos, criado_por)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, updated_at`,
      [organizationId, d.data, d.descricao, d.categoria || 'outros', d.valor_centavos, userId]
    );
    const f = await fotoDaLinha(tx, 'gastos_extras', organizationId, Number(rows[0].id));
    return { antes: null, efeito: { id: Number(rows[0].id), updated_at: f.updated_at } };
  },
  async desfazer(tx, { organizationId }, acao) {
    const id = acao.efeito.id;
    await exigirInalterado(tx, 'gastos_extras', organizationId, id, acao.efeito);
    await apagarCriado(tx, 'DELETE FROM gastos_extras WHERE organization_id = $1 AND id = $2 AND origem_tipo IS NULL', [organizationId, id]);
  },
};

const alterarGasto = {
  modulos: ['financeiro'],
  descricao: 'PROPÕE alterar um gasto lançado à mão (data, descrição, categoria, valor em centavos). Gastos vindos da Despensa não podem ser alterados aqui. Só executa após confirmação.',
  parametros: obj({ id: N, ...PARAMS_GASTO }, ['id']),
  async propor({ pool, organizationId }, a) {
    const id = exigirId(a.id);
    const antes = await carregarFoto(pool, 'gastos_extras', organizationId, id, 'Gasto não encontrado.');
    if (antes.origem_tipo) throw regraDeNegocio('Este lançamento veio da Despensa. Para corrigir, ajuste pela Despensa.', 409);
    const corpo = {};
    for (const k of Object.keys(PARAMS_GASTO)) if (tem(a[k])) corpo[k] = a[k];
    const d = validarGasto(corpo, true);
    const rotulos = { data: 'Data', descricao: 'Descrição', categoria: 'Categoria', valor_centavos: 'Valor' };
    const detalhes = Object.keys(d).map((k) => (k === 'valor_centavos'
      ? det(rotulos[k], dinheiro(antes[k]), dinheiro(d[k]))
      : det(rotulos[k], String(antes[k]).slice(0, 10) === antes[k] ? antes[k] : antes[k], d[k])));
    return { resumo: `Alterar gasto ${antes.descricao}`, detalhes, antes, entrada: { id, corpo } };
  },
  async executar(tx, { organizationId }, entrada) {
    const antes = await fotoDaLinha(tx, 'gastos_extras', organizationId, entrada.id, { travar: true });
    if (!antes) throw regraDeNegocio('Gasto não encontrado.', 404);
    if (antes.origem_tipo) throw regraDeNegocio('Este lançamento veio da Despensa. Para corrigir, ajuste pela Despensa.', 409);
    const d = validarGasto(entrada.corpo, true);
    const campos = Object.keys(d);
    await tx.query(
      `UPDATE gastos_extras SET ${campos.map((c, i) => `${c} = $${i + 3}`).join(', ')}, updated_at = now()
        WHERE organization_id = $1 AND id = $2 AND origem_tipo IS NULL`,
      [organizationId, entrada.id, ...campos.map((c) => d[c])]
    );
    return { antes, efeito: { id: entrada.id, updated_at: await tempo(tx, 'gastos_extras', organizationId, entrada.id) } };
  },
  async desfazer(tx, { organizationId }, acao) {
    const id = acao.efeito.id;
    await exigirInalterado(tx, 'gastos_extras', organizationId, id, acao.efeito);
    await restaurarLinha(tx, 'gastos_extras', organizationId, id, acao.antes);
  },
};

// ---------------------------------------------------------------------------
// Encomendas
// ---------------------------------------------------------------------------
const CAMPOS_FOTO_PEDIDO = 'entrega_em, observacoes, desconto_centavos, total_centavos, sinal_percentual, sinal_exigido_centavos, updated_at';

const criarEncomenda = {
  modulos: ['pedidos', 'clientes'],
  descricao: 'PROPÕE criar uma encomenda/pedido: itens com product_id e quantidade, entrega_em em ISO com fuso (ex. 2026-12-20T15:00:00-03:00), cliente_id opcional, observações, desconto em centavos. Só executa após confirmação.',
  parametros: obj({
    customer_id: N, entrega_em: S, observacoes: S, desconto_centavos: N, tipo_entrega: { type: 'string', enum: ['retirada', 'entrega'] },
    itens: { type: 'array', items: obj({ product_id: N, quantidade: NUM }, ['product_id', 'quantidade']) },
  }, ['itens', 'entrega_em']),
  async propor({ pool, organizationId, agora }, a) {
    const corpo = { tipo_entrega: a.tipo_entrega || 'retirada', entrega_em: a.entrega_em };
    if (tem(a.customer_id)) corpo.customer_id = exigirId(a.customer_id, 'customer_id');
    if (tem(a.observacoes)) corpo.observacoes = a.observacoes;
    if (tem(a.desconto_centavos)) corpo.desconto = centavosParaReais(a.desconto_centavos, 'Desconto');
    corpo.itens = (Array.isArray(a.itens) ? a.itens : []).map((i) => ({ product_id: i && i.product_id, quantidade: i && i.quantidade }));
    const itens = pedidos.parseItens(corpo.itens);
    pedidos.parseDataEntrega(corpo.entrega_em, agora || new Date());
    const ids = [...new Set(itens.map((i) => i.productId))];
    const { rows } = await pool.query('SELECT id, nome, preco_centavos, ativo FROM products WHERE organization_id = $1 AND id = ANY($2::bigint[])', [organizationId, ids]);
    const porId = new Map(rows.map((r) => [Number(r.id), r]));
    for (const i of itens) {
      const p = porId.get(i.productId);
      if (!p) throw regraDeNegocio(`O produto ${i.productId} não existe nesta loja. Consulte listar_produtos.`);
      if (!p.ativo) throw regraDeNegocio(`O produto ${p.nome} está inativo.`);
    }
    let cliente = null;
    if (corpo.customer_id) cliente = await carregarFoto(pool, 'customers', organizationId, corpo.customer_id, 'Cliente não encontrada.');
    const total = itens.reduce((s, i) => s + Number(porId.get(i.productId).preco_centavos) * Number(i.quantidade), 0);
    return {
      resumo: `Criar encomenda${cliente ? ` para ${cliente.nome}` : ''} com ${itens.length} item${itens.length === 1 ? '' : 's'}, entrega ${a.entrega_em.slice(0, 16).replace('T', ' ')}`,
      detalhes: [
        ...(cliente ? [det('Cliente', null, cliente.nome)] : []),
        det('Entrega', null, a.entrega_em),
        det('Itens', null, itens.map((i) => `${Number(i.quantidade)}x ${porId.get(i.productId).nome}`).join('; ')),
        det('Subtotal estimado', null, dinheiro(total)),
        ...(a.observacoes ? [det('Observação', null, a.observacoes)] : []),
      ],
      antes: null,
      entrada: { corpo },
    };
  },
  async executar(tx, { organizationId, userId, papel }, entrada) {
    const r = await pedidos.criarPedido(tx, organizationId, entrada.corpo, { usuarioId: userId, papel });
    const id = Number(r.id);
    return { antes: null, efeito: { id, numero: Number(r.numero), updated_at: await tempo(tx, 'orders', organizationId, id) } };
  },
  async desfazer(tx, { organizationId, userId, papel }, acao) {
    const id = acao.efeito.id;
    const atual = await exigirInalterado(tx, 'orders', organizationId, id, acao.efeito);
    if (atual.status !== 'recebido' || Number(atual.pago_centavos) > 0) {
      throw regraDeNegocio('Não dá para desfazer: a encomenda já tem pagamento ou andamento. Cancele pela tela de Pedidos.', 409);
    }
    // Não apaga o pedido: o desfazer o marca como cancelado (o número fica no histórico).
    await pedidos.cancelarPedido(tx, organizationId, id, { motivo: 'Desfeito pela Trufinha' }, { usuarioId: userId, papel });
  },
};

const alterarEncomenda = {
  modulos: ['pedidos'],
  descricao: 'PROPÕE alterar uma encomenda ainda não paga e não entregue: entrega_em (ISO com fuso), observações, desconto em centavos. Só executa após confirmação.',
  parametros: obj({ id: N, entrega_em: S, observacoes: S, desconto_centavos: N }, ['id']),
  async propor({ pool, organizationId, agora }, a) {
    const id = exigirId(a.id);
    const { rows } = await pool.query(
      `SELECT numero, status, pago_centavos, ${CAMPOS_FOTO_PEDIDO} FROM orders WHERE id = $1 AND organization_id = $2`,
      [id, organizationId]
    );
    const antes = rows[0];
    if (!antes) throw regraDeNegocio('Pedido não encontrado.', 404);
    if (antes.status !== 'recebido' || Number(antes.pago_centavos) > 0) {
      throw regraDeNegocio('Só dá para alterar encomenda ainda não paga e não entregue. Use a tela de Pedidos.', 409);
    }
    const corpo = {};
    if (tem(a.entrega_em)) corpo.entrega_em = a.entrega_em;
    if (tem(a.observacoes)) corpo.observacoes = a.observacoes;
    if (tem(a.desconto_centavos)) corpo.desconto = centavosParaReais(a.desconto_centavos, 'Desconto');
    exigirAlgo(corpo);
    if (corpo.entrega_em !== undefined) pedidos.parseDataEntrega(corpo.entrega_em, agora || new Date());
    if (corpo.desconto !== undefined) pedidos.parseDesconto(corpo.desconto);
    const detalhes = [];
    if (corpo.entrega_em) detalhes.push(det('Entrega', antes.entrega_em && new Date(antes.entrega_em).toISOString(), corpo.entrega_em));
    if (tem(corpo.observacoes)) detalhes.push(det('Observação', antes.observacoes, corpo.observacoes));
    if (tem(a.desconto_centavos)) detalhes.push(det('Desconto', dinheiro(antes.desconto_centavos), dinheiro(a.desconto_centavos)));
    return {
      resumo: `Alterar encomenda #${antes.numero}`,
      detalhes,
      antes: { entrega_em: antes.entrega_em, observacoes: antes.observacoes, desconto_centavos: antes.desconto_centavos },
      entrada: { id, corpo },
    };
  },
  async executar(tx, { organizationId, userId, papel, agora }, entrada) {
    const { rows } = await tx.query(
      `SELECT status, pago_centavos, ${CAMPOS_FOTO_PEDIDO} FROM orders WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
      [entrada.id, organizationId]
    );
    const l = rows[0];
    if (!l) throw regraDeNegocio('Pedido não encontrado.', 404);
    if (l.status !== 'recebido' || Number(l.pago_centavos) > 0) throw regraDeNegocio('Só dá para alterar encomenda ainda não paga e não entregue.', 409);
    const antes = await fotoDaLinha(tx, 'orders', organizationId, entrada.id);
    await pedidos.atualizarPedido(tx, organizationId, entrada.id, entrada.corpo, { usuarioId: userId, papel, agora: agora || new Date() });
    return {
      antes: Object.fromEntries(['entrega_em', 'observacoes', 'desconto_centavos', 'total_centavos', 'sinal_percentual', 'sinal_exigido_centavos', 'updated_at'].map((c) => [c, antes[c]])),
      efeito: { id: entrada.id, updated_at: await tempo(tx, 'orders', organizationId, entrada.id) },
    };
  },
  async desfazer(tx, { organizationId }, acao) {
    const id = acao.efeito.id;
    await exigirInalterado(tx, 'orders', organizationId, id, acao.efeito);
    await restaurarLinha(tx, 'orders', organizationId, id, acao.antes);
  },
};

const ESCRITAS = {
  criar_insumo: criarInsumo,
  alterar_insumo: alterarInsumo,
  criar_receita: criarReceita,
  alterar_receita: alterarReceita,
  criar_sabor: criarProduto,
  alterar_sabor: alterarProduto,
  criar_cliente: criarCliente,
  alterar_cliente: alterarCliente,
  criar_encomenda: criarEncomenda,
  alterar_encomenda: alterarEncomenda,
  registrar_gasto: criarGasto,
  alterar_gasto: alterarGasto,
};

module.exports = { ESCRITAS };
