import { fatorParaBase, type UnidadeBase, type UnidadeEmbalagem } from './dominio';

// Formatação pura de dinheiro e quantidades. NADA aqui usa ponto flutuante:
// valores decimais viram BigInt (milésimos para quantidade, centavos para dinheiro).

const PADRAO_QUANTIDADE = /^(\d{1,11})(?:[.,](\d{1,3}))?$/;
const PADRAO_CUSTO = /^(\d+)\.(\d{4})$/;
const DIGITOS_PRECO_MAX = 10;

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
 * Quantidade da embalagem ou do estoque para exibir: prefere kg e L quando o valor é
 * exato em kg/L (1500 g vira 1,5 kg; 500 g fica em g). Un fica em un.
 */
export function exibirQuantidadeBase(
  milesimosBase: bigint,
  base: UnidadeBase
): { valor: string; unidade: UnidadeEmbalagem } {
  if (base === 'un') return { valor: milesimosParaTexto(milesimosBase), unidade: 'un' };
  const ehGrandeEExato = milesimosBase >= 1_000_000n && milesimosBase % 1000n === 0n;
  if (base === 'g') {
    return ehGrandeEExato
      ? { valor: milesimosParaTexto(milesimosBase / 1000n), unidade: 'kg' }
      : { valor: milesimosParaTexto(milesimosBase), unidade: 'g' };
  }
  return ehGrandeEExato
    ? { valor: milesimosParaTexto(milesimosBase / 1000n), unidade: 'L' }
    : { valor: milesimosParaTexto(milesimosBase), unidade: 'ml' };
}

/** Texto da embalagem na lista: '1 kg', '500 g', '2 L', '12 un'. */
export function formatarEmbalagem(milesimosBase: bigint, base: UnidadeBase): string {
  const { valor, unidade } = exibirQuantidadeBase(milesimosBase, base);
  return `${valor} ${unidade}`;
}

/** Centavos inteiros (vindos da API) para 'R$ 1.234,56'. Valor inválido vira um traço. */
export function reaisDeCentavos(centavos: number): string {
  if (!Number.isSafeInteger(centavos) || centavos < 0) return '—';
  const c = BigInt(centavos);
  const reais = agruparMilhares((c / 100n).toString());
  const centavosTexto = (c % 100n).toString().padStart(2, '0');
  return `R$ ${reais},${centavosTexto}`;
}

/**
 * custo_por_unidade_base é texto com 4 casas, em CENTAVOS por unidade base ('0.8333').
 * Para exibir em reais por unidade, arredonda-se para 4 casas (meio para cima, uma vez):
 * '0.8333' -> 'R$ 0,0083 por g'; '12.5000' -> 'R$ 0,1250 por g'.
 */
export function custoPorUnidadeParaExibir(textoCentavos: string, unidade: UnidadeBase): string {
  const casamento = PADRAO_CUSTO.exec(textoCentavos);
  if (!casamento) return '—';
  // Escala de 4 casas em centavos: '0.8333' vira 8333. Dividir por 100 leva para reais com 4 casas.
  const escalaCentavos = BigInt(casamento[1] + casamento[2]);
  const reaisQuatroCasas = (escalaCentavos + 50n) / 100n;
  const inteiro = agruparMilhares((reaisQuatroCasas / 10000n).toString());
  const fracao = (reaisQuatroCasas % 10000n).toString().padStart(4, '0');
  return `R$ ${inteiro},${fracao} por ${unidade}`;
}

/**
 * Prévia do custo enquanto a pessoa digita. É só ESTIMATIVA: a mesma fórmula do servidor
 * (centavos * 10^7 / tamanho em milésimos, meio para cima). O valor oficial vem da API.
 * Devolve o texto decimal de 4 casas em centavos por unidade base.
 */
export function custoEstimadoTexto(centavos: bigint, tamanhoMilesimos: bigint): string {
  const numerador = centavos * 10_000_000n;
  const quociente = (2n * numerador + tamanhoMilesimos) / (2n * tamanhoMilesimos);
  const inteiro = quociente / 10000n;
  const fracao = (quociente % 10000n).toString().padStart(4, '0');
  return `${inteiro}.${fracao}`;
}

/** Tamanho da embalagem na unidade base em milésimos (ex.: 2 kg = 2000000n). */
export function tamanhoBaseMilesimos(quantidadeMilesimos: bigint, unidade: UnidadeEmbalagem): bigint {
  return quantidadeMilesimos * fatorParaBase(unidade);
}

// ---------------------------------------------------------------------------
// Preço: a máscara guarda só os dígitos digitados (centavos). Ex.: '123456' = R$ 1.234,56.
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
