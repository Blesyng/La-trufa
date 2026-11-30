'use strict';
/**
 * Mão de obra, custo de produção, preço e margem.
 *
 * Ordem da fórmula (arquitetura.md seção 5):
 *   MO    = (horas x 60 + minutos) x valorHora / 60
 *   P     = insumos + MO
 *   CTP   = P x (1 + indiretos/100)
 *   CU    = CTP / rendimento
 *   PV    = CU x (1 + markup/100)          (markup é sobre o custo)
 *   margem real = (PV - CU) / PV           (sobre o preço arredondado que o cliente paga)
 *
 * Arredondamento: tudo é exato até o preço final. O preço é fechado em centavos
 * (ou em passo de 50/100 centavos) UMA vez, com a regra de utils/money.js.
 */
const money = require('../../utils/money');
const racional = require('./racional');
const { custoReceita } = require('./custo');

// Passo de arredondamento do preço, em centavos.
const PASSOS = Object.freeze({ centavo: 1, cinquenta: 50, inteiro: 100 });

const CEM = racional.criar(100n);

function passoDoModo(modo) {
  if (!Object.hasOwn(PASSOS, modo)) {
    throw new RangeError(`Modo de arredondamento desconhecido: "${String(modo)}". Use centavo, cinquenta ou inteiro.`);
  }
  return PASSOS[modo];
}

function exigeRacional(valor, nome) {
  if (!racional.ehRacional(valor)) {
    throw new TypeError(`${nome} precisa ser um valor exato do motor (racional).`);
  }
  return valor;
}

// Preço como racional: aceita centavos inteiros ou racional já exato.
function precoComoRacional(preco, nome = 'Preço') {
  if (racional.ehRacional(preco)) return preco;
  return racional.inteiroCentavos(preco, nome);
}

// Mão de obra em centavos exatos. Horas inteiras; minutos de 0 a 59.
function maoDeObra(horas, minutos, valorHoraCentavos) {
  const h = racional.inteiroNaoNegativo(horas, 'Horas');
  const m = racional.inteiroNaoNegativo(minutos, 'Minutos');
  if (m > 59n) throw new RangeError('Minutos precisam estar entre 0 e 59.');
  const valor = racional.inteiroCentavos(valorHoraCentavos, 'Valor da hora');
  return racional.criar((h * 60n + m) * valor.n, 60n);
}

// Custo total de produção: insumos + mão de obra, com indiretos sobre essa soma.
// `insumos` é o totalInsumos devolvido por custoReceita (já inclui embalagem).
function custoTotalProducao(insumos, mo, indiretosPercentual) {
  const ins = exigeRacional(insumos, 'Insumos');
  const mao = exigeRacional(mo, 'Mão de obra');
  const ind = racional.percentual(indiretosPercentual, 'Indiretos');
  const parcial = racional.soma(ins, mao);
  const indiretos = racional.multiplica(parcial, racional.divide(ind, CEM));
  return {
    insumos: ins,
    maoDeObra: mao,
    parcial,
    indiretos,
    total: racional.soma(parcial, indiretos),
  };
}

// Custo unitário exato. Rendimento zero ou negativo é erro: nunca devolve 0 em silêncio.
function custoUnitario(custoTotal, rendimento) {
  const total = exigeRacional(custoTotal, 'Custo total');
  const rend = racional.positivo(rendimento, 'Rendimento');
  return racional.divide(total, rend);
}

// Preço sugerido exato (racional), antes de qualquer arredondamento.
function precoSugeridoExato(custoUnitarioExato, markupPercentual) {
  const cu = exigeRacional(custoUnitarioExato, 'Custo unitário');
  const markup = racional.percentual(markupPercentual, 'Markup');
  const fator = racional.divide(racional.soma(CEM, markup), CEM);
  return racional.multiplica(cu, fator);
}

// Arredonda um valor de preço (centavos inteiros ou racional) para o passo do modo.
// Inteiro usa money.arredondarPrecoRedondo; racional usa uma única chamada a money.paraCentavos.
function arredondarPreco(valor, { modo = 'centavo' } = {}) {
  const passo = passoDoModo(modo);
  if (Number.isSafeInteger(valor)) return money.arredondarPrecoRedondo(valor, passo);
  if (racional.ehRacional(valor)) return racional.arredondarParaPasso(valor, passo);
  throw new TypeError('O valor do preço precisa ser centavos inteiros ou um valor exato do motor.');
}

// Preço sugerido em centavos inteiros.
// Piso: o arredondamento nunca deixa o preço abaixo do custo unitário. Com markup >= 0 o
// erro do arredondamento é menor que meio passo, então subir um passo basta.
function precoSugerido(custoUnitarioExato, markupPercentual, { modo = 'centavo' } = {}) {
  const cu = exigeRacional(custoUnitarioExato, 'Custo unitário');
  const exato = precoSugeridoExato(cu, markupPercentual);
  let preco = arredondarPreco(exato, { modo });
  if (racional.compara(racional.criar(BigInt(preco)), cu) < 0) {
    preco += passoDoModo(modo);
  }
  return preco;
}

// Margem real sobre o preço: (preço - custo) / preço, em percentual com 2 casas.
// Preço zero é erro: a margem não existe.
function margemReal(preco, custoUnitarioExato) {
  const p = precoComoRacional(preco);
  if (p.n === 0n) throw new RangeError('Margem indefinida para preço zero.');
  const cu = exigeRacional(custoUnitarioExato, 'Custo unitário');
  const margem = racional.multiplica(racional.divide(racional.subtrai(p, cu), p), CEM);
  return racional.duasCasas(margem);
}

// Markup (sobre o custo) equivalente a uma margem sobre o preço.
// markup = margem / (1 - margem), em percentual com 2 casas.
function markupParaMargem(margemDesejada) {
  const m = racional.percentual(margemDesejada, 'Margem desejada');
  if (racional.compara(m, CEM) >= 0) throw new RangeError('Margem desejada precisa ser menor que 100%.');
  return racional.duasCasas(racional.multiplica(racional.divide(m, racional.subtrai(CEM, m)), CEM));
}

// Margem sobre o preço equivalente a um markup sobre o custo.
// margem = markup / (1 + markup), em percentual com 2 casas.
function margemParaMarkup(markupPercentual) {
  const markup = racional.percentual(markupPercentual, 'Markup');
  return racional.duasCasas(racional.multiplica(racional.divide(markup, racional.soma(CEM, markup)), CEM));
}

// Menor preço (centavos inteiros) que atinge a margem mínima, e se o preço informado atinge.
// P >= CU x 100 / (100 - margem). Usa teto exato: arredondar para baixo deixaria a margem abaixo do mínimo.
function verificarMargemMinima(preco, custoUnitarioExato, margemMinimaPercentual) {
  const p = racional.inteiroCentavos(preco, 'Preço');
  const cu = exigeRacional(custoUnitarioExato, 'Custo unitário');
  const m = racional.percentual(margemMinimaPercentual, 'Margem mínima');
  if (racional.compara(m, CEM) >= 0) throw new RangeError('Margem mínima precisa ser menor que 100%.');
  const minimoExato = racional.divide(racional.multiplica(cu, CEM), racional.subtrai(CEM, m));
  return {
    ok: racional.compara(p, minimoExato) >= 0,
    precoMinimo: racional.paraSeguro(racional.teto(minimoExato)),
  };
}

// Valor para exibição: centavos arredondados e a fração exata que os gerou.
function visivel(valor) {
  return { centavos: arredondarPreco(valor, { modo: 'centavo' }), fracao: racional.fracao(valor) };
}

// Custo unitário EXATO da receita e os passos intermediários (insumos, mão de obra, produção).
// É a única fórmula de custo da receita: fichaCompleta e o serviço de custo (servicos/custo)
// usam esta função. Nada é arredondado aqui. Devolve { receita, mo, producao, cu } em racional.
function custoExatoReceita(entrada = {}) {
  const {
    insumos,
    embalagemPorUnidadeCentavos = 0,
    horas = 0,
    minutos = 0,
    valorHoraCentavos = 0,
    indiretosPercentual = 0,
    rendimento,
  } = entrada;

  const receita = custoReceita(insumos, { embalagemPorUnidadeCentavos, rendimento });
  const mo = maoDeObra(horas, minutos, valorHoraCentavos);
  const producao = custoTotalProducao(receita.totalInsumos, mo, indiretosPercentual);
  const cu = custoUnitario(producao.total, rendimento);
  return { receita, mo, producao, cu };
}

// Ficha completa da receita: todo número com a origem, para a tela explicar "de onde vem".
// Os centavos de cada linha são só para exibir. O preço sai do exato, sem arredondar as linhas antes.
//
// Preço zero (receita de insumos gratuitos) NÃO é erro: a ficha sai com margemRealPercentual = null
// (margem não existe sem preço) e margemMinima = null (a margem mínima só é avaliada com preço > 0).
function fichaCompleta(entrada = {}) {
  const {
    indiretosPercentual = 0,
    rendimento,
    markupPercentual,
    modoArredondamento = 'centavo',
    margemMinimaPercentual,
  } = entrada;

  const { receita, mo, producao, cu } = custoExatoReceita(entrada);
  const precoExato = precoSugeridoExato(cu, markupPercentual);
  const preco = precoSugerido(cu, markupPercentual, { modo: modoArredondamento });

  const ficha = {
    insumos: receita.itens.map((i) => ({ nome: i.nome, custo: visivel(i.custo) })),
    embalagem: visivel(receita.embalagem),
    embalagens: receita.itensEmbalagem.map((e) => ({ nome: e.nome, custo: visivel(e.custo), custoPorUnidade: visivel(e.custoPorUnidade) })),
    totalInsumos: visivel(receita.totalInsumos),
    maoDeObra: visivel(producao.maoDeObra),
    parcial: visivel(producao.parcial),
    indiretosPercentual: racional.duasCasas(racional.percentual(indiretosPercentual, 'Indiretos')),
    indiretos: visivel(producao.indiretos),
    custoTotal: visivel(producao.total),
    rendimento: racional.duasCasas(racional.positivo(rendimento, 'Rendimento')),
    custoUnitario: visivel(cu),
    markupPercentual: racional.duasCasas(racional.percentual(markupPercentual, 'Markup')),
    precoSugerido: { centavos: preco, fracao: racional.fracao(precoExato) },
    margemRealPercentual: preco > 0 ? margemReal(preco, cu) : null,
    lucroPorUnidade: visivel(racional.subtrai(racional.criar(BigInt(preco)), cu)),
  };
  if (margemMinimaPercentual !== undefined) {
    ficha.margemMinima = preco > 0 ? verificarMargemMinima(preco, cu, margemMinimaPercentual) : null;
  }
  return ficha;
}

module.exports = {
  PASSOS,
  maoDeObra,
  custoTotalProducao,
  custoUnitario,
  custoExatoReceita,
  precoSugeridoExato,
  precoSugerido,
  arredondarPreco,
  margemReal,
  markupParaMargem,
  margemParaMarkup,
  verificarMargemMinima,
  fichaCompleta,
};
