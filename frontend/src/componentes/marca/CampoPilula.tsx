import type { InputHTMLAttributes, ReactNode } from 'react';
import { AlertCircle } from 'lucide-react';

export interface CampoPilulaProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  id: string;
  /** Rótulo (sempre presente para leitor de tela; só aparece escrito se `rotuloVisivel`). */
  rotulo: string;
  rotuloVisivel?: boolean;
  /** Ícone à esquerda, ex.: <User size={20} />. */
  icone?: ReactNode;
  /** Elemento à direita dentro da pílula (ex.: botão mostrar/ocultar senha). */
  direita?: ReactNode;
  erro?: string;
  ajuda?: ReactNode;
}

/** Campo de texto em pílula, com ícone à esquerda (como "Seu nome" e "Seu WhatsApp" do mockup). */
export default function CampoPilula({ id, rotulo, rotuloVisivel = false, icone, direita, erro, ajuda, className = '', ...resto }: CampoPilulaProps) {
  const idAjuda = `${id}-ajuda`;
  const idErro = `${id}-erro`;
  const descritos = [ajuda ? idAjuda : null, erro ? idErro : null].filter(Boolean).join(' ') || undefined;

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className={rotuloVisivel ? 'block px-4 text-sm font-bold text-text-main' : 'sr-only'}>
        {rotulo}
      </label>
      <div
        className={`campo-pilula flex min-h-12 items-center gap-3 rounded-pilula border-2 bg-surface px-4 focus-within:border-vinho ${
          erro ? 'border-danger' : 'border-coral-claro'
        }`}
      >
        {icone && <span aria-hidden="true" className="shrink-0 text-titulo">{icone}</span>}
        <input
          {...resto}
          id={id}
          aria-invalid={erro ? true : undefined}
          aria-describedby={descritos}
          className={`min-h-11 min-w-0 flex-1 bg-transparent text-base text-text-main outline-none placeholder:text-text-muted ${className}`}
        />
        {direita}
      </div>
      {ajuda && (
        <div id={idAjuda} className="px-4 text-xs text-text-muted">
          {ajuda}
        </div>
      )}
      {erro && (
        <p id={idErro} role="alert" className="flex items-start gap-1.5 px-4 text-sm font-semibold text-text-main">
          <AlertCircle aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-danger" />
          <span>{erro}</span>
        </p>
      )}
    </div>
  );
}
