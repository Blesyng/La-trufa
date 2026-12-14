// Papel e linguagem da impressora para as etiquetas de lote, lembrados neste aparelho.
import { PONTOS_POR_MM } from '../impressao/opcoesEtiqueta';

/** ESC/POS: rolo comum. TSPL: impressoras de etiqueta com espaço entre uma e outra. */
export type Linguagem = 'escpos' | 'tspl';

export interface PapelLote {
  larguraMm: number;
  alturaMm: number;
  linguagem: Linguagem;
}

export const PAPEL_PADRAO: PapelLote = { larguraMm: 50, alturaMm: 30, linguagem: 'escpos' };
export const TAMANHOS_PRONTOS = [[50, 30], [50, 40], [40, 30], [58, 40]] as const;
export const LIMITES = { larguraMm: [40, 80], alturaMm: [25, 120] } as const;
export const CHAVE_PAPEL_LOTE = 'lt:etiqueta-lote:v1';

export function medidaValida(campo: keyof typeof LIMITES, valor: unknown): valor is number {
  const [min, max] = LIMITES[campo];
  return typeof valor === 'number' && Number.isInteger(valor) && valor >= min && valor <= max;
}

export function lerPapelLote(): PapelLote {
  try {
    const o = JSON.parse(localStorage.getItem(CHAVE_PAPEL_LOTE) ?? '{}') as Partial<PapelLote>;
    return {
      larguraMm: medidaValida('larguraMm', o.larguraMm) ? o.larguraMm : PAPEL_PADRAO.larguraMm,
      alturaMm: medidaValida('alturaMm', o.alturaMm) ? o.alturaMm : PAPEL_PADRAO.alturaMm,
      linguagem: o.linguagem === 'tspl' ? 'tspl' : 'escpos',
    };
  } catch {
    return { ...PAPEL_PADRAO };
  }
}

export function salvarPapelLote(papel: PapelLote): void {
  try {
    localStorage.setItem(CHAVE_PAPEL_LOTE, JSON.stringify(papel));
  } catch {
    /* sem armazenamento: vale só nesta tela */
  }
}

/** Pontos da imagem. A cabeça de impressoras até 58 mm tem 384 pontos (48 mm); a de 80 mm, 576. */
export function pontosDoPapel({ larguraMm, alturaMm }: PapelLote): { largura: number; altura: number } {
  const cabeca = larguraMm > 58 ? 576 : 384;
  return { largura: Math.min(larguraMm * PONTOS_POR_MM, cabeca), altura: alturaMm * PONTOS_POR_MM };
}
