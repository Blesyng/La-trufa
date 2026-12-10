import { api } from '../../services/apiClient';

// Compras de insumos/utensílios e gastos extras do mês. Dinheiro sempre em centavos inteiros.

export interface Gasto {
  id: number;
  data: string;
  descricao: string;
  categoria: string;
  valor_centavos: number;
  origem_tipo?: string | null;
  origem_id?: number | null;
}

export interface ListaGastos {
  mes: string;
  total_centavos: number;
  /** Só ingredientes/embalagens (utensílios não entram aqui). */
  total_compras_insumos_centavos?: number;
  itens: Gasto[];
}

export interface CorpoGasto {
  data: string;
  descricao: string;
  categoria: string;
  valor_centavos: number;
}

const CATEGORIAS_INSUMOS = new Set(['insumos', 'ingredientes', 'embalagem', 'utensílios', 'utensilios']);

/** Mesmo critério do servidor (financeiro/rotas.js): separa compras de insumos/utensílios dos gastos extras. */
export function ehCategoriaInsumo(categoria: string): boolean {
  return CATEGORIAS_INSUMOS.has(categoria.trim().toLowerCase());
}

export async function listarGastos(mes: string): Promise<ListaGastos> {
  const { data } = await api.get<ListaGastos>('/financeiro/gastos', { params: { mes } });
  return data;
}

export async function criarGasto(corpo: CorpoGasto): Promise<Gasto> {
  const { data } = await api.post<Gasto>('/financeiro/gastos', corpo);
  return data;
}

export async function editarGasto(id: number, corpo: Partial<CorpoGasto>): Promise<Gasto> {
  const { data } = await api.patch<Gasto>(`/financeiro/gastos/${id}`, corpo);
  return data;
}

export async function excluirGasto(id: number): Promise<void> {
  await api.delete(`/financeiro/gastos/${id}`);
}
