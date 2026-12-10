import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AssistenteIA } from './AssistenteIA';
import * as api from './api';

vi.mock('./api', () => ({
  preencherComIA: vi.fn(),
  buscarStatusIA: vi.fn(),
}));

describe('AssistenteIA', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('abre o painel, valida texto vazio e aplica sugestão retornada pela API', async () => {
    const aoAplicar = vi.fn();
    vi.mocked(api.preencherComIA).mockResolvedValueOnce({
      modo: 'local',
      aviso: 'Assistente local ativo.',
      tipo: 'gasto',
      sugestao: {
        descricao: 'Forma de silicone',
        valor_centavos: 4590,
        data: '2026-12-10',
        categoria: 'Utensílios',
      },
    });

    render(<AssistenteIA tipo="gasto" aoAplicar={aoAplicar} />);

    fireEvent.click(screen.getByRole('button', { name: /preencher com ia/i }));
    fireEvent.click(screen.getByRole('button', { name: /preencher campos/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/escreva uma frase curta/i);

    fireEvent.change(screen.getByLabelText(/descreva o gasto/i), {
      target: { value: 'Comprei forma de silicone R$ 45,90 hoje' },
    });
    fireEvent.click(screen.getByRole('button', { name: /preencher campos/i }));

    await waitFor(() => {
      expect(aoAplicar).toHaveBeenCalledWith(
        {
          descricao: 'Forma de silicone',
          valor_centavos: 4590,
          data: '2026-12-10',
          categoria: 'Utensílios',
        },
        { modo: 'local', aviso: 'Assistente local ativo.' },
      );
    });
    expect(screen.getByRole('status')).toHaveTextContent(/sugestão automática: confira antes de salvar/i);
  });

  it('mostra erro amigável quando a API falha', async () => {
    vi.mocked(api.preencherComIA).mockRejectedValueOnce(new Error('Falha de rede'));

    render(<AssistenteIA tipo="insumo" aoAplicar={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /preencher com ia/i }));
    fireEvent.change(screen.getByLabelText(/descreva o item/i), {
      target: { value: 'Leite condensado 395g R$ 6,90' },
    });
    fireEvent.click(screen.getByRole('button', { name: /preencher campos/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/não foi possível preencher/i);
    });
  });
});
