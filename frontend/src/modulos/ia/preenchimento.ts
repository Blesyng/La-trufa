// Regras para aplicar a sugestão da IA sem pisar no que a cliente já digitou.

/** Valor em centavos só se for número positivo; arredonda para inteiro. Senão, null. */
export function centavosDaSugestao(valor: number | null | undefined): number | null {
  if (typeof valor !== 'number' || !Number.isFinite(valor)) return null;
  const inteiro = Math.round(valor);
  return inteiro > 0 ? inteiro : null;
}

/** Devolve o valor sugerido só se estiver na lista permitida. */
export function dentroDaLista<T extends string>(valor: unknown, permitidos: readonly T[]): T | null {
  return typeof valor === 'string' && (permitidos as readonly string[]).includes(valor) ? (valor as T) : null;
}

/** Mantém o que já está preenchido; usa a sugestão só quando o campo está vazio. */
export function soSeVazio(atual: string, sugerido: string | null | undefined): string {
  return atual.trim() !== '' ? atual : (sugerido ?? '').trim() !== '' ? (sugerido as string).trim() : atual;
}
