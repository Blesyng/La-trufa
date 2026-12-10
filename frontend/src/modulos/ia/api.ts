import { api } from '../../services/apiClient';

export type TipoPreenchimentoIA = 'insumo' | 'receita' | 'sabor' | 'gasto';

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

export interface MapaSugestoesIA {
  insumo: SugestaoInsumoIA;
  receita: SugestaoReceitaIA;
  sabor: SugestaoSaborIA;
  gasto: SugestaoGastoIA;
}

export interface RespostaPreenchimentoIA<T extends TipoPreenchimentoIA> {
  modo: 'gemini' | 'local';
  aviso: string | null;
  tipo: T;
  sugestao: MapaSugestoesIA[T];
}

export interface StatusIA {
  provedor: 'gemini' | 'local';
  configurado: boolean;
  modelo: string;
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
