'use strict';
/**
 * Serviço de relatórios (SOMENTE LEITURA). Toda consulta filtra por organization_id.
 *
 * Quais pedidos contam: não cancelados E (entregues OU totalmente pagos). Encomenda com só o sinal
 * pago e ainda não entregue NÃO entra (a venda ainda não se concretizou).
 * Data do pedido (competência): dia da entrega para encomenda (entrega_em), senão o dia de criação,
 * sempre no calendário de America/Sao_Paulo.
 * Horas trabalhadas: para cada item, tempo da receita do produto (horas*60+minutos) x quantidade
 * / rendimento da receita. Item sem receita (custo manual) não conta horas.
 * Lucro por hora = lucro líquido / horas trabalhadas (o lucro já desconta a hora valorizada na receita).
 */
const { regraDeNegocio } = require('../../utils/http');
const calc = require('./calculo');

const FUSO = 'America/Sao_Paulo';
const DIA_LOCAL = `(COALESCE(o.entrega_em, o.created_at) AT TIME ZONE '${FUSO}')::date`;

const SQL_PEDIDOS = `
  SELECT o.id, o.canal, o.total_centavos, o.custo_total_centavos, ${DIA_LOCAL}::text AS dia,
         COALESCE((SELECT SUM(CASE WHEN p.tipo = 'reembolso' THEN -p.valor_centavos ELSE p.valor_centavos END)
                     FROM payments p
                    WHERE p.organization_id = o.organization_id AND p.order_id = o.id AND p.forma = 'cartao'), 0) AS cartao_centavos
    FROM orders o
   WHERE o.organization_id = $1
     AND o.status <> 'cancelado'
     AND (o.status = 'entregue' OR o.pago_centavos >= o.total_centavos)
     AND ${DIA_LOCAL} BETWEEN $2::date AND $3::date`;

const SQL_ITENS = `
  SELECT oi.order_id, oi.nome_produto, oi.quantidade, oi.total_centavos, oi.custo_total_centavos,
         CASE WHEN r.id IS NULL THEN 0
              ELSE (r.horas * 60 + r.minutos) * oi.quantidade / r.rendimento_unidades END AS minutos
    FROM order_items oi
    LEFT JOIN products pr ON pr.id = oi.product_id AND pr.organization_id = oi.organization_id
    LEFT JOIN recipes r ON r.id = pr.receita_id AND r.organization_id = oi.organization_id
   WHERE oi.organization_id = $1 AND oi.order_id = ANY($2::bigint[])
   ORDER BY oi.id`;

/** Pedidos do período (com itens, cartão líquido e minutos de trabalho), no formato de calculo.js. */
async function carregarPedidos(q, organizationId, de, ate) {
  const { rows } = await q.query(SQL_PEDIDOS, [organizationId, de, ate]);
  const pedidos = rows.map((l) => ({
    id: Number(l.id), canal: l.canal, dia: l.dia,
    total_centavos: Number(l.total_centavos), custo_total_centavos: Number(l.custo_total_centavos),
    cartao_centavos: Number(l.cartao_centavos), minutos_trabalho: 0, itens: [],
  }));
  if (pedidos.length === 0) return pedidos;
  const porId = new Map(pedidos.map((p) => [p.id, p]));
  const itens = await q.query(SQL_ITENS, [organizationId, pedidos.map((p) => p.id)]);
  for (const i of itens.rows) {
    const p = porId.get(Number(i.order_id));
    p.itens.push({
      nome: i.nome_produto, quantidade: Number(i.quantidade),
      total_centavos: Number(i.total_centavos), custo_total_centavos: Number(i.custo_total_centavos),
    });
    p.minutos_trabalho += Number(i.minutos);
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
  const saida = { whatsapp: exportar(grupos.whatsapp), '99food': exportar(grupos['99food']) };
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

/** GET /canais: comparativo WhatsApp x 99Food no período. */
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
  const grupos = calc.calcularCanais(pedidos, hipotetica, { mensalidade99Centavos: mensalidade, preco99Centavos: preco99 });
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
    fidelidade: await fidelidadeDoMes(q, organizationId, de, ate),
    alertas_estoque: await estoqueBaixo(q, organizationId),
    restrito: papel === 'staff',
  };
  if (papel !== 'staff') {
    const cfg = calc.configDe(await carregarConfigLinha(q, organizationId));
    const grupos = calc.calcularCanais(pedidosMes, cfg);
    const total = calc.totalDosCanais(grupos);
    const horas = total.horas_minutos / 60;
    resposta.lucro_liquido_mes_centavos = total.lucro_liquido_centavos;
    resposta.horas_trabalhadas_mes = Math.round(horas * 100) / 100;
    resposta.lucro_por_hora_centavos = horas > 0 ? calc.divArredonda(total.lucro_liquido_centavos, horas) : null;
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
  const cfg = calc.configDe(await carregarConfigLinha(q, organizationId));
  const pedidos = await carregarPedidos(q, organizationId, de, ate);
  const gastos = await q.query(
    `SELECT to_char(data, 'YYYY-MM') AS mes,
            SUM(valor_centavos) AS total,
            COALESCE(
              SUM(valor_centavos) FILTER (
                WHERE translate(LOWER(btrim(categoria)), 'Í', 'í')
                      IN ('insumos', 'ingredientes', 'embalagem', 'utensílios', 'utensilios')
              ),
              0
            ) AS total_insumos
       FROM gastos_extras WHERE organization_id = $1 AND data BETWEEN $2::date AND $3::date GROUP BY 1`,
    [organizationId, de, ate]
  );
  const gastoPorMes = new Map(
    gastos.rows.map((l) => [l.mes, { total: Number(l.total), insumos: Number(l.total_insumos) }])
  );
  const serie = meses.map((m) => {
    const grupos = calc.calcularCanais(pedidos.filter((p) => p.dia.startsWith(m)), cfg);
    const t = calc.totalDosCanais(grupos);
    const taxas = t.taxas_99_centavos + t.taxa_cartao_centavos + t.entrega_propria_centavos + t.mensalidade_99_centavos;
    const gastoMes = gastoPorMes.get(m) || { total: 0, insumos: 0 };
    const extras = gastoMes.total;
    const gastosInsumos = gastoMes.insumos;
    const gastosOutros = extras - gastosInsumos;
    const custos = t.custo_producao_centavos + taxas + extras;
    return {
      mes: m, pedidos: t.pedidos, faturamento_centavos: t.faturamento_centavos,
      custo_producao_centavos: t.custo_producao_centavos, taxas_centavos: taxas,
      gastos_extras_centavos: extras, gastos_insumos_centavos: gastosInsumos, gastos_outros_centavos: gastosOutros,
      custos_centavos: custos, lucro_centavos: t.faturamento_centavos - custos,
    };
  });
  return { mes, resumo: serie[serie.length - 1], serie };
}

module.exports = { relatorioCanais, simular, inicio, financeiro, carregarPedidos };
