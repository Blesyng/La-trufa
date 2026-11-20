import type { InputHTMLAttributes, ReactNode } from 'react';
import { AlertCircle } from 'lucide-react';

export interface CampoTextoProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  id: string;
  rotulo: string;
  erro?: string;
  ajuda?: ReactNode;
}

// Campo com rótulo visível associado (htmlFor). O erro aparece em texto logo abaixo,
// com ícone e role="alert", e a borda muda: o erro nunca depende só da cor.
export default function CampoTexto({ id, rotulo, erro, ajuda, className = '', ...resto }: CampoTextoProps) {
  const idAjuda = `${id}-ajuda`;
  const idErro = `${id}-erro`;
  const descritos = [ajuda ? idAjuda : null, erro ? idErro : null].filter(Boolean).join(' ') || undefined;

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-bold text-text-main">
        {rotulo}
      </label>
      <input
        {...resto}
        id={id}
        aria-invalid={erro ? true : undefined}
        aria-describedby={descritos}
        className={`w-full min-h-12 min-w-0 rounded-button border-2 bg-background px-4 text-base text-text-main placeholder:text-text-muted ${
          erro ? 'border-accent' : 'border-text-muted'
        } ${className}`}
      />
      {ajuda && (
        <div id={idAjuda} className="text-xs text-text-muted">
          {ajuda}
        </div>
      )}
      {erro && (
        <p id={idErro} role="alert" className="flex items-start gap-1.5 text-sm font-semibold text-text-main">
          <AlertCircle aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-accent" />
          <span>{erro}</span>
        </p>
      )}
    </div>
  );
}
