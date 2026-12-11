// Opções da etiqueta térmica do código de fidelidade (papel, logo, fonte e QR), lembradas no aparelho.

export type PapelMm = 50 | 58 | 80;
export type Escala = 'P' | 'M' | 'G';

export interface OpcoesEtiqueta {
  papelMm: PapelMm;
  logo: Escala;
  fonte: Escala;
  qr: Escala;
}

export const PAPEIS: readonly PapelMm[] = [50, 58, 80];
export const ESCALAS: readonly Escala[] = ['P', 'M', 'G'];
export const OPCOES_PADRAO: OpcoesEtiqueta = { papelMm: 50, logo: 'M', fonte: 'M', qr: 'M' };
export const CHAVE_OPCOES_ETIQUETA = 'lt:etiqueta-codigo:v1';

/** Margem lateral (mm) de cada lado dentro do papel. */
export const MARGEM_MM = 2;
/** Resolução da cabeça térmica comum: 203 dpi = 8 pontos por mm. */
export const PONTOS_POR_MM = 8;

const FRACAO_QR: Record<Escala, number> = { P: 0.5, M: 0.66, G: 0.82 };
const FRACAO_LOGO: Record<Escala, number> = { P: 0.3, M: 0.42, G: 0.56 };
const FRACAO_FONTE: Record<Escala, number> = { P: 0.16, M: 0.22, G: 0.28 };
/** Largura média de uma letra bold em "em", já somando o espaçamento entre letras. */
const EM_POR_LETRA = 0.9;

export function normalizarOpcoes(bruto: unknown): OpcoesEtiqueta {
  const o = (bruto && typeof bruto === 'object' ? bruto : {}) as Record<string, unknown>;
  const escala = (v: unknown, padrao: Escala): Escala => (ESCALAS.includes(v as Escala) ? (v as Escala) : padrao);
  return {
    papelMm: PAPEIS.includes(o.papelMm as PapelMm) ? (o.papelMm as PapelMm) : OPCOES_PADRAO.papelMm,
    logo: escala(o.logo, OPCOES_PADRAO.logo),
    fonte: escala(o.fonte, OPCOES_PADRAO.fonte),
    qr: escala(o.qr, OPCOES_PADRAO.qr),
  };
}

export function lerOpcoesEtiqueta(): OpcoesEtiqueta {
  try {
    const texto = typeof localStorage === 'undefined' ? null : localStorage.getItem(CHAVE_OPCOES_ETIQUETA);
    return normalizarOpcoes(texto ? JSON.parse(texto) : null);
  } catch {
    return { ...OPCOES_PADRAO };
  }
}

export function salvarOpcoesEtiqueta(opcoes: OpcoesEtiqueta): void {
  try {
    localStorage.setItem(CHAVE_OPCOES_ETIQUETA, JSON.stringify(normalizarOpcoes(opcoes)));
  } catch {
    /* sem armazenamento: a escolha vale só nesta tela */
  }
}

/** Largura da cabeça de impressão em pontos: 50 e 58 mm usam a cabeça de 384 pontos (48 mm úteis); 80 mm usa 576. */
export function larguraPontosPapel(papelMm: PapelMm): number {
  return papelMm === 80 ? 576 : 384;
}

export interface MedidasEtiqueta {
  larguraMm: number;
  /** Largura útil (sem margens). */
  utilMm: number;
  qrMm: number;
  logoMm: number;
  fonteCodigoMm: number;
}

/** Medidas em mm; a fonte do código nunca passa da largura útil, qualquer que seja o tamanho do código. */
export function medidasEtiqueta(opcoes: OpcoesEtiqueta, caracteres = 4): MedidasEtiqueta {
  const larguraMm = opcoes.papelMm;
  const utilMm = larguraMm - 2 * MARGEM_MM;
  const cabe = utilMm / (Math.max(1, caracteres) * EM_POR_LETRA);
  const arred = (v: number) => Math.round(v * 10) / 10;
  return {
    larguraMm,
    utilMm,
    qrMm: arred(utilMm * FRACAO_QR[opcoes.qr]),
    logoMm: arred(utilMm * FRACAO_LOGO[opcoes.logo]),
    fonteCodigoMm: arred(Math.min(larguraMm * FRACAO_FONTE[opcoes.fonte], cabe)),
  };
}
