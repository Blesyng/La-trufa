import { describe, it, expect, vi } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import Modal from './Modal';

// Pai que se renderiza de novo a cada tecla e passa um onClose NOVO (inline), como as telas fazem.
function Pai() {
  const [texto, setTexto] = useState('');
  const [aberto, setAberto] = useState(true);
  return (
    <>
      <button type="button">Abrir</button>
      <Modal open={aberto} onClose={() => setAberto(false)} label="Teste">
        <input aria-label="Primeiro" />
        <input aria-label="Nome" value={texto} onChange={(e) => setTexto(e.target.value)} />
      </Modal>
    </>
  );
}

describe('Modal', () => {
  it('não rouba o foco do SEGUNDO campo quando o pai renderiza de novo com um onClose novo (bug: o foco pulava para o primeiro)', () => {
    render(<Pai />);
    const campo = screen.getByLabelText('Nome');
    campo.focus();
    expect(document.activeElement).toBe(campo);
    fireEvent.change(campo, { target: { value: 'a' } });
    fireEvent.change(campo, { target: { value: 'ab' } });
    fireEvent.change(campo, { target: { value: 'abc' } });
    expect(document.activeElement).toBe(campo);
  });

  it('Esc fecha chamando o onClose mais recente', () => {
    const onClose = vi.fn();
    render(<Modal open onClose={onClose} label="x"><button type="button">ok</button></Modal>);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('não fecha com Esc quando não é dispensável', () => {
    const onClose = vi.fn();
    render(<Modal open onClose={onClose} dismissible={false} label="x"><button type="button">ok</button></Modal>);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });
});
