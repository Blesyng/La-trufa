import { api } from '../../services/apiClient';

// Chamadas de custos e taxas (/api/custos/config) e de produtos/sabores (/api/produtos).
// Dinheiro chega em CENTAVOS inteiros; percentuais da configuração em PONTOS-BASE (100 bp = 1%).
// Ao ENVIAR preço de produto, vai TEXTO em reais ('6,00'), como o servidor exige.

type Dicionario = Record<string, unknown>;
const ehDicionario = (v: unknown): v is Dicionario => typeof v === 'object' && v !== null && !Array.isArray(v);
const texto = (v: unknown): string => (typeof v === 'string' ? v : '');
const numero = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const numeroOuNulo = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Status HTTP de um erro do axios, ou null se não houve resposta. */
export function statusDoErro(erro: unknown): number | null {
  const status = (erro as { response?: { status?: unknown } } | null | undefined)?.response?.status;
  return typeof status === 'number' ? status : null;
}

// ---------------------------------------------------------------------------
// Configuração de custos e taxas
// ---------------------------------------------------------------------------

export interface ConfigCustos {
  /** false: a loja ainda não salvou "Custos e taxas" (valem os padrões). */
  configurado: boolean;
  valor_hora_centavos: number;
  gas_luz_agua_bp: number;
  taxa_pagamento_bp: number;
  entrega_propria_centavos: number;
  unidades_por_pedido: number;
  margem_desejada_bp: number;
  comissao_99_bp: number;
  taxa_pagamento_99_bp: number;
  taxa_fixa_99_centavos: number;
  mensalidade_99_centavos: number;
  cupom_99_bp: number;
}

export type CamposConfig = Exclude<keyof ConfigCustos, 'configurado'>;

export const CONFIG_PADRAO: ConfigCustos = {
  configurado: false,
  valor_hora_centavos: 0,
  gas_luz_agua_bp: 0,
  taxa_pagamento_bp: 0,
  entrega_propria_centavos: 0,
  unidades_por_pedido: 1,
  margem_desejada_bp: 3000,
  comissao_99_bp: 0,
  taxa_pagamento_99_bp: 0,
  taxa_fixa_99_centavos: 0,
  mensalidade_99_centavos: 0,
  cupom_99_bp: 0,
};

export function lerConfig(valor: unknown): ConfigCustos {
  const d = ehDicionario(valor) ? valor : {};
  const lido = { ...CONFIG_PADRAO, configurado: d.configurado === true };
  for (const chave of Object.keys(CONFIG_PADRAO) as (keyof ConfigCustos)[]) {
    if (chave !== 'configurado' && typeof d[chave] === 'number') (lido[chave] as number) = d[chave];
  }
  return lido;
}

export async function buscarConfig(signal?: AbortSignal): Promise<ConfigCustos> {
  const { data } = await api.get('/custos/config', { signal });
  return lerConfig(data);
}

export async function salvarConfig(config: Omit<ConfigCustos, 'configurado'>): Promise<ConfigCustos> {
  const { data } = await api.put('/custos/config', config);
  return lerConfig(data);
}

// ---------------------------------------------------------------------------
// Produtos (sabores)
// ---------------------------------------------------------------------------

export type AvisoCanal = 'prejuizo' | 'margem_baixa' | null;

export interface CanalFicha {
  preco_centavos: number;
  preco_sugerido_centavos: number;
  lucro_centavos: number;
  margem_percentual: number | null;
  aviso: AvisoCanal;
}

export interface FichaProduto {
  config_configurada: boolean;
  rendimento: number | null;
  partes: {
    ingredientes_centavos: number;
    embalagem_centavos: number;
    mao_de_obra_centavos: number;
    indireto_centavos: number;
    custo_unitario_centavos: number;
  } | null;
  canais: { whatsapp: CanalFicha; food99: CanalFicha } | null;
  erro_canais: string | null;
}

export interface ProdutoResumo {
  id: number;
  nome: string;
  receita_id: number | null;
  receita_nome: string | null;
  categoria: string | null;
  foto: string | null;
  preco_centavos: number;
  preco_99food_centavos: number | null;
  preco_99food_efetivo_centavos: number;
  custo_unitario_centavos: number | null;
  lucro_whatsapp_centavos: number | null;
  lucro_99food_centavos: number | null;
  saldo_unidades: number;
  estoque_minimo: number;
  ativo: boolean;
}

export interface ProdutoDetalhe extends ProdutoResumo {
  ficha: FichaProduto | null;
}

function lerCanal(valor: unknown): CanalFicha {
  const d = ehDicionario(valor) ? valor : {};
  return {
    preco_centavos: numero(d.preco_centavos),
    preco_sugerido_centavos: numero(d.preco_sugerido_centavos),
    lucro_centavos: numero(d.lucro_centavos),
    margem_percentual: numeroOuNulo(d.margem_percentual),
    aviso: d.aviso === 'prejuizo' || d.aviso === 'margem_baixa' ? d.aviso : null,
  };
}

function lerFicha(valor: unknown): FichaProduto | null {
  if (!ehDicionario(valor)) return null;
  const partes = ehDicionario(valor.partes)
    ? {
        ingredientes_centavos: numero(valor.partes.ingredientes_centavos),
        embalagem_centavos: numero(valor.partes.embalagem_centavos),
        mao_de_obra_centavos: numero(valor.partes.mao_de_obra_centavos),
        indireto_centavos: numero(valor.partes.indireto_centavos),
        custo_unitario_centavos: numero(valor.partes.custo_unitario_centavos),
      }
    : null;
  const canais = ehDicionario(valor.canais)
    ? { whatsapp: lerCanal(valor.canais.whatsapp), food99: lerCanal(valor.canais.food99) }
    : null;
  return {
    config_configurada: valor.config_configurada === true,
    rendimento: numeroOuNulo(valor.rendimento),
    partes,
    canais,
    erro_canais: typeof valor.erro_canais === 'string' ? valor.erro_canais : null,
  };
}

export function lerProduto(valor: unknown): ProdutoDetalhe {
  const d = ehDicionario(valor) ? valor : {};
  const preco = numero(d.preco_centavos);
  return {
    id: numero(d.id),
    nome: texto(d.nome),
    receita_id: numeroOuNulo(d.receita_id),
    receita_nome: typeof d.receita_nome === 'string' ? d.receita_nome : null,
    categoria: typeof d.categoria === 'string' ? d.categoria : null,
    foto: typeof d.foto === 'string' ? d.foto : null,
    preco_centavos: preco,
    preco_99food_centavos: numeroOuNulo(d.preco_99food_centavos),
    preco_99food_efetivo_centavos: numeroOuNulo(d.preco_99food_efetivo_centavos) ?? preco,
    custo_unitario_centavos: numeroOuNulo(d.custo_unitario_centavos),
    lucro_whatsapp_centavos: numeroOuNulo(d.lucro_whatsapp_centavos),
    lucro_99food_centavos: numeroOuNulo(d.lucro_99food_centavos),
    saldo_unidades: numero(d.saldo_unidades),
    estoque_minimo: numero(d.estoque_minimo),
    ativo: d.ativo !== false,
    ficha: lerFicha(d.ficha),
  };
}

export async function listarProdutos(signal?: AbortSignal): Promise<ProdutoResumo[]> {
  const { data } = await api.get('/produtos', { params: { page: 1, limit: 100, ordem: 'nome', direcao: 'asc', ativo: 'true' }, signal });
  const items = ehDicionario(data) && Array.isArray(data.items) ? data.items : [];
  return items.map(lerProduto);
}

export async function buscarProduto(id: number, signal?: AbortSignal): Promise<ProdutoDetalhe> {
  const { data } = await api.get(`/produtos/${id}`, { signal });
  return lerProduto(data);
}

export interface CorpoProduto {
  nome?: string;
  receita_id?: number | null;
  /** Reais como texto: '6,00'. */
  preco?: string;
  /** Reais como texto, ou null para usar o preço do WhatsApp. */
  preco_99food?: string | null;
  /** Data URL reduzida, ou null para remover a foto. */
  foto?: string | null;
  /** Estoque mínimo desejado no freezer (inteiro >= 0). */
  estoque_minimo?: number;
}

export async function criarProduto(corpo: CorpoProduto): Promise<ProdutoDetalhe> {
  const { data } = await api.post('/produtos', corpo);
  return lerProduto(data);
}

export async function atualizarProduto(id: number, corpo: CorpoProduto): Promise<ProdutoDetalhe> {
  const { data } = await api.patch(`/produtos/${id}`, corpo);
  return lerProduto(data);
}

export async function desativarProduto(id: number): Promise<void> {
  await api.delete(`/produtos/${id}`);
}

/** Simula a ficha por canal sem gravar (POST /api/produtos/simular): usada enquanto se digita o preço. */
export async function simularFicha(
  corpo: { receita_id: number; preco: string; preco_99food: string | null },
  signal?: AbortSignal
): Promise<FichaProduto> {
  const { data } = await api.post('/produtos/simular', corpo, { signal });
  const ficha = lerFicha(data);
  if (ficha === null) throw new Error('Resposta inesperada ao simular a ficha.');
  return ficha;
}
