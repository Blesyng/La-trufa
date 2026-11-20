import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link } from 'react-router-dom';

interface BotaoEntradaProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Durante o envio o botão fica desabilitado e mostra o texto de carregamento. */
  carregando?: boolean;
  textoCarregando?: string;
  variante?: 'principal' | 'secundario';
}

// Botão de ação das telas de entrada: 48 px de altura, texto visível. Desabilitado
// e com aria-busy enquanto envia, o que evita o duplo clique.
export function BotaoEntrada({
  carregando = false,
  textoCarregando,
  variante = 'principal',
  disabled,
  children,
  ...resto
}: BotaoEntradaProps) {
  const estilo =
    variante === 'principal'
      ? 'bg-primary text-primary-contrast shadow-md'
      : 'border-2 border-text-muted bg-surface text-text-main';

  return (
    <button
      type="button"
      {...resto}
      disabled={disabled || carregando}
      aria-busy={carregando || undefined}
      className={`inline-flex w-full min-h-12 items-center justify-center rounded-button px-5 text-base font-bold transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60 ${estilo}`}
    >
      {carregando && textoCarregando ? textoCarregando : children}
    </button>
  );
}

interface LinkEntradaProps {
  to: string;
  children: ReactNode;
}

// Link de texto das telas de entrada, com alvo de toque de 44 px de altura.
export function LinkEntrada({ to, children }: LinkEntradaProps) {
  return (
    <Link
      to={to}
      className="inline-flex min-h-11 items-center justify-center px-2 font-bold text-primary underline underline-offset-4"
    >
      {children}
    </Link>
  );
}
