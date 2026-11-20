// Constantes da tela de receitas. Espelham o backend (backend/modulos/receitas/servico.js):
// se a regra do servidor mudar, mude aqui também. O servidor continua sendo a fonte da verdade.

export type UnidadeEmbalagem = 'g' | 'kg' | 'ml' | 'L' | 'un';
/** Unidade em que o servidor guarda o insumo (base de cálculo). */
export type UnidadeBase = 'g' | 'ml' | 'un';

/** Só unidades da mesma família se misturam: massa com massa, volume com volume, contagem com contagem. */
export const UNIDADES_POR_BASE: Record<UnidadeBase, readonly UnidadeEmbalagem[]> = {
  g: ['g', 'kg'],
  ml: ['ml', 'L'],
  un: ['un'],
};

/** Nome da família para frases da tela (começa com maiúscula). */
export const NOME_FAMILIA: Record<UnidadeBase, string> = {
  g: 'Massa',
  ml: 'Volume',
  un: 'Contagem',
};

export const TODAS_UNIDADES: readonly UnidadeEmbalagem[] = ['g', 'kg', 'ml', 'L', 'un'];

/** Unidade da entrada -> unidade base do insumo (mesma regra do servidor). */
export function unidadeBaseDe(unidade: UnidadeEmbalagem): UnidadeBase {
  if (unidade === 'g' || unidade === 'kg') return 'g';
  if (unidade === 'ml' || unidade === 'L') return 'ml';
  return 'un';
}

export const GRUPOS_OPCAO = [
  { chave: 'tamanho', rotulo: 'Tamanho' },
  { chave: 'massa', rotulo: 'Massa' },
  { chave: 'recheio', rotulo: 'Recheio' },
  { chave: 'cobertura', rotulo: 'Cobertura' },
] as const;

export type GrupoOpcao = (typeof GRUPOS_OPCAO)[number]['chave'];

export const ORDENACOES_RECEITAS = [
  { chave: 'nome', rotulo: 'Nome' },
  { chave: 'custo', rotulo: 'Custo unitário' },
  { chave: 'atualizado', rotulo: 'Última alteração' },
  { chave: 'criado', rotulo: 'Data de criação' },
] as const;

export type OrdemReceitas = (typeof ORDENACOES_RECEITAS)[number]['chave'];
export type Direcao = 'asc' | 'desc';

export const LIMITE_POR_PAGINA = 20;
export const LIMITE_BUSCA_INSUMOS = 10;
export const ATRASO_BUSCA_MS = 300;
/** Atraso entre a última tecla e o pedido da ficha ao vivo (regra do pacote B5). */
export const ATRASO_PREVIA_MS = 600;

export const MAX_ITENS = 100;
export const MAX_OPCOES = 50;
export const MAX_NOME = 120;
export const MAX_NOME_OPCAO = 80;
export const MAX_HORAS = 999;

/** numeric(12,3) e numeric(14,3) do banco, em milésimos (mesmos limites do servidor). */
export const LIMITE_RENDIMENTO_MILESIMOS = 10n ** 12n - 1n;
export const LIMITE_QUANTIDADE_MILESIMOS = 10n ** 14n - 1n;

/** Percentuais: teto e casas decimais aceitas pelo servidor (texto, para comparar sem float). */
export const PERCENTUAL_INDIRETOS = { maximo: '1000', casas: 2 } as const;
export const PERCENTUAL_MARKUP = { maximo: '99999.99', casas: 2 } as const;
export const PERCENTUAL_PERDA = { maximo: '99.99', casas: 2 } as const;
