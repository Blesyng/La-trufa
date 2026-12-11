import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api', () => ({ darBaixaResgate: vi.fn(), listarResgates: vi.fn() }));

import * as api from '../api';
import Premio from './Premio';

describe('aba Entregar prêmio', () => {
  beforeEach(() => {
    vi.mocked(api.listarResgates).mockResolvedValue([]);
    vi.mocked(api.darBaixaResgate).mockResolvedValue({ nome: 'Ana', descricao_premio: '1 Dindin' } as never);
  });

  it('campo de código legível, placeholder completo e entrega com o código', async () => {
    render(<Premio />);
    const campo = await screen.findByLabelText('Código de resgate');
    expect(campo.className).toContain('font-codigo');
    expect(campo.className).not.toContain('font-marca');
    expect(campo).toHaveAttribute('placeholder', 'Código de 6 caracteres');
    expect(screen.getByRole('heading', { name: 'Entregar prêmio' })).toBeInTheDocument();
    const botao = screen.getByRole('button', { name: 'Entregar' });
    expect(botao).toBeDisabled();
    fireEvent.change(campo, { target: { value: 'ab12cd' } });
    fireEvent.click(botao);
    await waitFor(() => expect(api.darBaixaResgate).toHaveBeenCalledWith('AB12CD'));
    expect(await screen.findByText(/Prêmio entregue a Ana/)).toBeInTheDocument();
  });
});
