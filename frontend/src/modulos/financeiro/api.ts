import { api } from '../../services/apiClient';

// Lançamentos do mês (utensílios, contas da casa e compras vindas da Despensa). Dinheiro sempre em centavos inteiros.

/** Três grupos fixos (o servidor decide; o filtro e os subtotais usam o mesmo). */
export type GrupoGasto = 'ingredientes' | 'utensilios' | 'contas';

export interface Gasto {
  id: number;
  grupo: GrupoGasto;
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
  /** Só ingredientes/embalagens (informativo: não desconta do lucro). */
  total_compras_insumos_centavos?: number;
  /** Soma por grupo. Utensílios e contas da casa descontam do lucro; ingredientes não. */
  subtotais: Record<GrupoGasto, number>;
  itens: Gasto[];
}

export interface CorpoGasto {
  data: string;
  descricao: string;
  categoria: string;
  valor_centavos: number;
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
