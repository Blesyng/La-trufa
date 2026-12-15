import { api } from '../../services/apiClient';

export type TipoPreenchimentoIA = 'insumo' | 'receita' | 'sabor' | 'gasto' | 'encomenda';

export interface SugestaoInsumoIA {
  nome: string;
  tipo: 'ingrediente' | 'embalagem' | 'utensilio';
  quantidade_embalagem: number | null;
  unidade: 'g' | 'kg' | 'ml' | 'L' | 'un';
  preco_centavos: number | null;
  estoque_inicial: number | null;
  alergenos: string[];
}

export interface ItemReceitaIA {
  nome: string;
  quantidade: number;
  unidade: 'g' | 'kg' | 'ml' | 'L' | 'un';
  ingredient_id: number | null;
  ingredient_nome: string | null;
}

export interface SugestaoReceitaIA {
  nome: string;
  categoria: string;
  rendimento_unidades: number | null;
  tempo_minutos: number | null;
  itens: ItemReceitaIA[];
}

export interface SugestaoSaborIA {
  nome: string;
  categoria: string;
  preco_whatsapp_centavos: number | null;
  preco_99_centavos: number | null;
  descricao: string | null;
  receita_id: number | null;
  receita_nome: string | null;
}

export interface SugestaoGastoIA {
  descricao: string;
  valor_centavos: number | null;
  data: string;
  categoria: string;
}

export interface ItemEncomendaIA {
  product_id: number | null;
  nome: string;
  quantidade: number;
}

export interface SugestaoEncomendaIA {
  cliente_nome: string | null;
  cliente_telefone: string | null;
  customer_id: number | null;
  itens: ItemEncomendaIA[];
  entrega_data: string | null;
  entrega_hora: string | null;
  tipo_entrega: 'retirada' | 'entrega' | null;
  endereco: string | null;
  observacoes: string | null;
}

export interface MapaSugestoesIA {
  insumo: SugestaoInsumoIA;
  receita: SugestaoReceitaIA;
  sabor: SugestaoSaborIA;
  gasto: SugestaoGastoIA;
  encomenda: SugestaoEncomendaIA;
}

export interface RespostaPreenchimentoIA<T extends TipoPreenchimentoIA> {
  modo: 'gemini' | 'local';
  aviso: string | null;
  tipo?: T;
  transcricao?: string | null;
  sugestao: MapaSugestoesIA[T];
}

export interface StatusIA {
  provedor: 'gemini' | 'local';
  configurado: boolean;
  modelo: string;
  /** Campo novo: ausente conta como false. */
  voz?: boolean;
}

export async function buscarStatusIA(): Promise<StatusIA> {
  const { data } = await api.get<StatusIA>('/ia/status');
  return data;
}

export async function preencherComIA<T extends TipoPreenchimentoIA>(
  tipo: T,
  texto: string,
): Promise<RespostaPreenchimentoIA<T>> {
  const { data } = await api.post<RespostaPreenchimentoIA<T>>('/ia/preencher', { tipo, texto });
  return data;
}

let statusEmCache: Promise<StatusIA | null> | null = null;

/** Status do assistente, carregado uma vez por sessão (falha vira null e tenta de novo depois). */
export function statusIADaSessao(): Promise<StatusIA | null> {
  if (!statusEmCache) {
    statusEmCache = buscarStatusIA().catch(() => {
      statusEmCache = null;
      return null;
    });
  }
  return statusEmCache;
}

export function limparCacheStatusIA(): void {
  statusEmCache = null;
}

/** Envia o áudio gravado (bytes, não JSON). O envio + transcrição pode demorar: timeout de 60 s. */
export async function preencherPorAudio<T extends TipoPreenchimentoIA>(
  tipo: T,
  audio: Blob,
  mimeType: string,
): Promise<RespostaPreenchimentoIA<T>> {
  const { data } = await api.post<RespostaPreenchimentoIA<T>>('/ia/preencher-audio', audio, {
    params: { tipo },
    headers: { 'Content-Type': mimeType },
    timeout: 60_000,
  });
  return data;
}
