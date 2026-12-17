'use strict';
/**
 * Serviço de relatórios (SOMENTE LEITURA). Toda consulta filtra por organization_id.
 *
 * Quais pedidos contam: não cancelados E (entregues OU totalmente pagos). Encomenda com só o sinal
 * pago e ainda não entregue NÃO entra (a venda ainda não se concretizou).
 * Data do pedido (competência): dia da entrega para encomenda (entrega_em), senão o dia de criação,
 * sempre no calendário de America/Sao_Paulo.
 * Pedido entregue e depois reembolsado em parte fatura só o que ficou pago.
 * Partes do custo, minutos e taxas: as gravadas no dia da venda (migração 0029). Venda antiga, sem elas,
 * usa a proporção da receita ATUAL e as taxas atuais (estimativa, avisada na tela).
 * Lucro por hora = lucro / horas das vendas (o lucro já desconta a hora valorizada na receita).
 */
const { regraDeNegocio } = require('../../utils/http');
const custo = require('../../servicos/custo');
const racional = require('../../dominio/precificacao/racional');
const calc = require('./calculo');

const FUSO = 'America/Sao_Paulo';
const DIA_LOCAL = `(COALESCE(o.entrega_em, o.created_at) AT TIME ZONE '${FUSO}')::date`;

const SQL_PEDIDOS = `
  SELECT o.id, o.numero, o.canal, o.tipo_entrega, o.custo_total_centavos, o.desconto_centavos, o.taxas_venda,
         o.cupom_99_centavos, LEAST(o.total_centavos, o.pago_centavos) AS total_centavos, ${DIA_LOCAL}::text AS dia,
         COALESCE((SELECT SUM(CASE WHEN p.tipo = 'reembolso' THEN -p.valor_centavos ELSE p.valor_centavos END)
                     FROM payments p
                    WHERE p.organization_id = o.organization_id AND p.order_id = o.id AND p.forma = 'cartao'), 0) AS cartao_centavos
    FROM orders o
   WHERE o.organization_id = $1
     AND o.status <> 'cancelado'
     AND (o.status = 'entregue' OR o.pago_centavos >= o.total_centavos)
     AND ${DIA_LOCAL} BETWEEN $2::date AND $3::date`;

const SQL_ITENS = `
  SELECT oi.order_id, oi.product_id, oi.nome_produto, oi.quantidade, oi.total_centavos, oi.custo_total_centavos,
         oi.custo_conhecido, oi.preco_unitario_centavos, oi.preco_tabela_centavos, oi.embalagem_centavos,
         oi.mao_obra_centavos, oi.indireto_centavos, oi.minutos_trabalho, pr.receita_id
    FROM order_items oi
    LEFT JOIN products pr ON pr.id = oi.product_id AND pr.organization_id = oi.organization_id
   WHERE oi.organization_id = $1 AND oi.order_id = ANY($2::bigint[])
   ORDER BY oi.id`;

/** Custo atual das receitas: Map id -> { calculo, receita }. Receita que não fecha a conta fica de fora. */
async function custosDasReceitas(q, organizationId, ids) {
  const mapa = new Map();
  if (ids.length === 0) return mapa;
  const ctx = await custo.carregarContexto(q, organizationId, ids);
  for (const [id, receita] of ctx.receitas) {
    try {
      mapa.set(id, { receita, calculo: custo.calcularCustoReceita(receita, ctx.itens.get(id) ?? [], { config: ctx.config }) });
    } catch {
      // Insumo com unidade trocada depois da venda: sem estimativa das partes, o total gravado continua valendo.
    }
  }
  return mapa;
}

/** Ingredientes + embalagem de uma unidade da receita, em centavos (com fração). */
function materialDaUnidade(receitas, id) {
  const r = receitas.get(id);
  return r ? Number(racional.paraTexto(r.calculo.partes.receita.totalInsumos)) / Number(r.receita.rendimento_unidades) : 0;
}

/** Partes do custo de um item: as gravadas na venda ou, na venda antiga, a proporção da receita atual. */
function partesDoItem(i, receitas) {
  const p = (embalagem, maoObra, indireto, minutos) => ({
    embalagem_centavos: embalagem, mao_obra_centavos: maoObra, indireto_centavos: indireto, minutos,
  });
  if (i.minutos_trabalho !== null) {
    return p(Number(i.embalagem_centavos), Number(i.mao_obra_centavos), Number(i.indireto_centavos), Number(i.minutos_trabalho));
  }
  const r = receitas.get(Number(i.receita_id));
  if (!r) return p(0, 0, 0, 0);
  const atual = custo.partesDoCusto(r.calculo, r.receita, Number(i.quantidade));
  const custoAtual = Number(racional.paraTexto(r.calculo.cuExato)) * Number(i.quantidade);
  const fator = custoAtual > 0 ? Number(i.custo_total_centavos) / custoAtual : 0;
  const emb = Math.floor(atual.embalagemCentavos * fator);
  const mao = Math.floor(atual.maoObraCentavos * fator);
  return p(emb, mao, Math.min(Math.floor(atual.indiretoCentavos * fator), Number(i.custo_total_centavos) - emb - mao), atual.minutos);
}

/** Pedidos do período (com itens, cartão líquido e minutos de trabalho), no formato de calculo.js. */
async function carregarPedidos(q, organizationId, de, ate) {
  const { rows } = await q.query(SQL_PEDIDOS, [organizationId, de, ate]);
  const pedidos = rows.map((l) => ({
    id: Number(l.id), numero: Number(l.numero), canal: l.canal, tipo_entrega: l.tipo_entrega, dia: l.dia,
    taxas: l.taxas_venda, desconto_centavos: Number(l.desconto_centavos),
    cupom_99_centavos: l.cupom_99_centavos === null ? null : Number(l.cupom_99_centavos),
    total_centavos: Number(l.total_centavos), custo_total_centavos: Number(l.custo_total_centavos),
    cartao_centavos: Number(l.cartao_centavos), minutos_trabalho: 0, itens: [],
  }));
  if (pedidos.length === 0) return pedidos;
  const porId = new Map(pedidos.map((p) => [p.id, p]));
  const itens = await q.query(SQL_ITENS, [organizationId, pedidos.map((p) => p.id)]);
  const antigos = itens.rows.filter((i) => i.minutos_trabalho === null && i.receita_id !== null);
  const receitas = await custosDasReceitas(q, organizationId, antigos.map((i) => Number(i.receita_id)));
  for (const i of itens.rows) {
    const p = porId.get(Number(i.order_id));
    const partes = partesDoItem(i, receitas);
    p.itens.push({
      produto_id: i.product_id === null ? null : Number(i.product_id),
      nome: i.nome_produto, quantidade: Number(i.quantidade),
      total_centavos: Number(i.total_centavos), custo_total_centavos: Number(i.custo_total_centavos),
      custo_conhecido: i.custo_conhecido, preco_unitario_centavos: Number(i.preco_unitario_centavos),
      preco_tabela_centavos: i.preco_tabela_centavos === null ? null : Number(i.preco_tabela_centavos),
      ...partes,
    });
    p.minutos_trabalho += partes.minutos;
  }
  return pedidos;
}

async function carregarConfigLinha(q, organizationId) {
  const { rows } = await q.query('SELECT * FROM cost_settings WHERE organization_id = $1', [organizationId]);
  return rows[0] || {};
}

function validarPeriodo(de, ate) {
  if (!calc.diaValido(de) || !calc.diaValido(ate)) {
    throw regraDeNegocio('Período inválido: use de e ate no formato AAAA-MM-DD.');
  }
  if (de > ate) throw regraDeNegocio('Período inválido: a data inicial é depois da final.');
  const dias = (Date.parse(ate) - Date.parse(de)) / 86400000 + 1;
  if (dias > 800) throw regraDeNegocio('Período grande demais (máximo de cerca de 2 anos).');
}

async function diaDeHoje(q) {
  const { rows } = await q.query(`SELECT (now() AT TIME ZONE '${FUSO}')::date::text AS hoje`);
  return rows[0].hoje;
}

/** Valor exportado de um agregado (sem mapa interno; minutos arredondados). */
function exportar(ag) {
  const { horas_minutos: minutos, ...resto } = ag;
  return { ...resto, horas_trabalhadas_minutos: Math.round(minutos) };
}

function exportarGrupos(grupos) {
  const saida = { whatsapp: exportar(grupos.whatsapp), balcao: exportar(grupos.balcao), '99food': exportar(grupos['99food']) };
  if (grupos.outros.pedidos > 0) saida.outros = exportar(grupos.outros);
  return saida;
}

function resumoConfig(cfg) {
  return {
    comissao_99_bp: cfg.comissao99Bp, pagamento_99_bp: cfg.pagamento99Bp, cupom_99_bp: cfg.cupom99Bp,
    taxa_fixa_99_centavos: cfg.fixa99Centavos, mensalidade_99_centavos: cfg.mensalidade99Centavos,
    taxa_cartao_bp: cfg.taxaPagamentoBp, entrega_propria_centavos: cfg.entregaPropriaCentavos,
  };
}

/** GET /canais: comparativo 99Food x vendas diretas (WhatsApp, Balcão) no período. */
async function relatorioCanais(q, organizationId, de, ate) {
  validarPeriodo(de, ate);
  const cfg = calc.configDe(await carregarConfigLinha(q, organizationId));
  const pedidos = await carregarPedidos(q, organizationId, de, ate);
  const mensalidade = calc.mensalidadeDoPeriodo(cfg.mensalidade99Centavos, de, ate);
  const grupos = calc.calcularCanais(pedidos, cfg, { mensalidade99Centavos: mensalidade });
  return {
    de, ate, canais: exportarGrupos(grupos), total: calc.totalDosCanais(grupos),
    veredito: calc.veredito(grupos, cfg), taxas_atuais: resumoConfig(cfg),
  };
}

const CAMPOS_SIMULADOR = {
  comissao_bp: ['comissao99Bp', 10000], pagamento_bp: ['pagamento99Bp', 10000], cupom_bp: ['cupom99Bp', 10000],
  taxa_fixa_centavos: ['fixa99Centavos', 100000000], mensalidade_centavos: ['mensalidade99Centavos', 100000000],
  preco_99_centavos: ['preco99', 100000000],
};

/** POST /simular: recalcula o período com valores hipotéticos da 99, sem gravar nada. */
async function simular(q, organizationId, corpo) {
  const dados = corpo && typeof corpo === 'object' ? corpo : {};
  validarPeriodo(dados.de, dados.ate);
  const sobrepor = {};
  let preco99 = null;
  for (const [campo, [destino, maximo]] of Object.entries(CAMPOS_SIMULADOR)) {
    if (dados[campo] === undefined || dados[campo] === null) continue;
    const v = dados[campo];
    if (!Number.isSafeInteger(v) || v < 0 || v > maximo) {
      throw regraDeNegocio(`Valor inválido em ${campo}: use um inteiro entre 0 e ${maximo}.`);
    }
    if (destino === 'preco99') preco99 = v; else sobrepor[destino] = v;
  }
  const real = calc.configDe(await carregarConfigLinha(q, organizationId));
  const hipotetica = { ...real, ...sobrepor };
  const pedidos = await carregarPedidos(q, organizationId, dados.de, dados.ate);
  const mensalidade = calc.mensalidadeDoPeriodo(hipotetica.mensalidade99Centavos, dados.de, dados.ate);
  const atual = calc.calcularCanais(pedidos, real, {
    mensalidade99Centavos: calc.mensalidadeDoPeriodo(real.mensalidade99Centavos, dados.de, dados.ate),
  });
  const grupos = calc.calcularCanais(pedidos, hipotetica, { mensalidade99Centavos: mensalidade, preco99Centavos: preco99, sobrepor });
  const totalAtual = calc.totalDosCanais(atual);
  const total = calc.totalDosCanais(grupos);
  return {
    de: dados.de, ate: dados.ate, canais: exportarGrupos(grupos), total,
    veredito: calc.veredito(grupos, hipotetica), taxas_simuladas: resumoConfig(hipotetica),
    lucro_atual_centavos: totalAtual.lucro_liquido_centavos,
    lucro_99_atual_centavos: atual['99food'].lucro_liquido_centavos,
    diferenca_lucro_centavos: total.lucro_liquido_centavos - totalAtual.lucro_liquido_centavos,
  };
}

/** Alertas de estoque baixo: saldo <= mínimo (mesma regra da Despensa). */
async function estoqueBaixo(q, organizationId) {
  const { rows } = await q.query(
    `SELECT i.id, i.nome, i.unidade_base, i.tipo, i.estoque_minimo_base,
            COALESCE((SELECT SUM(sm.delta_milesimos) FROM stock_movements sm
                       WHERE sm.organization_id = i.organization_id AND sm.item_tipo = 'insumo'
                         AND sm.item_id = i.id), 0) AS saldo_milesimos
       FROM ingredients i
      WHERE i.organization_id = $1 AND i.ativo AND i.estoque_minimo_base > 0
        AND COALESCE((SELECT SUM(sm.delta_milesimos) FROM stock_movements sm
                       WHERE sm.organization_id = i.organization_id AND sm.item_tipo = 'insumo'
                         AND sm.item_id = i.id), 0) <= i.estoque_minimo_base * 1000
      ORDER BY i.nome LIMIT 20`,
    [organizationId]
  );
  return rows.map((l) => ({
    id: Number(l.id), nome: l.nome, tipo: l.tipo, unidade_base: l.unidade_base,
    saldo_base: Number(l.saldo_milesimos) / 1000, minimo_base: Number(l.estoque_minimo_base),
  }));
}

async function fidelidadeDoMes(q, organizationId, de, ate) {
  const { rows } = await q.query(
    `SELECT
       count(*) FILTER (WHERE (gerado_em AT TIME ZONE '${FUSO}')::date BETWEEN $2::date AND $3::date) AS gerados,
       count(*) FILTER (WHERE usado_em IS NOT NULL AND (usado_em AT TIME ZONE '${FUSO}')::date BETWEEN $2::date AND $3::date) AS validados
       FROM fidelidade_codigos WHERE organization_id = $1 AND cancelado_em IS NULL`,
    [organizationId, de, ate]
  );
  return { gerados: Number(rows[0].gerados), validados: Number(rows[0].validados) };
}

function vendas(pedidos) {
  return {
    pedidos: pedidos.length,
    unidades: pedidos.reduce((s, p) => s + p.itens.reduce((a, i) => a + i.quantidade, 0), 0),
    faturamento_centavos: pedidos.reduce((s, p) => s + p.total_centavos, 0),
  };
}

function saborCampeao(pedidos) {
  const por = new Map();
  for (const p of pedidos) for (const i of p.itens) por.set(i.nome, (por.get(i.nome) || 0) + i.quantidade);
  let melhor = null;
  for (const [nome, unidades] of por) if (!melhor || unidades > melhor.unidades) melhor = { nome, unidades };
  return melhor;
}

/**
 * Lançamentos (gastos_extras) do período já com o grupo (ingredientes, utensilios, contas).
 * Lançamento vindo da Despensa traz o tipo do item (origem 'insumo' = item; 'estoque_movimento' = movimento
 * do item), então um utensílio comprado lá cai em "Utensílios" mesmo com outra categoria.
 */
async function gastosDoPeriodo(q, organizationId, de, ate) {
  const { rows } = await q.query(
    `SELECT g.id, g.data::text AS data, g.categoria, g.valor_centavos, COALESCE(i1.tipo, i2.tipo) AS tipo_insumo
       FROM gastos_extras g
       LEFT JOIN ingredients i1 ON g.origem_tipo = 'insumo' AND i1.id = g.origem_id AND i1.organization_id = g.organization_id
       LEFT JOIN stock_movements sm ON g.origem_tipo = 'estoque_movimento' AND sm.id = g.origem_id
            AND sm.organization_id = g.organization_id AND sm.item_tipo = 'insumo'
       LEFT JOIN ingredients i2 ON i2.id = sm.item_id AND i2.organization_id = g.organization_id
      WHERE g.organization_id = $1 AND g.data BETWEEN $2::date AND $3::date`,
    [organizationId, de, ate]
  );
  return rows.map((l) => ({
    id: Number(l.id), data: l.data, valor_centavos: Number(l.valor_centavos),
    grupo: calc.grupoDoGasto(l.categoria, l.tipo_insumo), cozinha: calc.ehContaDaCozinha(l.categoria),
  }));
}

/**
 * O que saiu do estoque sem ser vendido: perdas (Freezer e Despensa) e prêmios da fidelidade, por dia, em
 * ingredientes + embalagem ao custo de hoje. A mão de obra não entra (não é dinheiro que saiu).
 * O prêmio não guarda o sabor: vale a média dos sabores com receita. Perda com motivo de prêmio é ignorada,
 * para o mesmo dindin não contar duas vezes.
 */
async function baixasDoPeriodo(q, organizationId, de, ate) {
  const { rows } = await q.query(
    `SELECT (sm.created_at AT TIME ZONE '${FUSO}')::date::text AS dia, sm.item_tipo, -sm.delta_milesimos / 1000.0 AS qtd, sm.motivo,
            p.receita_id, p.custo_manual_centavos, i.preco_embalagem_centavos / NULLIF(i.tamanho_embalagem_base, 0) AS preco_base
       FROM stock_movements sm
       LEFT JOIN products p ON sm.item_tipo = 'produto' AND p.id = sm.item_id AND p.organization_id = sm.organization_id
       LEFT JOIN ingredients i ON sm.item_tipo = 'insumo' AND i.id = sm.item_id AND i.organization_id = sm.organization_id
      WHERE sm.organization_id = $1 AND sm.tipo = 'perda'
        AND (sm.created_at AT TIME ZONE '${FUSO}')::date BETWEEN $2::date AND $3::date
        AND NOT EXISTS (SELECT 1 FROM stock_movements e WHERE e.organization_id = sm.organization_id AND e.estorna_id = sm.id)`,
    [organizationId, de, ate]
  );
  const { rows: premios } = await q.query(
    `SELECT (usado_em AT TIME ZONE '${FUSO}')::date::text AS dia FROM fidelidade_resgates
      WHERE organization_id = $1 AND (usado_em AT TIME ZONE '${FUSO}')::date BETWEEN $2::date AND $3::date`,
    [organizationId, de, ate]
  );
  if (rows.length === 0 && premios.length === 0) return [];
  const { rows: ativos } = await q.query(
    'SELECT receita_id FROM products WHERE organization_id = $1 AND ativo AND receita_id IS NOT NULL', [organizationId]
  );
  const doCardapio = ativos.map((r) => Number(r.receita_id));
  const receitas = await custosDasReceitas(q, organizationId, [
    ...doCardapio, ...rows.filter((r) => r.receita_id !== null).map((r) => Number(r.receita_id)),
  ]);
  const material = (id) => materialDaUnidade(receitas, id);
  const custosCardapio = doCardapio.map(material).filter((c) => c > 0);
  const media = custosCardapio.length ? custosCardapio.reduce((a, b) => a + b, 0) / custosCardapio.length : 0;
  const lista = [];
  for (const r of rows) {
    if (/pr[eê]mio|fidelidade/i.test(r.motivo || '')) continue;
    const unitario = r.item_tipo === 'insumo' ? Number(r.preco_base || 0)
      : r.receita_id !== null ? material(Number(r.receita_id)) : Number(r.custo_manual_centavos || 0);
    lista.push({ dia: r.dia, tipo: 'perdas', valor_centavos: Math.round(Number(r.qtd) * unitario) });
  }
  for (const r of premios) lista.push({ dia: r.dia, tipo: 'premios', valor_centavos: Math.round(media) });
  return lista;
}

/**
 * Horas na cozinha: produções lançadas no Freezer (tempo informado ou o da receita) + unidades vendidas que
 * não saíram do freezer (feitas para aquela venda). O dia é o da produção.
 */
async function horasDeProducao(q, organizationId, de, ate, pedidos, valorHoraCentavos) {
  const { rows } = await q.query(
    `SELECT sm.minutos_producao,
            (sm.delta_milesimos / 1000.0) * (r.horas * 60 + r.minutos) / NULLIF(r.rendimento_unidades, 0) AS minutos_receita,
            sm.delta_milesimos / 1000 AS unidades
       FROM stock_movements sm
       JOIN products p ON p.id = sm.item_id AND p.organization_id = sm.organization_id
       LEFT JOIN recipes r ON r.id = p.receita_id AND r.organization_id = sm.organization_id
      WHERE sm.organization_id = $1 AND sm.item_tipo = 'produto' AND sm.tipo = 'producao'
        AND COALESCE(sm.fabricado_em, (sm.created_at AT TIME ZONE '${FUSO}')::date) BETWEEN $2::date AND $3::date
        AND NOT EXISTS (SELECT 1 FROM stock_movements e WHERE e.organization_id = sm.organization_id AND e.estorna_id = sm.id)`,
    [organizationId, de, ate]
  );
  let minutos = 0;
  let previsto = 0;
  let unidades = 0;
  let informadas = 0;
  for (const r of rows) {
    const receita = Number(r.minutos_receita || 0);
    minutos += r.minutos_producao === null ? receita : Number(r.minutos_producao);
    previsto += receita;
    unidades += Number(r.unidades);
    if (r.minutos_producao !== null) informadas += 1;
  }
  if (pedidos.length > 0) {
    const baixas = await q.query(
      `SELECT origem_id, item_id, -SUM(delta_milesimos) / 1000 AS qtd FROM stock_movements
        WHERE organization_id = $1 AND origem_tipo = 'pedido' AND item_tipo = 'produto' AND tipo = 'venda' AND origem_id = ANY($2::bigint[])
        GROUP BY origem_id, item_id`,
      [organizationId, pedidos.map((p) => p.id)]
    );
    const doFreezer = new Map(baixas.rows.map((b) => [`${b.origem_id}:${b.item_id}`, Number(b.qtd)]));
    for (const p of pedidos) {
      for (const i of p.itens) {
        const chave = `${p.id}:${i.produto_id}`;
        const pronto = Math.min(i.quantidade, doFreezer.get(chave) || 0);
        doFreezer.set(chave, (doFreezer.get(chave) || 0) - pronto);
        const feito = i.quantidade - pronto;
        if (feito === 0 || !i.minutos) continue;
        const m = (i.minutos * feito) / i.quantidade;
        minutos += m;
        previsto += m;
        unidades += feito;
      }
    }
  }
  return {
    minutos: Math.round(minutos), minutos_previstos: Math.round(previsto), unidades,
    producoes: rows.length, producoes_com_tempo: informadas,
    valor_centavos: Math.round((minutos * valorHoraCentavos) / 60),
  };
}

const entre = (dia, de, ate) => dia >= de && dia <= ate;

/**
 * Resumo de um período (a mesma conta no Início, no Financeiro e nos Relatórios). `dados` pode cobrir mais
 * dias que o período; filtramos aqui. Devolve também os grupos de canal, para o quadro da 99.
 */
function resumir({ pedidos, gastos, baixas, cfg }, de, ate) {
  const doPeriodo = pedidos.filter((p) => entre(p.dia, de, ate));
  const grupos = calc.calcularCanais(doPeriodo, cfg, {
    mensalidade99Centavos: calc.mensalidadeDoPeriodo(cfg.mensalidade99Centavos, de, ate),
  });
  const somaGastos = { ...calc.gastosVazios(), cozinha: 0 };
  for (const g of gastos) {
    if (!entre(g.data, de, ate)) continue;
    somaGastos[g.grupo] += g.valor_centavos;
    if (g.cozinha) somaGastos.cozinha += g.valor_centavos;
  }
  const somaBaixas = { perdas: 0, premios: 0 };
  for (const b of baixas) if (entre(b.dia, de, ate)) somaBaixas[b.tipo] += b.valor_centavos;
  const resumo = calc.resumoDoMes(calc.totalDosCanais(grupos), somaGastos, calc.partesDasVendas(doPeriodo), somaBaixas);
  return { resumo, grupos, pedidos: doPeriodo };
}

async function carregarDados(q, organizationId, de, ate) {
  return {
    cfg: calc.configDe(await carregarConfigLinha(q, organizationId)),
    pedidos: await carregarPedidos(q, organizationId, de, ate),
    gastos: await gastosDoPeriodo(q, organizationId, de, ate),
    baixas: await baixasDoPeriodo(q, organizationId, de, ate),
  };
}

/**
 * Ingredientes e embalagens em dinheiro: comprado, usado e perdido no período, e o que há HOJE. Uso, perda e
 * saldo valem o preço atual do item; a compra, o que foi pago. Movimento estornado não conta. Saldo negativo
 * (venda sem baixa de compra) vale zero e é contado à parte. Dindins prontos: só o material, já usado.
 */
async function materiaisEmValor(q, organizationId, de, ate) {
  const { rows } = await q.query(
    `WITH mov AS (
       SELECT sm.item_id, SUM(sm.delta_milesimos) AS saldo,
              -SUM(sm.delta_milesimos) FILTER (WHERE v.vale AND sm.tipo IN ('venda', 'consumo')) AS usado,
              -SUM(sm.delta_milesimos) FILTER (WHERE v.vale AND sm.tipo = 'perda') AS perdido
         FROM stock_movements sm
         CROSS JOIN LATERAL (SELECT (sm.created_at AT TIME ZONE '${FUSO}')::date BETWEEN $2::date AND $3::date
                AND NOT EXISTS (SELECT 1 FROM stock_movements e WHERE e.organization_id = sm.organization_id AND e.estorna_id = sm.id) AS vale) v
        WHERE sm.organization_id = $1 AND sm.item_tipo = 'insumo'
        GROUP BY sm.item_id
     ), compra AS (
       SELECT COALESCE(sm.item_id, g.origem_id) AS item_id, SUM(g.valor_centavos) AS valor
         FROM gastos_extras g
         LEFT JOIN stock_movements sm ON g.origem_tipo = 'estoque_movimento' AND sm.id = g.origem_id
              AND sm.organization_id = g.organization_id AND sm.item_tipo = 'insumo'
        WHERE g.organization_id = $1 AND g.data BETWEEN $2::date AND $3::date
          AND (g.origem_tipo = 'insumo' OR sm.id IS NOT NULL)
        GROUP BY 1
     )
     SELECT i.id, i.nome, i.unidade_base, i.preco_embalagem_centavos,
            i.preco_embalagem_centavos / i.tamanho_embalagem_base / 1000 AS preco_milesimo,
            COALESCE(m.saldo, 0) AS saldo, COALESCE(m.usado, 0) AS usado, COALESCE(m.perdido, 0) AS perdido, COALESCE(c.valor, 0) AS comprado
       FROM ingredients i
       LEFT JOIN mov m ON m.item_id = i.id
       LEFT JOIN compra c ON c.item_id = i.id
      WHERE i.organization_id = $1 AND i.tipo IN ('ingrediente', 'embalagem')`,
    [organizationId, de, ate]
  );
  const itens = rows.map((l) => {
    const valor = (milesimos) => Math.round(Math.max(0, Number(milesimos)) * Number(l.preco_milesimo));
    return {
      id: Number(l.id), nome: l.nome, unidade_base: l.unidade_base,
      comprado_centavos: Number(l.comprado), usado_centavos: valor(l.usado), usado_base: Number(l.usado) / 1000,
      perdido_centavos: valor(l.perdido), estoque_centavos: valor(l.saldo), saldo_base: Number(l.saldo) / 1000,
      sem_preco: Number(l.preco_embalagem_centavos) === 0,
    };
  }).filter((i) => i.comprado_centavos || i.usado_base || i.perdido_centavos || i.saldo_base)
    .sort((a, b) => b.estoque_centavos - a.estoque_centavos || b.usado_centavos - a.usado_centavos || a.nome.localeCompare(b.nome, 'pt-BR'));
  const soma = (campo) => itens.reduce((s, i) => s + i[campo], 0);

  const { rows: prontos } = await q.query(
    `SELECT p.receita_id, p.custo_manual_centavos, SUM(sm.delta_milesimos) / 1000.0 AS unidades
       FROM stock_movements sm
       JOIN products p ON p.id = sm.item_id AND p.organization_id = sm.organization_id
      WHERE sm.organization_id = $1 AND sm.item_tipo = 'produto'
      GROUP BY p.id, p.receita_id, p.custo_manual_centavos HAVING SUM(sm.delta_milesimos) > 0`,
    [organizationId]
  );
  const receitas = await custosDasReceitas(q, organizationId, prontos.filter((p) => p.receita_id !== null).map((p) => Number(p.receita_id)));
  const custoPronto = (p) => (p.receita_id !== null ? materialDaUnidade(receitas, Number(p.receita_id)) : Number(p.custo_manual_centavos || 0));
  return {
    usado_centavos: soma('usado_centavos'), perdido_centavos: soma('perdido_centavos'), estoque_centavos: soma('estoque_centavos'),
    freezer_unidades: prontos.reduce((s, p) => s + Number(p.unidades), 0),
    freezer_centavos: Math.round(prontos.reduce((s, p) => s + Number(p.unidades) * custoPronto(p), 0)),
    itens_negativos: itens.filter((i) => i.saldo_base < 0).length,
    itens,
  };
}

const MAX_DESCONTOS_NA_LISTA = 100;

/** GET /resumo: "para onde foi o dinheiro" no período, com descontos, horas e o repasse da 99. */
async function resumoDoPeriodo(q, organizationId, de, ate) {
  validarPeriodo(de, ate);
  const dados = await carregarDados(q, organizationId, de, ate);
  const { resumo: { horas_minutos: minutosVendas, ...resumo }, grupos, pedidos } = resumir(dados, de, ate);
  const descontos = calc.descontosDasVendas(pedidos);
  const { rows } = await q.query(
    `SELECT id, data::text AS data, valor_centavos FROM repasses_99
      WHERE organization_id = $1 AND data BETWEEN $2::date AND $3::date ORDER BY data DESC, id DESC`,
    [organizationId, de, ate]
  );
  const depositos = rows.map((l) => ({ id: Number(l.id), data: l.data, valor_centavos: Number(l.valor_centavos) }));
  return {
    de, ate, resumo,
    horas: {
      ...await horasDeProducao(q, organizationId, de, ate, pedidos, dados.cfg.valorHoraCentavos),
      minutos_das_vendas: Math.round(minutosVendas),
    },
    descontos: { ...descontos, itens: descontos.itens.slice(0, MAX_DESCONTOS_NA_LISTA) },
    food99: calc.repasseDa99(grupos['99food'], depositos),
    materiais: { comprado_centavos: resumo.compras_insumos_centavos, ...await materiaisEmValor(q, organizationId, de, ate) },
  };
}

/** Encomendas de hoje e amanhã (não canceladas e não entregues): total e até 5 mais próximas. */
async function encomendasProximas(q, organizationId, hoje) {
  const filtro = `o.organization_id = $1 AND o.status NOT IN ('cancelado', 'entregue') AND o.entrega_em IS NOT NULL
     AND (o.entrega_em AT TIME ZONE '${FUSO}')::date BETWEEN $2::date AND $2::date + 1`;
  const contagem = await q.query(`SELECT count(*) AS total FROM orders o WHERE ${filtro}`, [organizationId, hoje]);
  const { rows } = await q.query(
    `SELECT o.id, o.numero, (o.entrega_em AT TIME ZONE '${FUSO}')::date::text AS dia,
            to_char(o.entrega_em AT TIME ZONE '${FUSO}', 'HH24:MI') AS hora,
            CASE WHEN c.anonimizado_em IS NOT NULL THEN NULL ELSE c.nome END AS cliente
       FROM orders o
       LEFT JOIN customers c ON c.id = o.customer_id AND c.organization_id = o.organization_id
      WHERE ${filtro}
      ORDER BY o.entrega_em, o.id LIMIT 5`,
    [organizationId, hoje]
  );
  const itens = rows.length === 0 ? { rows: [] } : await q.query(
    `SELECT order_id, nome_produto, quantidade FROM order_items
      WHERE organization_id = $1 AND order_id = ANY($2::bigint[]) ORDER BY id`,
    [organizationId, rows.map((r) => r.id)]
  );
  const resumos = new Map();
  for (const i of itens.rows) {
    const lista = resumos.get(Number(i.order_id)) || [];
    lista.push(`${Number(i.quantidade)}x ${i.nome_produto}`);
    resumos.set(Number(i.order_id), lista);
  }
  return {
    total: Number(contagem.rows[0].total),
    itens: rows.map((r) => ({
      id: Number(r.id), numero: Number(r.numero), cliente: r.cliente || 'Cliente sem nome',
      quando: r.dia === hoje ? 'hoje' : 'amanha', dia: r.dia, hora: r.hora,
      resumo: (resumos.get(Number(r.id)) || []).join(', '),
    })),
  };
}

/** GET /inicio: painel do dia. Papel staff recebe só vendas (sem custo, lucro nem horas). */
async function inicio(q, organizationId, papel, diaInformado) {
  if (diaInformado !== undefined && !calc.diaValido(diaInformado)) {
    throw regraDeNegocio('Dia inválido: use AAAA-MM-DD.');
  }
  const hoje = diaInformado || await diaDeHoje(q);
  const mes = hoje.slice(0, 7);
  const { de, ate } = calc.limitesDoMes(mes);
  const pedidosMes = await carregarPedidos(q, organizationId, de, ate);
  const resposta = {
    hoje: hoje, mes,
    vendas_hoje: vendas(pedidosMes.filter((p) => p.dia === hoje)),
    vendas_mes: vendas(pedidosMes),
    sabor_campeao: saborCampeao(pedidosMes),
    encomendas: await encomendasProximas(q, organizationId, hoje),
    fidelidade: await fidelidadeDoMes(q, organizationId, de, ate),
    alertas_estoque: await estoqueBaixo(q, organizationId),
    restrito: papel === 'staff',
  };
  if (papel !== 'staff') {
    // Mesma conta do Financeiro e dos Relatórios.
    const r = resumir({
      cfg: calc.configDe(await carregarConfigLinha(q, organizationId)), pedidos: pedidosMes,
      gastos: await gastosDoPeriodo(q, organizationId, de, ate), baixas: await baixasDoPeriodo(q, organizationId, de, ate),
    }, de, ate).resumo;
    const horas = r.horas_minutos / 60;
    resposta.lucro_liquido_mes_centavos = r.lucro_centavos;
    resposta.horas_trabalhadas_mes = Math.round(horas * 100) / 100;
    resposta.lucro_por_hora_centavos = horas > 0 ? calc.divArredonda(r.lucro_centavos, horas) : null;
  }
  return resposta;
}

/** GET /financeiro: resumo do mês e série dos últimos meses (faturamento, custos, lucro). */
async function financeiro(q, organizationId, mesInformado, quantidade) {
  const hoje = await diaDeHoje(q);
  const mes = mesInformado || hoje.slice(0, 7);
  if (!calc.mesValido(mes)) throw regraDeNegocio('Mês inválido: use AAAA-MM.');
  const qtd = quantidade === undefined ? 6 : Number(quantidade);
  if (!Number.isInteger(qtd) || qtd < 1 || qtd > 12) throw regraDeNegocio('Quantidade de meses inválida: use de 1 a 12.');
  const meses = calc.ultimosMeses(mes, qtd);
  const de = calc.limitesDoMes(meses[0]).de;
  const ate = calc.limitesDoMes(mes).ate;
  const dados = await carregarDados(q, organizationId, de, ate);
  const serie = meses.map((m) => {
    const limites = calc.limitesDoMes(m);
    const { horas_minutos: _horas, ...resumo } = resumir(dados, limites.de, limites.ate).resumo;
    return { mes: m, ...resumo };
  });
  return { mes, resumo: serie[serie.length - 1], serie };
}

module.exports = { resumoDoPeriodo, relatorioCanais, simular, inicio, financeiro, carregarPedidos, gastosDoPeriodo };
