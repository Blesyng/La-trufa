import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CorpoEtiquetaCodigo } from './EtiquetaCodigoTermica';
import { acionarImpressaoNavegadorCodigo } from './impressoraTermica';
import { salvarOpcoesEtiqueta } from './opcoesEtiqueta';

describe('etiqueta do código', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('usa 50 mm por padrão e o código em Montserrat extra-bold', () => {
    render(<CorpoEtiquetaCodigo codigo="k7m9" urlCartao="https://x.com/fidelidade" />);
    const etiqueta = screen.getByTestId('etiqueta-codigo');
    expect(etiqueta.style.width).toBe('50mm');
    const codigo = screen.getByLabelText('Código K 7 M 9');
    expect(codigo.textContent).toBe('K7M9');
    expect(codigo.className).toContain('font-codigo');
    expect(codigo.className).toContain('font-extrabold');
    expect(screen.getByTestId('qr-fidelidade')).toBeInTheDocument();
  });

  it('segue a escolha lembrada e as opções passadas', () => {
    salvarOpcoesEtiqueta({ papelMm: 80, logo: 'M', fonte: 'M', qr: 'M' });
    const { unmount } = render(<CorpoEtiquetaCodigo codigo="K7M9" urlCartao="https://x.com/f" />);
    expect(screen.getByTestId('etiqueta-codigo').style.width).toBe('80mm');
    unmount();
    render(<CorpoEtiquetaCodigo codigo="K7M9" urlCartao="https://x.com/f" opcoes={{ papelMm: 58, logo: 'P', fonte: 'G', qr: 'P' }} />);
    expect(screen.getByTestId('etiqueta-codigo').style.width).toBe('58mm');
  });

  it('impressão do navegador define @page com a largura do papel e margem 0, e limpa depois', () => {
    salvarOpcoesEtiqueta({ papelMm: 58, logo: 'M', fonte: 'M', qr: 'M' });
    vi.spyOn(window, 'print').mockImplementation(() => {
      const estilo = document.querySelector('style[data-impressao-codigo]');
      expect(estilo?.textContent).toMatch(/size: 58mm \d+mm/);
      expect(estilo?.textContent).toContain('margin: 0');
    });
    acionarImpressaoNavegadorCodigo();
    expect(window.print).toHaveBeenCalled();
    window.dispatchEvent(new Event('afterprint'));
    expect(document.querySelector('style[data-impressao-codigo]')).toBeNull();
  });
});
