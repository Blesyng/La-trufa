// Dados de plano usados pelos componentes de bloqueio e de upgrade. Só nomes e formas;
// preços NUNCA são escritos aqui: vêm de GET /api/planos (preco_centavos).

export interface PlanoResumo {
  codigo: string;
  nome: string;
  preco_centavos: number;
  limites: Record<string, unknown>;
  recursos: string[];
}

/** Nome amigável de cada recurso do plano (lista fechada no backend, utils/planFeatures.js). */
export const NOMES_RECURSOS: Record<string, string> = {
  receitas_ilimitadas: 'Receitas ilimitadas',
  loja_online: 'Loja online',
  pdv: 'Ponto de venda (PDV)',
  delivery_hub: 'Delivery pelos aplicativos',
  lote_rastreabilidade: 'Lotes e rastreabilidade',
  multiusuario: 'Equipe com mais de um usuário',
};

/** Nome do recurso para o texto ao usuário; código desconhecido aparece como "este recurso". */
export function nomeDoRecurso(codigo: string | null | undefined): string {
  if (!codigo) return 'este recurso';
  return NOMES_RECURSOS[codigo] ?? 'este recurso';
}

/**
 * Preço para exibição, a partir de centavos inteiros. Zero vira 'Grátis'. A conversão
 * para reais é feita por divisão só na apresentação (nada é somado aqui).
 */
export function precoParaExibir(centavos: number, formatar: (reais: number) => string): string {
  if (!Number.isFinite(centavos) || centavos <= 0) return 'Grátis';
  return formatar(centavos / 100);
}
