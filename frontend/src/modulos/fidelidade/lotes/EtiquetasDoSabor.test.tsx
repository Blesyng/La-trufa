import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('./api', () => ({ listarLotes: vi.fn(), listarSemEtiqueta: vi.fn(), criarLoteDeProducao: vi.fn() }));
vi.mock('./EtiquetasLote', () => ({ default: ({ loteId }: { loteId: number }) => <p>LOTE {loteId}</p> }));

import * as api from './api';
import EtiquetasDoSabor from './EtiquetasDoSabor';

const antiga = { movimento_id: 5, sabor_nome: 'Coco', quantidade: 30, fabricado_em: '2026-12-01', validade_em: '2027-01-15' };
const lote = { id: 7, codigo_lote: 'L261210-01', quantidade: 10, fabricado_em: '2026-12-10', validade_em: '2027-01-24' } as api.LoteProducao;
const aoMudar = vi.fn();
const abrir = () => render(<EtiquetasDoSabor produtoId={3} nome="Coco" saldo={18} aoMudar={aoMudar} />);

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.listarLotes).mockResolvedValue([]);
  vi.mocked(api.listarSemEtiqueta).mockResolvedValue([]);
});

describe('etiquetas a partir do Freezer', () => {
  it('um lote só: abre direto a impressão', async () => {
    vi.mocked(api.listarLotes).mockResolvedValue([lote]);
    abrir();
    expect(await screen.findByText('LOTE 7')).toBeInTheDocument();
    expect(api.listarLotes).toHaveBeenCalledWith(3);
  });

  it('produção antiga: sugere o que resta no freezer, cria o lote e abre a impressão', async () => {
    vi.mocked(api.listarSemEtiqueta).mockResolvedValue([antiga]);
    vi.mocked(api.criarLoteDeProducao).mockResolvedValue({ ...lote, id: 9, codigos: [] });
    abrir();
    expect(await screen.findByLabelText('Quantidade de etiquetas')).toHaveValue('18');
    fireEvent.click(screen.getByRole('button', { name: 'Continuar para imprimir' }));
    expect(await screen.findByText('LOTE 9')).toBeInTheDocument();
    expect(api.criarLoteDeProducao).toHaveBeenCalledWith(5, { fabricado_em: '2026-12-01', validade_em: '2027-01-15', quantidade: 18 });
    expect(aoMudar).toHaveBeenCalled();
  });

  it('várias: escolhe na lista e consegue voltar', async () => {
    vi.mocked(api.listarLotes).mockResolvedValue([lote]);
    vi.mocked(api.listarSemEtiqueta).mockResolvedValue([antiga]);
    abrir();
    fireEvent.click(await screen.findByRole('button', { name: /L261210-01/ }));
    expect(screen.getByText('LOTE 7')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Ver todas/ }));
    await waitFor(() => expect(screen.getByText('Sem etiqueta')).toBeInTheDocument());
  });

  it('sem produção explica o que fazer', async () => {
    abrir();
    expect(await screen.findByText(/toque em Produzi/)).toBeInTheDocument();
  });
});
