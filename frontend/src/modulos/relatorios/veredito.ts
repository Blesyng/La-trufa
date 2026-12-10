import { reais } from '../custos/moeda';
import type { Veredito } from './api';

// Frase do veredito "a 99 compensa?" em linguagem simples. O servidor manda só números;
// a frase é montada aqui, em um lugar só (e testada nas variações).

export interface FraseVeredito {
  /** Frase principal. */
  texto: string;
  /** Complemento menor (ex.: quanto a 99 precisa custar para empatar). */
  detalhe: string | null;
  /** Tom: a 99 ganha, perde ou não há comparação. */
  tom: 'bom' | 'ruim' | 'neutro';
}

/** 'ganhou R$ 2,40' ou 'perdeu R$ 0,30' (lucro negativo precisa aparecer como perda). */
function ganhoOuPerda(centavos: number): string {
  return centavos < 0 ? `perdeu ${reais(Math.abs(centavos))}` : `ganhou ${reais(centavos)}`;
}

export function fraseDoVeredito(v: Veredito): FraseVeredito {
  const w = v.lucro_unidade_diretas_centavos;
  const n = v.lucro_unidade_99_centavos;
  switch (v.tipo) {
    case 'sem_vendas':
      return {
        texto: 'Ainda não há vendas neste período para comparar.',
        detalhe: 'Registre as vendas do WhatsApp, do balcão e da 99 em "Vender" que eu faço a conta para você.',
        tom: 'neutro',
      };
    case 'so_diretas':
      return {
        texto: `Neste período você só vendeu no WhatsApp e no balcão: ${ganhoOuPerda(w ?? 0)} por dindin.`,
        detalhe: 'Sem vendas na 99 ainda, não dá para comparar.',
        tom: 'neutro',
      };
    case 'so_99':
      return {
        texto: `Neste período você só vendeu pela 99: ${ganhoOuPerda(n ?? 0)} por dindin.`,
        detalhe: 'Sem vendas no WhatsApp nem no balcão ainda, não dá para comparar.',
        tom: 'neutro',
      };
    case 'empate':
      return {
        texto: `Na 99 e no WhatsApp/balcão você ${ganhoOuPerda(w ?? 0)} por dindin: dá empate.`,
        detalhe: null,
        tom: 'neutro',
      };
    case '99_ganha':
      return {
        texto: `Na 99 você ${ganhoOuPerda(n ?? 0)} por dindin; no WhatsApp e balcão, ${reais(w ?? 0)}.`,
        detalhe: 'Neste período a 99 está compensando mais, mesmo pagando as taxas.',
        tom: 'bom',
      };
    case 'diretas_ganha':
    default:
      return {
        texto: `Na 99 você ${ganhoOuPerda(n ?? 0)} por dindin; no WhatsApp e balcão, ${reais(w ?? 0)}.`,
        detalhe:
          v.preco_empate_99_centavos !== null
            ? `Para empatar, o dindin na 99 precisaria custar ${reais(v.preco_empate_99_centavos)}.`
            : 'As taxas da 99 somam 100% ou mais: não há preço que empate.',
        tom: 'ruim',
      };
  }
}
