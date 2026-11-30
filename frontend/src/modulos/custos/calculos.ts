import type { ItemReceita, ReceitaDetalhe } from '../receitas/api';
import { agruparMilhares, milesimosDeNumero, milesimosParaTexto } from '../../utils/entradaNumerica';
import { reais } from './moeda';

// Escalonar produção (×1 ×2 ×3 ×5 ×10) com lista de compras, e o texto do orçamento de WhatsApp.
// Só multiplica e formata o que o servidor já calculou: o custo de cada linha vem da ficha da
// receita. Quantidades em milésimos (BigInt): nada de ponto flutuante.

export const MULTIPLICADORES = [1, 2, 3, 5, 10] as const;

export interface LinhaCompra {
  nome: string;
  /** Quantidade total a usar, com a unidade da receita: '790 g', '40 un'. */
  quantidade: string;
  /** Custo da linha para o lote escalonado, em centavos. */
  custoCentavos: number;
  /** Quantas embalagens inteiras comprar (arredondado para cima), quando se sabe o tamanho. */
  embalagens: number | null;
  /** Tamanho da embalagem na unidade base, para o texto "2 emb. de 395 g". */
  tamanhoEmbalagem: string | null;
  tipo: 'ingrediente' | 'embalagem';
}

export interface DespensaTamanho {
  id: number;
  tamanho_embalagem_base: number;
  unidade_base: 'g' | 'ml' | 'un';
}

const FATOR: Record<string, bigint> = { g: 1n, kg: 1000n, ml: 1n, L: 1000n, un: 1n };

function textoQuantidade(milesimos: bigint, unidade: string): string {
  const [inteiro, fracao] = milesimosParaTexto(milesimos).split(',');
  return `${agruparMilhares(inteiro)}${fracao ? `,${fracao}` : ''} ${unidade}`;
}

/**
 * Lista de compras para `multiplicador` vezes a receita.
 * - Ingrediente: quantidade da receita x multiplicador; custo vem de `ficha.insumos` (mesma ordem dos itens).
 * - Embalagem: a quantidade vale POR UNIDADE produzida, então x rendimento x multiplicador; custo vem de `ficha.embalagens`.
 */
export function listaDeCompras(
  receita: ReceitaDetalhe,
  despensa: readonly DespensaTamanho[],
  multiplicador: number
): LinhaCompra[] {
  const fator = BigInt(Math.max(1, Math.round(multiplicador)));
  const rendimento = milesimosDeNumero(receita.rendimento_unidades);
  const ingredientes = receita.itens.filter((i) => i.tipo !== 'embalagem');
  const embalagens = receita.itens.filter((i) => i.tipo === 'embalagem');
  const custosIngredientes = receita.ficha?.insumos ?? [];
  const custosEmbalagens = receita.ficha?.embalagens ?? [];

  const montar = (item: ItemReceita, custoLoteBase: number, vezesPorUnidade: boolean): LinhaCompra => {
    // Milésimos da quantidade escalonada, na unidade do item.
    let milesimos = milesimosDeNumero(item.quantidade) * fator;
    // Embalagem: quantidade por unidade x rendimento (milésimos x milésimos / 1000).
    if (vezesPorUnidade) milesimos = (milesimos * rendimento) / 1000n;
    const naBase = (milesimos * (FATOR[item.unidade] ?? 1n));
    const tamanho = despensa.find((d) => d.id === item.ingrediente_id);
    let embalagensInteiras: number | null = null;
    let tamanhoTexto: string | null = null;
    if (tamanho && tamanho.tamanho_embalagem_base > 0) {
      const t = milesimosDeNumero(tamanho.tamanho_embalagem_base);
      embalagensInteiras = Number((naBase + t - 1n) / t);
      tamanhoTexto = textoQuantidade(t, tamanho.unidade_base);
    }
    return {
      nome: item.nome,
      quantidade: textoQuantidade(milesimos, item.unidade),
      custoCentavos: custoLoteBase * Number(fator),
      embalagens: embalagensInteiras,
      tamanhoEmbalagem: tamanhoTexto,
      tipo: item.tipo === 'embalagem' ? 'embalagem' : 'ingrediente',
    };
  };

  return [
    ...ingredientes.map((item, i) => montar(item, custosIngredientes[i]?.custo_centavos ?? 0, false)),
    ...embalagens.map((item, i) => montar(item, custosEmbalagens[i]?.custo_centavos ?? 0, true)),
  ];
}

/** Quantas unidades saem do lote escalonado. */
export function rendimentoEscalonado(receita: Pick<ReceitaDetalhe, 'rendimento_unidades'>, multiplicador: number): number {
  return Math.round(receita.rendimento_unidades * multiplicador);
}

/** Texto de orçamento para WhatsApp (formato do sistema antigo, §6 da especificação). */
export function textoOrcamento(dados: {
  nome: string;
  rendimento: number;
  custoUnitarioCentavos: number;
  precoCentavos: number;
}): string {
  const rendimento = milesimosParaTexto(milesimosDeNumero(dados.rendimento));
  return [
    `*Orçamento: ${dados.nome}*`,
    '---',
    `*Rendimento:* ${rendimento} unidades`,
    `*Custo Unitário:* ${reais(dados.custoUnitarioCentavos)}`,
    `*Preço de Venda:* ${reais(dados.precoCentavos)}`,
    '',
    '_Gerado por La Truffa Doces_',
  ].join('\n');
}

/** Link do WhatsApp com o texto pronto (sem número: a pessoa escolhe o contato). */
export function linkWhatsApp(mensagem: string, telefone?: string): string {
  const digitos = (telefone ?? '').replace(/\D/g, '');
  return `https://api.whatsapp.com/send?${digitos ? `phone=55${digitos}&` : ''}text=${encodeURIComponent(mensagem)}`;
}
