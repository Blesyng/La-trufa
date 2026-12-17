'use strict';
/**
 * Preço e lucro por canal de venda (WhatsApp com entrega própria e 99Food).
 *
 * Tudo por UNIDADE vendida, em centavos exatos (racional) até o fim. Percentuais chegam em
 * pontos-base inteiros (bp: 100 bp = 1%, 2300 bp = 23%), como a configuração guarda.
 * Custo unitário (CU) vem do motor (ingredientes + embalagem + mão de obra + indiretos).
 *
 * Custos por pedido (entrega própria, taxa fixa da 99) são divididos pelas `unidadesPorPedido`
 * (pedido médio, padrão 1) para virar custo por unidade. A mensalidade da 99 NÃO entra aqui: é
 * custo do mês, tratado nos relatórios.
 *
 * WhatsApp
 *   lucro(P)     = P x (1 - pag) - entrega / n - CU
 *   sugerido     = teto( (CU + entrega / n) / (1 - pag - margem) )     margem sobre o PREÇO
 *
 * 99Food (cupom bancado k sobre o preço; comissão c e pagamento online t sobre o que sobra do cupom)
 *   retido       = (1 - k) x (1 - c - t)
 *   lucro(P)     = P x retido - fixa / n - CU
 *   sugerido     = teto( (L_whats + CU + fixa / n) / retido )
 *   onde L_whats é o lucro por unidade do WhatsApp NO PREÇO PRATICADO (sem preço praticado, no sugerido): a 99 só
 *   "empata" com o WhatsApp se devolver ao bolso o mesmo valor em reais por unidade.
 *
 * Arredondamento: preço sugerido sempre PARA CIMA (teto) ao centavo, para nunca ficar abaixo da
 * margem pedida. Lucro exibido: centavos, meio para cima (regra de utils/money.js). Margem % =
 * lucro / preço, com 2 casas.
 */
const racional = require('./racional');

const LIMITE_MARGEM_BAIXA_PERCENTUAL = 10;

function bp(valor, nome) {
  if (!Number.isSafeInteger(valor) || valor < 0 || valor > 10000) {
    throw new RangeError(`${nome} precisa ser um inteiro de pontos-base entre 0 e 10000.`);
  }
  return racional.criar(BigInt(valor), 10000n);
}

function centavos(valor, nome) {
  return racional.inteiroCentavos(valor, nome);
}

function exigeRacional(valor, nome) {
  if (!racional.ehRacional(valor)) throw new TypeError(`${nome} precisa ser um valor exato do motor (racional).`);
  return valor;
}

/** Configuração normalizada (valores omitidos valem zero; unidadesPorPedido vale 1). */
function normalizarConfig(config = {}) {
  const n = config.unidadesPorPedido === undefined ? 1 : config.unidadesPorPedido;
  if (!Number.isSafeInteger(n) || n < 1) throw new RangeError('Unidades por pedido precisa ser inteiro maior que zero.');
  return {
    margem: bp(config.margemDesejadaBp ?? 0, 'Margem desejada'),
    pagamento: bp(config.taxaPagamentoBp ?? 0, 'Taxa de pagamento'),
    entrega: racional.divide(centavos(config.entregaPropriaCentavos ?? 0, 'Entrega própria'), racional.criar(BigInt(n))),
    comissao99: bp(config.comissao99Bp ?? 0, 'Comissão da 99'),
    pagamento99: bp(config.taxaPagamentoOnline99Bp ?? 0, 'Taxa de pagamento online da 99'),
    cupom99: bp(config.cupom99Bp ?? 0, 'Cupom da 99'),
    fixa99: racional.divide(centavos(config.taxaFixa99Centavos ?? 0, 'Taxa fixa da 99'), racional.criar(BigInt(n))),
  };
}

function um() {
  return racional.criar(1n);
}

/** Menor valor inteiro de centavos que não fica abaixo de `exato` (racional). */
function tetoCentavos(exato) {
  return racional.paraSeguro(racional.teto(exato));
}

/** Lucro por unidade no WhatsApp ao preço P (centavos inteiros). Devolve racional exato. */
function lucroWhatsappExato(precoCentavos, cu, config) {
  const c = normalizarConfig(config);
  const p = centavos(precoCentavos, 'Preço');
  const receita = racional.multiplica(p, racional.subtrai(um(), c.pagamento));
  return racional.subtrai(racional.subtrai(receita, c.entrega), exigeRacional(cu, 'Custo unitário'));
}

/** Fração do preço que fica com a loja na 99: (1 - cupom) x (1 - comissão - pagamento online). */
function retido99(c) {
  return racional.multiplica(
    racional.subtrai(um(), c.cupom99),
    racional.subtrai(racional.subtrai(um(), c.comissao99), c.pagamento99)
  );
}

/** Lucro por unidade na 99 ao preço P (centavos inteiros). Devolve racional exato. */
function lucro99Exato(precoCentavos, cu, config) {
  const c = normalizarConfig(config);
  const p = centavos(precoCentavos, 'Preço');
  const receita = racional.multiplica(p, retido99(c));
  return racional.subtrai(racional.subtrai(receita, c.fixa99), exigeRacional(cu, 'Custo unitário'));
}

/** Preço sugerido no WhatsApp (centavos inteiros, arredondado para cima). */
function precoSugeridoWhatsapp(cu, config) {
  const c = normalizarConfig(config);
  const custo = exigeRacional(cu, 'Custo unitário');
  const denominador = racional.subtrai(racional.subtrai(um(), c.pagamento), c.margem);
  if (denominador.n <= 0n) {
    throw new RangeError('Taxa de pagamento e margem desejada somam 100% ou mais: não existe preço que feche a conta.');
  }
  return tetoCentavos(racional.divide(racional.soma(custo, c.entrega), denominador));
}

/**
 * Preço sugerido na 99: o que dá o MESMO lucro por unidade que a Camila tem no WhatsApp no preço
 * PRATICADO (`precoWhatsapp`, centavos). Sem preço praticado, usa o preço sugerido do WhatsApp.
 */
function precoSugerido99(cu, config, precoWhatsapp = null) {
  const c = normalizarConfig(config);
  const custo = exigeRacional(cu, 'Custo unitário');
  const denominador = retido99(c);
  const soma = racional.soma(racional.soma(c.comissao99, c.pagamento99), c.cupom99);
  if (denominador.n <= 0n || racional.compara(soma, um()) >= 0) {
    throw new RangeError('Comissão, pagamento online e cupom da 99 somam 100% ou mais: não existe preço que feche a conta.');
  }
  const base = precoWhatsapp === null ? precoSugeridoWhatsapp(custo, config) : precoWhatsapp;
  const lucroAlvo = lucroWhatsappExato(base, custo, config);
  const alvo = racional.compara(lucroAlvo, racional.criar(0n)) < 0 ? racional.criar(0n) : lucroAlvo;
  return tetoCentavos(racional.divide(racional.soma(racional.soma(alvo, custo), c.fixa99), denominador));
}

/** Resultado de um canal num preço: lucro (centavos), margem (%) e o aviso. */
function resultadoDoCanal(precoCentavos, lucroExato) {
  const lucro = racional.arredondarParaPasso(lucroExato, 1);
  let margem = null;
  if (precoCentavos > 0) {
    margem = racional.duasCasas(racional.multiplica(racional.divide(lucroExato, racional.criar(BigInt(precoCentavos))), racional.criar(100n)));
  }
  let aviso = null;
  if (lucro <= 0) aviso = 'prejuizo';
  else if (margem !== null && margem < LIMITE_MARGEM_BAIXA_PERCENTUAL) aviso = 'margem_baixa';
  return { precoCentavos, lucroCentavos: lucro, margemPercentual: margem, aviso };
}

/**
 * Comparação completa dos dois canais.
 * `precoWhatsapp` e `preco99` são os preços praticados (centavos); null = usa o sugerido.
 */
function precificarCanais({ custoUnitario, config = {}, precoWhatsapp = null, preco99 = null } = {}) {
  const cu = exigeRacional(custoUnitario, 'Custo unitário');
  const sugeridoWhatsapp = precoSugeridoWhatsapp(cu, config);
  const sugerido99 = precoSugerido99(cu, config, precoWhatsapp);
  const pw = precoWhatsapp === null ? sugeridoWhatsapp : precoWhatsapp;
  const p99 = preco99 === null ? sugerido99 : preco99;
  return {
    custoUnitarioCentavos: racional.arredondarParaPasso(cu, 1),
    whatsapp: { ...resultadoDoCanal(pw, lucroWhatsappExato(pw, cu, config)), precoSugeridoCentavos: sugeridoWhatsapp },
    food99: { ...resultadoDoCanal(p99, lucro99Exato(p99, cu, config)), precoSugeridoCentavos: sugerido99 },
  };
}

module.exports = {
  LIMITE_MARGEM_BAIXA_PERCENTUAL,
  lucroWhatsappExato,
  lucro99Exato,
  precoSugeridoWhatsapp,
  precoSugerido99,
  precificarCanais,
};
