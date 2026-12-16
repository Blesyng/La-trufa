'use strict';
/**
 * Alterações em lote da Trufinha. O modelo manda um FILTRO e a MUDANÇA; quem escolhe os cadastros e
 * faz a conta é o servidor (o modelo não precisa listar ids nem calcular preço). Também junta várias
 * propostas da mesma mensagem num cartão só.
 *
 * Ação 'lote': entrada.itens = [{ ferramenta, nome, resumo, entrada }]; efeito.itens = o mesmo com
 * { antes, efeito, desfeita? } de cada um, que é o registro usado para restaurar tudo ou só um item.
 * Cada item roda num passo isolado: recusa de regra deixa só aquele de fora, e isso é informado.
 */
const { regraDeNegocio } = require('../../utils/http');
const { idDoParametro } = require('../../middlewares/tenant');
const { escaparLike } = require('../insumos/servico');
const calc = require('../relatorios/calculo');
const {
  ESCRITAS, PARAMS_INSUMO, PARAMS_RECEITA, PARAMS_PRODUTO, PARAMS_GASTO, TROCAR_INSUMO,
} = require('./escrita');
const { comoRegra, dinheiro } = require('./util');
const { emPasso, ensaiar } = require('./tx');

const MAX_ITENS_LOTE = 500;
const tem = (v) => v !== undefined && v !== null;
const S = { type: 'string' };
const N = { type: 'integer' };
const B = { type: 'boolean' };
const NUM = { type: 'number' };
const LISTA_IDS = { type: 'array', items: N };
const escolher = (o, chaves) => Object.fromEntries(chaves.map((c) => [c, o[c]]));

const AJUSTE = {
  percentual: { ...NUM, description: 'Ex.: 10 aumenta 10%; -5 baixa 5%.' },
  somar_centavos: { ...N, description: 'Soma em centavos; negativo diminui.' },
  arredondar_para_centavos: { ...N, description: 'Arredonda para o múltiplo mais próximo. Ex.: 50 = de R$ 0,50 em R$ 0,50.' },
};
const ajusteDe = (campos) => ({
  type: 'object',
  description: 'Conta feita pelo servidor sobre o valor ATUAL de cada item.',
  properties: { ...(campos.length > 1 ? { campo: { type: 'string', enum: campos } } : {}), ...AJUSTE },
});

/** Conta em centavos inteiros sobre o valor atual. */
function aplicarAjuste(atual, aj) {
  if (!tem(aj.percentual) && !tem(aj.somar_centavos) && !tem(aj.arredondar_para_centavos)) {
    throw regraDeNegocio('Ajuste vazio: informe percentual, somar_centavos ou arredondar_para_centavos.');
  }
  let v = atual;
  if (tem(aj.percentual)) {
    if (!Number.isFinite(aj.percentual) || aj.percentual <= -100 || aj.percentual > 1000) throw regraDeNegocio('Percentual inválido.');
    v = Math.round((v * (10000 + Math.round(aj.percentual * 100))) / 10000);
  }
  if (tem(aj.somar_centavos)) {
    if (!Number.isSafeInteger(aj.somar_centavos)) throw regraDeNegocio('Valor a somar inválido: use centavos inteiros.');
    v += aj.somar_centavos;
  }
  if (tem(aj.arredondar_para_centavos)) {
    const m = aj.arredondar_para_centavos;
    if (!Number.isSafeInteger(m) || m < 1 || m > 100000) throw regraDeNegocio('Arredondamento inválido.');
    v = Math.round(v / m) * m;
  }
  if (v <= 0) throw regraDeNegocio('O valor ficaria zero ou negativo.');
  return v;
}

const CATEGORIA_PRODUTO = "CASE WHEN t.categoria IS NOT NULL AND t.categoria <> 'Outros' THEN t.categoria ELSE COALESCE(r.categoria, t.categoria) END";

/** campos: o que pode ser fixado igual para todos. ajustes: campos de dinheiro que aceitam conta. */
const LOTES = {
  alterar_insumos_em_lote: {
    ferramenta: 'alterar_insumo', plural: 'insumos', de: 'ingredients t', nome: 't.nome',
    campos: { ...escolher(PARAMS_INSUMO, ['tipo', 'preco_centavos', 'alergenos', 'estoque_minimo']), ativo: B },
    ajustes: { preco_centavos: 'preco_embalagem_centavos' },
    filtros: { tipo: PARAMS_INSUMO.tipo },
  },
  alterar_sabores_em_lote: {
    ferramenta: 'alterar_sabor', plural: 'sabores',
    de: 'products t LEFT JOIN recipes r ON r.id = t.receita_id AND r.organization_id = t.organization_id', nome: 't.nome',
    campos: {
      ...escolher(PARAMS_PRODUTO, ['preco_centavos', 'preco_99food_centavos', 'margem_minima_percentual', 'estoque_minimo',
        'descricao', 'tipo_venda', 'antecedencia_horas', 'publicado_loja', 'publicado_pdv', 'publicado_delivery']),
      ativo: B,
    },
    ajustes: { preco_centavos: 'preco_centavos', preco_99food_centavos: 'preco_99food_centavos' },
    filtros: { categoria: PARAMS_RECEITA.categoria },
    categoria: CATEGORIA_PRODUTO,
  },
  alterar_receitas_em_lote: {
    ferramenta: 'alterar_receita', plural: 'receitas', de: 'recipes t', nome: 't.nome',
    campos: {
      ...escolher(PARAMS_RECEITA, ['categoria', 'tempo_minutos', 'valor_hora_centavos', 'embalagem_por_unidade_centavos',
        'indiretos_percentual', 'markup_percentual', 'peso_por_unidade_g', 'validade_dias']),
      trocar_insumo: TROCAR_INSUMO, ativo: B,
    },
    ajustes: { valor_hora_centavos: 'valor_hora_centavos', embalagem_por_unidade_centavos: 'embalagem_por_unidade_centavos' },
    filtros: { categoria: PARAMS_RECEITA.categoria, com_insumo_id: { ...N, description: 'Só receitas que usam este insumo.' } },
    categoria: 't.categoria',
  },
  alterar_clientes_em_lote: {
    ferramenta: 'alterar_cliente', plural: 'clientes', de: 'customers t', nome: 't.nome', extra: 't.anonimizado_em IS NULL',
    campos: { observacoes: S, aceita_marketing: B }, ajustes: {}, filtros: {}, semAtivo: true,
  },
  alterar_gastos_em_lote: {
    ferramenta: 'alterar_gasto', plural: 'gastos', de: 'gastos_extras t', nome: 't.descricao', extra: 't.origem_tipo IS NULL',
    campos: escolher(PARAMS_GASTO, ['data', 'descricao', 'categoria', 'valor_centavos']),
    ajustes: { valor_centavos: 'valor_centavos' },
    filtros: { categoria: S, mes: { ...S, description: 'AAAA-MM' } }, categoria: 't.categoria', semAtivo: true,
  },
};

function parametrosDe(d) {
  const filtro = {
    todos: { ...B, description: 'true = todos, sem outro critério.' },
    ids: LISTA_IDS, exceto_ids: LISTA_IDS,
    busca: { ...S, description: 'Parte do nome.' },
    ...d.filtros,
    ...(d.semAtivo ? {} : { incluir_inativos: B }),
  };
  const ajustaveis = Object.keys(d.ajustes);
  return {
    type: 'object',
    properties: {
      filtro: { type: 'object', description: 'Quais mudar. Critérios se somam (E).', properties: filtro },
      mudancas: { type: 'object', description: 'Valores iguais para todos os escolhidos.', properties: d.campos },
      ...(ajustaveis.length ? { ajuste: ajusteDe(ajustaveis) } : {}),
    },
    required: ['filtro'],
  };
}

async function selecionar({ pool, organizationId }, d, filtro) {
  const params = [organizationId];
  const p = (v) => `$${params.push(v)}`;
  const onde = ['t.organization_id = $1'];
  if (d.extra) onde.push(d.extra);
  let criterios = 0;
  const ids = (lista, nome) => {
    if (!Array.isArray(lista)) throw regraDeNegocio(`${nome} inválido: envie uma lista de números.`);
    return lista.map((v) => {
      const id = idDoParametro(v);
      if (id === null) throw regraDeNegocio(`${nome} inválido: envie uma lista de números.`);
      return id;
    });
  };
  const texto = (v, nome) => {
    if (typeof v !== 'string' || !v.trim() || v.length > 120) throw regraDeNegocio(`Filtro ${nome} inválido.`);
    return v.trim();
  };
  if (tem(filtro.ids)) { onde.push(`t.id = ANY(${p(ids(filtro.ids, 'ids'))}::bigint[])`); criterios += 1; }
  if (tem(filtro.busca)) { onde.push(`${d.nome} ILIKE ${p(`%${escaparLike(texto(filtro.busca, 'busca'))}%`)} ESCAPE '!'`); criterios += 1; }
  if (tem(filtro.tipo) && d.filtros.tipo) { onde.push(`t.tipo = ${p(texto(filtro.tipo, 'tipo'))}`); criterios += 1; }
  if (tem(filtro.categoria) && d.categoria) { onde.push(`lower(${d.categoria}) = lower(${p(texto(filtro.categoria, 'categoria'))})`); criterios += 1; }
  if (tem(filtro.com_insumo_id) && d.filtros.com_insumo_id) {
    const id = ids([filtro.com_insumo_id], 'com_insumo_id')[0];
    onde.push(`EXISTS (SELECT 1 FROM recipe_items ri WHERE ri.recipe_id = t.id AND ri.organization_id = t.organization_id AND ri.ingredient_id = ${p(id)})`);
    criterios += 1;
  }
  if (tem(filtro.mes) && d.filtros.mes) {
    if (!calc.mesValido(filtro.mes)) throw regraDeNegocio('Mês inválido: use AAAA-MM.');
    const { de, ate } = calc.limitesDoMes(filtro.mes);
    onde.push(`t.data BETWEEN ${p(de)}::date AND ${p(ate)}::date`);
    criterios += 1;
  }
  if (criterios === 0 && filtro.todos !== true) throw regraDeNegocio('Diga quais: use todos=true ou um critério do filtro.');
  if (tem(filtro.exceto_ids)) onde.push(`NOT (t.id = ANY(${p(ids(filtro.exceto_ids, 'exceto_ids'))}::bigint[]))`);
  if (!d.semAtivo && filtro.incluir_inativos !== true && !tem(filtro.ids)) onde.push('t.ativo');
  const valores = Object.entries(d.ajustes).map(([campo, coluna]) => `, t.${coluna} AS "${campo}"`).join('');
  const { rows } = await pool.query(
    `SELECT t.id, ${d.nome} AS nome${valores} FROM ${d.de} WHERE ${onde.join(' AND ')} ORDER BY lower(${d.nome}), t.id LIMIT ${MAX_ITENS_LOTE + 1}`,
    params
  );
  if (rows.length === 0) throw regraDeNegocio('Nenhum cadastro combina com esse filtro.', 404);
  if (rows.length > MAX_ITENS_LOTE) throw regraDeNegocio(`São mais de ${MAX_ITENS_LOTE} de uma vez. Divida em partes usando o filtro.`);
  return rows;
}

const textoDetalhes = (detalhes, qual) => {
  const usados = detalhes.filter((x) => x[qual] !== null);
  if (usados.length === 0) return null;
  if (detalhes.length === 1) return usados[0][qual];
  return usados.map((x) => `${x.rotulo}: ${x[qual]}`).join('; ');
};
const linhaDoItem = (nome, detalhes) => ({ rotulo: nome, antes: textoDetalhes(detalhes, 'antes'), depois: textoDetalhes(detalhes, 'depois') });

/** Roda os itens em ordem, cada um no seu passo. Recusa de regra vira falha daquele item; defeito derruba tudo. */
async function executarItens(tx, ctx, itens) {
  const feitos = [];
  const falhas = [];
  for (const [indice, item] of itens.entries()) {
    try {
      const r = await emPasso(tx, () => ESCRITAS[item.ferramenta].executar(tx, ctx, item.entrada));
      feitos.push({ ferramenta: item.ferramenta, nome: item.nome, resumo: item.resumo, antes: r.antes ?? null, efeito: r.efeito });
    } catch (erro) {
      const regra = comoRegra(erro);
      if (!regra) throw erro;
      falhas.push({ indice, nome: item.nome, erro: regra.message });
    }
  }
  return { feitos, falhas };
}

function descreverMudanca(a) {
  const partes = [];
  const aj = a.ajuste;
  if (aj) {
    if (tem(aj.percentual)) partes.push(`${aj.percentual > 0 ? '+' : ''}${aj.percentual.toLocaleString('pt-BR')}%`);
    if (tem(aj.somar_centavos)) partes.push(`${aj.somar_centavos < 0 ? '-' : '+'}${dinheiro(Math.abs(aj.somar_centavos))}`);
    if (tem(aj.arredondar_para_centavos)) partes.push(`arredondando de ${dinheiro(aj.arredondar_para_centavos)} em ${dinheiro(aj.arredondar_para_centavos)}`);
  }
  return partes.length ? ` (${partes.join(', ')})` : '';
}

async function proporLote(ctx, d, a) {
  const filtro = a.filtro && typeof a.filtro === 'object' ? a.filtro : {};
  const pedidas = a.mudancas && typeof a.mudancas === 'object' ? a.mudancas : {};
  const mudancas = Object.fromEntries(Object.entries(pedidas).filter(([c, v]) => tem(v) && Object.hasOwn(d.campos, c)));
  const estranhas = Object.keys(pedidas).filter((c) => !Object.hasOwn(d.campos, c));
  if (estranhas.length) throw regraDeNegocio(`Não dá para mudar em lote: ${estranhas.join(', ')}.`);
  const ajustaveis = Object.keys(d.ajustes);
  const ajuste = a.ajuste && typeof a.ajuste === 'object' ? a.ajuste : null;
  const campoAjuste = ajuste ? (ajuste.campo ?? ajustaveis[0]) : null;
  if (ajuste && !ajustaveis.includes(campoAjuste)) throw regraDeNegocio('Campo do ajuste inválido.');
  if (!ajuste && Object.keys(mudancas).length === 0) throw regraDeNegocio('Diga o que mudar: mudancas ou ajuste.');

  const linhas = await selecionar(ctx, d, filtro);
  const itens = [];
  const fora = [];
  let iguais = 0;
  for (const l of linhas) {
    try {
      const args = { id: Number(l.id), ...mudancas };
      if (ajuste) {
        if (l[campoAjuste] === null) throw regraDeNegocio('não tem esse preço cadastrado');
        args[campoAjuste] = aplicarAjuste(Number(l[campoAjuste]), ajuste);
      }
      const p = await ESCRITAS[d.ferramenta].propor(ctx, args);
      if (p.detalhes.length > 0 && p.detalhes.every((x) => x.antes === x.depois)) { iguais += 1; continue; }
      itens.push({ ferramenta: d.ferramenta, nome: l.nome, resumo: p.resumo, entrada: p.entrada, detalhes: p.detalhes });
    } catch (erro) {
      const regra = comoRegra(erro);
      if (!regra) throw erro;
      fora.push({ nome: l.nome, erro: regra.message });
    }
  }
  const { falhas } = await ensaiar(ctx.pool, (tx) => executarItens(tx, ctx, itens));
  fora.push(...falhas.map(({ nome, erro }) => ({ nome, erro })));
  const recusados = new Set(falhas.map((f) => f.indice));
  const valem = itens.filter((_, i) => !recusados.has(i));
  if (valem.length === 0) {
    if (fora.length) throw regraDeNegocio(`Nenhum pode ser alterado. ${fora[0].nome}: ${fora[0].erro}`, 409);
    throw regraDeNegocio('Todos já estão com esses valores; nada a mudar.', 409);
  }
  return {
    ...montarProposta(valem, fora, `Alterar ${valem.length} ${d.plural}${descreverMudanca({ ...a, ajuste })}`),
    iguais,
  };
}

function montarProposta(itens, fora, resumo) {
  return {
    resumo,
    detalhes: [
      ...itens.map((i) => linhaDoItem(i.nome, i.detalhes)),
      ...fora.map((f) => ({ rotulo: `Fica de fora: ${f.nome}`, antes: null, depois: f.erro })),
    ],
    antes: null,
    entrada: { itens: itens.map(({ detalhes: _d, ...resto }) => resto) },
    modulos: [...new Set(itens.flatMap((i) => ESCRITAS[i.ferramenta].modulos))],
    quantidade: itens.length,
    fora,
  };
}

const ACAO_LOTE = {
  async executar(tx, ctx, entrada) {
    const { feitos, falhas } = await executarItens(tx, ctx, entrada.itens);
    if (feitos.length === 0) throw regraDeNegocio(`Nada foi alterado. ${falhas[0].nome}: ${falhas[0].erro}`, 409);
    return { antes: null, efeito: { itens: feitos, falhas }, falhas };
  },
  /** Do último para o primeiro. Devolve o efeito atualizado e o que não voltou. */
  async desfazer(tx, ctx, acao, indices = null) {
    const itens = acao.efeito.itens.map((i) => ({ ...i }));
    const alvo = itens.map((_, i) => i).filter((i) => !itens[i].desfeita && (indices === null || indices.includes(i))).reverse();
    if (alvo.length === 0) throw regraDeNegocio('Isso já foi desfeito.', 409);
    const falhas = [];
    let primeiroErro = null;
    for (const i of alvo) {
      try {
        await emPasso(tx, () => ESCRITAS[itens[i].ferramenta].desfazer(tx, ctx, itens[i]));
        itens[i].desfeita = true;
      } catch (erro) {
        const regra = comoRegra(erro);
        if (!regra) throw erro;
        primeiroErro ??= erro.codigo ? erro : regra;
        falhas.push({ nome: itens[i].nome, erro: regra.message, codigo: erro.codigo });
      }
    }
    if (falhas.length === alvo.length) throw primeiroErro;
    return { efeito: { ...acao.efeito, itens }, falhas, voltaram: alvo.length - falhas.length, completo: itens.every((i) => i.desfeita) };
  },
};

const FERRAMENTAS_LOTE = Object.fromEntries(Object.entries(LOTES).map(([nome, d]) => [nome, {
  descricao: `PROPÕE mudar MUITOS ${d.plural} de uma vez (todos, por filtro ou por ids). O servidor escolhe e faz a conta: não precisa listar antes. Só executa após confirmação.`,
  parametros: parametrosDe(d),
  propor: (ctx, a) => proporLote(ctx, d, a),
}]));

module.exports = { FERRAMENTAS_LOTE, ACAO_LOTE, MAX_ITENS_LOTE, aplicarAjuste, montarProposta, linhaDoItem };
