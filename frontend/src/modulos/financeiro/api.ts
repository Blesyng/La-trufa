import { api } from '../../services/apiClient';

// Gastos extras (despesas que não vêm de pedido). Dinheiro em centavos inteiros.

export interface Gasto {
  id: number;
  data: string;
  descricao: string;
  categoria: string;
  valor_centavos: number;
}

export interface ListaGastos {
  mes: string;
  total_centavos: number;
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
