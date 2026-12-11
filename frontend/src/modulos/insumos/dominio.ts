// Constantes de domínio da tela de insumos. Espelham o backend
// (backend/modulos/insumos/servico.js: ALERGENOS, ORDENACOES, UNIDADES_EMBALAGEM, TIPOS).
// Se a lista do backend mudar, mude aqui também.

export type TipoInsumo = 'ingrediente' | 'embalagem' | 'utensilio';

export const ALERGENOS = [
  { chave: 'leite', rotulo: 'Leite' },
  { chave: 'ovos', rotulo: 'Ovos' },
  { chave: 'soja', rotulo: 'Soja' },
  { chave: 'trigo', rotulo: 'Trigo' },
  { chave: 'amendoim', rotulo: 'Amendoim' },
  { chave: 'castanhas', rotulo: 'Castanhas' },
  { chave: 'gluten', rotulo: 'Glúten' },
  { chave: 'outros', rotulo: 'Outros' },
] as const;

/** Texto legível de um alérgeno. Chave desconhecida (dado antigo) aparece como veio, em texto. */
export function rotuloAlergeno(chave: string): string {
  return ALERGENOS.find((alergeno) => alergeno.chave === chave)?.rotulo ?? chave;
}

export type UnidadeEmbalagem = 'g' | 'kg' | 'ml' | 'L' | 'un';
/** Unidade em que o servidor guarda o insumo (base de cálculo). */
export type UnidadeBase = 'g' | 'ml' | 'un';
export type Familia = 'massa' | 'volume' | 'contagem';

/** Só unidades da mesma família se misturam (massa, volume ou contagem). */
export const UNIDADES_POR_FAMILIA: Record<Familia, readonly UnidadeEmbalagem[]> = {
  massa: ['g', 'kg'],
  volume: ['ml', 'L'],
  contagem: ['un'],
};

const FAMILIA_DA_UNIDADE: Record<UnidadeEmbalagem, Familia> = {
  g: 'massa',
  kg: 'massa',
  ml: 'volume',
  L: 'volume',
  un: 'contagem',
};

export function familiaDaUnidade(unidade: UnidadeEmbalagem): Familia {
  return FAMILIA_DA_UNIDADE[unidade];
}

export function unidadeBaseDe(unidade: UnidadeEmbalagem): UnidadeBase {
  if (unidade === 'g' || unidade === 'kg') return 'g';
  if (unidade === 'ml' || unidade === 'L') return 'ml';
  return 'un';
}

/** Quantas vezes a unidade cabe na base: kg e L valem 1000 g/ml. */
export function fatorParaBase(unidade: UnidadeEmbalagem): bigint {
  return unidade === 'kg' || unidade === 'L' ? 1000n : 1n;
}

/** Maior valor em milésimos da base (numeric(14,3) no banco). */
export const LIMITE_BASE_MILESIMOS = 10n ** 14n - 1n;

export const ORDENACOES = [
  { chave: 'nome', rotulo: 'Nome' },
  { chave: 'preco', rotulo: 'Preço da embalagem' },
  { chave: 'atualizado', rotulo: 'Última alteração' },
] as const;

export type OrdemInsumos = (typeof ORDENACOES)[number]['chave'];
export type Direcao = 'asc' | 'desc';

export const TAMANHO_MAX_NOME = 120;
