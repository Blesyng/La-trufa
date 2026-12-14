import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { lerLotePublico } from '../lotes/api';
import LotePublico from './LotePublico';

vi.mock('../lotes/api');
const abrir = (caminho: string) => render(
  <MemoryRouter initialEntries={[caminho]}><Routes><Route path="/lote/:token" element={<LotePublico />} /></Routes></MemoryRouter>
);

describe('LotePublico', () => {
  it('mostra o lote, o aviso de alérgenos e leva o código para o cartão', async () => {
    vi.mocked(lerLotePublico).mockResolvedValue({
      loja: { nome: 'La Truffa', slug: 'la-truffa' }, sabor_nome: 'Coco', codigo_lote: 'L261214-01',
      fabricado_em: '2026-12-14', validade_em: '2027-01-28', ingredientes: ['Leite', 'Coco ralado'], alergenos: ['leite'],
    });
    abrir('/lote/ABCDEFGHJK?c=a7k9');
    expect(await screen.findByRole('heading', { name: 'Coco' })).toBeInTheDocument();
    expect(screen.getByText('ALÉRGICOS: CONTÉM LEITE')).toBeInTheDocument();
    expect(screen.getByText('Leite, Coco ralado.')).toBeInTheDocument();
    expect(screen.getByText('28/01/2027')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Ganhar meu selo/ })).toHaveAttribute('href', '/fidelidade?l=la-truffa&codigo=A7K9');
  });

  it('erro oferece tentar de novo', async () => {
    vi.mocked(lerLotePublico).mockRejectedValue(new Error('x'));
    abrir('/lote/ABCDEFGHJK');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Tentar de novo/ })).toBeInTheDocument();
  });
});
