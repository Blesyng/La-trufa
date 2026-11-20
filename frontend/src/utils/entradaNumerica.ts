// Entrada numérica compartilhada (R-075): quantidades, percentuais e preços em reais.
// NADA aqui usa ponto flutuante: decimais viram BigInt (milésimos para quantidade, centavos
// para dinheiro). Veio de modulos/insumos/formatacao.ts e é usada também por receitas.

const PADRAO_QUANTIDADE = /^(\d{1,11})(?:[.,](\d{1,3}))?$/;
const DIGITOS_PRECO_MAX = 10;

export const MSG_MILHAR_AMBIGUO =
  'Número ambíguo: "1.500" pode ser 1,5 ou 1500. Use vírgula para decimais (1,5) ou digite 1500 sem ponto.';

/** Separa grupos de milhar com ponto: '1234567' -> '1.234.567'. Só para dígitos. */
export function agruparMilhares(inteiro: string): string {
  return inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/**
 * Quantidade digitada ('1,5', '1.5', '2') em milésimos. Vírgula ou ponto é o decimal;
 * não há separador de milhar. Devolve null se o texto não for uma quantidade válida.
 */
export function decimalParaMilesimos(texto: string): bigint | null {
  const casamento = PADRAO_QUANTIDADE.exec(texto.trim());
  if (!casamento) return null;
  const inteiro = BigInt(casamento[1]);
  const fracao = BigInt((casamento[2] ?? '').padEnd(3, '0'));
  return inteiro * 1000n + fracao;
}

/** Número vindo da API (ex.: 1500 ou 0.5) em milésimos. Número inválido vira 0. */
export function milesimosDeNumero(valor: number): bigint {
  return decimalParaMilesimos(String(valor)) ?? 0n;
}

/** Milésimos de volta para texto, sem zeros à direita: 1500n -> '1,5' (ou '1.5' com ponto). */
export function milesimosParaTexto(milesimos: bigint, separador: ',' | '.' = ','): string {
  const inteiro = milesimos / 1000n;
  const fracao = (milesimos % 1000n).toString().padStart(3, '0').replace(/0+$/, '');
  return fracao === '' ? inteiro.toString() : `${inteiro}${separador}${fracao}`;
}

/**
 * Ponto seguido de exatamente 3 dígitos ("1.500"): em português é milhar, mas o servidor lê
 * como decimal. A interface recusa esse formato para não gravar 1,5 no lugar de 1500.
 */
export function pareceMilharAmbiguo(texto: string): boolean {
  return /^\d{1,3}\.\d{3}$/.test(texto.trim());
}

// ---------------------------------------------------------------------------
// Dinheiro: a máscara guarda só os dígitos digitados (centavos). Ex.: '123456' = R$ 1.234,56.
// ---------------------------------------------------------------------------

/** Mantém só dígitos, sem zeros à esquerda, com no máximo 10 dígitos. */
export function normalizarDigitosPreco(texto: string): string {
  return texto.replace(/\D/g, '').slice(0, DIGITOS_PRECO_MAX).replace(/^0+(?=\d)/, '');
}

/** Máscara de exibição: '1250' -> '12,50'; '123456' -> '1.234,56'; '' -> ''. */
export function mascararPreco(digitos: string): string {
  if (digitos === '') return '';
  const cents = digitos.slice(-2).padStart(2, '0');
  const inteiro = digitos.length > 2 ? digitos.slice(0, -2) : '0';
  return `${agruparMilhares(inteiro)},${cents}`;
}

/** Texto que vai para a API, exatamente no formato do backend: '1250' -> '12,50'. Sem milhar. */
export function precoParaEnvio(digitos: string): string {
  const cents = digitos.slice(-2).padStart(2, '0');
  const inteiro = digitos.length > 2 ? digitos.slice(0, -2) : '0';
  return `${inteiro},${cents}`;
}

/** Centavos inteiros (BigInt) de um preço digitado. */
export function centavosDoPreco(digitos: string): bigint {
  return BigInt(digitos === '' ? '0' : digitos);
}
