import React, { useEffect, useRef } from 'react';

interface ModalProps {
  open: boolean;
  onClose?: () => void;
  /** Rótulo lido por leitor de tela (aria-label do diálogo). */
  label: string;
  children: React.ReactNode;
  className?: string;
  /** false quando o modal é bloqueante de propósito (ex.: senha inicial) — Esc e clique fora não fecham. */
  dismissible?: boolean;
  /** 'baixo' = folha que sobe da base da tela (bottom sheet), como o menu "Mais" no celular. */
  posicao?: 'centro' | 'baixo';
}

// Modal genérico e acessível: prende o foco dentro dele (Tab não escapa para
// trás da tela), fecha com Esc, e devolve o foco a quem abriu ao fechar.
// Extraído porque cada tela nova reimplementava essa mecânica com pequenas
// diferenças — este componente existe para não haver uma quarta versão.
const Modal: React.FC<ModalProps> = ({ open, onClose, label, children, className = '', dismissible = true, posicao = 'centro' }) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const gatilhoAnterior = useRef<HTMLElement | null>(null);
  // onClose fica numa ref: se o pai passar uma função nova a cada renderização (inline), o efeito
  // abaixo NÃO pode reiniciar, senão o foco voltaria ao botão que abriu o modal a cada tecla.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  const temOnClose = Boolean(onClose);

  useEffect(() => {
    if (!open) return;
    gatilhoAnterior.current = document.activeElement as HTMLElement | null;
    const dialog = dialogRef.current;
    const foco = dialog?.querySelector<HTMLElement>(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
    );
    foco?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && dismissible && temOnClose) {
        onCloseRef.current?.();
        return;
      }
      if (e.key !== 'Tab' || !dialog) return;
      const focaveis = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      );
      if (focaveis.length === 0) return;
      const primeiro = focaveis[0];
      const ultimo = focaveis[focaveis.length - 1];
      if (e.shiftKey && document.activeElement === primeiro) {
        e.preventDefault();
        ultimo.focus();
      } else if (!e.shiftKey && document.activeElement === ultimo) {
        e.preventDefault();
        primeiro.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      gatilhoAnterior.current?.focus?.();
    };
  }, [open, temOnClose, dismissible]);

  if (!open) return null;

  return (
    <div
      className={`fixed inset-0 z-[400] flex justify-center bg-black/70 ${posicao === 'baixo' ? 'items-end' : 'items-center p-4'} backdrop-blur-sm animate-in fade-in duration-200`}
      onClick={() => { if (dismissible && onClose) onClose(); }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        onClick={(e) => e.stopPropagation()}
        // max-h-[90vh] + overflow-y-auto por padrão: sem isso, com o teclado
        // virtual aberto no celular, o conteúdo alto do modal (formulário +
        // avisos) fica cortado e inalcançável — ver auditoria "senha
        // inicial" achado 8. `className` do chamador pode sobrescrever se
        // precisar de outro limite, mas o padrão nunca fica sem rolagem.
        className={`bg-surface w-full max-h-[90vh] overflow-y-auto shadow-2xl ${posicao === 'baixo' ? 'max-w-xl rounded-t-[2rem]' : 'rounded-[2.5rem]'} animate-in zoom-in-95 duration-200 ${className}`}
      >
        {children}
      </div>
    </div>
  );
};

export default Modal;
