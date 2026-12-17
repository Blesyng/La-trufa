import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { api } from '../../services/apiClient';
import { AuthContext } from '../../context/AuthContextValue';
import UltimasVendas from './UltimasVendas';

vi.mock('../../services/apiClient', () => ({ api: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));
const http = vi.mocked(api);

const VENDA = { id: 5, numero: 41, canal: 'balcao', status: 'entregue', total_centavos: 1800, created_at: '2026-12-16T15:00:00.000Z', cliente: null };

function abrir(papel: string) {
  const valor = { user: { papel } } as unknown as React.ContextType<typeof AuthContext>;
  render(<AuthContext.Provider value={valor}><UltimasVendas /></AuthContext.Provider>);
}

beforeEach(() => {
  vi.clearAllMocks();
  http.get.mockImplementation(((url: string) =>
    Promise.resolve({ data: url === '/pedidos/5' ? { ...VENDA, itens: [{ quantidade: 3, nome_produto: 'Ninho' }] } : { items: [VENDA], total: 1 } })) as never);
  http.post.mockResolvedValue({ data: VENDA } as never);
});

describe('Últimas vendas', () => {
  it('mostra os itens, exige motivo e cancela a venda errada', async () => {
    abrir('owner');
    fireEvent.click(screen.getByRole('button', { name: /Ver últimas vendas/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar venda nº 41' }));
    expect(await screen.findByText('3x Ninho')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cancelamento' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Conte o motivo');
    expect(http.post).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Motivo do cancelamento'), { target: { value: 'Lancei duas vezes' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cancelamento' }));
    await waitFor(() => expect(http.post).toHaveBeenCalledTimes(1));
    expect(http.post.mock.calls[0]).toEqual([expect.stringContaining('/pedidos/5'), expect.objectContaining({ motivo: 'Lancei duas vezes' })]);
    expect(await screen.findByRole('status')).toHaveTextContent('devolva o dinheiro');
  });

  it('atendente não vê', () => {
    abrir('staff');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
