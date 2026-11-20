import { milesimosDeNumero, milesimosParaTexto } from '../../utils/entradaNumerica';
import { reaisDeCentavos } from '../../utils/format';

// Formatação de exibição da tela de receitas. Só formata o que a API devolveu: nada aqui
// soma, arredonda para cobrar ou recalcula custo, preço ou margem.

/** Centavos (da API) para 'R$ 2,07'. Null (receita nunca calculada) vira traço. */
export function custoParaExibir(centavos: number | null): string {
  return centavos === null ? '—' : reaisDeCentavos(Math.round(centavos));
}

/** Rendimento para exibir: '25 unidades', '1 unidade', '1,5 unidades'. */
export function rendimentoParaExibir(unidades: number): string {
  const texto = milesimosParaTexto(milesimosDeNumero(unidades));
  return `${texto} ${texto === '1' ? 'unidade' : 'unidades'}`;
}

/** Margem da API (número em %) para 'R$'-free texto: 50.05 -> '50,05%'. Null = preço zero. */
export function margemParaExibir(margem: number | null): string | null {
  if (margem === null) return null;
  const formatado = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(margem);
  return `${formatado}%`;
}
