'use strict';
/**
 * Leitura e formatação de quantidades e preços de entrada, compartilhadas por insumos, receitas,
 * produtos e estoque.
 *
 * Quantidade: BigInt em MILÉSIMOS da unidade (1,5 kg = 1500 g). Aceita vírgula ou ponto decimal,
 * com até 3 casas, e NÃO aceita separador de milhar ('1.500' é 1,5, não 1500).
 * Preço: texto em REAIS convertido por utils/money.js ('1.234,56' = R$ 1.234,56, com ponto de
 * milhar). Número JSON em dinheiro não passa por aqui: quem chama recusa (ver padrões, seção 7).
 */
const { paraCentavos } = require('./money');

// Até 11 dígitos inteiros (numeric(14,3) na base) e até 3 casas decimais.
const PADRAO_QUANTIDADE = /^(\d{1,11})(?:[.,](\d{1,3}))?$/;

/** Quantidade digitada ('1,5', '2', 0.5) em milésimos (BigInt), ou null se inválida. */
function quantidadeParaMilesimos(valor) {
  let texto;
  if (typeof valor === 'number' && Number.isFinite(valor)) texto = String(valor);
  else if (typeof valor === 'string') texto = valor.trim();
  else return null;
  const casamento = PADRAO_QUANTIDADE.exec(texto);
  if (!casamento) return null;
  const inteiro = BigInt(casamento[1]);
  const fracao = BigInt((casamento[2] ?? '').padEnd(3, '0'));
  return inteiro * 1000n + fracao;
}

/** Texto numeric(14,3) do banco ('1500.000', '-0.500') para milésimos BigInt, com sinal. */
function milesimosDeTexto(texto) {
  const original = String(texto);
  const negativo = original.startsWith('-');
  const [inteiro, fracao = ''] = original.replace('-', '').split('.');
  const magnitude = BigInt(inteiro) * 1000n + BigInt(fracao.padEnd(3, '0').slice(0, 3));
  return negativo ? -magnitude : magnitude;
}

/** Milésimos BigInt para texto com 3 casas ('1500.000', '-1.500', '0.250'). */
function formatarMilesimos(milesimos) {
  const sinal = milesimos < 0n ? '-' : '';
  const magnitude = milesimos < 0n ? -milesimos : milesimos;
  return `${sinal}${magnitude / 1000n}.${String(magnitude % 1000n).padStart(3, '0')}`;
}

/** Preço em reais (texto) para centavos inteiros não negativos, ou null. */
function precoParaCentavos(texto) {
  if (typeof texto !== 'string' || texto.length > 20) return null;
  try {
    const centavos = paraCentavos(texto);
    return Number.isSafeInteger(centavos) && centavos >= 0 ? centavos : null;
  } catch {
    return null;
  }
}

module.exports = {
  quantidadeParaMilesimos,
  milesimosDeTexto,
  formatarMilesimos,
  precoParaCentavos,
};
