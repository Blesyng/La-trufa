import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../painel/Premio', () => ({ default: () => <p>PREMIO</p> }));
vi.mock('../painel/Codigos', () => ({ default: () => <p>CODIGOS</p> }));
vi.mock('../painel/Insights', () => ({ default: () => <p>RESUMO</p> }));
vi.mock('../painel/Ajustes', () => ({ default: () => <p>AJUSTES</p> }));

import FidelidadePainel from './FidelidadePainel';

const Onde = () => <p>{useLocation().pathname + useLocation().search}</p>;

const abrir = (url: string) =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <FidelidadePainel />
    </MemoryRouter>
  );

describe('painel da fidelidade', () => {
  it('abre em "Entregar prêmio" e todas as abas estão visíveis (sem rolagem horizontal)', () => {
    abrir('/fidelidade-painel');
    const abas = screen.getAllByRole('tab').map((a) => a.textContent);
    expect(abas).toEqual(['Entregar prêmio', 'Códigos', 'Resumo', 'Imprimir', 'Ajustes']);
    expect(screen.getByRole('tab', { name: 'Entregar prêmio' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tablist').className).not.toContain('overflow-x');
    expect(screen.getByText('PREMIO')).toBeInTheDocument();
  });

  it('o link antigo ?aba=selos leva para Clientes', () => {
    render(
      <MemoryRouter initialEntries={['/fidelidade-painel?aba=selos']}>
        <Routes>
          <Route path="/fidelidade-painel" element={<FidelidadePainel />} />
          <Route path="/clientes" element={<Onde />} />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.getByText('/clientes?filtro=cartao')).toBeInTheDocument();
  });

  it('?aba=premio e ?aba=codigos escolhem a aba; valor inválido cai em "Entregar prêmio"', () => {
    const { unmount } = abrir('/fidelidade-painel?aba=codigos');
    expect(screen.getByText('CODIGOS')).toBeInTheDocument();
    unmount();
    abrir('/fidelidade-painel?aba=xyz');
    expect(screen.getByText('PREMIO')).toBeInTheDocument();
  });
});
