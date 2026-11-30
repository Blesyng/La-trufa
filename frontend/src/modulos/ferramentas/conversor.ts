// Conversor de unidades da cozinha. Só converte dentro da mesma natureza (peso ou volume).
// Xícara e colher de sopa são MEDIDAS APROXIMADAS (xícara de chá = 240 ml; colher de sopa = 15 ml).

export type Natureza = 'peso' | 'volume';

export interface UnidadeConversao {
  id: string;
  rotulo: string;
  natureza: Natureza;
  /** Quantas unidades-base (g ou ml) vale 1 desta unidade. */
  fator: number;
  aproximada?: boolean;
}

export const UNIDADES: readonly UnidadeConversao[] = [
  { id: 'g', rotulo: 'g (gramas)', natureza: 'peso', fator: 1 },
  { id: 'kg', rotulo: 'kg (quilos)', natureza: 'peso', fator: 1000 },
  { id: 'ml', rotulo: 'ml (mililitros)', natureza: 'volume', fator: 1 },
  { id: 'L', rotulo: 'L (litros)', natureza: 'volume', fator: 1000 },
  { id: 'colher', rotulo: 'colher de sopa (≈ 15 ml)', natureza: 'volume', fator: 15, aproximada: true },
  { id: 'xicara', rotulo: 'xícara de chá (≈ 240 ml)', natureza: 'volume', fator: 240, aproximada: true },
];

const porId = (id: string) => UNIDADES.find((u) => u.id === id);

/** Texto digitado ('1,5' ou '1.5') em número; null se inválido ou negativo. */
export function lerNumero(texto: string): number | null {
  const m = /^(\d{1,9})(?:[.,](\d{1,4}))?$/.exec(texto.trim());
  return m ? Number(`${m[1]}.${m[2] ?? '0'}`) : null;
}

/** Converte `valor` de uma unidade para outra; null se forem de naturezas diferentes ou desconhecidas. */
export function converter(valor: number, de: string, para: string): number | null {
  const a = porId(de);
  const b = porId(para);
  if (!a || !b || a.natureza !== b.natureza) return null;
  return Math.round(((valor * a.fator) / b.fator) * 10000) / 10000;
}

/** Número para exibir: até 3 casas, vírgula decimal, sem zeros sobrando. */
export function numeroParaExibir(n: number): string {
  return new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 }).format(n);
}
