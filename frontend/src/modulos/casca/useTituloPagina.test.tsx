import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { useTituloPagina } from './useTituloPagina';

function Tela({ titulo }: { titulo?: string }) {
  useTituloPagina(titulo);
  return null;
}

describe('useTituloPagina', () => {
  it('define o título da aba com a marca', () => {
    render(<Tela titulo="Insumos" />);
    expect(document.title).toBe('Insumos · La Truffa Doces');
  });

  it('atualiza quando o título muda e volta só para a marca sem título', () => {
    const { rerender } = render(<Tela titulo="Equipe" />);
    expect(document.title).toBe('Equipe · La Truffa Doces');
    rerender(<Tela titulo="Minha conta" />);
    expect(document.title).toBe('Minha conta · La Truffa Doces');
    rerender(<Tela />);
    expect(document.title).toBe('La Truffa Doces');
  });
});
