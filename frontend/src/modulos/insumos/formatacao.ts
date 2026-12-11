import { fatorParaBase, type UnidadeBase, type UnidadeEmbalagem } from './dominio';
import { agruparMilhares, milesimosParaTexto } from '../../utils/entradaNumerica';

// Formatação pura da tela de insumos. NADA aqui usa ponto flutuante: valores decimais viram
// BigInt (milésimos para quantidade, centavos para dinheiro). A entrada numérica genérica
// (quantidade, máscara de preço) e reaisDeCentavos moraram aqui; agora vêm de utils/ (R-075).

const PADRAO_CUSTO = /^(\d+)\.(\d{4})$/;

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

/**
 * Estima o valor de uma compra em centavos inteiros a partir do preço da embalagem
 * e da quantidade comprada (ambas na unidade base em milésimos), sem ponto flutuante
 * e com arredondamento meio para cima (mesma fórmula do backend).
 */
export function estimarValorCompraCentavos(
  precoEmbalagemCentavos: bigint,
  tamanhoEmbalagemBaseMilesimos: bigint,
  quantidadeBaseMilesimos: bigint
): number {
  if (precoEmbalagemCentavos <= 0n || tamanhoEmbalagemBaseMilesimos <= 0n || quantidadeBaseMilesimos <= 0n) {
    return 0;
  }
  const valorBig =
    (2n * precoEmbalagemCentavos * quantidadeBaseMilesimos + tamanhoEmbalagemBaseMilesimos) /
    (2n * tamanhoEmbalagemBaseMilesimos);
  if (valorBig > BigInt(Number.MAX_SAFE_INTEGER)) return 0;
  return Number(valorBig);
}
