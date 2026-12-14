import type { NutricaoInsumo, ValoresNutricao } from './api';

// Campos do rótulo, na ordem em que aparecem na embalagem. Lactose é a única opcional.
export const CAMPOS_NUTRICAO = [
  ['kcal', 'Valor energético (kcal)'],
  ['carboidratos_g', 'Carboidratos (g)'],
  ['acucares_totais_g', 'Açúcares totais (g)'],
  ['acucares_adicionados_g', 'Açúcares adicionados (g)'],
  ['lactose_g', 'Lactose (g), se o rótulo informar'],
  ['proteinas_g', 'Proteínas (g)'],
  ['gorduras_totais_g', 'Gorduras totais (g)'],
  ['gorduras_saturadas_g', 'Gorduras saturadas (g)'],
  ['gorduras_trans_g', 'Gorduras trans (g)'],
  ['fibra_g', 'Fibras alimentares (g)'],
  ['sodio_mg', 'Sódio (mg)'],
] as const satisfies readonly (readonly [keyof ValoresNutricao, string])[];

export type TextosNutricao = Record<keyof ValoresNutricao | 'peso_unidade_g', string>;

const texto = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n).replace('.', ','));

export function textosDaNutricao(n: Partial<NutricaoInsumo> | null | undefined): TextosNutricao {
  return {
    ...(Object.fromEntries(CAMPOS_NUTRICAO.map(([c]) => [c, texto(n?.por_100?.[c])])) as TextosNutricao),
    peso_unidade_g: texto(n?.peso_unidade_g),
  };
}

/** Textos do formulário para o corpo da API. Tudo vazio = null (usa a referência). */
export function nutricaoDosTextos(t: TextosNutricao): { valor: NutricaoInsumo | null; erro: string | null } {
  const ler = (v: string) => {
    const limpo = v.trim().replace(',', '.');
    if (limpo === '') return null;
    return /^\d{1,6}(\.\d{1,3})?$/.test(limpo) ? Number(limpo) : NaN;
  };
  const peso = ler(t.peso_unidade_g);
  const valores = CAMPOS_NUTRICAO.map(([c, rotulo]) => [c, rotulo, ler(t[c])] as const);
  const ruim = valores.find(([, , v]) => Number.isNaN(v));
  if (ruim) return { valor: null, erro: `Confira o campo ${ruim[1]}: use só números, como 4,5.` };
  if (Number.isNaN(peso)) return { valor: null, erro: 'Confira o peso de 1 unidade: use só números.' };
  if (valores.every(([, , v]) => v === null)) return { valor: peso === null ? null : { por_100: null, peso_unidade_g: peso }, erro: null };
  const falta = valores.find(([c, , v]) => v === null && c !== 'lactose_g');
  if (falta) return { valor: null, erro: `Na informação nutricional falta: ${falta[1]}. Se o rótulo diz zero, escreva 0.` };
  return { valor: { por_100: Object.fromEntries(valores.map(([c, , v]) => [c, v])) as ValoresNutricao, peso_unidade_g: peso }, erro: null };
}
