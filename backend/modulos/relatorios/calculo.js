'use strict';
/**
 * Cálculo puro dos relatórios (sem banco): tudo em centavos INTEIROS.
 *
 * Arredondamento: toda divisão é "meio para longe do zero" (divArredonda). Cada taxa percentual é
 * arredondada POR PEDIDO e depois somada (é o que a plataforma cobra de fato, pedido a pedido);
 * o rateio por sabor distribui o total do pedido sem perder nem criar centavo.
 *
 * Regras (v1.2 §4.4):
 *  - 99Food: desconto da 99 = total x (comissão + pagamento online + cupom) + taxa fixa por pedido.
 *  - WhatsApp (e demais canais): taxa de pagamento SÓ sobre pagamentos em cartão (líquidos de
 *    reembolso em cartão); Pix/dinheiro/transferência não pagam taxa. Entrega própria: um valor
 *    fixo por pedido, SÓ no WhatsApp.
 *  - Mensalidade da 99: entra no canal 99 uma vez por mês coberto pelo período, proporcional aos
 *    dias do mês cobertos (período de 15 dias de um mês de 30 = metade da mensalidade).
 *  - Lucro = receita - custo de produção - taxas/comissões - entrega própria - mensalidade.
 *  - Taxas são as ATUAIS da configuração (não há snapshot por pedido).
 */

/** Divisão com arredondamento meio para longe do zero. */
function divArredonda(numerador, denominador) {
  if (denominador === 0) return 0;
  const n = Number(numerador);
  const d = Number(denominador);
  const q = Math.abs(n) / Math.abs(d);
  const r = Math.floor(q + 0.5 + 1e-9);
  return (n < 0) !== (d < 0) ? -r : r;
}

/** Percentual em pontos-base sobre um valor em centavos. */
function porBp(centavos, bp) {
  return divArredonda(Number(centavos) * Number(bp), 10000);
}

/** Rateia `total` entre pesos (inteiros >= 0) sem perder centavo: o resto vai ao maior peso. */
function ratear(total, pesos) {
  if (pesos.length === 0) return [];
  const soma = pesos.reduce((a, b) => a + b, 0);
  const base = soma > 0 ? pesos : pesos.map(() => 1);
  const somaBase = base.reduce((a, b) => a + b, 0);
  const partes = base.map((p) => Math.trunc((total * p) / somaBase));
  let resto = total - partes.reduce((a, b) => a + b, 0);
  const ordem = base.map((p, i) => [p, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; resto !== 0; k = (k + 1) % ordem.length) {
    const passo = resto > 0 ? 1 : -1;
    partes[ordem[k][1]] += passo;
    resto -= passo;
  }
  return partes;
}

/** Configuração normalizada (centavos e bp inteiros), com sobreposições opcionais do simulador. */
function configDe(linha = {}, sobrepor = {}) {
  const n = (v) => Number(v || 0);
  const c = {
    taxaPagamentoBp: n(linha.taxa_pagamento_bp),
    entregaPropriaCentavos: n(linha.entrega_propria_centavos),
    valorHoraCentavos: n(linha.valor_hora_centavos),
    comissao99Bp: n(linha.comissao_99_bp),
    pagamento99Bp: n(linha.taxa_pagamento_99_bp),
    fixa99Centavos: n(linha.taxa_fixa_99_centavos),
    mensalidade99Centavos: n(linha.mensalidade_99_centavos),
    cupom99Bp: n(linha.cupom_99_bp),
  };
  return { ...c, ...sobrepor };
}

/** Grupo de canal do relatório: whatsapp, 99food ou outros. */
function grupoDoCanal(canal) {
  if (canal === 'whatsapp') return 'whatsapp';
  if (canal === '99food') return '99food';
  return 'outros';
}

/** Taxas de UM pedido segundo o grupo do canal. */
function taxasDoPedido(pedido, grupo, cfg, receita) {
  const t = { comissao: 0, pagamento_online: 0, cupom: 0, fixa: 0, cartao: 0, entrega: 0 };
  if (grupo === '99food') {
    t.comissao = porBp(receita, cfg.comissao99Bp);
    t.pagamento_online = porBp(receita, cfg.pagamento99Bp);
    t.cupom = porBp(receita, cfg.cupom99Bp);
    t.fixa = cfg.fixa99Centavos;
  } else {
    t.cartao = porBp(Math.max(0, pedido.cartao_centavos || 0), cfg.taxaPagamentoBp);
    if (grupo === 'whatsapp') t.entrega = cfg.entregaPropriaCentavos;
  }
  t.total = t.comissao + t.pagamento_online + t.cupom + t.fixa + t.cartao + t.entrega;
  return t;
}

function novoAgregado() {
  return {
    pedidos: 0, unidades: 0, faturamento_centavos: 0, custo_producao_centavos: 0,
    comissao_99_centavos: 0, pagamento_online_99_centavos: 0, cupom_99_centavos: 0, taxa_fixa_99_centavos: 0,
    taxas_99_centavos: 0, taxa_cartao_centavos: 0, entrega_propria_centavos: 0, mensalidade_99_centavos: 0,
    horas_minutos: 0, sabores: new Map(),
  };
}

/**
 * Calcula os agregados por grupo de canal. `pedidos`: [{ canal, total_centavos, custo_total_centavos,
 * cartao_centavos, minutos_trabalho, itens: [{ nome, quantidade, total_centavos, custo_total_centavos }] }].
 * `preco99Centavos` (simulador): reprecifica cada unidade vendida na 99 (ignora desconto do pedido).
 */
function calcularCanais(pedidos, cfg, { mensalidade99Centavos = cfg.mensalidade99Centavos, preco99Centavos = null } = {}) {
  const grupos = { whatsapp: novoAgregado(), '99food': novoAgregado(), outros: novoAgregado() };
  for (const pedido of pedidos) {
    const grupo = grupoDoCanal(pedido.canal);
    const ag = grupos[grupo];
    const unidades = pedido.itens.reduce((s, i) => s + i.quantidade, 0);
    const reprecia = grupo === '99food' && preco99Centavos !== null;
    const itensTotal = reprecia
      ? pedido.itens.map((i) => i.quantidade * preco99Centavos)
      : pedido.itens.map((i) => Number(i.total_centavos));
    const receita = reprecia ? unidades * preco99Centavos : Number(pedido.total_centavos);
    const taxas = taxasDoPedido(pedido, grupo, cfg, receita);

    ag.pedidos += 1;
    ag.unidades += unidades;
    ag.faturamento_centavos += receita;
    ag.custo_producao_centavos += Number(pedido.custo_total_centavos);
    ag.comissao_99_centavos += taxas.comissao;
    ag.pagamento_online_99_centavos += taxas.pagamento_online;
    ag.cupom_99_centavos += taxas.cupom;
    ag.taxa_fixa_99_centavos += taxas.fixa;
    ag.taxas_99_centavos += taxas.comissao + taxas.pagamento_online + taxas.cupom + taxas.fixa;
    ag.taxa_cartao_centavos += taxas.cartao;
    ag.entrega_propria_centavos += taxas.entrega;
    ag.horas_minutos += Number(pedido.minutos_trabalho || 0);

    // Sabores: receita e taxas do pedido rateadas pelo peso (total) de cada item.
    const pesos = itensTotal.map((v) => Math.max(0, v));
    const receitas = ratear(receita, pesos);
    const taxasItem = ratear(taxas.total, pesos);
    pedido.itens.forEach((item, idx) => {
      const s = ag.sabores.get(item.nome)
        || { nome: item.nome, unidades: 0, faturamento_centavos: 0, custo_producao_centavos: 0, taxas_centavos: 0 };
      s.unidades += item.quantidade;
      s.faturamento_centavos += receitas[idx];
      s.custo_producao_centavos += Number(item.custo_total_centavos);
      s.taxas_centavos += taxasItem[idx];
      ag.sabores.set(item.nome, s);
    });
  }
  grupos['99food'].mensalidade_99_centavos = mensalidade99Centavos;
  for (const ag of Object.values(grupos)) finalizar(ag);
  return grupos;
}

function finalizar(ag) {
  ag.lucro_liquido_centavos = ag.faturamento_centavos - ag.custo_producao_centavos - ag.taxas_99_centavos
    - ag.taxa_cartao_centavos - ag.entrega_propria_centavos - ag.mensalidade_99_centavos;
  ag.lucro_por_unidade_centavos = ag.unidades > 0 ? divArredonda(ag.lucro_liquido_centavos, ag.unidades) : null;
  ag.margem_bp = ag.faturamento_centavos > 0 ? divArredonda(ag.lucro_liquido_centavos * 10000, ag.faturamento_centavos) : null;
  ag.preco_medio_centavos = ag.unidades > 0 ? divArredonda(ag.faturamento_centavos, ag.unidades) : null;
  ag.sabores = [...ag.sabores.values()].map((s) => {
    const lucro = s.faturamento_centavos - s.custo_producao_centavos - s.taxas_centavos;
    return {
      ...s,
      lucro_liquido_centavos: lucro,
      lucro_por_unidade_centavos: s.unidades > 0 ? divArredonda(lucro, s.unidades) : null,
      margem_bp: s.faturamento_centavos > 0 ? divArredonda(lucro * 10000, s.faturamento_centavos) : null,
    };
  }).sort((a, b) => b.lucro_liquido_centavos - a.lucro_liquido_centavos || b.unidades - a.unidades);
}

/** Soma os grupos (total da loja no período). */
function totalDosCanais(grupos) {
  const campos = ['pedidos', 'unidades', 'faturamento_centavos', 'custo_producao_centavos', 'taxas_99_centavos',
    'taxa_cartao_centavos', 'entrega_propria_centavos', 'mensalidade_99_centavos', 'lucro_liquido_centavos', 'horas_minutos'];
  const t = {};
  for (const c of campos) t[c] = Object.values(grupos).reduce((s, g) => s + g[c], 0);
  return t;
}

/**
 * Veredito "a 99 compensa?": só números, o front monta a frase.
 * tipo: sem_vendas | so_whatsapp | so_99 | whatsapp_ganha | 99_ganha | empate.
 * preco_empate_99_centavos: preço por unidade na 99 que igualaria o lucro por unidade do WhatsApp,
 * mantendo custo médio, taxas atuais e mensalidade rateada nas unidades vendidas na 99 (arredonda para cima).
 */
function veredito(grupos, cfg) {
  const w = grupos.whatsapp;
  const n = grupos['99food'];
  const base = {
    lucro_unidade_whatsapp_centavos: w.lucro_por_unidade_centavos,
    lucro_unidade_99_centavos: n.lucro_por_unidade_centavos,
    diferenca_centavos: null,
    preco_medio_99_centavos: n.preco_medio_centavos,
    preco_empate_99_centavos: null,
  };
  if (w.unidades === 0 && n.unidades === 0) return { ...base, tipo: 'sem_vendas' };
  if (n.unidades === 0) return { ...base, tipo: 'so_whatsapp' };
  if (w.unidades === 0) return { ...base, tipo: 'so_99' };
  const diferenca = w.lucro_por_unidade_centavos - n.lucro_por_unidade_centavos;
  base.diferenca_centavos = diferenca;
  const pct = cfg.comissao99Bp + cfg.pagamento99Bp + cfg.cupom99Bp;
  if (pct < 10000) {
    const custoMedio = n.custo_producao_centavos / n.unidades;
    const fixaPorUnidade = n.taxa_fixa_99_centavos / n.unidades;
    const mensalidadePorUnidade = n.mensalidade_99_centavos / n.unidades;
    const alvo = w.lucro_por_unidade_centavos + custoMedio + fixaPorUnidade + mensalidadePorUnidade;
    base.preco_empate_99_centavos = Math.ceil((alvo * 10000) / (10000 - pct) - 1e-9);
  }
  const tipo = diferenca === 0 ? 'empate' : diferenca > 0 ? 'whatsapp_ganha' : '99_ganha';
  return { ...base, tipo };
}

// ---------------------------------------------------------------------------
// Datas ('YYYY-MM-DD' e 'YYYY-MM' no calendário local; sem fuso aqui)
// ---------------------------------------------------------------------------

const PADRAO_DIA = /^(\d{4})-(\d{2})-(\d{2})$/;
const PADRAO_MES = /^(\d{4})-(\d{2})$/;

function diaValido(texto) {
  const m = PADRAO_DIA.exec(String(texto));
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

function mesValido(texto) {
  const m = PADRAO_MES.exec(String(texto));
  return !!m && +m[2] >= 1 && +m[2] <= 12 && +m[1] >= 2000;
}

function diasNoMes(ano, mes) {
  return new Date(Date.UTC(ano, mes, 0)).getUTCDate();
}

/** Primeiro e último dia do mês 'YYYY-MM'. */
function limitesDoMes(mes) {
  const [a, m] = mes.split('-').map(Number);
  const dd = (n) => String(n).padStart(2, '0');
  return { de: `${a}-${dd(m)}-01`, ate: `${a}-${dd(m)}-${dd(diasNoMes(a, m))}` };
}

/** Meses 'YYYY-MM' terminando em `ultimo`, do mais antigo ao mais novo. */
function ultimosMeses(ultimo, quantidade) {
  let [a, m] = ultimo.split('-').map(Number);
  const lista = [];
  for (let i = 0; i < quantidade; i++) {
    lista.unshift(`${a}-${String(m).padStart(2, '0')}`);
    m -= 1;
    if (m === 0) { m = 12; a -= 1; }
  }
  return lista;
}

/** Mensalidade proporcional: soma, mês a mês, mensalidade x dias cobertos / dias do mês. */
function mensalidadeDoPeriodo(mensalidadeCentavos, de, ate) {
  if (!mensalidadeCentavos) return 0;
  const ini = Date.parse(`${de}T00:00:00Z`);
  const fim = Date.parse(`${ate}T00:00:00Z`);
  const cobertos = new Map();
  for (let t = ini; t <= fim; t += 86400000) {
    const d = new Date(t);
    const chave = `${d.getUTCFullYear()}-${d.getUTCMonth() + 1}`;
    cobertos.set(chave, (cobertos.get(chave) || 0) + 1);
  }
  let total = 0;
  for (const [chave, dias] of cobertos) {
    const [a, m] = chave.split('-').map(Number);
    total += (mensalidadeCentavos * dias) / diasNoMes(a, m);
  }
  return Math.round(total + 1e-9);
}

/**
 * Compra de ingrediente/embalagem lançada no financeiro: o consumo já está no custo de produção (CMV),
 * então NÃO entra no lucro (só informativo). Utensílio e demais gastos entram. Sem acento/caixa.
 */
const CATEGORIAS_COMPRA_INSUMO = new Set(['insumo', 'insumos', 'ingrediente', 'ingredientes', 'embalagem', 'embalagens']);
function ehCompraDeInsumo(categoria) {
  if (typeof categoria !== 'string') return false;
  const c = categoria.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return CATEGORIAS_COMPRA_INSUMO.has(c);
}

module.exports = {
  ehCompraDeInsumo, divArredonda, porBp, ratear, configDe, grupoDoCanal, calcularCanais, totalDosCanais, veredito,
  diaValido, mesValido, limitesDoMes, ultimosMeses, mensalidadeDoPeriodo, diasNoMes,
};
