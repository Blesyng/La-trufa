import type { ReactNode } from 'react';
import { CircleCheck, CircleX, PartyPopper } from 'lucide-react';

interface Props {
  tipo: 'sucesso' | 'erro';
  titulo: string;
  /** Texto de apoio (mensagem do backend ou progresso). */
  children?: ReactNode;
  /** Sucesso que completou o cartão: ícone de festa. */
  festa?: boolean;
  className?: string;
}

/**
 * Aviso grande de resultado (validar código, resgatar prêmio).
 * Sucesso: role="status"; erro: role="alert" (leitores de tela anunciam na hora).
 */
export default function AvisoResultado({ tipo, titulo, children, festa = false, className = '' }: Props) {
  const sucesso = tipo === 'sucesso';
  const Icone = !sucesso ? CircleX : festa ? PartyPopper : CircleCheck;
  return (
    <div
      role={sucesso ? 'status' : 'alert'}
      className={`flex w-full items-start gap-2.5 rounded-card border-2 p-3 text-left shadow-marca ${
        sucesso ? 'border-dourado bg-vinho text-white' : 'border-danger bg-surface text-text-main'
      } ${className}`}
    >
      <Icone aria-hidden="true" size={28} strokeWidth={2} className={`mt-0.5 shrink-0 ${sucesso ? 'text-dourado' : 'text-danger'}`} />
      <div className="min-w-0 space-y-0.5">
        <p className={`text-base font-extrabold leading-tight ${sucesso ? 'text-white' : 'text-danger'}`}>{titulo}</p>
        {children && <div className={`text-sm font-semibold leading-snug ${sucesso ? 'text-white/90' : 'text-text-main'}`}>{children}</div>}
      </div>
    </div>
  );
}
