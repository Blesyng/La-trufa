'use strict';
/**
 * Tabela nutricional de uma unidade, calculada pela receita. Puro: sem banco.
 *
 * Não é dinheiro: aqui float é aceitável, porque o resultado é arredondado uma única vez, pela regra
 * da IN 75/2020 (Anexo III). Valores diários: Anexo II da mesma norma.
 */
const { buscarReferencia } = require('./catalogo');

/** VDR para rotulagem (IN 75/2020, Anexo II). Açúcares totais e lactose não têm. */
const VDR = Object.freeze({
  kcal: 2000, carboidratos_g: 300, acucares_adicionados_g: 50, proteinas_g: 50, gorduras_totais_g: 65,
  gorduras_saturadas_g: 20, gorduras_trans_g: 2, fibra_g: 25, sodio_mg: 2000,
});
const NUTRIENTES = [
  'kcal', 'carboidratos_g', 'acucares_totais_g', 'acucares_adicionados_g', 'lactose_g', 'proteinas_g',
  'gorduras_totais_g', 'gorduras_saturadas_g', 'gorduras_trans_g', 'fibra_g', 'sodio_mg',
];
/** Acima disto por 100 g a declaração "contém lactose" é obrigatória. */
const LIMITE_LACTOSE_G = 0.1;
const MAX_DESPREZIVEL = 0.02;

/** A partir de 10: inteiro. Abaixo: uma casa. kcal e mg: sempre inteiro. */
function arredondar(nutriente, valor) {
  const v = valor + 1e-9;
  if (nutriente === 'kcal' || nutriente === 'sodio_mg' || v >= 10) return Math.round(v);
  return Math.round(v * 10) / 10;
}

/**
 * itens: [{ nome, quantidade, unidade (g|kg|ml|L|un), nutricao }] já só com ingredientes.
 * nutricao (rótulo da loja): { por_100: {...}, peso_unidade_g } ou null.
 * pesoUnidadeG: peso final da unidade, se a receita informar; senão, massa total / rendimento.
 */
function calcularNutricao({ itens, rendimento, pesoUnidadeG = null }) {
  const faltando = [];
  const soma = Object.fromEntries(NUTRIENTES.map((n) => [n, 0]));
  let massa = 0;
  let estimado = false;
  let lactoseIncerta = false;
  const despreziveis = [];

  for (const item of itens) {
    const proprio = item.nutricao?.por_100 ?? null;
    const ref = buscarReferencia(item.nome);
    const quantidade = Number(item.quantidade) * (item.unidade === 'kg' || item.unidade === 'L' ? 1000 : 1);
    const volume = item.unidade === 'ml' || item.unidade === 'L';
    const pesoUn = item.nutricao?.peso_unidade_g ?? ref?.peso_unidade_g ?? null;
    if (item.unidade === 'un' && !pesoUn) {
      faltando.push({ nome: item.nome, motivo: 'peso' });
      continue;
    }
    let gramas = quantidade;
    if (item.unidade === 'un') gramas = quantidade * Number(pesoUn);
    else if (volume) gramas = quantidade * (ref?.densidade ?? 1);
    massa += gramas;

    const valores = proprio ?? ref?.por_100 ?? null;
    if (!valores) {
      if (ref?.desprezivel) despreziveis.push({ nome: item.nome, gramas });
      else faltando.push({ nome: item.nome, motivo: 'valores' });
      continue;
    }
    if (!proprio) estimado = true;
    // O rótulo da loja é por 100 g ou 100 ml, conforme o item; a referência é sempre por 100 g.
    const base = (proprio && volume ? quantidade : gramas) / 100;
    for (const n of NUTRIENTES) soma[n] += Number(valores[n] ?? 0) * base;
    if (valores.lactose_g === null || valores.lactose_g === undefined) lactoseIncerta = true;
  }
  for (const d of despreziveis) if (d.gramas > massa * MAX_DESPREZIVEL) faltando.push({ nome: d.nome, motivo: 'valores' });

  const temLactose = massa > 0 && (soma.lactose_g / massa) * 100 > LIMITE_LACTOSE_G;
  const contemLactose = temLactose ? true : faltando.length > 0 || lactoseIncerta || massa === 0 ? null : false;
  if (faltando.length > 0 || massa <= 0 || !(rendimento > 0)) {
    return { completo: false, faltando, contem_lactose: contemLactose };
  }

  const porcao = pesoUnidadeG > 0 ? Number(pesoUnidadeG) : massa / rendimento;
  const linhas = {};
  for (const n of NUTRIENTES) {
    // Lactose sem valor informado em algum item: não publica um número que pode ser menor que o real.
    if (n === 'lactose_g' && lactoseIncerta) continue;
    const unidade = soma[n] / rendimento;
    linhas[n] = {
      por_100g: arredondar(n, (unidade / porcao) * 100),
      por_porcao: arredondar(n, unidade),
      vd: VDR[n] ? Math.round((unidade / VDR[n]) * 100) : null,
    };
  }
  return { completo: true, faltando: [], contem_lactose: contemLactose, estimado, porcao_g: arredondar('g', porcao), linhas };
}

module.exports = { NUTRIENTES, VDR, calcularNutricao, arredondar };
